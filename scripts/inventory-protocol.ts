import {stockReplyEvidence} from "../features/benchmark/stock-reply-evidence";
import type {ObservationRow} from "../features/benchmark/stock-observations";
import {inventorySignals} from "./inventory-signals";
import {loadLoopback} from "../features/runtime/private-loopback";
import {readServiceCatalog,type CatalogArtifact,type CatalogObservation} from "../features/runtime/user-managed-catalog";
import {reportsRemote} from "../features/runtime/remote-flags";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {ProviderResponseError} from "../lib/agent/provider-response";
import {stockTasks, type StockReport, type StockRow} from "../features/benchmark/inventory";
import {retrySelection} from "../features/benchmark/inventory-retry";
import {inspectReply,replyBytes} from "../features/benchmark/reply-inspector";
import {readLocalDocument} from "../features/benchmark/personal-json-document";
import {stableGeneration} from "./load-observations";
import {planLoad} from "./local-load-plan";
import {fingerprint,trackInventoryIdentity} from "./inventory-identity";
import {inventoryEnvironment} from "./inventory-environment";
import {guardStudioFamily} from "./inventory-studio";
import {InventoryConflict} from "./inventory-conflict";
import {extendedFlags,inventorySettings,selection,standardSystem,type InventoryTarget} from "./inventory-settings";

export class StockLimit extends Error {}
export class StockProtocol extends Error {}
export function inventoryArgs(args:string[]) {
  const [serviceA,modelA,serviceB,modelB,...flags]=args;
  const opts=new Map<string,string>();
  const switches=["--run","--load-timing","--identity","--identity-v2","--list-instances","--warmup-only","--observe","--check-context","--after-warmup","--explain"];
  while(flags.length){
    const key=flags.shift()!;
    if(opts.has(key)||!["--out","--port-a","--port-b","--mode","--order","--budget-ms","--timeout-ms",
      "--retry","--source","--diagnose","--expect-context-a","--expect-context-b",...switches,...extendedFlags].includes(key))
      throw Error();
    const value=switches.includes(key)?"true":flags.shift();
    if(!value||value.startsWith("--"))throw Error();
    opts.set(key,value);
  }
  const out=opts.get("--out"), order=opts.get("--order")??"AB",mode=opts.get("--mode")??"prompt";
  if((order!=="AB" && order!=="BA") || (mode!=="prompt" && mode!=="schema") ||
    (!!out!==opts.has("--run")) || (out&&!/^inventory-[a-z0-9-]{1,60}\.json$/.test(out)))throw Error();
  const extended=opts.has("--identity-v2"),listInstances=opts.has("--list-instances");
  const warmupOnly=opts.has("--warmup-only");
  const observe=opts.has("--observe"),checkContext=opts.has("--check-context"),afterWarmup=opts.has("--after-warmup");
  const explain=opts.has("--explain");
  const requested=opts.get("--diagnose");
  if(requested!==undefined&&(!/^[1-9]\d*$/.test(requested)||Number(requested)>stockTasks.length||
    !extended||!observe||!explain||warmupOnly||checkContext||listInstances||opts.has("--retry")||opts.has("--source")))
    throw Error("Invalid diagnostic selection");
  const diagnose=requested===undefined?undefined:Number(requested);
  if(explain&&(!observe||checkContext))throw Error();
  if(observe?(!extended||warmupOnly||listInstances):
      (checkContext||afterWarmup||opts.has("--expect-context-a")||opts.has("--expect-context-b")))throw Error();
  if(checkContext&&["--run","--retry","--source","--load-timing","--after-warmup"].some(k=>opts.has(k)))throw Error();
  function expected(key:string){
    const value=opts.get("--expect-context-"+key);
    if(value===undefined)return null;
    if(!/^[1-9][0-9]{0,9}$/.test(value)||Number(value)>1e9)throw Error();
    return Number(value);
  }
  const expectations={A:expected("a"),B:expected("b")};
  if(warmupOnly&&(!extended||["--run","--out","--retry","--source","--list-instances","--load-timing"].some(k=>opts.has(k))))throw Error();
  if(extended?opts.has("--identity"):extendedFlags.some(key=>opts.has(key)))throw Error();
  if(listInstances&&(![serviceA,serviceB].includes("lm-studio")||
    [...opts.keys()].some(k=>!["--port-a","--port-b","--list-instances"].includes(k))))throw Error();
  function target(service:string,model:string,side:"a"|"b"):InventoryTarget{
    const port=opts.get("--port-"+side);
    if(!model || /^MODEL_[AB]$/.test(model) || (port && !/^\d+$/.test(port)))throw Error();
    const options=planLoad([service,model,...(port?[port]:[]),"--deadline-ms","1",
      "--budget-ms",opts.get("--budget-ms")??"360000","--timeout-ms",opts.get("--timeout-ms")??"60000"]);
    return extended?{...options,settings:inventorySettings(opts),...selection(opts,side,options.service)}:options;
  }
  const A=target(serviceA,modelA,"a"),B=target(serviceB,modelB,"b");
  if(!listInstances&&A.port===B.port && (A.service!==B.service ||
    (A.instance??A.model)===(B.instance??B.model) || (A.model===B.model&&(!A.instance||!B.instance))))throw Error();
  const identity=opts.has("--identity")||extended;
  if(identity&&[A,B].some(t=>/(?:-|:)cloud(?::latest)?$/i.test(t.model)))throw Error();
  const retry=opts.has("--retry")||opts.has("--source")
    ?retrySelection(opts.get("--retry")??"",opts.get("--source")??""):undefined;
  // Older readers strictly reject unrecognized row fields in stock-pair.v1.
  const loadTiming=!!retry || opts.has("--load-timing");
  return {A,B,order,mode,out,retry,diagnose,loadTiming,identity,extended,listInstances,warmupOnly,observe,checkContext,afterWarmup,expectations,explain} as const;
}

