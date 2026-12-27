import { probeSlot, summarizeProbe, type ProbeReport, type ProbeRow } from "./json-probe";
import { outputLimit } from "./load-observations";
import { differentConditions } from "./probe-stability";
import { services } from "./local-load";
import { safePort } from "./load-handoff";

export const arms = ["prompt","schema"] as const;
export const positions = ["lead","follow"] as const;
export type Arm = typeof arms[number];
export type Position = typeof positions[number];

function median(data:number[]) {
  if (!data.length) return null;
  const sorted = [...data].sort((a,b)=>a-b);
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)]) / 2;
}

function schedule(report:ProbeReport) {
  // Include every planned slot, even when the CLI stopped before a model POST.
  return Array.from({length:report.rounds*8},(_,index)=>{
    const planned=probeSlot(index);
    const row:ProbeRow|undefined=report.rows[index];
    const aligned=row && row.task===planned.task && row.round===planned.round && row.arm===planned.arm &&
      (!row.detail || row.detail.index===index);
    const complete=!!(aligned && row?.detail);
    return {
      ...planned, index, position:positions[index%2], complete, correct:complete && row?.outcome==="correct",
      ms:complete ? row!.ms : null, failureMs:aligned && !complete ? row!.ms : null,
    };
  });
}
type Slot = ReturnType<typeof schedule>[number];
function tally(rows:Slot[]) {
  const planned=rows.length;
  const completed=rows.filter(r=>r.complete).length;
  const correct=rows.filter(r=>r.correct).length;
  return {planned,completed,correct,rate:planned ? 100*correct/planned : null};
}
export function orderEffects(report:ProbeReport) {
  const rows=schedule(report);
  const first=rows.find(row=>row.arm==="schema")!;
  const seen=first.ms!==null || first.failureMs!==null;
  const sides=arms.map(arm=>{
    const all=rows.filter(row=>row.arm===arm);
    // Never discard a failed attempt to obtain a better-looking score.
    // A separate preview removes the same task from both denominators.
    const rest=all.filter(row=>row.task!==first.task || row.round!==first.round);
    const times=rest.flatMap(row=>row.ms===null?[]:[row.ms]);
    return {
      arm, total:tally(all), lead:tally(all.filter(row=>row.position==="lead")),
      follow:tally(all.filter(row=>row.position==="follow")),
      preview:seen ? tally(rest) : null, laterMs:median(times), laterCount:times.length,
    };
  });
  return {first,seen,sides};
}

function compareSlots(left:Slot,right:Slot,eligible:boolean) {
  const delta=eligible && left.correct && right.correct && left.ms!==null && right.ms!==null
    ? right.ms-left.ms : null;
  return {task:left.task,position:left.position,left,right,delta};
}
function pairedStats(rows:ReturnType<typeof compareSlots>[],eligible:boolean) {
  const stats=positions.map(position=>{
    const group=rows.filter(row=>row.position===position);
    const changes=group.flatMap(row=>row.delta===null ? [] : [row.delta]);
    return {position,planned:group.length,count:changes.length,median:median(changes)};
  });
  // At most 8 observations per position in v1. Never combine different
  // task orders, arms or files to manufacture a P95 or P99 sample size.
  return {eligible,stats,rows};
}

// Compare schema against prompt at the same task and position in two
// adjacent rounds. Pair rounds (1,2) and (3,4) without reusing a request.
export function withinTimings(report:ProbeReport) {
  const slots=schedule(report);
  const eligible=summarizeProbe(report).comparable;
  const pairs=[];
  for(let start=0;start+16<=slots.length;start+=16) {
    for(let k=0;k<8;k++) {
      const a=slots[start+k],b=slots[start+8+k];
      const [left,right]=a.arm==="prompt" ? [a,b] : [b,a];
      pairs.push(compareSlots(left,right,eligible));
    }
  }
  return pairedStats(pairs,eligible);
}

export function acrossTimings(a:ProbeReport,b:ProbeReport,arm:Arm) {
  const eligible=!differentConditions(a,b).length && summarizeProbe(a).comparable && summarizeProbe(b).comparable;
  if(!eligible) return pairedStats([],false);
  const right=schedule(b);
  return pairedStats(schedule(a).filter(r=>r.arm===arm).map(r=>compareSlots(r,right[r.index],true)),true);
}

export const budgetKeys=["rounds","timeoutMs","budgetMs","port"] as const;
export type BudgetKey=typeof budgetKeys[number];
export type BudgetDraft=Record<BudgetKey,string>;
export function initialBudget(report:ProbeReport):BudgetDraft {
  return {rounds:String(report.rounds),timeoutMs:String(report.timeoutMs),budgetMs:String(report.budgetMs),port:""};
}
export function estimateRun(rounds:number,timeoutMs:number,budgetMs:number) {
  const tasks=4*rounds, requests=tasks*2;
  return {
    rounds,tasks,requests,tokenCap:requests*outputLimit,
    serialMs:requests*timeoutMs,averageBudgetMs:Math.floor(budgetMs/requests),
    tighter:budgetMs<requests*timeoutMs,
  };
}

export function freshProbeFile() {
  const bytes=globalThis.crypto.getRandomValues(new Uint8Array(12));
  const value=Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
  return "total-pairs-"+value+".json";
}

export function prepareProbe(report:ProbeReport,draft:BudgetDraft,file:string|null=null) {
  const {rounds,timeoutMs,budgetMs,port}=draft;
  const valid=(text:string,min:number,max:number)=>/^[1-9]\d{0,6}$/.test(text) && +text>=min && +text<=max;
  const invalid=budgetKeys.filter(key=>!(key==="port" ? (!port || safePort(port)) :
    key==="rounds" ? valid(rounds,1,4) : key==="timeoutMs" ? valid(timeoutMs,100,300000) : valid(budgetMs,1000,1800000)));
  const base=initialBudget(report);
  const changed=budgetKeys.some(key=>key!=="port" && draft[key]!==base[key]);
  if(invalid.length || !services.includes(report.service) || (file!==null && !/^total-pairs-[a-z0-9-]{1,70}\.json$/.test(file)))
    return {invalid,changed,command:null,selected:null,compare:[]};
  const selected=estimateRun(+rounds,+timeoutMs,+budgetMs);
  const compare=[2,4].map(n=>estimateRun(n,+timeoutMs,+budgetMs));
  // The model is not stored in a report and must be supplied by its owner.
  // No automatic execution, output redirection or user-provided path.
  const command="node --import tsx scripts/compare-json-output.ts "+report.service+' "MODEL_ID"'+(port?" "+port:"")+
    " --rounds "+rounds+" --timeout-ms "+timeoutMs+" --budget-ms "+budgetMs+
    (file ? " --run --out "+file : "");
  return {invalid,changed,command,selected,compare};
}
