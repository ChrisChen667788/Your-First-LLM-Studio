import type { DualReview } from "./dual-batch";
import { batchLines } from "./personal-json-batch";

export const criteria=["floor","improvement","minimum"] as const;
type Criterion=typeof criteria[number];
export type DraftTargets=Record<Criterion,string>;
export type Targets=Record<Criterion,number>;
export const preset:DraftTargets={floor:"80",improvement:"5",minimum:"3"};
export const bounds={floor:[0,100],improvement:[0,100],minimum:[3,batchLines]} as const;

export function readTargets(draft:DraftTargets) {
  const targets:Targets={floor:0,improvement:0,minimum:0};
  const errors:Criterion[]=[];
  for(const k of criteria){
    const raw=draft[k], value=Number(raw),[min,max]=bounds[k];
    if(!/^(0|[1-9][0-9]{0,2})$/.test(raw) || value<min || value>max) errors.push(k);
    else targets[k]=value;
  }
  return {targets:errors.length?null:targets,errors};
}

export type Marks={selected:number[];previous?:number[]};
export function markRows(marks:Marks,lines:number[],action:"clear"|"toggle"|"add"|"undo"):Marks {
  if(action==="undo") return marks.previous?{selected:marks.previous}:marks;
  const result=new Set(action==="clear"?[]:marks.selected);
  if(action!=="clear") for(const line of new Set(lines)) {
    if(action==="toggle" && result.has(line)) result.delete(line);
    else result.add(line);
  }
  const selected=[...result].sort((a,b)=>a-b);
  if(selected.length===marks.selected.length && selected.every((v,i)=>marks.selected[i]===v)) return marks;
  return {selected,previous:marks.selected};
}

type Reason="missing"|"keyGap"|"unpaired"|"small"|"veto"|"floor"|"equal"|"lower"|"gain";
type Verdict="try"|"retain"|"insufficient";
type Observation=Pick<DualReview["rows"][number],"base"|"trial"> & {line:number;required:boolean};
type Rules="base"|"trial";
type Totals={count:number;unpaired:number;gaps:number;keyGaps:number;vetoes:number;A:number;B:number};

function decide(totals:Totals,policy:Targets) {
  const {count,unpaired,gaps,keyGaps,vetoes,A,B}=totals;
  const reasons:Reason[]=[];
  const requiredPasses=Math.ceil(count*policy.floor/100);
  const requiredGain=Math.max(1,Math.ceil(count*policy.improvement/100));
  if(gaps>0) reasons.push("missing");
  if(keyGaps>0) reasons.push("keyGap");
  if(unpaired>0) reasons.push("unpaired");
  if(count-gaps<policy.minimum) reasons.push("small");
  // Coverage takes precedence; never infer relative quality from different
  // denominators or treat a missing answer as a failed answer.
  const blocked=!!reasons.length;
  if(!blocked){
    if(vetoes>0) reasons.push("veto");
    if(B*100<count*policy.floor) reasons.push("floor");
    if(B===A) reasons.push("equal");
    else if(B<A) reasons.push("lower");
    else if((B-A)*100<count*policy.improvement) reasons.push("gain");
  }
  const verdict:Verdict=blocked?"insufficient":reasons.length?"retain":"try";
  return {verdict,reasons,requiredPasses,requiredGain};
}

function assess(rows:Observation[],policy:Targets,unpaired:number,mode:Rules) {
  const gains:number[]=[],losses:number[]=[],vetoes:number[]=[],gaps:number[]=[],keyGaps:number[]=[];
  let A=0,B=0;
  for(const row of rows){
    const result=row[mode];
    if(result==="gap") {
      gaps.push(row.line);
      if(row.required)keyGaps.push(row.line);
      continue;
    }
    if(result==="passed" || result==="regression") A++;
    if(result==="passed" || result==="recovery") B++;
    else if(row.required) vetoes.push(row.line);
    if(result==="regression") losses.push(row.line);
    if(result==="recovery") gains.push(row.line);
  }
  const count=rows.length;
  const totals={count,unpaired,gaps:gaps.length,keyGaps:keyGaps.length,vetoes:vetoes.length,A,B};
  const decision=decide(totals,policy);
  const pivots:{line:number;without:Verdict}[]=[];
  // Only test sensitivity within fully comparable evidence. A row must
  // never look influential solely because its removal trips minimum size.
  const sensitivity=decision.verdict!=="insufficient" && count>policy.minimum;
  if(sensitivity){
    for(const row of rows){
      const result=row[mode];
      const passedA=result==="passed" || result==="regression";
      const passedB=result==="passed" || result==="recovery";
      const without=decide({...totals,count:count-1,A:A-Number(passedA),B:B-Number(passedB),
        vetoes:vetoes.length-Number(row.required&&!passedB)},policy).verdict;
      if(without!==decision.verdict) pivots.push({line:row.line,without});
    }
  }
  return {...decision,A,B,gains,losses,vetoes,gaps,keyGaps,pivots,sensitivity};
}

export function dualDecision(review:DualReview,selected:number[],policy:Targets) {
  const required=new Set(selected);
  const count=review.rows.length;
  if(!count || count>batchLines || criteria.some(k=>!Number.isInteger(policy[k]) ||
    policy[k]<bounds[k][0] || policy[k]>bounds[k][1]) ||
    selected.some(n=>!Number.isInteger(n) || n<1 || n>count)) throw Error("Invalid decision inputs");
  const rows=review.rows.map(r=>({line:r.expected.line,required:required.has(r.expected.line),base:r.base,trial:r.trial}));
  const unpaired=review.unpaired.A.length+review.unpaired.B.length;
  const base=assess(rows,policy,unpaired,"base"),trial=assess(rows,policy,unpaired,"trial");
  return {count,required:required.size,comparable:count-base.gaps.length,unpaired,
    base,trial,changed:base.verdict!==trial.verdict};
}
export type Decision=ReturnType<typeof dualDecision>;

export function decisionCounts(decision:Decision) {
  // No raw data, paths, row numbers, rules, thresholds or user labels.
  function counts(result:Decision["base"]) {
    return {verdict:result.verdict,A:result.A,B:result.B,gains:result.gains.length,losses:result.losses.length,
      vetoes:result.vetoes.length,keyGaps:result.keyGaps.length,pivots:result.sensitivity?result.pivots.length:null};
  }
  const {count,required,comparable,unpaired}=decision;
  return {schema:"studio.dual-decision-counts.v1",count,comparable,unpaired,required,
    base:counts(decision.base),trial:counts(decision.trial)};
}
