import { randomUUID } from "node:crypto";
import { loadLoopback } from "@/features/runtime/private-loopback";
import { reportsRemote } from "@/features/runtime/remote-flags";
import { readServiceCatalog, type CatalogObservation } from "@/features/runtime/user-managed-catalog";
import { InventoryConflict } from "@/scripts/inventory-conflict";
import { inventoryArgs } from "@/scripts/inventory-protocol";
import { runInventory } from "@/scripts/inventory-run";
import { studioInstances } from "@/scripts/inventory-studio";
import type { readPressure } from "@/scripts/local-device-check.mjs";
import { services, type LoadService } from "./local-load";
import { diagnosticSchema, diagnosticSummary, readDiagnosticResult, type StockDiagnostic } from "./stock-diagnostic";
import { stockCounts } from "./stock-handoff";
import { choiceLifetime, isTrialID, validTrialName } from "./trial-profile";

type Target = { service: LoadService; model: string; instance?: string; pin: string };
type Selection = { A: Map<string, Target>; B: Map<string, Target>; expires: number };
type Completed = Awaited<ReturnType<typeof runInventory>>;
type Launch = (...args: Parameters<typeof runInventory>) =>
  Promise<Pick<Completed,"observed"> & Partial<Pick<Completed,"failure">>>;
export type DiagnosticDependencies = { read?: typeof readServiceCatalog; run?: Launch };
type Row = Record<string, unknown>;
const row = (v:unknown):Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const valid = (name:unknown):name is string => typeof name==="string" && name.length<=180 &&
  /^[a-z0-9_][a-z0-9_.:@-]*(?:\/[a-z0-9_][a-z0-9_.:@-]*){0,2}$/i.test(name) &&
  !/(?:^|[.:/_-])cloud(?:$|[.:/_-])|\.\./i.test(name);
const ports = { ollama:11434, "lm-studio":1234, vllm:8000 };

// Only expose chat-capable IDs in the intersection of native and compatible
// catalogs. Retain pins server-side, including the selected LM Studio instance.
function candidates(service:LoadService,catalog:CatalogObservation){
  const available=new Set(catalog.available);
  const targets=new Map<string,Target>();
  if(catalog.compatible.length>512 || catalog.native.length>512)throw new InventoryConflict("catalog-invalid");
  const counts=new Map<string,number>();
  for(const item of catalog.compatible){
    const id=row(item).id;
    if(valid(id))counts.set(id.toLowerCase(),(counts.get(id.toLowerCase())??0)+1);
  }
  function add(name:string,target:Target){
    if(valid(name)&&available.has(name)&&counts.get(name.toLowerCase())===1)targets.set(name,target);
  }
  for(const item of service==="vllm"?catalog.compatible:catalog.native){
    const value=row(item);
    if(reportsRemote(value)||reportsRemote(value.details))continue;
    if(service==="ollama"){
      const model=value.model??value.name,details=row(value.details);
      if(!validTrialName(model)||(value.name!=null&&value.name!==model)||details.format!=="gguf"||
        typeof value.digest!=="string"||!/^(sha256:)?[a-f0-9]{64}$/i.test(value.digest))continue;
      add(model,{service,model,pin:value.digest.toLowerCase().replace(/^sha256:/,"")});
    } else if(service==="lm-studio"){
      const model=value.key;
      if(value.type!=="llm" || !valid(model) || !Array.isArray(value.loaded_instances) || !value.loaded_instances.length)continue;
      try{
        for(const choice of studioInstances(catalog,model).choices){
          if(!choice.selectable)continue;
          const pin=JSON.stringify([model,value.selected_variant,row(value.quantization).name,value.size_bytes,value.max_context_length,choice.loadedContext]);
          add(choice.id,{service,model,instance:choice.id,pin});
        }
      }catch(error){
        if(!(error instanceof InventoryConflict))throw error;
        // No trusted native selection for this family.
      }
    } else if(valid(value.id)&&value.owned_by==="vllm"){
      const model=value.id,pin=JSON.stringify([value.root,value.artifact_revision,value.quantization,value.max_model_len]);
      add(model,{service,model,pin});
    }
  }
  return targets;
}

function build(a:Target,b:Target,headers:Headers){
  const field=(v:string)=>headers.get("x-diagnose-"+v)??"";
  return inventoryArgs([a.service,a.model,b.service,b.model,
    "--identity-v2","--observe","--explain","--diagnose",field("slot"),
    "--mode",field("mode"),"--order",field("order"),"--template",field("template"),
    "--timeout-ms",field("timeout"),"--budget-ms",field("budget"),
    ...(a.instance?["--instance-a",a.instance]:[]),...(b.instance?["--instance-b",b.instance]:[])]);
}

