import {contextGap,type ObservationRow} from "../features/benchmark/stock-observations";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {stockTasks,type StockReport,type StockSide,type StockStop} from "../features/benchmark/inventory";
import type {StockRetry} from "../features/benchmark/inventory-retry";
import {diagnosticSchema,type StockDiagnostic} from "../features/benchmark/stock-diagnostic";
import type {CatalogObservation} from "../features/runtime/user-managed-catalog";
import type {FailurePoint} from "../features/benchmark/stock-failure";
import {inventoryConflictReason} from "./inventory-conflict";
import {inventoryClient,StockLimit,StockProtocol,type inventoryArgs} from "./inventory-protocol";
import {StudioSelectionConflict} from "./inventory-studio";

// Abort timers may fire late, or more than one may have fired by the time a
// rejected promise reaches us. Use the earliest deadline/cancellation observed.
// At exactly equal times the global cap wins, then the per-request cap.
export function firstInterruption(now:number,expires:number,deadline:number,cancelledAt:number) {
  if(now<Math.min(expires,deadline,cancelledAt))return null;
  if(expires<=deadline&&expires<=cancelledAt)return "budget";
  return deadline<=cancelledAt?"timeout":"cancelled";
}

type Options=ReturnType<typeof inventoryArgs>;
type Client=ReturnType<typeof inventoryClient>;

