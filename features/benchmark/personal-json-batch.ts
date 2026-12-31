import { compareDocuments, defaultPolicy, previewChecks, type FieldCheck, type JsonPolicy } from "./personal-json-check";
import { personalJsonLimit, readLocalDocument, type JsonProblem, type SourceSpan } from "./personal-json-document";

export const batchBytes=256*1024;
export const batchLines=128;
export const checkLimit=16384;
export type BatchSide="expected"|"observed";
export type BatchProblem="empty"|"oversize"|"many"|"encoding"|"read"|"dense";
export class BatchError extends Error {
  constructor(readonly code:BatchProblem) { super(code); }
}

export function checkBatchText(text:string) {
  if (text.length>batchBytes || new TextEncoder().encode(text).length>batchBytes) throw new BatchError("oversize");
  const clean=text.replace(/^\uFEFF/,"").replace(/\r\n?/g,"\n");
  if (!clean.trim()) throw new BatchError("empty");
  const lines=clean.replace(/\n$/,"").split("\n");
  if (lines.length>batchLines) throw new BatchError("many");
  return {clean,lines};
}

export async function readBatchFile(file:Blob) {
  if (file.size>batchBytes) throw new BatchError("oversize");
  const bytes=await file.arrayBuffer();
  let text:string;
  try { text=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes); }
  catch { throw new BatchError("encoding"); }
  return checkBatchText(text).clean;
}

type Line=SourceSpan & {line:number};
type Fault=JsonProblem|"id"|"envelope"|"status";
type RecordLine=Line & {
  id?:string;
  conflictingIds?:string[];
  fault?:Fault;
  status?:"partial"|"error";
  source?:string;
};

function usableId(value:unknown):value is string {
  return typeof value==="string" && !!value.trim() && value.length<=128 && !/[\p{Cc}]/u.test(value);
}