// The caller owns the common device-check guard and the exclusive active run.
export function diagnosticLauncher(reply:(body:unknown,status?:number)=>Response, pressure:typeof readPressure, clock:()=>number,
  {read=readServiceCatalog, run=runInventory}:DiagnosticDependencies={}){
  const issued=new Set<Selection>();
  const used=new Map<string,number>();
  const expire=()=>{
    for(const entry of issued)if(entry.expires<=clock())issued.delete(entry);
    for(const [id,until] of used)if(until<=clock())used.delete(id);
  };
  const invalid=()=>reply({reason:"invalid"},400);
  const expired=()=>reply({reason:"expired"},409);
  const cancelled=()=>reply({reason:"cancelled"},409);
  async function list(service:LoadService,signal:AbortSignal){
    const port=ports[service];
    let result:Map<string,Target>|undefined;
    await read("http://127.0.0.1:"+port+"/v1",service==="vllm"?"compatible":service,signal,
      loadLoopback(port),catalog=>{result=candidates(service,catalog);});
    if(!result)throw Error("Catalog not observed");
    return result;
  }
  async function handle(action:"diagnose-catalog"|"diagnose-start",headers:Headers,signal:AbortSignal){
    expire();
    const id=headers.get("x-device-ticket"),a=headers.get("x-diagnose-a"),b=headers.get("x-diagnose-b");
    const keys=["a","b"];
    if(action==="diagnose-start")keys.push("slot","order","mode","template","timeout","budget");
    for(const key of headers.keys())if(key.startsWith("x-diagnose-")&&!keys.includes(key.slice(11)))return invalid();
    if(action==="diagnose-catalog"){
      const left=services.find(s=>s===a),right=services.find(s=>s===b);
      if(!left||!right||id)return invalid();
      if(issued.size>=32)return reply({reason:"busy"},429);
      const scope=AbortSignal.any([signal,AbortSignal.timeout(16000)]);
      const A=await list(left,scope),B=right===left?A:await list(right,scope);
      if(scope.aborted)return cancelled();
      const group:Selection={A:new Map(),B:new Map(),expires:clock()+choiceLifetime};
      function choices(models:Map<string,Target>,entries:Map<string,Target>){
        return Array.from(models,([label,target])=>{
          const id=randomUUID();
          entries.set(id,target);
          return {id,label};
        });
      }
      const result={A:choices(A,group.A),B:choices(B,group.B),ttlMs:choiceLifetime};
      if(result.A.length&&result.B.length)issued.add(group);
      return reply(result);
    }
    if(headers.get("x-device-confirm")!=="local-diagnostic"||!isTrialID(id)||!isTrialID(a)||!isTrialID(b))return invalid();
    const selection=[...issued].find(s=>s.A.has(a)&&s.B.has(b));
    if(!selection||used.has(id))return expired();
    const A=selection.A.get(a)!,B=selection.B.get(b)!;
    let options:ReturnType<typeof inventoryArgs>;
    try{options=build(A,B,headers);}catch{return invalid();}
    const {diagnose,mode,order}=options;
    if(!diagnose)return invalid();
    if(used.size>=4096)return reply({reason:"busy"},429);
    // Consume the whole comparison, including unused alternatives, before any I/O.
    issued.delete(selection);
    used.set(id,clock()+choiceLifetime);
    if(signal.aborted)return cancelled();
    if(pressure()?.level!=="normal")return reply({reason:"pressure"},412);
    const {budgetMs,timeoutMs}=options.A.plan;
    const report:StockDiagnostic={schema:diagnosticSchema,slots:[diagnose],order,mode,budgetMs,timeoutMs,
      A:{service:A.service,rows:[]},B:{service:B.service,rows:[]},stop:null};
    const {observed,failure}=await run(options,report,order==="AB"?["A","B"]:["B","A"],[diagnose],signal,(side,catalog)=>{
      // Reuse the runner's preflight and request checks. No extra catalog calls.
      const previous=side==="A"?A:B;
      const selected=candidates(previous.service,catalog).get(previous.instance??previous.model);
      if(!selected||previous.model!==selected.model||previous.pin!==selected.pin)throw new InventoryConflict("catalog-changed");
    });
    if(signal.aborted)return cancelled();
    const result=readDiagnosticResult(diagnosticSummary(report,observed),{slot:diagnose,order,mode});
    return reply(report.stop?{result,counts:stockCounts(report,failure?.phase)}:{result});
  }
  // A stop may arrive before its matching start. Reject the late start too.
  handle.cancel=(id:string)=>{
    expire();
    if(used.size<4096)used.set(id,clock()+choiceLifetime);
  };
  return handle;
}