export async function runInventory(options:Options,report:StockReport|StockRetry|StockDiagnostic,
  queue:StockSide[],slots:number[],external?:AbortSignal,checkCatalog?:(side:StockSide,catalog:CatalogObservation)=>void){
  const {A,B,mode,identity,extended,loadTiming,warmupOnly,observe,checkContext}=options;
  // A browser caller and the CLI both provide an execution plan. Fail closed
  // before either preflight if a diagnostic would turn into a scored or wider run.
  if(options.diagnose!==undefined||report.schema===diagnosticSchema){
    const slot=options.diagnose;
    if(slot===undefined||!Number.isInteger(slot)||slot<1||slot>stockTasks.length||
      !identity||!extended||!observe||!options.explain||warmupOnly||checkContext||options.listInstances||options.retry||
      report.schema!==diagnosticSchema||report.slots.length!==1||report.slots[0]!==slot||
      report.A.service!==A.service||report.B.service!==B.service||report.mode!==mode||report.stop||
      report.A.rows.length||report.B.rows.length||report.order!==options.order||
      queue.length!==2||queue.join("")!==report.order||slots.length!==1||slots[0]!==slot)
      throw Error("Invalid diagnostic plan");
    queue=report.order==="AB"?["A","B"]:["B","A"];
    slots=[slot];
  }
  const {budgetMs,timeoutMs}=report;
  const clients={A:inventoryClient(A,mode,loadTiming,identity,observe,options.explain,c=>checkCatalog?.("A",c)),
    B:inventoryClient(B,mode,loadTiming,identity,observe,options.explain,c=>checkCatalog?.("B",c))};
  const rows:Record<StockSide,ObservationRow[]>={A:[],B:[]};
  const preflight:Partial<Record<StockSide,number>>={};
  function windowFor(side:StockSide){
    const state=clients[side].snapshot?.(report[side].rows.length);
    return {expectedContext:options.expectations[side],maxContext:state?.maxContext??null,loadedContext:state?.loadedContext??null};
  }
  const start=performance.now(),expires=start+budgetMs;
  const cancel=new AbortController(),budget=AbortSignal.timeout(budgetMs);
  let cancelledAt=Infinity;
  function cancelRun(){
    if(cancel.signal.aborted)return;
    cancelledAt=performance.now();
    cancel.abort();
  }
  const resident=(client:Client)=>client.snapshot?.(0).resident?"observed":"not-observed";
  const warm:Partial<Record<StockSide,{status:string;before?:string;after?:string}>>={};
  let failure:FailurePoint|undefined;
  function distinct(){
    const first=clients.A.instance?.();
    if(A.port===B.port&&first&&first===clients.B.instance?.())throw new StudioSelectionConflict();
  }
  async function step(side:StockSide,slot:number|null){
    const client=clients[side],since=performance.now(),deadline=since+timeoutMs;
    const request=AbortSignal.timeout(timeoutMs);
    const signal=AbortSignal.any([cancel.signal,budget,request]);
    const limit=()=>firstInterruption(performance.now(),expires,deadline,cancelledAt)
      ??(budget.aborted?"budget":request.aborted?"timeout":null);
    const task=slot!==null;
    const point={side,slot:warmupOnly?null:slot};
    const planned=warmupOnly?2:slots.length*2;
    const completed=()=>warmupOnly?Object.keys(warm).length:report.A.rows.length+report.B.rows.length;
    let entered=false;
    const timer=setInterval(()=>{
      if(signal.aborted)return;
      const now=performance.now(),waitedMs=Math.floor(now-since);
      const budgetLeftMs=Math.max(0,budgetMs-Math.floor(now-start));
      console.error(JSON.stringify({...point,stage:"waiting",phase:task?(warmupOnly?"warmup":"request"):"catalog",
        completed:completed(),planned,waitedMs,budgetLeftMs,requestLeftMs:Math.min(budgetLeftMs,Math.max(0,timeoutMs-waitedMs))}));
    },5000);
    timer.unref();
    try {
      if(limit())throw Error("Run interrupted");
      entered=true;
      if(slot===null){
        await client.check(signal);
        distinct();
        if(limit())throw Error("Catalog timed out");
        if(observe){
          preflight[side]=Math.round(performance.now()-since);
          const context=windowFor(side),gap=contextGap(context);
          if(!checkContext&&(gap.exceedsDeclared||gap.shortfall))
            console.error(JSON.stringify({stage:"context-warning",side,...context,...gap}));
        }
        return true;
      }
      console.error(JSON.stringify({...point,stage:warmupOnly?"warmup":"request"}));
      const before=warmupOnly&&options[side].service==="ollama"?resident(client):undefined;
      const row=await (warmupOnly?client.warmup(signal):client.ask(slot,signal));
      distinct();
      // Do not append an unverified or late answer, even if synchronous
      // decoding held up the event loop and neither timer has fired yet.
      if(limit()||row.ms>timeoutMs)throw new DOMException("Late answer","TimeoutError");
      if(warmupOnly){
        warm[side]={status:row.status,...(before?{before,after:resident(client)}:{})};
      }else{
        const point=client.observation();
        if(observe&&point)rows[side].push(point);
        report[side].rows.push(row);
        console.error(JSON.stringify({side,slot,stage:row.status,ms:row.ms}));
      }
      return true;
    }catch(error){
      const conflict=error instanceof EndpointRefreshConflict;
      const stop:StockStop=conflict?"identity":limit()??(
        error instanceof DOMException&&error.name==="TimeoutError"?"timeout":
        error instanceof StockLimit?"limit":error instanceof StockProtocol?"protocol":"service");
      if(error instanceof StudioSelectionConflict)
        console.error("Check template and quantization. List local instances with --list-instances. Select --instance-a or --instance-b with --identity-v2.");
      report.stop=stop;
      failure={...point,phase:entered?client.phase():"budget-check",stop,
        delivery:entered?client.delivery():"not-sent",reason:conflict?inventoryConflictReason(error):null};
      if(extended)console.error(JSON.stringify({firstFailure:failure,...(warmupOnly?{warmupOnly:true}:{})}));
      return false;
    }finally{clearInterval(timer);}
  }
  if(external){
    if(external.aborted)cancelRun();
    else external.addEventListener("abort",cancelRun,{once:true});
  }else{
    process.on("SIGINT",cancelRun);
    process.on("SIGTERM",cancelRun);
  }
  try {
    // Even a one-task reproduction must pass BOTH preflights first.
    for(const side of queue)if(!await step(side,null))break;
    if(!failure&&!checkContext){
      run:for(const side of queue)for(const slot of warmupOnly?[0]:slots){
        if(!await step(side,slot))break run;
      }
    }
    const lane=(side:StockSide)=>({...windowFor(side),preflightMs:preflight[side],rows:rows[side]});
    const observed=observe&&report.stop!=="identity"&&preflight.A!==undefined&&preflight.B!==undefined
      ?{A:lane("A"),B:lane("B")}:undefined;
    return {clients,failure,warm,observed};
  }finally{
    if(external)external.removeEventListener("abort",cancelRun);
    else{
      process.off("SIGINT",cancelRun);process.off("SIGTERM",cancelRun);
    }
  }
}
