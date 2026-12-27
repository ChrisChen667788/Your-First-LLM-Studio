import test from "node:test";
import assert from "node:assert/strict";
import { batchMetrics, latencyDistribution, loadDifferences, replayDeadline, type LoadRow } from "@/features/benchmark/local-load";
import { maxLoadBytes, parseLocalLoad } from "@/features/benchmark/local-load-import";
import { loadLoopback, privateLoopback } from "@/features/runtime/private-loopback";
import { planLoad, taskAt, classifyAnswer } from "../scripts/local-load-plan";
import { loadFixture, oldLoad } from "./fixtures/local-load";

test("6.0 · old reports keep missing clocks and context unknown and never imply a verified identity",()=>{
  const old = parseLocalLoad(JSON.stringify(oldLoad()));
  assert.equal(old.schema,"studio.local-load.v1");
  assert.equal(old.loadedContext,null);
  assert.equal(old.batches[0].rows[3].outcome,"unknown");
  assert.equal(batchMetrics(old.batches[0],old.plan,null).goodPerMinute,null);
  assert.ok(loadDifferences(old,loadFixture()).includes("legacy"));
  const bad = oldLoad();
  bad.batches[0].correct=4;
  assert.throws(()=>parseLocalLoad(JSON.stringify(bad)));
});

test("6.0 · loopback probes keep the private whitelist separate and reject unexpected traffic before dialing",async()=>{
  const probe = loadLoopback(1234);
  for (const path of ["http://localhost:1234/v1/models","https://127.0.0.1:1234/v1/models",
    "http://127.0.0.1:1235/v1/models","http://127.0.0.1:1234/v1/models?next=1","http://127.0.0.1:1234/api/pull"]) {
    await assert.rejects(probe(path,{}), /Invalid local probe/);
  }
  await assert.rejects(privateLoopback("http://127.0.0.1:1234/v1/models",{}),/LOCAL_SCOPE_BLOCKED/);
  assert.throws(()=>loadLoopback(80));
});

test("6.1 · bound synthetic request counts and reject ambiguous recipes before discovery",()=>{
  const input = ["ollama","fixture"];
  for(const opts of [
    ["--widths","1,1"],["--widths","2,1"],["--widths","1,5"],["--port","8000"],["--workload","custom"],
    ["--warmups","5"],["--warmups","-1"],["--rounds","0"],["--rounds","33"],["--rounds","1","--rounds","2"],
    ["--deadline-ms","5001","--timeout-ms","5000"],["--budget-ms","1800001"],["--timeout-ms","1e5"],
    ["--format","v1","--widths","1"],["--widths","1,2,3,4","--rounds","25"],["65536"],["127.0.0.1:8000"],
  ]) assert.throws(()=>planLoad([...input,...opts]), /Invalid load options/, opts.join(" "));
  const edge = planLoad([...input,"--rounds","32","--warmups","0","--widths","1,2,4"]);
  assert.equal(edge.port,11434);
  assert.equal(edge.plan.rounds*edge.plan.widths.length*4,384);
  assert.deepEqual(taskAt(0,"arithmetic"),taskAt(4,"arithmetic"));
  assert.notEqual(taskAt(-1,"arithmetic").prompt,taskAt(0,"arithmetic").prompt);
});

test("6.2 · scoring separates wrong answers, verbosity, empty, refusal, duplicate keys and truncation",()=>{
  for(const [text,expected] of [["11","correct"],["12","value"],["11.0","format"],["Answer: 11","format"],["","empty"]]) {
    assert.equal(classifyAnswer(text,"stop",11,"arithmetic"),expected);
  }
  for(const [text,expected] of [['{"total":11}',"correct"],['{"total": 12}',"value"],['{"total": "11"}',"format"],
    ['{"total":11,"total":11}',"format"],['{"total":11.0000000000000001}',"format"],['{"total":11,"extra":1}',"format"]]) {
    assert.equal(classifyAnswer(text,"stop",11,"json"),expected);
  }
  assert.equal(classifyAnswer("11","length",11,"arithmetic"),"truncated");
  assert.equal(classifyAnswer("11","content_filter",11,"arithmetic"),"filtered");
});

