import { extractionSchema,extractionVerdict,type ExtractionGrade,type ExtractionReport,type ExtractionPolicy } from "./extraction-probe";
import { probeSlot } from "./json-probe";

type Row=ExtractionReport["rows"][number];
type Arm=Row["arm"];
type Checks=Extract<ExtractionGrade,{kind:"fields"}>["checks"][number];
export type ReceiptSide="A"|"B";
export type FieldChange="persistent"|"changed"|"new"|"fixed"|"passed"|"omitted"|"unavailable";
export type ReceiptBlock="duplicate"|"schema"|"schedule"|"budget"|"timeout"|"identity"|"context";
export const chunks=["missing","unfinished","invalid","fields"] as const;
type Stage=typeof chunks[number];

function signatures(report:ExtractionReport) {
  return JSON.stringify(report.rows.map(({ms,grade:g})=>[ms,g?.kind,
    ...(g?.kind==="fields"?[g.extra,g.reordered,g.checks]:[])]));
}

export function receiptBlocks(a:ExtractionReport,b:ExtractionReport,differentMeta=false) {
  const reasons:ReceiptBlock[]=[];
  if(signatures(a)===signatures(b)) reasons.push("duplicate");
  if([a,b].some(r=>r.schema!==extractionSchema) || a.outputLimit!==b.outputLimit) reasons.push("schema");
  if(a.rounds!==b.rounds || [a,b].some(r=>r.rows.some((x,i)=>{
    const slot=probeSlot(i);
    return x.round!==slot.round || x.task!==slot.task || x.arm!==slot.arm;
  }))) reasons.push("schedule");
  if(a.budgetMs!==b.budgetMs) reasons.push("budget");
  if(a.timeoutMs!==b.timeoutMs) reasons.push("timeout");
  if(a.stopped==="identity" || b.stopped==="identity") reasons.push("identity");
  if(differentMeta) reasons.push("context");
  return reasons;
}

function stage(r?:Row):Stage {
  switch(r?.grade?.kind) {
    case undefined: return "missing";
    case "fields": return "fields";
    case "object": case "duplicate": case "syntax": return "invalid";
    default: return "unfinished";
  }
}
function field(a?:Checks,b?:Checks):FieldChange {
  if(!a || !b) return "unavailable";
  // Optional fields that disappear are not evidence of a repaired extraction.
  if(a==="omitted" || b==="omitted") return "omitted";
  if(a==="ok") return b==="ok"?"passed":"new";
  if(b==="ok") return "fixed";
  return a===b?"persistent":"changed";
}
function describe(row?:Row) {
  const grade=row?.grade;
  const group=stage(row);
  const verdict=extractionVerdict(grade??null);
  const fields=grade?.kind==="fields"?grade.checks:undefined;
  return {grade,fields,group,verdict,ms:row?.ms,echoed:!!row?.echoed,
    scorable:group==="fields" || group==="invalid",sensitive:verdict.relaxed && !verdict.strict};
}
function slotPair(a:ExtractionReport,b:ExtractionReport,index:number) {
  const A=describe(a.rows[index]), B=describe(b.rows[index]);
  const results=Array.from({length:5},(_,i)=>field(A.fields?.[i],B.fields?.[i]));
  return {id:index+1, ...probeSlot(index), first:index%2===0, A,B,results,sensitive:A.sensitive||B.sensitive};
}
type Pair=ReturnType<typeof slotPair>;
function effect(slots:Pair[],policy:ExtractionPolicy) {
  const tasks=Array.from({length:slots.length/2},(_,i)=>{
    const [p,s]=slots.slice(i*2,i*2+2);
    const [prompt,schema]=p.arm==="prompt"?[p,s]:[s,p];
    const delta=(side:ReceiptSide)=>prompt[side].scorable && schema[side].scorable?
      Number(schema[side].verdict[policy])-Number(prompt[side].verdict[policy]):null;
    const A=delta("A"),B=delta("B");
    return {round:p.round,task:p.task,A,B,eligible:A!==null && B!==null,
      reversed:A!==null && B!==null && A*B<0};
  });
  const both=tasks.filter(t=>t.eligible);
  function tally(side:ReceiptSide) {
    const gain=both.filter(t=>t[side]===1).length;
    const loss=both.filter(t=>t[side]===-1).length;
    return {gain,loss,net:gain-loss};
  }
  const A=tally("A"), B=tally("B");
  return {tasks,A,B,count:both.length,reversed:both.filter(t=>t.reversed).length,flip:A.net*B.net<0};
}