const stockFormat={type:"json_schema",json_schema:{name:"inventory",strict:true,schema:{
  type:"object",properties:{sku:{type:"string"},units:{type:"integer"}},required:["sku","units"],additionalProperties:false,
}}};
async function body(response:Response) {
  if(!response.ok||!response.body){await response.body?.cancel();throw Error();}
  const reader=response.body.getReader(),chunks:Uint8Array[]=[];
  let total=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)return Buffer.concat(chunks,total);
      total+=value.byteLength;
      if(total>replyBytes)throw new StockLimit();
      chunks.push(value);
    }
  } finally {await reader.cancel().catch(()=>{});}
}

// Neither prompts nor output schemas can come from a report or a user file.
export function inventoryClient(target:InventoryTarget,mode:StockReport["mode"],loadTiming=false,recordIdentity=false,
  observe=false,explain=false,checkCatalog?:(catalog:CatalogObservation)=>void){
  let observation:ObservationRow|undefined;
  const {service,model,port,settings}=target;
  const requestModel=target.instance??model;
  const protocol=service==="vllm"?"compatible":service;
  const base="http://127.0.0.1:"+port+"/v1";
  // Only generation responses advance delivery. The GET following a successful
  // answer must never erase the evidence that a POST body was received.
  let delivery:"not-sent"|"unknown"|"headers"|"body"="not-sent";
  let phase:"catalog"|"before-request"|"transport"|"response"|"after-response"="catalog";
  const transport=loadLoopback(port,()=>{delivery="headers";phase="response";});
  const stable=stableGeneration(requestModel);
  const records=recordIdentity||settings?trackInventoryIdentity({service,model,port},transport):null;
  const environment=settings?inventoryEnvironment(target,transport,fingerprint):null;
  // A cold service may initially advertise only an alias. Once a field appears
  // it must remain present on that channel. Compare shared pins across channels.
  let previous:CatalogArtifact={model};
  let replyRevision=false,replyQuantization=false;
  async function inspect(signal:AbortSignal){
    let catalogReceived=false;
    let context:number|null|undefined,version:string|null=null;
    const {models,artifacts}=await readServiceCatalog(base,protocol,signal,async(url,init)=>{
      catalogReceived=false;
      const response=await transport(url,init);
      catalogReceived=response.ok;
      return response;
    },catalog=>{
      // The compatible id and the native key are distinct namespaces. Ignore
      // unrelated rows, including those sharing a display name.
      const remote=(item:unknown,native=false)=>{
        if(!item||typeof item!=="object")return false;
        const row=item as Record<string,unknown>;
        const id=!native?row.id:service==="ollama"?row.model??row.name:row.key;
        return (id===requestModel||id===model)&&(reportsRemote(row)||reportsRemote(row.details));
      };
      if(catalog.compatible.some(row=>remote(row))||catalog.native.some(row=>remote(row,true)))
        throw new InventoryConflict("remote");
      if(environment){
        const observed=environment.inspect(catalog);
        context=observed.context;
        version=observed.version;
      }else if(service==="lm-studio")guardStudioFamily(catalog,model);
      checkCatalog?.(catalog);
    }).catch(error=>{
      // A transport/HTTP failure interrupts a run. A successful catalog that
      // fails identity validation (including ambiguous IDs) invalidates it.
      if(error instanceof EndpointRefreshConflict)throw error;
      signal.throwIfAborted();
      if(catalogReceived&&(!(error instanceof ProviderResponseError)||["json","shape"].includes(error.code)))
        throw new InventoryConflict("catalog-invalid");
      throw error;
    });
    if(!models.includes(requestModel))throw new InventoryConflict("catalog-missing");
    const current:CatalogArtifact={...artifacts?.find(a=>a.model===requestModel),model:requestModel,
      ...(context?{loadedContext:context}:{})};
    for(const key of ["selectedVariant","bytes","sourceRepoId","maxContext","parameters","loadedContext"] as const){
      if(previous[key]!==undefined && previous[key]!==current[key])
        throw new InventoryConflict(key==="loadedContext"?"instance-changed":"catalog-changed");
    }
    if((previous.artifactRevision && !current.artifactRevision) ||
       (previous.quantizationLabel && !current.quantizationLabel) ||
       !stable({actualModel:requestModel,runtimeEvidence:{
         actualArtifactRevision:current.artifactRevision,actualQuantization:current.quantizationLabel,
       }}))throw new InventoryConflict("catalog-changed");
    const probeStart=performance.now();
    if(environment)await environment.check(version,signal);
    if(records)await records.check(current,signal);
    previous=current;
    return records?performance.now()-probeStart:0;
  }
  async function generate(slot:number|null,signal:AbortSignal):Promise<StockRow>{
    // Keep the same row timing definition as older reports. Both supplemental
    // checks still consume the CLI request timeout and the global budget.
    phase="before-request";delivery="not-sent";
    const started=performance.now(),probeMs=await inspect(signal);
    const beforeMs=Math.round(performance.now()-started);
    const time=()=>Math.round(performance.now()-started-probeMs);
    signal.throwIfAborted();
    const question=slot===null?"预热用商品编号 0000，库存 0 件，没有发生出入库。":stockTasks[slot-1].question;
    phase="transport";delivery="unknown";
    const sent=performance.now();
    const response=await transport(base+"/chat/completions",{
      method:"POST",signal,body:JSON.stringify({model:requestModel,stream:false,...(settings?.sampling??{temperature:0,max_tokens:224}),
        ...(service==="ollama"?{reasoning_effort:"none"}:{}),
        ...(mode==="schema"?{response_format:stockFormat}:{}),
        messages:[{role:"system",content:settings?.system??standardSystem},
          {role:"user",content:question+" 计算现在剩余的单件数量。返回 JSON，sku 是保留前导零的编号字符串，units 是整数件数。/no_think"}]})});
    const bytes=await body(response);
    const requestMs=Math.round(performance.now()-sent);
    delivery="body";
    signal.throwIfAborted();
    let text:string;
    try {text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
    catch {throw new StockProtocol();}
    const doc=readLocalDocument(text);
    if(!doc.root)throw doc.issue==="limit"||doc.issue==="oversize"?new StockLimit():new StockProtocol();
    const top=doc.root.children;
    const envelope=JSON.parse(text);
    const choice=envelope.choices?.[0];
    // Never inspect JSON inside the answer as if it were transport metadata.
    const metadata=[envelope,envelope.details,envelope.measurement,choice,choice?.message];
    if(metadata.some(reportsRemote))throw new InventoryConflict("remote");
    const identity=top.get("model");
    if(identity?.kind!=="string"||(!environment&&identity.value!==requestModel))throw new InventoryConflict("reply-model");
    const evidence=(key:string)=>{
      const item=top.get(key);
      if(!item||item.kind==="null")return;
      if(item.kind!=="string"||!item.value.trim())throw new InventoryConflict("reply-evidence");
      return item.value;
    };
    const actualArtifactRevision=evidence("artifact_revision"),actualQuantization=evidence("quantization");
    environment?.reply(identity.value,actualArtifactRevision);
    if((replyRevision && !actualArtifactRevision) || (replyQuantization && !actualQuantization) ||
       !stable({actualModel:requestModel,runtimeEvidence:{actualArtifactRevision,actualQuantization}}))
      throw new InventoryConflict("reply-evidence");
    replyRevision=!!actualArtifactRevision;
    replyQuantization=!!actualQuantization;
    records?.reply(actualArtifactRevision);
    const {selected:r}=inspectReply(text);
    if(!r||r.index!==0)throw new StockProtocol();
    // Only trust an explicit top-level Ollama duration, in nanoseconds. Some
    // compatible endpoints omit it. Never use generated text or infer a load.
    const load=loadTiming && service==="ollama"?top.get("load_duration"):undefined;
    const ns=load?.kind==="number" && /^\d+$/.test(load.token)?Number(load.token):NaN;
    // Slot zero cannot satisfy the scored report contract.
    const item={slot:slot??0,ms:time(),...(Number.isSafeInteger(ns)?{loadNs:ns}:{})};
    const content=top.get("choices")!.children.get("0")!.children.get("message")!.children.get("content");
    if(observe&&slot!==null)observation={slot,beforeMs,requestMs,afterMs:0,...inventorySignals(text,doc),
      ...(explain?{reply:stockReplyEvidence(r,content)}:{})};
    const marked=(key:string)=>metadata.some(row=>{
      const flag=row?.[key];
      if(flag!=null && typeof flag!=="boolean")throw new StockProtocol();
      return flag===true;
    });
    if(r.filtered || marked("filtered"))return {...item,status:"filtered"};
    if(r.truncated || marked("input_truncated") || marked("truncated"))return {...item,status:"truncated"};
    if(r.tools.length||r.toolConflict||r.finish==="tool_calls")return {...item,status:"tool"};
    if(r.finish!=="stop")return {...item,status:"incomplete"};
    if(r.empty)return {...item,status:"empty"};
    if(r.strict!=="pass")return {...item,status:"format"};
    const output=content!.value;
    if(output.length>2048)throw new StockLimit();
    return {...item,status:"complete",output};
  }
  async function run(slot:number|null,signal:AbortSignal){
    observation=undefined;
    const row=await generate(slot,signal);
    // Include the last generation in the drift check too. A changed catalog
    // invalidates the request before its answer can enter a comparison.
    phase="after-response";
    const after=performance.now();
    if(records)await inspect(signal);
    finishObservation(after);
    return row;
  }
  function finishObservation(start:number){
    if(observation)observation.afterMs=Math.round(performance.now()-start);
  }
  function check(signal:AbortSignal){
    phase="catalog";delivery="not-sent";
    return inspect(signal);
  }
  return {check,ask:(slot:number,signal:AbortSignal)=>run(slot,signal),warmup:(signal:AbortSignal)=>run(null,signal),
    observation:()=>observation,phase:()=>phase,delivery:()=>delivery,instance:environment?.instance,
    snapshot:records?(count:number)=>({...records.snapshot(count),...environment?.snapshot(count)}):undefined};
}
