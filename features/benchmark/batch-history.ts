import { batchLines,batchSummary,type BatchAnalysis } from "./personal-json-batch";
import { switches,type JsonPolicy } from "./personal-json-check";

export const historyBytes=2048;
export const legacySchema="studio.json-lines-counts.v1";
export const historySchema="studio.json-lines-counts.v2";
export const basicKeys=["expected","reviewed","baselinePassed","trialPassed","missing","extra","duplicate","invalid","partial","error"] as const;
export const detailedKeys=["observed","matched","baselineFailed","trialFailed","gained","lost",
  "expectedDuplicate","expectedInvalid","linkedInvalidExpected","replyInvalid","orphanDuplicate","orphanInvalid"] as const;
export const historyKeys=["expected","observed","matched","reviewed","baselinePassed","baselineFailed","trialPassed","trialFailed",
  "gained","lost","missing","partial","error","expectedDuplicate","expectedInvalid","linkedInvalidExpected","replyInvalid",
  "extra","orphanDuplicate","orphanInvalid","duplicate","invalid",...switches] as const;
export type HistoryKey=typeof historyKeys[number];
type Common=Record<typeof basicKeys[number],number>;
type Rules=Pick<JsonPolicy,typeof switches[number]>;
type Legacy=Common & {schema:typeof legacySchema};
export type History=Common & Record<typeof detailedKeys[number],number> & Rules & {schema:typeof historySchema};
export type BatchReference=Legacy|History;
export type HistoryIssue="size"|"encoding"|"format"|"version"|"counts";
export type HistoryRead={issue:HistoryIssue}|{data:BatchReference};

// Neither the input record nor optional single-example exemptions travel
// with a file. Build the projection from an explicit allowlist every time.
function rules({extras,arrays,trim,notation,keys}:Rules):Rules {
  return {extras,arrays,trim,notation,keys};
}

export function makeBatchHistory(analysis:BatchAnalysis,rule:JsonPolicy):History {
  const {rows}=analysis;
  const count=(matches:(row:typeof rows[number])=>boolean)=>rows.filter(matches).length;
  const shared=batchSummary(analysis);
  return {...shared,schema:historySchema,
    observed:count(r=>!!r.observed),
    matched:count(r=>!!r.observed&&!!r.expected),
    baselineFailed:count(r=>r.result?.base==="fail"),
    trialFailed:count(r=>r.result?.trial==="fail"),
    gained:count(r=>r.result?.base==="fail"&&r.result.trial==="pass"),
    lost:count(r=>r.result?.base==="pass"&&r.result.trial==="fail"),
    expectedDuplicate:count(r=>!!r.expected&&r.state==="duplicate"),
    expectedInvalid:count(r=>r.state==="invalid"&&r.side==="expected"),
    linkedInvalidExpected:count(r=>!!r.observed&&r.state==="invalid"&&r.side==="expected"),
    replyInvalid:count(r=>!!r.expected&&r.state==="invalid"&&r.side==="observed"),
    orphanDuplicate:count(r=>!r.expected&&r.state==="duplicate"),
    orphanInvalid:count(r=>!r.expected&&r.state==="invalid"),
    ...rules(rule),
  };
}

// v1 added duplicate and invalid entries across both sides. The missing
// distribution is not recoverable. Check only bounds implied by the totals.
function consistent(s:BatchReference) {
  if(!s.expected || s.reviewed<s.baselinePassed || s.reviewed<s.trialPassed) return false;
  const known=s.reviewed+s.error+s.partial;
  const unknown=s.expected-known-s.missing;
  const unmatched=s.extra+s.duplicate+s.invalid-unknown;
  if(unknown<0 || unmatched<s.extra || known+unmatched>batchLines ||
    s.expected-s.missing+unmatched<1) return false;
  if(s.schema===legacySchema)return true;
  return s.observed>0 &&
    unknown===s.expectedDuplicate+s.expectedInvalid+s.replyInvalid &&
    s.linkedInvalidExpected<=s.expectedInvalid &&
    s.matched===known+s.linkedInvalidExpected+s.replyInvalid &&
    s.observed===s.matched+unmatched &&
    s.duplicate===s.expectedDuplicate+s.orphanDuplicate &&
    s.invalid===s.expectedInvalid+s.replyInvalid+s.orphanInvalid &&
    s.baselinePassed+s.baselineFailed===s.reviewed &&
    s.trialPassed+s.trialFailed===s.reviewed &&
    s.trialPassed===s.baselinePassed+s.gained-s.lost &&
    s.lost<=s.baselinePassed && s.gained<=s.baselineFailed &&
    (!s.gained || s.extras || s.arrays || s.trim) &&
    (!s.lost || s.notation || s.keys);
}

export function readBatchHistory(text:string):HistoryRead {
  if(!text || text.length>historyBytes || new TextEncoder().encode(text).length>historyBytes) return {issue:"size"};
  try {
    const source=text.replace(/^\uFEFF/,"");
    const raw:unknown=JSON.parse(source);
    // Fixed v1/v2 tokens contain no whitespace. A round trip also rules out
    // repeated/escaped keys and numeric literals that would round to integers.
    if(!raw || typeof raw!=="object" || Array.isArray(raw) ||
      JSON.stringify(raw)!==source.replace(/[ \t\r\n]/g,"") || !Object.hasOwn(raw,"schema")) return {issue:"format"};
    const data=raw as BatchReference;
    if(data.schema!==historySchema && data.schema!==legacySchema)return {issue:"version"};
    const required=data.schema===legacySchema?basicKeys:historyKeys;
    if(Object.keys(data).length!==required.length+1 || !required.every(k=>Object.hasOwn(raw,k))) return {issue:"format"};
    if(data.schema===historySchema && !switches.every(k=>typeof data[k]==="boolean"))return {issue:"format"};
    function valid(n:number,max=batchLines){return Number.isSafeInteger(n)&&n>=0&&n<=max;}
    if(!basicKeys.every(k=>valid(data[k],k==="duplicate"||k==="invalid"?2*batchLines:batchLines)) ||
      (data.schema===historySchema && !detailedKeys.every(k=>valid(data[k]))) || !consistent(data))return {issue:"counts"};
    return {data};
  } catch {return {issue:"format"};}
}

export async function openBatchHistory(file:Blob):Promise<HistoryRead>{
  if(!file.size||file.size>historyBytes)return {issue:"size"};
  try {
    const bytes=await file.arrayBuffer();
    return readBatchHistory(new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes));
  } catch {return {issue:"encoding"};}
}

export function writeBatchHistory(analysis:BatchAnalysis,policy:JsonPolicy,legacy=false) {
  const source=JSON.stringify(legacy?batchSummary(analysis):makeBatchHistory(analysis,policy),null,2);
  if("issue" in readBatchHistory(source))throw Error("Inconsistent batch");
  return source;
}

export function historyValue(s:BatchReference,k:HistoryKey) {
  return Object.hasOwn(s,k)?(s as History)[k]:undefined;
}
export function compareBatchHistory(current:History,other:BatchReference) {
  const changed=historyKeys.filter(k=>historyValue(other,k)!==undefined&&current[k]!==historyValue(other,k));
  const changedRules=other.schema===legacySchema?null:switches.filter(k=>current[k]!==other[k]);
  return {changed,changedRules,differentDenominator:current.expected!==other.expected,differentCoverage:current.reviewed!==other.reviewed};
}

export function historyRule(ref:BatchReference):JsonPolicy|undefined {
  return ref.schema===historySchema?{...rules(ref),optional:[]}:undefined;
}
