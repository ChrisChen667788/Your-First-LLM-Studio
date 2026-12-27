import test from "node:test";
import assert from "node:assert/strict";
import { loadRepeats } from "../features/benchmark/load-repeat";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import { privateLoopback } from "../features/runtime/private-loopback";
import { residentContext } from "../scripts/load-residency";
import { taskAt } from "../scripts/local-load-plan";
import { loadFixture, repeatedFixture } from "./fixtures/local-load";

function batch() {
  return parseLocalLoad(JSON.stringify(repeatedFixture())).batches[0];
}

test("6.15 · match fixed tasks against their first occurrence only, never a previous repeat or warm-up", () => {
  for (const task of ["arithmetic","json"] as const) {
    for (let i=0;i<128;i++) {
      assert.deepEqual(taskAt(i,task),taskAt(i%4,task));
      assert.notDeepEqual(taskAt(i,task),taskAt(-1,task));
    }
  }
  assert.deepEqual(loadRepeats(loadFixture().batches[0],1,350).pairs,[]);
  const b=batch();
  b.rows.push(...b.rows.slice(4).map(r => ({ ...r,index:r.index+4 })));
  const out=loadRepeats(b,3,350);
  assert.deepEqual(out.pairs.map(p=>p.kind),["lost","later","earlier","fixed","lost","later","earlier","fixed"]);
  assert.equal(out.unstable,2);
  assert.equal(out.lost,2);
  assert.equal(out.fixed,2);
  assert.equal(out.compared,8);
});

test("6.15 · failed transport, unsent tasks and scored incorrect answers remain separate",()=>{
  const b=batch();
  b.rows.splice(6);
  b.rows[5].outcome="timeout";
  const out=loadRepeats(b,2,350);
  assert.deepEqual(out.pairs.map(p=>p.kind),["lost","failure","missing","missing"]);
  assert.equal(out.failure,1);
  assert.equal(out.missing,2);
  assert.equal(out.compared,1);
  assert.equal(out.unstable,1);
  assert.equal(out.end.median,null);
});

test("6.16 · compare median paired differences only across correct pairs with matching wave size",()=>{
  const b=batch();
  const source=structuredClone(b);
  const out=loadRepeats(b,2,350);
  assert.deepEqual(out.end,{n:2,median:90});
  assert.deepEqual(out.visible,{n:2,median:0});
  assert.equal(out.later,1);
  assert.equal(out.earlier,1);
  assert.equal(loadRepeats(b,2,401).later,0);
  assert.equal(loadRepeats(b,2,401).earlier,0);
  assert.deepEqual(b,source);
  b.rows[1].visibleMs=null;
  assert.deepEqual(loadRepeats(b,2,401).visible,{n:1,median:0});
  b.width=3;
  const mixed=loadRepeats(b,2,350);
  assert.equal(mixed.differentWidth,2);
  assert.equal(mixed.earlier,0);
  assert.equal(mixed.pairs[2].kind,"unequal");
  assert.deepEqual(mixed.end,{n:1,median:200});
  assert.deepEqual(mixed.visible,{n:0,median:null});
  assert.equal(mixed.fixed,1);
});

test("Ollama context requires a single local instance with matching name, digest and bounded observed size", async ()=>{
  const revision="a".repeat(64);
  const local={ name:"selected", digest:"sha256:"+revision, context_length:32768 };
  const check=(rows:unknown)=>residentContext(rows,local.name,revision);
  assert.equal(check([{name:"other"},local]),32768);
  for(const bad of [null, [], [local,local], [{ ...local,model:"conflict" }], [{ ...local,cloud:true }],
    [{ ...local,details:{ remote_host:"other" }}], [{ ...local,digest:"b".repeat(64) }],
    ...[0,1e10,1.5,"2048",null,undefined].map(context_length => [{...local,context_length}])])
    assert.equal(check(bad),null);
  await assert.rejects(privateLoopback("http://127.0.0.1:11434/api/ps",{}),/LOCAL_SCOPE_BLOCKED/);
});