export function compareReceipts(a:ExtractionReport,b:ExtractionReport,differentMeta=false) {
  const reasons=receiptBlocks(a,b,differentMeta);
  if(reasons.length) return {reasons,comparison:null};
  const slots=Array.from({length:a.rounds*8},(_,i)=>slotPair(a,b,i));
  function cover(key:ReceiptSide) {
    const count=(group:Stage)=>slots.filter(p=>p[key].group===group).length;
    return {missing:count("missing"),invalid:count("invalid"),unfinished:count("unfinished"),fields:count("fields"),
      unconfirmed:slots.filter(p=>p[key].grade&&!p[key].echoed).length};
  }
  const strict=effect(slots,"strict"), relaxed=effect(slots,"relaxed");
  const changed=relaxed.tasks.filter((t,i)=>t.eligible && (t.A!==strict.tasks[i].A || t.B!==strict.tasks[i].B));
  return {reasons,comparison:{
    slots,A:cover("A"),B:cover("B"),strict,relaxed,
    objectPairs:slots.filter(p=>p.A.fields && p.B.fields).length,
    sensitive:slots.filter(p=>p.sensitive).length,policyChanges:changed.length,
    bothFields:slots.filter(p=>p.A.fields && p.B.fields && p.results.every(k=>k==="passed" || k==="omitted")).length,
  }};
}
export type ReceiptComparison=NonNullable<ReturnType<typeof compareReceipts>["comparison"]>;
export const receiptViews=["all","persistent","changed","new","fixed","omitted","passed","missing","unfinished",
  "invalid","sensitive","reversed","policyChange","timed","first","second","reordered"] as const;
export type ReceiptView=typeof receiptViews[number];
export function receiptSelection(data:ReceiptComparison,view:ReceiptView,arm:Arm|"all",fieldIndex:number,policy:ExtractionPolicy) {
  return data.slots.filter(p=>{
    if(arm!=="all" && p.arm!==arm) return false;
    const pairIndex=Math.floor((p.id-1)/2);
    switch(view) {
      case "all":return true;
      case "missing":case "unfinished":case "invalid":return p.A.group===view || p.B.group===view;
      case "sensitive":return p.sensitive;
      case "reversed":return data[policy].tasks[pairIndex].reversed;
      case "policyChange":{
        const s=data.strict.tasks[pairIndex], r=data.relaxed.tasks[pairIndex];
        return s.eligible && (s.A!==r.A || s.B!==r.B);
      }
      case "timed":return p.A.verdict[policy] && p.B.verdict[policy];
      case "first":return p.first;
      case "second":return !p.first;
      case "reordered":return [p.A.grade,p.B.grade].some(g=>g?.kind==="fields" && g.reordered);
      default:return fieldIndex<0?p.results.includes(view):p.results[fieldIndex]===view;
    }
  });
}

export function fieldCounts(data:ReceiptComparison,arm:Arm|"all") {
  const pairs=data.slots.filter(p=>(arm==="all"||p.arm===arm) && p.A.fields && p.B.fields);
  return Array.from({length:5},(_,i)=>{
    const n=(k:FieldChange)=>pairs.filter(p=>p.results[i]===k).length;
    return {number:i+1,observed:pairs.length-n("omitted"),omitted:n("omitted"),persistent:n("persistent"),
      changed:n("changed"),added:n("new"),fixed:n("fixed"),passed:n("passed")};
  });
}

function median(numbers:number[]) {
  if(!numbers.length) return null;
  const sorted=[...numbers].sort((a,b)=>a-b),mid=Math.floor(numbers.length/2);
  return (sorted[mid]+sorted[sorted.length-mid-1])/2;
}

export function receiptTiming(data:ReceiptComparison,policy:ExtractionPolicy,excludeInitial=false) {
  const group=(arm:Arm,first:boolean)=>{
    const scheduled=data.slots.filter(s=>s.arm===arm && s.first===first);
    const slots=scheduled.filter(s=>!excludeInitial || s.id!==1);
    const usable=slots.filter(s=>s.A.verdict[policy] && s.B.verdict[policy]);
    const passes=(side:ReceiptSide)=>slots.filter(s=>s[side].verdict[policy]).length;
    return {arm,first,planned:slots.length,A:passes("A"),B:passes("B"),usable:usable.length,
      ms:median(usable.map(s=>s.B.ms!-s.A.ms!))};
  };
  return [group("prompt",true),group("prompt",false),group("schema",true),group("schema",false)];
}
