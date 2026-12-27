import assert from "node:assert/strict";
import test from "node:test";
import { assessBatch,pairBatch } from "../features/benchmark/personal-json-batch";
import { defaultPolicy,switches,type JsonPolicy } from "../features/benchmark/personal-json-check";
import {
  basicKeys,compareBatchHistory,historyBytes,historyKeys,historyRule,historySchema,historyValue,legacySchema,
  makeBatchHistory,openBatchHistory,readBatchHistory,writeBatchHistory,
} from "../features/benchmark/batch-history";

const lines=(...rows:string[])=>rows.join("\n");
const expected=(id:string,value="{}")=>JSON.stringify({custom_id:id,expected:value});
const answer=(id:string,value="{}",status="complete")=>JSON.stringify({custom_id:id,status,output:value});
const pairs=pairBatch(lines(
  expected("same"),expected("array","[1,2]"),expected("amount",'{"price":2.50}'),expected("value"),
  expected("missing"),expected("partial"),expected("error"),expected("dupe"),
  expected("bad","?"),expected("broken"),"{"
),lines(
  answer("broken","?"),answer("bad"),answer("dupe"),answer("dupe"),
  answer("partial","{}","partial"),answer("error","{}","error"),
  answer("array","[2,1]"),answer("amount",'{"price":2.5}'),answer("same"),answer("value","[]"),
  answer("extra"),"{"
));
const rule={...defaultPolicy,arrays:true,notation:true};
const analysis=assessBatch(pairs,rule);
const current=makeBatchHistory(analysis,rule);
const raw=writeBatchHistory(analysis,rule);
const old=writeBatchHistory(analysis,rule,true);
function read(text:string) {
  const result=readBatchHistory(text);
  assert.ok("data" in result,JSON.stringify(result));
  return result.data;
}
function malformed(overrides:Record<string,unknown>,issue="counts") {
  assert.deepEqual(readBatchHistory(JSON.stringify({...current,...overrides})),{issue});
}