test("6.2 · use observed clocks only, enforce tail sample thresholds and handle ties",()=>{
  const clocks = (n:number)=>latencyDistribution([null,...Array.from({length:n},(_,i)=>n-i)]);
  assert.deepEqual(clocks(0),{n:0,p50:null,p95:null,p99:null});
  assert.equal(clocks(19).p95,null);
  assert.equal(clocks(20).p95,19);
  assert.equal(clocks(99).p99,null);
  assert.equal(clocks(100).p99,99);
  assert.equal(clocks(100).p50,50);
  assert.equal(latencyDistribution([0,1,null,1]).p50,1);
});

test("6.2 · failed waves keep unsent slots but without a rate, peak counts overlapping intervals only",()=>{
  const fixture = loadFixture();
  const b = fixture.batches[1];
  const m = batchMetrics(b,fixture.plan);
  assert.equal(m.peak,2);
  assert.equal(m.timely,2);
  assert.equal(m.goodPerMinute,120);
  assert.equal(m.deliveredPerMinute,240);
  assert.deepEqual(replayDeadline(b,350),[2]);
  assert.equal(batchMetrics(b,fixture.plan,370).timely,3);
  assert.equal(batchMetrics(b,fixture.plan).timely,2);
  const incomplete:LoadRow[] = [b.rows[0],{...b.rows[1],outcome:"cancelled",startMs:b.rows[0].ms}];
  const x = batchMetrics({...b,rows:incomplete},fixture.plan);
  assert.equal(x.peak,1);
  assert.equal(x.unsent,2);
  assert.equal(x.failed,1);
  assert.equal(x.completed,1);
  assert.equal(x.goodPerMinute,null);
  assert.equal(x.deliveredPerMinute,null);
  assert.equal(x.end.n,1);
  assert.equal(batchMetrics({...b,rows:[{...b.rows[0],ms:0}]},fixture.plan).peak,null);
});

test("6.3 · reject excess fields, duplicate JSON keys, invalid time overlaps, mutated summaries and oversized files",()=>{
  const raw = JSON.stringify(loadFixture());
  const duplicate = raw.replace('"index":0','"index":0,"\\u0069ndex":0');
  assert.throws(()=>parseLocalLoad(duplicate));
  assert.throws(()=>parseLocalLoad(" ".repeat(maxLoadBytes)+raw));
  assert.throws(()=>parseLocalLoad(raw.replace('"completed":4','"completed":5')));
  assert.throws(()=>parseLocalLoad(raw.replace('"startMs":500','"startMs":1')));
  assert.throws(()=>parseLocalLoad(raw.replace('"startMs":500','"startMs":500,"name":"hidden"')));
  assert.throws(()=>parseLocalLoad(raw.replace('"visibleMs":20','"visibleMs":9')));
  assert.throws(()=>parseLocalLoad(raw.replace('"index":0','"index":1')));
  assert.throws(()=>parseLocalLoad(raw.replace('"status":"complete"','"status":"failed"')));
  assert.throws(()=>parseLocalLoad(raw.replace('"index":0','"index":0,"prompt":"user text"')));
  assert.throws(()=>parseLocalLoad(raw.replace('"p99":null','"p99":5')));
  assert.equal(parseLocalLoad("\uFEFF"+raw).batches.length,2);
});

test("6.3 · suppress comparison on duplicate timing, unknown artifact, changed host, plan or insufficient overlap",()=>{
  const a = parseLocalLoad(JSON.stringify(loadFixture()));
  const b = parseLocalLoad(JSON.stringify(loadFixture(10)));
  assert.deepEqual(loadDifferences(a,b),[]);
  assert.deepEqual(loadDifferences(a,{...a,measuredAt:b.measuredAt}),["duplicate"]);
  const copied = structuredClone(a);
  copied.batches[0].wallMs++;
  copied.batches[0].rows = copied.batches[0].rows.map(row => ({outcome:row.outcome,...Object.fromEntries(Object.entries(row).reverse())} as LoadRow));
  assert.deepEqual(loadDifferences(a,copied),["duplicate"]);
  assert.deepEqual(loadDifferences(a,{...b,modelKey:null,artifact:null,loadedContext:null}),["model","artifact","context"]);
  assert.deepEqual(loadDifferences(a,{...b,arch:"x64",plan:{...b.plan,rounds:2}}),["machine","plan"]);
  assert.deepEqual(loadDifferences(a,{...b,status:"failed"}),["partial"]);
  for(const r of b.batches[1].rows) r.startMs = r.index*500;
  assert.deepEqual(loadDifferences(a,b),["overlap"]);
});
