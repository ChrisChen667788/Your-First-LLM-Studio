import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadTrial, reviewedReturns } from "../features/benchmark/load-field";
import { auditBatch, inspectReceipts } from "../features/benchmark/return-audit";
import { makeFollowUp, type FollowUpResult } from "../features/benchmark/follow-up";
import type { FirstUseReceipt } from "../features/benchmark/first-use";
import { interruptedWarmup, loadFixture, oldLoad } from "./fixtures/local-load";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
const receipt = (item:unknown) => parseLocalLoad(JSON.stringify(item));
const person = ():FirstUseReceipt=>({
  schema:"studio.first-use.v1",participant:randomUUID(),kind:"participant",attempt:"first",seconds:[0,12,18,26],
  blockedAt:null,problem:"无",helped:false,outcome:"能说明缺口",
});
const respond = (result:FollowUpResult) => makeFollowUp(person(),result);
async function load(rows:unknown[]) {
  return auditBatch(await inspectReceipts(rows.map(row=>new File([JSON.stringify(row)],"test.json"))));
}

test("6.34 · four timed tasks suffice for a trial even when one answer is wrong",()=>{
  const r=loadFixture();
  r.plan.widths=[1];r.batches.splice(1);
  const single=receipt(r), stop=receipt(interruptedWarmup());
  assert.deepEqual(loadTrial([single,stop],{1:"diagnostic"}),{
    first:0, correct:3, stop:1, stage:"warm", selected:"diagnostic",
  });
  assert.equal(loadTrial([stop,single],{1:"level"}).selected,null);
  assert.equal(loadTrial([stop,single],{0:"level"}).selected,"level");
  assert.equal(loadTrial([receipt(loadFixture()),stop],{}).first,-1);
  assert.equal(loadTrial([receipt(oldLoad())],{}).stage,null);
});

test("6.34 · an exercise never becomes a follow-up, duplicates and non-opportunities do not unlock a rate",async()=>{
  const a=respond("self");
  const rows=[a,a,respond("declined"),respond("reminded"),respond("assisted"),respond("none"),respond("lost"),
    makeFollowUp({...person(),kind:"internal"},"self"),makeFollowUp({...person(),seconds:[0,1],outcome:"还没判断"},"self")];
  const batch=await load(rows);
  assert.equal(batch.duplicates.length,1);
  assert.equal(batch.opportunities.length,4);
  assert.equal(reviewedReturns(batch,batch.opportunities.map(o=>o.index),true)?.rate,null);
  for (const bad of [interruptedWarmup(),loadFixture(),makeFollowUp(a.first,"declined")])
    assert.equal(reviewedReturns(await load([...rows,bad]),[],true),null);
});

test("6.34 · require a distinct-person review for every eligible reply before counting voluntary reuse",async()=>{
  const batch=await load([respond("self"),respond("self"),respond("reminded"),respond("assisted"),respond("declined")]);
  const ids=batch.opportunities.map(o=>o.index);
  assert.equal(reviewedReturns(batch,[...ids.slice(1),ids[1]],true)?.rate,null);
  assert.equal(reviewedReturns(batch,ids,false)?.rate,null);
  assert.equal(reviewedReturns(batch,ids,true)?.rate,2/5);
});
