import assert from "node:assert/strict";
import test from "node:test";
import { loadRecovery } from "../features/benchmark/load-recovery";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import { loadReportPayload, type LocalLoad } from "../features/benchmark/local-load";
import { planLoad } from "../scripts/local-load-plan";
import { interruptedWarmup, loadFixture, oldLoad } from "./fixtures/local-load";

function review(report: LocalLoad) {
  return loadRecovery(parseLocalLoad(JSON.stringify(loadReportPayload(report))))!;
}

test("6.25 · separate preflight, warmup, level boundary and in-flight failures",()=>{
  const r=interruptedWarmup();
  assert.equal(review(r).phase,"warm");
  assert.deepEqual(review(r).errors.map(e=>e.outcome),["timeout"]);
  assert.equal(review(r).warmFailed,1);
  assert.equal(review(r).sent,0);
  assert.equal(review(r).unsent,8);
  r.warmup=[];
  r.status="budget";
  assert.equal(review(r).phase,"before");
  r.plan.warmups=0;
  assert.equal(review(r).phase,"beforeLevel");
  r.batches.push(loadFixture().batches[0]);
  const gap=review(r);
  assert.equal(gap.phase,"between");
  assert.equal(gap.width,2);
  assert.equal(gap.sent,4);
  assert.equal(gap.unsent,4);
  assert.equal(gap.failed,0);
  assert.equal(gap.planned,8);
});

test("6.25 · simultaneous failures keep their positions and trigger a full level preview, never a single-item refill",()=>{
  const r=loadFixture();
  r.status="failed";
  const batch=r.batches[1];
  batch.rows=batch.rows.slice(0,2).map((row,i)=>({
    ...row,firstMs:null,visibleMs:null,tokens:null,outcome:i ? "timeout" : "busy",
  }));
  const out=review(r);
  assert.equal(out.phase,"during");
  assert.deepEqual(out.errors.map(e=>e.index),[0,1]);
  assert.deepEqual([out.sent,out.failed,out.unsent,out.planned],[6,2,2,8]);
  const run=planLoad(out.preview.split(" ").slice(2));
  assert.equal(run.dry,true);
  assert.equal(run.model,"MODEL_ID");
  assert.equal(run.service,r.service);
  assert.deepEqual(run.plan,{...r.plan,widths:[2]});
  assert.equal(out.maxCalls,5);
  assert.doesNotMatch(out.preview,/a{64}|b{64}|[><]/);
});

test("6.25 · completed and legacy receipts cannot offer an interrupted-level retry",()=>{
  assert.equal(review(loadFixture()),null);
  assert.equal(loadRecovery(parseLocalLoad(JSON.stringify(oldLoad()))),null);
});
