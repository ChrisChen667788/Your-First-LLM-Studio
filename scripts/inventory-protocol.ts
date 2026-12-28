import {loadLoopback} from "../features/runtime/private-loopback";
import {readServiceCatalog,type CatalogArtifact} from "../features/runtime/user-managed-catalog";
import {reportsRemote} from "../features/runtime/remote-flags";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {ProviderResponseError} from "../lib/agent/provider-response";
import {stockTasks, type StockReport, type StockRow} from "../features/benchmark/inventory";
import {retrySelection} from "../features/benchmark/inventory-retry";
import {inspectReply,replyBytes} from "../features/benchmark/reply-inspector";
import {readLocalDocument} from "../features/benchmark/personal-json-document";
import {stableGeneration} from "./load-observations";
import {planLoad} from "./local-load-plan";

export class StockLimit extends Error {}
export class StockProtocol extends Error {}
export function inventoryArgs(args:string[]) {
  const [serviceA,modelA,serviceB,modelB,...flags]=args;
  const opts=new Map<string,string>();
  while(flags.length){
    const key=flags.shift()!;
    if(opts.has(key)||!["--out","--run","--port-a","--port-b","--mode","--order","--budget-ms","--timeout-ms",
      "--retry","--source","--load-timing"].includes(key))
      throw Error();
    const value=key==="--run"||key==="--load-timing"?"true":flags.shift();
    if(!value||value.startsWith("--"))throw Error();
    opts.set(key,value);
  }
  const out=opts.get("--out"), order=opts.get("--order")??"AB",mode=opts.get("--mode")??"prompt";
  if((order!=="AB" && order!=="BA") || (mode!=="prompt" && mode!=="schema") ||
    (!!out!==opts.has("--run")) || (out&&!/^inventory-[a-z0-9-]{1,60}\.json$/.test(out)))throw Error();
  function target(service:string,model:string,key:string){
    const port=opts.get(key);
    if(!model || /^MODEL_[AB]$/.test(model) || (port && !/^\d+$/.test(port)))throw Error();
    return planLoad([service,model,...(port?[port]:[]),"--deadline-ms","1",
      "--budget-ms",opts.get("--budget-ms")??"360000","--timeout-ms",opts.get("--timeout-ms")??"60000"]);
  }
  const A=target(serviceA,modelA,"--port-a"),B=target(serviceB,modelB,"--port-b");
  if(A.port===B.port && (A.service!==B.service || A.model===B.model))throw Error();
  const retry=opts.has("--retry")||opts.has("--source")
    ?retrySelection(opts.get("--retry")??"",opts.get("--source")??""):undefined;
  // Older readers strictly reject unrecognized row fields in stock-pair.v1.
  const loadTiming=!!retry || opts.has("--load-timing");
  return {A,B,order,mode,out,retry,loadTiming} as const;
}

const stockFormat={type:"json_schema",json_schema:{name:"inventory",strict:true,schema:{
  type:"object",properties:{sku:{type:"string"},units:{type:"integer"}},required:["sku","units"],additionalProperties:false,
}}};
async function body(response:Response) {
  if(!response.ok||!response.body){await response.body?.cancel();throw Error();}
  const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let total=0,raw="";
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)return raw+decoder.decode();
      total+=value.byteLength;
      if(total>replyBytes)throw new StockLimit();
      raw+=decoder.decode(value,{stream:true});
    }
  } finally {await reader.cancel().catch(()=>{});}
}

