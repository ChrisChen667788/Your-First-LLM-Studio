import test from "node:test";
import {strict as assert} from "node:assert";
import {metaDifferences,parseReceiptFile,parseSumFile,totalV2} from "../features/benchmark/structured-report";
import {structuredFixture,receiptV2Fixture} from "./fixtures/structured-file";
import {pairedGuard} from "../scripts/structured-observation";
import {pairPlan} from "../features/benchmark/pair-plan";
const text=(x:unknown)=>JSON.stringify(x);
const pair=()=>[structuredFixture(),structuredFixture("B")] as const;
test("8.0 · v1 reports remain readable, with no invented metadata",()=>{
  const a=structuredFixture(), b=receiptV2Fixture();
  assert.deepEqual(parseSumFile(text(a.report)),{report:a.report,meta:null});
  assert.deepEqual(parseReceiptFile(text(b.report)),{report:b.report,meta:null});
  assert.deepEqual(metaDifferences(null,null),[]);
});
test("8.0 · exact v2 envelopes and inner reports cannot cross task families",()=>{
  const a=structuredFixture(),b=receiptV2Fixture();
  assert.deepEqual(parseSumFile(text(a)),{report:a.report,meta:a.meta});
  assert.deepEqual(parseReceiptFile(text(b)),{report:b.report,meta:b.meta});
  assert.throws(()=>parseSumFile(text(b)));
  assert.throws(()=>parseSumFile(text({...b,schema:totalV2})));
  assert.throws(()=>parseReceiptFile(text(a)));
  assert.throws(()=>parseSumFile(text({...a,schema:"studio.total-pairs.v3"})));
  a.report.rows.reverse();
  assert.throws(()=>parseSumFile(text(a)));
});
test("8.0 · reject duplicate keys, extra identity fields, deep wrappers and oversized files before projecting",()=>{
  const x=structuredFixture();
  for(const raw of [text({...x,path:"not allowed"}),text({...x,meta:{...x.meta,model:"opaque"}}),
    text(x).replace('"side":','"side":"A","side":'),text(x)+" ".repeat(65537),"[".repeat(12)+"0"+"]".repeat(12)])
    assert.throws(()=>parseSumFile(raw));
});
test("8.1 · selected catalog limits, model responses and loaded sizes are distinct",()=>{
  const guard=pairedGuard("sample"),a=structuredFixture();
  guard.catalog({model:"sample",artifactRevision:"a".repeat(64),maxContext:8192},a.meta);
  assert.equal(a.meta.catalog?.loaded,null);
  assert.equal(a.meta.catalog?.maximum,8192);
  assert.equal(a.meta.catalog?.revision,true);
  assert.doesNotMatch(text(a.meta),/sample|a{64}/);
  assert.throws(()=>guard.catalog({model:"sample",artifactRevision:"b".repeat(64),maxContext:8192},a.meta));
});
test("8.1 · loss or change of previously known quantization or loaded variant stops second run",()=>{
  for(const k of ["quantizationLabel","selectedVariant"]){
    const g=pairedGuard("one"),{meta}=structuredFixture();
    g.catalog({model:"one",[k]:"alpha"},meta);
    assert.throws(()=>g.catalog({model:"one",[k]:"beta"},meta));
    assert.throws(()=>g.catalog({model:"one"},meta));
  }
});
test("8.1 · prevent extra or missing observations even after interruption",()=>{
  const a=structuredFixture();
  a.report.rows.length=2;a.report.stopped="budget";
  assert.throws(()=>parseSumFile(text(a)));
  a.meta.observations.length=2;
  assert.equal(parseSumFile(text(a)).report.rows.length,2);
  a.meta.observations[0].mode="standard";
  assert.throws(()=>parseSumFile(text(a)));
  a.meta.observations.length=1;
  assert.throws(()=>parseSumFile(text(a)));
});
test("8.1 · reject impossible service or catalog evidence",()=>{
  const x=structuredFixture();
  x.meta.protocol="vllm";assert.throws(()=>parseSumFile(text(x)));
  x.meta.protocol="ollama"; x.meta.catalog=null;assert.throws(()=>parseSumFile(text(x)));
});
test("8.1 · a reported cut cannot turn into an otherwise valid answer",()=>{
  const a=structuredFixture(), b=receiptV2Fixture();
  a.meta.observations[0].inputCut=true;
  assert.throws(()=>parseSumFile(text(a)));
  a.meta.observations.length=0;a.report.stopped="rejected";a.meta.rejectedInput=true;
  a.report.rows.length=1;a.report.rows[0].detail=null;a.report.rows[0].outcome="rejected";
  assert.equal(parseSumFile(text(a)).meta?.rejectedInput,true);
  b.meta.observations[0].inputCut=true;
  assert.throws(()=>parseReceiptFile(text(b)));
  b.report.rows[0].grade={kind:"truncated"};
  assert.equal(parseReceiptFile(text(b)).meta?.observations[0].inputCut,true);
});
test("8.2 · the paired plan fixes two different destinations and doubles only the declared workload",()=>{
  for(const kind of ["receipt","total"] as const){
    const spec={service:"lm-studio",rounds:2,kind} as const;
    const plan=pairPlan(spec,"total-pairs-"+"c".repeat(24)+".json");
    assert.equal(plan.requests,32); assert.equal(plan.minutes,kind==="receipt"?10:6);
    assert.notEqual(plan.first,plan.second);
    assert.ok(plan.command.endsWith("--out "+plan.first+" --pair-out "+plan.second));
    assert.match(plan.command,/--format v2 --run/);
    assert.throws(()=>pairPlan(spec,"/tmp/not-allowed.json"));
  }
});
test("8.3 · linked batch and position must agree, different batches block even when settings match",()=>{
  const [a,b]=pair();
  assert.deepEqual(metaDifferences(a.meta,b.meta),[]);
  assert.deepEqual(metaDifferences(b.meta,a.meta),["order"]);
  b.meta.batch!.id="2".repeat(24);
  assert.deepEqual(metaDifferences(a.meta,b.meta),["unlinked"]);
  b.meta.batch=null;
  assert.deepEqual(metaDifferences(a.meta,b.meta),["unlinked"]);
  assert.deepEqual(metaDifferences(null,b.meta),["format"]);
  a.meta.batch=null;
  assert.deepEqual(metaDifferences(a.meta,b.meta),[]);
});
test("8.3 · distinguish loaded, maximum and effective changes, mode and protocol in one view",()=>{
  const [a,b]=pair();
  b.meta.catalog!.loaded=8192;b.meta.catalog!.maximum=65536;b.meta.protocol="lm-studio";
  b.meta.observations[0].context=1024;b.meta.observations[0].mode="thinking";
  b.meta.observations[1].mode="standard";
  b.meta.observations[2].inputCut=true;
  assert.deepEqual(metaDifferences(a.meta,b.meta),["protocol","loaded","maximum","effective","thinking","cut"]);
});
test("8.3 · unknown readings neither imply zero nor undo observed drift",()=>{
  const [a,b]=pair();
  a.meta.catalog!.loaded=null;b.meta.catalog!.maximum=null;
  for(const row of a.meta.observations)row.context=null;
  assert.deepEqual(metaDifferences(a.meta,b.meta),[]);
  b.meta.observations[0].context=2048;
  assert.deepEqual(metaDifferences(a.meta,b.meta),["effective"]);
});

