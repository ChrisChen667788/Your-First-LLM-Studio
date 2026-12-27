import type { ProbeError } from "../features/benchmark/json-probe";

type StopReason=ProbeError|"validation"|"save";
type Stage="catalog"|"check"|"answer"|"done"|"stopped";
type Timer={budgetMs:number;timeoutMs:number;rounds:number};
type Clock=()=>number;
type Sink=(line:string)=>void;

// Send only a fixed vocabulary, request position and elapsed times to stderr.
// Never include model IDs, endpoints, prompts, paths, provider errors or text.
export function progressMeter(plan:Timer,run:"A"|"B",sink:Sink,clock:Clock=()=>performance.now()) {
  const started=clock();
  let since:number|null=null, index=0, stage:Stage="catalog";
  let closed=false;
  function emit(reason?:StopReason) {
    if(closed)return;
    const now=clock(), elapsedMs=Math.max(0,Math.floor(now-started));
    const remainingMs=Math.max(0,plan.budgetMs-elapsedMs);
    const callMs=since===null?null:Math.max(0,Math.floor(now-since));
    const callRemainingMs=callMs===null?null:Math.max(0,plan.timeoutMs-callMs);
    sink(JSON.stringify({run,stage,index,planned:plan.rounds*8,elapsedMs,remainingMs,callMs,callRemainingMs,reason}));
  }
  return {
    tick:()=>emit(),
    checking(i:number){since=clock();index=i+1;stage="check";emit();},
    answering(){stage="answer";emit();},
    finish(reason:StopReason|null){stage=reason?"stopped":"done";emit(reason??undefined);closed=true;},
  };
}

export function reportProgress(plan:Timer,side:"A"|"B",enabled:boolean){
  if(!enabled)return;
  const log=progressMeter(plan,side,line=>process.stderr.write(line+"\n"));
  log.tick();
  const timer=setInterval(log.tick,5000);timer.unref();
  return {...log,finish(reason:StopReason|null){clearInterval(timer);log.finish(reason);}};
}
