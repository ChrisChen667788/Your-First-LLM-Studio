import { jsonProbeSchema, probeSlot, summarizeProbe, type ProbeReport, type ProbeRow } from "./json-probe";
import { conflictingModes } from "./load-observations";

export type Slot = "A"|"B";
export type ProbeArm = ProbeRow["arm"];
export type Difference = "duplicate"|"revision"|"sequence"|"service"|"timeout"|"budget"|"rounds"|"mode"|"identity";

// Compare parsed slots, not filenames or a serialized file hash. Position, time,
// outcome and response form identify an observation, even after reformatting.
function evidence(rows:ProbeRow[]) {
  return rows.map(r=>[r.round,r.task,r.arm,r.ms,r.outcome,r.detail?.shape,r.detail?.finish,r.detail?.unfenced]);
}

export function differentConditions(first:ProbeReport,second:ProbeReport) {
  const reasons:Difference[]=[];
  if(first.rows.length===second.rows.length &&
    JSON.stringify(evidence(first.rows))===JSON.stringify(evidence(second.rows))) reasons.push("duplicate");
  if([first,second].some(r=>r.schema!==jsonProbeSchema) || first.outputLimit!==second.outputLimit) reasons.push("revision");
  if([first,second].some(r=>r.rows.some((s,i)=>{
    const pos=probeSlot(i);
    return pos.round!==s.round || pos.task!==s.task || s.arm!==pos.arm || (s.detail && s.detail.index!==i);
  }))) reasons.push("sequence");
  if(first.service!==second.service) reasons.push("service");
  if(first.timeoutMs!==second.timeoutMs) reasons.push("timeout");
  if(first.budgetMs!==second.budgetMs) reasons.push("budget");
  if(first.rounds!==second.rounds) reasons.push("rounds");
  if(conflictingModes([...first.rows,...second.rows].map(r=>r.detail))) reasons.push("mode");
  if(first.stopped==="identity" || second.stopped==="identity") reasons.push("identity");
  return reasons;
}

export function answerKind(row?:ProbeRow) {
  if(!row?.detail) return "missing";
  if(row.outcome==="filtered" || row.outcome==="truncated" || row.outcome==="empty") return "unfinished";
  if(row.outcome==="format" && row.detail.shape==="fence") {
    if(row.detail.unfenced==="correct") return "fence";
    if(row.detail.unfenced==="value") return "fenceValue";
    return "fenceFormat";
  }
  return row.outcome==="correct"?"correct":row.outcome==="value"?"value":"format";
}

function cause(row?:ProbeRow) {
  return [row?.outcome, row?.detail?.shape, row?.detail?.unfenced].join("/");
}
function classify(a?:ProbeRow,b?:ProbeRow):"passed"|"new"|"recovered"|"persistent"|"changed"|"missing"|"unfinished" {
  const x=answerKind(a),y=answerKind(b);
  if(x==="missing" || y==="missing") return "missing";
  if(x==="unfinished" || y==="unfinished") return "unfinished";
  if(x==="correct") return y==="correct"?"passed":"new";
  if(y==="correct") return "recovered";
  return cause(a)===cause(b)?"persistent":"changed";
}
const isScored=(r?:ProbeRow)=>!!r?.detail && ["correct","format","value"].includes(r.outcome);

type Effect="gain"|"loss"|"both"|"neither"|"incomplete";
function effect(prompt?:ProbeRow,schema?:ProbeRow):Effect {
  if(!isScored(prompt)||!isScored(schema)) return "incomplete";
  return prompt!.outcome==="correct"?(schema!.outcome==="correct"?"both":"loss"):
    schema!.outcome==="correct"?"gain":"neither";
}

export const probeFilters=["review","new","persistent","changed","recovered","reversed","unstable","format","value",
  "fence","fenceValue","fenceFormat","missing","unfinished","passed","all"] as const;
export type StabilityFilter=typeof probeFilters[number];
export function compareProbes(first:ProbeReport,second:ProbeReport) {
  const reasons=differentConditions(first,second);
  if(reasons.length) return {reasons,analysis:null};
  const a=summarizeProbe(first), b=summarizeProbe(second);
  const effects=a.pairs.map((left,i)=>{
    const right=b.pairs[i];
    const before=effect(left.prompt,left.schema),after=effect(right.prompt,right.schema);
    return {before,after,task:left.task,round:left.round,
      reversed:before==="gain" && after==="loss" || before==="loss" && after==="gain"};
  });
  const counts=(value:Effect)=>effects.filter(e=>e.before===value&&e.after===value).length;
  const complete=effects.filter(e=>e.before!=="incomplete"&&e.after!=="incomplete");
  const net=(side:"before"|"after")=>complete.reduce((n,e)=>n+(e[side]==="gain"?1:e[side]==="loss"?-1:0),0);
  const deltaA=net("before"),deltaB=net("after");
  const reversals=effects.filter(e=>e.reversed).length;
  const directionChanged=deltaA*deltaB<0;
  const withinRunConflict=([a,b]).some(run=>[1,2,3,4].some(task=>{
    const results=run.pairs.filter(r=>r.task===task).map(r=>effect(r.prompt,r.schema));
    return results.includes("gain")&&results.includes("loss");
  }));
  const planned=first.rounds*8;
  const slots=Array.from({length:planned},(_,i)=>{
    const pos=probeSlot(i),before:ProbeRow|undefined=first.rows[i],after:ProbeRow|undefined=second.rows[i];
    const change=classify(before,after);
    const kinds=[answerKind(before),answerKind(after)];
    const flags=new Set<StabilityFilter>([change,"all"]);
    if(change!=="passed") flags.add("review");
    if(effects[Math.floor(i/2)].reversed) flags.add("reversed");
    if([before,after].some(r=>r?.outcome==="format")) flags.add("format");
    if(kinds.includes("value")) flags.add("value");
    for(const k of kinds) if(k==="fence"||k==="fenceValue"||k==="fenceFormat") flags.add(k);
    // Count variation across repetitions of the same task and request method.
    const unstable=[first,second].some(run=>{
      const group=run.rows.filter(r=>r.task===pos.task && r.arm===pos.arm && isScored(r));
      return new Set(group.map(cause)).size>1;
    });
    if(unstable) flags.add("unstable");
    return {...pos,id:i+1,before,after,change,flags};
  });
  function byArm(arm:ProbeArm) {
    const group=slots.filter(s=>s.arm===arm);
    const n=(key:StabilityFilter)=>group.filter(s=>s.flags.has(key)).length;
    return {arm,planned:group.length,passed:n("passed"),recovered:n("recovered"),new:n("new"),
      failed:n("persistent")+n("changed"),changed:n("changed"),missing:n("missing"),unfinished:n("unfinished")};
  }
  // No model fingerprint in total-pairs.v1. Even a fully paired sample cannot
  // attribute an improvement to a particular model or recommend a replacement.
  return {reasons,analysis:{descriptiveOnly:true as const,slots,effects,deltaA,deltaB,complete:complete.length,
    sameGain:counts("gain"),sameLoss:counts("loss"),reversals,directionChanged,withinRunConflict,
    arms:[byArm("prompt"),byArm("schema")]}};
}
export type StabilityAnalysis=NonNullable<ReturnType<typeof compareProbes>["analysis"]>;

export function visibleSlots(data:StabilityAnalysis, filter:StabilityFilter, arm:ProbeArm|"all") {
  return data.slots.filter(s=>(arm==="all"||s.arm===arm)&&s.flags.has(filter));
}