test("8.19 · a new catalog entry cannot contradict earlier response evidence",()=>{
  const {meta}=structuredFixture();
  for(const conflict of [{artifactRevision:"b".repeat(64)},{quantizationLabel:"Q8_0"}]){
    const g=pairedGuard("sample");
    g.catalog({model:"sample"},meta);
    g.accept({actualModel:"sample",runtimeEvidence:{actualArtifactRevision:"a".repeat(64),actualQuantization:"Q4_0"}});
    g.accept({actualModel:"sample",runtimeEvidence:{}});
    assert.throws(()=>g.catalog({model:"sample",...conflict},meta));
  }
  const g=pairedGuard("sample");
  g.catalog({model:"sample",artifactRevision:"a".repeat(64),quantizationLabel:"Q4_0"},meta);
  g.catalog({model:"sample",artifactRevision:"sha256:"+"A".repeat(64),quantizationLabel:"q4_0",loadedContext:4096},meta);
  assert.throws(()=>g.accept({actualModel:"sample",runtimeEvidence:{actualQuantization:"q8_0"}}));
});

test("8.19 · LM Studio imports enforce the catalog's loaded context limit",()=>{
  const r=receiptV2Fixture();
  r.meta.protocol="lm-studio";
  r.meta.catalog!.loaded=16384;
  r.meta.catalog!.maximum=8192;
  assert.throws(()=>parseReceiptFile(text(r)));
});