test("9.0 · tell invalid expected records apart from invalid answers and absent answers",()=>{
  assert.equal(current.expected,11);
  assert.equal(current.expectedInvalid,2);
  assert.equal(current.linkedInvalidExpected,1);
  assert.equal(current.replyInvalid,1);
  assert.equal(current.missing,1);
  assert.equal(current.partial,1);
  assert.equal(current.error,1);
  assert.equal(current.expectedDuplicate,1);
  assert.equal(current.reviewed,4);
});
test("9.0 · every reply counted once including extras, ambiguous IDs and invalid lines",()=>{
  assert.equal(current.observed,12);
  assert.equal(current.matched,8);
  assert.equal(current.orphanInvalid,1);
  assert.equal(current.orphanDuplicate,2);
  assert.equal(current.extra,1);
  assert.equal(current.invalid,4);
  assert.equal(current.duplicate,3);
});
test("9.0 · gains and losses stay visible when totals do not change",()=>{
  assert.equal(current.baselinePassed,2);
  assert.equal(current.baselineFailed,2);
  assert.equal(current.trialPassed,2);
  assert.equal(current.trialFailed,2);
  assert.equal(current.gained,1);
  assert.equal(current.lost,1);
});
test("9.0 · missing, ungraded and anomalous output cannot masquerade as a pass or claimed loss",()=>{
  for(const patch of [
    {expected:12},{observed:13},{matched:7},{partial:2},{orphanDuplicate:1},{replyInvalid:2},
    {baselineFailed:0},{trialPassed:3},{gained:3,lost:3},{gained:2},{arrays:false},{notation:false},
    {linkedInvalidExpected:3,matched:10,observed:14},
  ])malformed(patch);
});
test("9.0 · both inputs at the line limit, all invalid or all conflicting, retain v1+v2",()=>{
  for(const [a,b] of [["?","?"],[expected("x"),answer("x")]]){
    const result=assessBatch(pairBatch(Array(128).fill(a).join("\n"),Array(128).fill(b).join("\n")));
    for(const legacy of [true,false]){
      const data=read(writeBatchHistory(result,defaultPolicy,legacy));
      assert.equal(data.invalid+data.duplicate,256);
      assert.equal(data.reviewed,0);
    }
  }
});
test("9.1 · the new download contains exactly the fixed counts, protocol and switches",()=>{
  assert.deepEqual(read(raw),current);
  assert.equal(current.schema,historySchema);
  assert.deepEqual(Object.keys(current).sort(),["schema",...historyKeys].sort());
  assert.equal(raw.includes("price"),false);
  assert.equal(raw.includes("custom_id"),false);
  assert.equal(raw.includes("optional"),false);
});
test("9.1 · rule, analysis and path metadata do not escape the allowlist",()=>{
  const policy={...rule,optional:[1,19],ID:"private-value"};
  const mixed={...analysis,counts:{...analysis.counts,user:"private-value"}};
  assert.equal(writeBatchHistory(mixed,policy),raw);
  assert.doesNotMatch(raw,/private-|amount|2\.50|price|broken/);
});
test("9.1 · v1 retains the combined counts and original keys",()=>{
  const legacy=read(old);
  assert.equal(legacy.schema,legacySchema);
  assert.deepEqual(Object.keys(legacy).sort(),["schema",...basicKeys].sort());
  for(const k of basicKeys)assert.equal(legacy[k],current[k]);
});
test("9.2 · enforce file size and UTF-8 before parsing, preserve a single optional BOM",async()=>{
  assert.deepEqual(await openBatchHistory(new Blob(["\uFEFF"+raw+"\r\n"])),{data:current});
  assert.deepEqual(await openBatchHistory(new Blob([new Uint8Array([0xff])])),{issue:"encoding"});
  assert.deepEqual(await openBatchHistory(new Blob(["\uFEFF\uFEFF"+raw])),{issue:"format"});
  assert.deepEqual(readBatchHistory("家".repeat(historyBytes/2)),{issue:"size"});
  assert.deepEqual(readBatchHistory(""),{issue:"size"});
  assert.deepEqual(await openBatchHistory({size:historyBytes+1} as Blob),{issue:"size"});
});
test("9.2 · no ignored properties, duplicate keys, escaped aliases, fractions or numeric rounding",()=>{
  for(const text of [
    raw.replace("{",'{"expected":3,'),raw.replace("{",'{"expec\\u0074ed":3,'),
    raw.replace('"expected": 11','"expected": 11.000000000000000000001'),
    raw.replace('"expected": 11','"expected": 11e0'),
    raw.replace("{",'{"__proto__":{},'),"[]","null","{",
  ])assert.deepEqual(readBatchHistory(text),{issue:"format"});
  malformed({schema:"studio.json-lines-counts.v3"},"version");
  malformed({notation:"false"},"format");
  malformed({keys:undefined},"format");
  malformed({reviewed:4.5});
  malformed({baselinePassed:-1});
  malformed({invalid:999});
});
test("9.2 · legacy aggregate bounds still exclude impossible claims",()=>{
  for(const patch of [{expected:129},{expected:1},{reviewed:30},{extra:128},{trialPassed:5},{duplicate:0,invalid:0}])
    assert.deepEqual(readBatchHistory(JSON.stringify({...read(old),...patch})),{issue:"counts"});
});
test("9.3 · missing v1 rules and decompositions never display as zero or count as changes",()=>{
  const legacy=read(old);
  assert.equal(historyValue(legacy,"keys"),undefined);
  assert.equal(historyValue(legacy,"gained"),undefined);
  assert.equal(historyRule(legacy),undefined);
  assert.deepEqual(compareBatchHistory(current,legacy),{changed:[],changedRules:null,differentDenominator:false,differentCoverage:false});
});
test("9.3 · report both coverage and rule changes independently",()=>{
  const other=makeBatchHistory(assessBatch(pairBatch(expected("same"),answer("same"))),defaultPolicy);
  const diff=compareBatchHistory(current,other);
  assert.equal(diff.differentCoverage,true);
  assert.equal(diff.differentDenominator,true);
  assert.deepEqual(diff.changedRules,["arrays","notation"]);
  assert.ok(diff.changed.includes("observed"));
  assert.ok(diff.changed.includes("notation"));
});
test("9.4 · all 32 rule combinations can be replayed without changing the baseline",()=>{
  for(let mask=0;mask<32;mask++){
    const trial:JsonPolicy={...defaultPolicy};
    switches.forEach((key,i)=>trial[key]=!!(mask & (1<<i)));
    const result=assessBatch(pairs,trial);
    const reused=historyRule(read(writeBatchHistory(result,trial)));
    assert.deepEqual(reused,trial);
    assert.notEqual(reused,trial);
    assert.equal(result.counts.baselinePassed,current.baselinePassed);
    assert.deepEqual(assessBatch(pairs,reused).counts,result.counts);
  }
});
test("9.4 · the reference contributes only switches even on a completely different batch",()=>{
  const other=pairBatch(expected("different","[2,1]"),answer("different","[1,2]"));
  const result=assessBatch(other,historyRule(read(raw)));
  assert.equal(result.counts.trialPassed,1);
  assert.equal(result.counts.baselinePassed,0);
  assert.equal(result.counts.expected,1);
});
