import {compareDual,pairDual,type DualReview} from "./dual-batch";
import {dualDecision,preset,readTargets,type Decision} from "./dual-decision";
import {sides,stockRef,stockTasks,type StockReport,type StockRow,type StockSide} from "./inventory";
import {readLocalDocument} from "./personal-json-document";
import {assessBatch,pairBatch} from "./personal-json-batch";

export type CorrectionRetry=Pick<StockReport,"A"|"B"> & {slots:number[];stop?:StockReport["stop"]};
type Field="sku"|"units";
type Issue="missing"|"type"|"null"|"whitespace"|"value"|"leading";
export type Fields={sku?:Issue;units?:Issue;extra?:true;shape?:true};
export type Finding={state:"pass"|"fail"|"gap";fields:Fields};
const targets=readTargets(preset).targets!;
const keys:Field[]=["sku","units"];
const references=stockRef.split("\n");

function diagnose(result:DualReview["rows"][number]["A"]["result"],row?:StockRow):Finding {
  const fields:Fields={};
  if(!result || row?.status!=="complete")return {state:"gap",fields};
  if(result.base==="pass")return {state:"pass",fields};
  for(const check of result.rows){
    if(check.base)continue;
    if(check.issue==="extra"){fields.extra=true;continue;}
    const key=keys.find(k=>check.expected?.path==="/"+k);
    if(!key){fields.shape=true;continue;}
    const {issue}=check;
    if(issue==="type" || issue==="null" || issue==="whitespace" || issue==="missing" || issue==="value"){
      fields[key]=issue;
      if(key==="sku" && issue==="value"){
        const value=readLocalDocument(row.output).root?.children.get("sku")?.value;
        const expected=stockTasks[row.slot-1].sku;
        if(value && /^\d+$/.test(value) && value.length<expected.length && value.padStart(expected.length,"0")===expected)
          fields.sku="leading";
      }
    }
  }
  return {state:"fail",fields};
}

function answer(slot:number,row?:StockRow) {
  const custom_id=String(slot);
  return JSON.stringify(row?.status==="complete"?{custom_id,status:"complete",output:row.output}:{custom_id,status:"error"});
}

// Keep the original numeric tokens and the same field policy as the paired
// review. An empty result alone never establishes that a response passed.
export function stockRowFinding(row:StockRow):Finding {
  const ref=references[row.slot-1];
  if(!ref || row.status!=="complete" || row.output.length>2048)return {state:"gap",fields:{}};
  const {rows}=assessBatch(pairBatch(ref,answer(row.slot,row)));
  return diagnose(rows[0]?.result,row);
}

export function stockRowFields(row:StockRow):Fields {
  return stockRowFinding(row).fields;
}

// Replace an entire selected pair. A missing retry is a gap even when
// the corresponding initial answer passed. Do not merge separate retries.
function evaluate(report:StockReport,critical:number[],retry?:CorrectionRetry) {
  function read(side:StockSide,slot:number){
    const source=retry?.slots.includes(slot)?retry:report;
    return source[side].rows.find(r=>r.slot===slot);
  }
  function sheet(side:StockSide){
    return stockTasks.map((_,i)=>answer(i+1,read(side,i+1))).join("\n");
  }
  const review=compareDual(pairDual(stockRef,sheet("A"),sheet("B")));
  const decision=dualDecision(review,critical,targets);
  const findings=review.rows.map((pair,i)=>({
    A:diagnose(pair.A.result,read("A",i+1)),B:diagnose(pair.B.result,read("B",i+1)),
  }));
  return {decision,findings};
}

export function stockCorrection(report:StockReport,critical:number[],retry?:CorrectionRetry) {
  if(report.stop==="identity" || retry?.stop==="identity" || (retry && sides.some(s=>retry[s].service!==report[s].service)))
    return null;
  const initial=evaluate(report,critical),next=retry && evaluate(report,critical,retry);
  const rows=initial.findings.map((old,i)=>{
    const slot=i+1;
    const latest=retry?.slots.includes(slot)?next?.findings[i]:undefined;
    function lane(side:StockSide){
      const before=old[side],after=latest?.[side];
      const repeated=keys.filter(k=>before.fields[k] && after?.fields[k]);
      return {before,after,repeated};
    }
    return {slot,A:lane("A"),B:lane("B")};
  });
  const unchecked=retry?critical.filter(n=>!retry.slots.includes(n)):[];
  return {before:initial.decision,after:next?.decision,rows,unchecked};
}

export type Correction=NonNullable<ReturnType<typeof stockCorrection>>;

export function correctionCounts(result:Correction) {
  function summarize({comparable,base}:Decision){
    return {verdict:base.verdict,comparable,A:base.A,B:base.B,vetoes:base.vetoes.length,keyGaps:base.keyGaps.length};
  }
  return {schema:"studio.stock-correction-counts.v1",count:result.before.count,required:result.before.required,
    unchecked:result.after?result.unchecked.length:null,before:summarize(result.before),after:result.after?summarize(result.after):null};
}
