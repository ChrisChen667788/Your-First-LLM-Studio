// Synthetic paired run. No saved credentials, user task input or fallback endpoint.
import {randomBytes} from "node:crypto";
import {inventorySchema,parseStock,stockTasks,type StockReport,type StockSide} from "../features/benchmark/inventory";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {inventoryArgs,inventoryClient,StockLimit,StockProtocol} from "./inventory-protocol";
import {reserveOutputs} from "./probe-output";

async function main(){
  const usage="node --import tsx scripts/compare-inventory.ts SERVICE_A MODEL_A SERVICE_B MODEL_B "+
    "[--port-a N] [--port-b N] [--order AB|BA] [--mode prompt|schema] [--timeout-ms N] [--budget-ms N] "+
    "[--run --out inventory-NAME.json]";
  if(process.argv[2]==="--help"){console.log(usage);return;}
  let options:ReturnType<typeof inventoryArgs>;
  try {options=inventoryArgs(process.argv.slice(2));}
  catch {console.error(usage);process.exitCode=2;return;}
  const {A,B,mode,order,out}=options;
  const {budgetMs,timeoutMs}=A.plan;
  const report:StockReport={schema:inventorySchema,mode,order,budgetMs,timeoutMs,
    A:{service:A.service,rows:[]},B:{service:B.service,rows:[]},stop:null};
  if(!out){
    console.log(JSON.stringify({preview:true,A:A.service,B:B.service,mode,order,budgetMs,timeoutMs,
      requests:2*stockTasks.length,peak:1,includesVisibleJson:true}));
    return;
  }
  let file:ReturnType<typeof reserveOutputs>[number];
  try {file=reserveOutputs(out)[0];}
  catch {console.error("Choose a new report name. No requests sent.");process.exitCode=2;return;}
  const started=performance.now();
  const cancel=new AbortController(),stop=()=>cancel.abort(),budget=AbortSignal.timeout(budgetMs);
  const overBudget=()=>budget.aborted || performance.now()-started>budgetMs;
  const clients={A:inventoryClient(A,mode),B:inventoryClient(B,mode)};
  const queue:StockSide[]=order==="AB"?["A","B"]:["B","A"];
  let request:AbortSignal|undefined;
  const next=()=>{
    if(overBudget())throw Error("Budget elapsed");
    request=AbortSignal.timeout(timeoutMs);
    const signal=AbortSignal.any([cancel.signal,budget,request]);
    signal.throwIfAborted();
    return signal;
  };
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  try {
    try {
      // No generation until both selected models are present.
      for(const side of queue)await clients[side].check(next());
      run:for(const side of queue){
        for(let i=0;i<stockTasks.length;i++){
          const signal=next();
          console.error(JSON.stringify({side,slot:i+1,stage:"request"}));
          const row=await clients[side].ask(i+1,signal);
          signal.throwIfAborted();
          // A synchronous decode can delay both abort timers past the deadline.
          if(overBudget()){report.stop="budget";break run;}
          if(row.ms>timeoutMs){report.stop="timeout";break run;}
          report[side].rows.push(row);
          console.error(JSON.stringify({side,slot:i+1,stage:row.status,ms:row.ms}));
        }
      }
    }catch(error){
      report.stop=error instanceof EndpointRefreshConflict?"identity":
        cancel.signal.aborted?"cancelled":overBudget()?"budget":request?.aborted?"timeout":
        error instanceof StockLimit?"limit":
        error instanceof StockProtocol?"protocol":"service";
    }
    const text=JSON.stringify(report);
    parseStock(text);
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
