// Synthetic paired run. No saved credentials, user task input or fallback endpoint.
import {randomBytes} from "node:crypto";
import {inventorySchema,parseStock,stockTasks,type StockReport,type StockSide} from "../features/benchmark/inventory";
import {parseRetry,retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {diagnosticSchema,parseStockDiagnostic,type StockDiagnostic} from "../features/benchmark/stock-diagnostic";
import {parseStockIdentity} from "../features/benchmark/stock-identity";
import {failureSchema,parseStockFailure} from "../features/benchmark/stock-failure";
import {contextGap,explainedSchema,observationsSchema,parseStockObservations} from "../features/benchmark/stock-observations";
import {inventoryRequests} from "../features/benchmark/inventory-requests";
import {runInventory} from "./inventory-run";
import {fingerprint,identityPreview as legacyIdentity,identityPreviewV2} from "./inventory-identity";
import {listStudioInstances} from "./inventory-studio";
import {inventoryArgs} from "./inventory-protocol";
import {reserveOutputs} from "./probe-output";

async function main(){
  const usage="node --import tsx scripts/compare-inventory.ts SERVICE_A MODEL_A SERVICE_B MODEL_B "+
    "[--port-a N] [--port-b N] [--order AB|BA] [--mode prompt|schema] [--timeout-ms N] [--budget-ms N] "+
    "[--retry 1,3,6 --source ORIGINAL_SHA256] [--run --out inventory-NAME.json] [--load-timing] [--identity | --identity-v2]\n"+
    "With --identity-v2: [--instance-a LM_ID] [--instance-b LM_ID] [--alias-a VLLM_REPLY_ID] [--alias-b VLLM_REPLY_ID] "+
    "[--template standard|compact] [--temperature 0..2] [--top-p >0..1] [--max-tokens 1..1024] [--stop line|paragraph]\n"+
    "With --identity-v2 an interrupted run saves *-failure.json. --warmup-only instead sends one synthetic request per side, without files or scores.\n"+
    "With --identity-v2: --observe [--expect-context-a N] [--expect-context-b N] [--after-warmup] saves *-observations.json.\n"+
    "Add --explain to --observe to save v2 body, finish and JSON categories without invalid answer text.\n"+
    "Use --diagnose N --identity-v2 --observe --explain for one unscored pair. Omit --run and --out to preview offline. Do not add --retry or --source.\n"+
    "Use --check-context with --identity-v2 --observe for read-only local checks instead of --run. Expectations never change model settings.\n"+
    "Use --list-instances with only service/model pairs and optional ports to list local LM Studio IDs without generating answers.";
  if(process.argv[2]==="--help"){console.log(usage);return;}
  let options:ReturnType<typeof inventoryArgs>;
  try {options=inventoryArgs(process.argv.slice(2));}
  catch {console.error(usage);process.exitCode=2;return;}
  const {A,B,mode,order,out,retry,diagnose,loadTiming,identity,extended,listInstances}=options;
  const identityPreview=extended?identityPreviewV2:legacyIdentity;
  if(listInstances){
    try {
      const results:Partial<Record<StockSide,Awaited<ReturnType<typeof listStudioInstances>>>>={};
      for(const side of ["A","B"] as const)if(options[side].service==="lm-studio")
        results[side]=await listStudioInstances(options[side],AbortSignal.timeout(12000));
      console.log(JSON.stringify({localOnly:true,requests:0,...results}));
    }catch{
      console.error("Cannot resolve the local LM Studio catalog. Check the service, model key and port.");
      process.exitCode=1;
    }
    return;
  }
  const slots=diagnose!==undefined?[diagnose]:retry?.slots??stockTasks.map((_,i)=>i+1);
  const {budgetMs,timeoutMs}=A.plan;
  const queue:StockSide[]=order==="AB"?["A","B"]:["B","A"];
  if(!out&&!options.warmupOnly&&!options.checkContext){
    console.log(JSON.stringify({preview:true,A:A.service,B:B.service,mode,order,budgetMs,timeoutMs,
      requests:2*slots.length,peak:1,includesVisibleJson:true,
      ...(identity?{identity:identityPreview}:{}),
      ...(extended?{requestPlan:inventoryRequests({A:A.service,B:B.service},slots.length,true,true),
        ...(diagnose===undefined?{warmupPlan:inventoryRequests({A:A.service,B:B.service},1,true,true)}:{}),
        failureSuffix:"-failure.json",selection:{A:!!A.instance,B:!!B.instance},aliases:{A:!!A.alias,B:!!B.alias},
        sampling:A.settings?.sampling,template:A.settings?.preset}:{}),
      ...(options.explain?{observationSchema:explainedSchema}:{}),
      ...(options.observe?{observationsSuffix:"-observations.json",expectedContext:options.expectations,afterWarmup:options.afterWarmup}:{}),
      ...(loadTiming?{loadTiming:true}:{}),
      ...(diagnose!==undefined?{schema:diagnosticSchema,scored:0}:retry?{schema:retrySchema}:{}),
      ...(diagnose!==undefined||retry?{slots,sequence:queue.flatMap(side=>slots.map(slot=>({side,slot})))}:{})}));
    return;
  }
  const report:StockReport|StockRetry|StockDiagnostic={
    ...(diagnose!==undefined?{schema:diagnosticSchema,slots:[diagnose] as [number]}:
      retry?{schema:retrySchema,...retry}:{schema:inventorySchema}),mode,order,budgetMs,timeoutMs,
    A:{service:A.service,rows:[]},B:{service:B.service,rows:[]},stop:null};
  if(options.checkContext){
    const {observed}=await runInventory(options,report,queue,slots);
    if(!observed){process.exitCode=1;return;}
    function describe({expectedContext,maxContext,loadedContext}:NonNullable<typeof observed>["A"]){
      const context={expectedContext,maxContext,loadedContext};
      return {...context,...contextGap(context)};
    }
    console.log(JSON.stringify({localOnly:true,generations:0,A:describe(observed.A),B:describe(observed.B)}));
    return;
  }
  if(options.warmupOnly){
    const {warm,failure}=await runInventory(options,report,queue,slots);
    console.log(JSON.stringify({warmupOnly:true,scored:0,stop:report.stop,...warm}));
    if(failure)process.exitCode=1;
    return;
  }
  if(!out)throw Error("Missing destination");
  function reserve(name:string) {
    const prefix=name.slice(0,-5);
    return reserveOutputs(name,identity?prefix+identityPreview.suffix:undefined,
      extended?prefix+"-failure.json":undefined,options.observe?prefix+"-observations.json":undefined);
  }
  let files:ReturnType<typeof reserveOutputs>;
  try {files=reserve(out);}
  catch {console.error("Choose a new report name. No requests sent.");process.exitCode=2;return;}
  try {
    const {clients,failure,observed}=await runInventory(options,report,queue,slots);
    const text=JSON.stringify(report);
    if(diagnose!==undefined)parseStockDiagnostic(text);
    else if(retry)parseRetry(text);else parseStock(text);
    try {files[0].write(text);}
    catch {
      // Keep a recovered prefix, diagnostic and settings under the same new
      // basename. Leave any file that replaced a reservation untouched.
      for(const reserved of files)reserved.cancel();
      const rescue="inventory-recovered-"+randomBytes(12).toString("hex")+".json";
      files=reserve(rescue);
      files[0].write(text);
      console.error("Destination changed. Recovered as "+rescue);
      process.exitCode=1;
    }
    const [,attachment,diagnostic,telemetry]=files;
    const source=fingerprint(text+"\n");
    let diagnosticSaved=false;
    if(diagnostic&&failure){
      try {
        const data=JSON.stringify({schema:failureSchema,source,...failure});
        parseStockFailure(data,report,source);
        diagnostic.write(data);
        diagnosticSaved=true;
      }catch{
        console.error("Report saved. Could not save its interruption record. Use the firstFailure event.");
      }
    }
    if(attachment&&report.stop!=="identity"){
      try {
        // reserveOutputs writes one LF after the JSON, including on Windows.
        const data=JSON.stringify({schema:identityPreview.schema,tasks:identityPreview.tasks,
          source,A:clients.A.snapshot?.(report.A.rows.length),
          B:clients.B.snapshot?.(report.B.rows.length)});
        parseStockIdentity(data);
        attachment.write(data);
      }catch{
        console.error("Report saved. Could not save its identity file.");
        process.exitCode=1;
        return;
      }
    }
    let observationsSaved=false;
    if(telemetry&&observed){
      try {
        const data=JSON.stringify({schema:options.explain?explainedSchema:observationsSchema,source,
          condition:options.afterWarmup?"after-warmup":"unspecified",...observed});
        parseStockObservations(data,report,source);
        telemetry.write(data);
        observationsSaved=true;
      }catch{
        console.error("Report saved. Could not save its observations.");
        process.exitCode=1;
      }
    }
    console.error(JSON.stringify({...(diagnose!==undefined?{schema:diagnosticSchema,scored:0}:{}),
      ...(telemetry?{observationsSaved}:{}),stage:report.stop??"saved",A:report.A.rows.length,B:report.B.rows.length,
      ...(diagnostic&&failure?{diagnosticSaved}:{}),...(attachment?{identitySaved:report.stop!=="identity"}:{})}));
    if(report.stop)process.exitCode=1;
  }finally{
    for(const reserved of files)reserved.cancel();
  }
}

void main().catch(()=>{console.error("Could not verify or save the report. Check local permissions and space.");process.exitCode=1;});