// Neither prompts nor output schemas can come from a report or a user file.
export function inventoryClient({service,model,port}:ReturnType<typeof planLoad>,mode:StockReport["mode"],loadTiming=false){
  const protocol=service==="vllm"?"compatible":service;
  const base="http://127.0.0.1:"+port+"/v1";
  const transport=loadLoopback(port),stable=stableGeneration(model);
  const conflict=()=>new EndpointRefreshConflict("Unconfirmed inventory model");
  // A cold service may initially advertise only an alias. Once a field appears
  // it must remain present on that channel. Compare shared pins across channels.
  let previous:CatalogArtifact={model};
  let replyRevision=false,replyQuantization=false;
  async function check(signal:AbortSignal){
    let catalogReceived=false;
    const {models,artifacts}=await readServiceCatalog(base,protocol,signal,async(url,init)=>{
      catalogReceived=false;
      const response=await transport(url,init);
      catalogReceived=response.ok;
      return response;
    }).catch(error=>{
      // A transport/HTTP failure interrupts a run. A successful catalog that
      // fails identity validation (including ambiguous IDs) invalidates it.
      if(catalogReceived && !(error instanceof ProviderResponseError))throw conflict();
      throw error;
    });
    if(!models.includes(model))throw conflict();
    const current:CatalogArtifact=artifacts?.find(a=>a.model===model)??{model};
    for(const key of ["selectedVariant","bytes","sourceRepoId","maxContext","parameters","loadedContext"] as const){
      if(previous[key]!==undefined && previous[key]!==current[key])throw conflict();
    }
    if((previous.artifactRevision && !current.artifactRevision) ||
       (previous.quantizationLabel && !current.quantizationLabel) ||
       !stable({actualModel:model,runtimeEvidence:{
         actualArtifactRevision:current.artifactRevision,actualQuantization:current.quantizationLabel,
       }}))throw conflict();
    previous=current;
  }
  async function ask(slot:number,signal:AbortSignal):Promise<StockRow>{
    const started=performance.now(),time=()=>Math.round(performance.now()-started);
    await check(signal);
    signal.throwIfAborted();
    const response=await transport(base+"/chat/completions",{
      method:"POST",signal,body:JSON.stringify({model,stream:false,temperature:0,max_tokens:224,
        ...(service==="ollama"?{reasoning_effort:"none"}:{}),
        ...(mode==="schema"?{response_format:stockFormat}:{}),
        messages:[{role:"system",content:"Only return a JSON object. No explanation or markdown."},
          {role:"user",content:stockTasks[slot-1].question+" 计算现在剩余的单件数量。返回 JSON，sku 是保留前导零的编号字符串，units 是整数件数。/no_think"}]})});
    const text=await body(response);
    signal.throwIfAborted();
    const doc=readLocalDocument(text);
    if(!doc.root)throw doc.issue==="limit"||doc.issue==="oversize"?new StockLimit():new StockProtocol();
    const top=doc.root.children;
    const envelope=JSON.parse(text);
    const choice=envelope.choices?.[0];
    // Never inspect JSON inside the answer as if it were transport metadata.
    const metadata=[envelope,envelope.details,envelope.measurement,choice,choice?.message];
    if(metadata.some(reportsRemote))throw conflict();
    const identity=top.get("model");
    if(identity?.kind!=="string"||identity.value!==model)throw conflict();
    const evidence=(key:string)=>{
      const item=top.get(key);
      if(!item||item.kind==="null")return;
      if(item.kind!=="string"||!item.value.trim())throw conflict();
      return item.value;
    };
    const actualArtifactRevision=evidence("artifact_revision"),actualQuantization=evidence("quantization");
    if((replyRevision && !actualArtifactRevision) || (replyQuantization && !actualQuantization) ||
       !stable({actualModel:identity.value,runtimeEvidence:{actualArtifactRevision,actualQuantization}}))throw conflict();
    replyRevision=!!actualArtifactRevision;
    replyQuantization=!!actualQuantization;
    const {selected:r}=inspectReply(text);
    if(!r||r.index!==0)throw new StockProtocol();
    // Only trust an explicit top-level Ollama duration, in nanoseconds. Some
    // compatible endpoints omit it. Never use generated text or infer a load.
    const load=loadTiming && service==="ollama"?top.get("load_duration"):undefined;
    const ns=load?.kind==="number" && /^\d+$/.test(load.token)?Number(load.token):NaN;
    const item={slot,ms:time(),...(Number.isSafeInteger(ns)?{loadNs:ns}:{})};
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
    const output=top.get("choices")!.children.get("0")!.children.get("message")!.children.get("content")!.value;
    if(output.length>2048)throw new StockLimit();
    return {...item,status:"complete",output};
  }
  return {check,ask};
}
