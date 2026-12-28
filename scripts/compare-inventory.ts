// Synthetic paired run. No saved credentials, user task input or fallback endpoint.
import {randomBytes} from "node:crypto";
import {inventorySchema,parseStock,stockTasks,type StockReport,type StockSide} from "../features/benchmark/inventory";
import {parseRetry,retrySchema,type StockRetry} from "../features/benchmark/inventory-retry";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {inventoryArgs,inventoryClient,StockLimit,StockProtocol} from "./inventory-protocol";
import {reserveOutputs} from "./probe-output";

async function main(){
  const usage="node --import tsx scripts/compare-inventory.ts SERVICE_A MODEL_A SERVICE_B MODEL_B "+
    "[--port-a N] [--port-b N] [--order AB|BA] [--mode prompt|schema] [--timeout-ms N] [--budget-ms N] "+
    "[--retry 1,3,6 --source ORIGINAL_SHA256] [--run --out inventory-NAME.json] [--load-timing]";
  if(process.argv[2]==="--help"){console.log(usage);return;}
  let options:ReturnType<typeof inventoryArgs>;
  try {options=inventoryArgs(process.argv.slice(2));}
  catch {console.error(usage);process.exitCode=2;return;}
  const {A,B,mode,order,out,retry,loadTiming}=options;
  const slots=retry?.slots??stockTasks.map((_,i)=>i+1);
  const {budgetMs,timeoutMs}=A.plan;
  const queue:StockSide[]=order==="AB"?["A","B"]:["B","A"];
  if(!out){
    console.log(JSON.stringify({preview:true,A:A.service,B:B.service,mode,order,budgetMs,timeoutMs,
      requests:2*slots.length,peak:1,includesVisibleJson:true,
      ...(loadTiming?{loadTiming:true}:{}),
      ...(retry?{schema:retrySchema,slots,sequence:queue.flatMap(side=>slots.map(slot=>({side,slot})))}:{})}));
    return;
  }
  const report:StockReport|StockRetry={
    ...(retry?{schema:retrySchema,...retry}:{schema:inventorySchema}),mode,order,budgetMs,timeoutMs,
    A:{service:A.service,rows:[]},B:{service:B.service,rows:[]},stop:null};
  let file:ReturnType<typeof reserveOutputs>[number];
  try {file=reserveOutputs(out)[0];}
  catch {console.error("Choose a new report name. No requests sent.");process.exitCode=2;return;}
  const started=performance.now();
  const cancel=new AbortController(),stop=()=>cancel.abort(),budget=AbortSignal.timeout(budgetMs);
  const overBudget=()=>budget.aborted || performance.now()-started>budgetMs;
  const clients={A:inventoryClient(A,mode,loadTiming),B:inventoryClient(B,mode,loadTiming)};
  let request:AbortSignal|undefined;
  const next=()=>{
    if(overBudget())throw Error("Budget elapsed");
    request=AbortSignal.timeout(timeoutMs);
    const signal=AbortSignal.any([cancel.signal,budget,request]);
    signal.throwIfAborted();
    return signal;
  };
  // A cold start can outlast the rest of the run. Keep the saved report
  // independent of this clock and never guess when the model will be ready.
  async function timed<T>(side:StockSide,slot:number|null,send:(signal:AbortSignal)=>Promise<T>) {
    const signal=next(),since=performance.now();
    if(slot!==null)console.error(JSON.stringify({side,slot,stage:"request"}));
    const timer=setInterval(()=>{
      if(signal.aborted)return;
      const now=performance.now(),waitedMs=Math.floor(now-since);
      const budgetLeftMs=Math.max(0,budgetMs-Math.floor(now-started));
      console.error(JSON.stringify({side,slot,stage:"waiting",phase:slot===null?"catalog":"request",
        completed:report.A.rows.length+report.B.rows.length,planned:slots.length*2,
        waitedMs,budgetLeftMs,requestLeftMs:Math.min(budgetLeftMs,Math.max(0,timeoutMs-waitedMs))}));
    },5000);
    timer.unref();
    try {
      const value=await send(signal);
      signal.throwIfAborted();
      if(performance.now()-since>timeoutMs)throw new DOMException("Request timed out","TimeoutError");
      return value;
    } finally {clearInterval(timer);}
  }
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  try {
    try {
      // No generation until both selected models are present.
      for(const side of queue)await timed(side,null,clients[side].check);
      run:for(const side of queue){
        for(const slot of slots){
          const row=await timed(side,slot,signal=>clients[side].ask(slot,signal));
          // A synchronous decode can delay both abort timers past the deadline.
          if(overBudget()){report.stop="budget";break run;}
          if(row.ms>timeoutMs){report.stop="timeout";break run;}
          report[side].rows.push(row);
          console.error(JSON.stringify({side,slot,stage:row.status,ms:row.ms}));
        }
      }
    }catch(error){
      report.stop=error instanceof EndpointRefreshConflict?"identity":
        cancel.signal.aborted?"cancelled":overBudget()?"budget":
        request?.aborted || (error instanceof DOMException && error.name==="TimeoutError")?"timeout":
        error instanceof StockLimit?"limit":
        error instanceof StockProtocol?"protocol":"service";
    }
    const text=JSON.stringify(report);
    if(retry)parseRetry(text);else parseStock(text);
    try {file.write(text);}
    catch {
      const rescue="inventory-recovered-"+randomBytes(12).toString("hex")+".json";
      reserveOutputs(rescue)[0].write(text);
      console.error("Destination changed. Recovered as "+rescue);
      process.exitCode=1;
      return;
    }
    console.error(JSON.stringify({stage:report.stop??"saved",A:report.A.rows.length,B:report.B.rows.length}));
    if(report.stop)process.exitCode=1;
  }finally{
    process.off("SIGINT",stop);process.off("SIGTERM",stop);
    file.cancel();
  }
}

void main().catch(()=>{console.error("Could not verify or save the report. Check local permissions and space.");process.exitCode=1;});