// Bad and overlong rows may still claim an ID that a second row uses. Inspect
// the outer keys only, within the batch byte limit. JSON.parse alone would
// silently drop all but the last spelling of a repeated custom_id key.
function invalidLine(line:Line,source:string,fault:Fault):RecordLine {
  const invalid={...line,fault};
  try { JSON.parse(source); } catch { return invalid; }
  const claims:string[]=[];
  let depth=0, key=false, idValue=false, idKeys=0;
  for (const [token] of source.matchAll(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^{}[\]:,\s"]+/gu)) {
    if (token==="{" || token==="[") {
      if (depth===0 && token!=="{") return invalid;
      depth++;
      key=depth===1;
      idValue=false;
    } else if (token==="}" || token==="]") depth--;
    else if (depth===1 && token!==":") {
      if (key && token.startsWith('"')) {
        idValue=JSON.parse(token)==="custom_id";
        if (idValue) idKeys++;
      } else {
        if (idValue && token.startsWith('"')) {
          const id:unknown=JSON.parse(token);
          if (usableId(id)) claims.push(id);
        }
        idValue=false;
      }
      key=token===",";
    }
  }
  return idKeys>1 ? {...invalid,conflictingIds:claims} : {...invalid,id:claims[0]};
}

function entry(line:Line,source:string,side:BatchSide):RecordLine {
  if (source.length>personalJsonLimit) return invalidLine(line,source,"limit");
  const wrapper=readLocalDocument(source);
  if (!wrapper.root) return invalidLine(line,source,wrapper.issue);
  if (wrapper.root.kind!=="object") return {...line,fault:"envelope"};
  const fields=wrapper.root.children;
  const key=fields.get("custom_id");
  if (!key || key.kind!=="string" || !usableId(key.value))
    return {...line,fault:"id"};
  const item={...line,id:key.value};
  const payloadKey=side==="expected" ? "expected" : "output";
  if ([...fields.keys()].some(k=>k!=="custom_id" && k!==payloadKey && !(side==="observed" && k==="status")))
    return {...item,fault:"envelope"};
  const payload=fields.get(payloadKey);
  if (side==="observed") {
    const state=fields.get("status");
    if (state?.kind!=="string") return {...item,fault:"status"};
    if (state.value==="partial" || state.value==="error") return {...item,status:state.value};
    if (state.value!=="complete") return {...item,fault:"status"};
  }
  if (!payload) return {...item,fault:"envelope"};
  // Use decoded answer strings or the untouched source range of a nested
  // value. JSON.parse / JSON.stringify would round long IDs and 2.50 to 2.5.
  const raw=payload.kind==="string"?payload.value:source.slice(payload.start,payload.end);
  return {...item,source:raw};
}

function records(source:string,side:BatchSide) {
  // Pasted text may still contain a BOM, and direct callers can retain CRLF.
  // Return offsets in their source, not in the normalized parsing buffer.
  let start=source.startsWith("\uFEFF")?1:0;
  const ids=new Map<string,RecordLine[]>();
  const conflicts=new Set<string>();
  const rows=checkBatchText(source).lines.map((raw,index)=>{
    const end=start+raw.length;
    const item=entry({start,end,line:index+1},raw,side);
    start=end+(source.startsWith("\r\n",end)?2:1);
    item.conflictingIds?.forEach(id=>conflicts.add(id));
    if (item.id!==undefined) {
      const prior=ids.get(item.id);
      if (prior) prior.push(item);
      else ids.set(item.id,[item]);
    }
    return item;
  });
  return {rows,ids,conflicts};
}

// A repeated answer ID can block pairing without invalidating the reference.
// Validate the reference on its own before offering a subset for a new run.
export function reusableReference(source:string) {
  const {rows,ids,conflicts}=records(source,"expected");
  return conflicts.size===0 && rows.every(r=>r.id!==undefined && ids.get(r.id)?.length===1 &&
    !r.fault && r.source!==undefined && !!readLocalDocument(r.source).root);
}

// Compare the exact answer text, independent of wrapper order and escaping.
export function outputAt(text:string,span:Line){
  return entry(span,text.slice(span.start,span.end),"observed").source;
}

type State="graded"|"duplicate"|"missing"|"extra"|"invalid"|"partial"|"error";
export type BatchPair = {
  expected?:Line; observed?:Line; state:State; fault?:Fault; side?:BatchSide; checks?:FieldCheck[];
};
function location(r?:RecordLine):Line|undefined {
  return r && {line:r.line,start:r.start,end:r.end};
}

export function pairBatch(expected:string,observed:string):BatchPair[] {
  const left=records(expected,"expected"), right=records(observed,"observed");
  function ambiguous(id:string) {
    return left.conflicts.has(id) || right.conflicts.has(id) ||
      (left.ids.get(id)?.length??0)>1 || (right.ids.get(id)?.length??0)>1;
  }
  let remaining=checkLimit;
  function pair(a?:RecordLine,b?:RecordLine):BatchPair {
    const id=a?.id??b?.id;
    const spans={expected:location(a),observed:location(b)};
    if (id!==undefined && ambiguous(id))
      return {...spans,state:"duplicate"};
    if (a?.fault) return {...spans,state:"invalid",side:"expected",fault:a.fault};
    if (b?.fault) return {...spans,state:"invalid",side:"observed",fault:b.fault};
    const wanted=a && readLocalDocument(a.source!);
    if (wanted && !wanted.root) return {...spans,state:"invalid",side:"expected",fault:wanted.issue};
    if (!b) return {...spans,state:"missing"};
    if (!wanted) return {...spans,state:"extra"};
    if (b.status) return {...spans,state:b.status};
    const got=readLocalDocument(b.source!);
    if (!got.root) return {...spans,state:"invalid",side:"observed",fault:got.issue};
    const checks=compareDocuments(wanted.root,got.root);
    remaining-=checks.length;
    if (remaining<0) throw new BatchError("dense");
    return {...spans,state:"graded",checks};
  }
  // Retain every input line once. Ambiguous IDs never pair, even when a
  // duplicate would happen to contain the correct answer.
  function unique(id?:string) {
    return id!==undefined && !ambiguous(id) && left.ids.has(id) && right.ids.has(id);
  }
  return [
    ...left.rows.map(a=>pair(a,unique(a.id)?right.ids.get(a.id!)![0]:undefined)),
    ...right.rows.filter(b=>!unique(b.id)).map(b=>pair(undefined,b)),
  ];
}

export function assessBatch(pairs:BatchPair[],rule:JsonPolicy=defaultPolicy) {
  // A single-example optional ID is local to that one comparison. Never carry
  // an exemption over to another task simply because its row number matches.
  const shared={...rule,optional:[]};
  const rows=pairs.map(item=>{
    const result=item.checks && previewChecks(item.checks,shared,"complete");
    const status:Exclude<State,"graded">|"pass"|"fail"=item.state==="graded" ? (result?.trial==="pass" ? "pass" : "fail") : item.state;
    return {...item,status,result};
  });
  const expected=rows.filter(r=>r.expected).length;
  const reviewed=rows.filter(r=>r.result).length;
  return {rows,counts:{
    expected,reviewed,
    baselinePassed:rows.filter(r=>r.result?.base==="pass").length,
    trialPassed:rows.filter(r=>r.status==="pass").length,
    missing:rows.filter(r=>r.state==="missing").length,
    extra:rows.filter(r=>r.state==="extra").length,
    duplicate:rows.filter(r=>r.state==="duplicate").length,
    invalid:rows.filter(r=>r.state==="invalid").length,
    partial:rows.filter(r=>r.state==="partial").length,
    error:rows.filter(r=>r.state==="error").length,
  }};
}

export const batchFilters=["attention","changed","fail","pass","missing","extra","duplicate","invalid","partial","error","all"] as const;
export type BatchFilter=typeof batchFilters[number];
export type BatchAnalysis=ReturnType<typeof assessBatch>;
export function batchView(analysis:BatchAnalysis,filter:BatchFilter) {
  return analysis.rows.filter(row=>{
    if (filter==="all") return true;
    if (filter==="attention") return row.status!=="pass";
    if (filter==="changed") return row.result && row.result.trial!==row.result.base;
    return row.status===filter;
  });
}
export function batchSummary({counts}:BatchAnalysis) {
  const {expected,reviewed,baselinePassed,trialPassed,missing,extra,duplicate,invalid,partial,error}=counts;
  return {schema:"studio.json-lines-counts.v1",expected,reviewed,baselinePassed,trialPassed,missing,extra,duplicate,invalid,partial,error};
}
