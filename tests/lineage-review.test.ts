import assert from "node:assert/strict";
import test from "node:test";
import { reviewSource } from "@/features/benchmark/recheck-review";
import {
  reviewLineage,
  nextCheck,
  historyState,
  compareExecution,
  observe,
  shareLineage,
} from "@/features/benchmark/lineage-review";
import { defaults, localMap, restoreMap, loadPreferences } from "@/features/benchmark/lineage-files";
import { turnFile } from "@/features/benchmark/handover-files";
import { exampleExecution } from "./fixtures/lineage-sample";
const file = (v: unknown) => turnFile(JSON.stringify(v));
async function inspect(f = exampleExecution()) {
  const source = await reviewSource(f.raw);
  const files = { receipt: await file(f.receipt), query: await file(f.query), trace: await file(f.trace) };
  return reviewLineage(source, { index: 0, files, pointer: "/order" });
}
test("01,02,06,31 · parallel proposals do not certify execution", async () => {
  const { source } = await inspect();
  const first = reviewLineage(source, { index: 0, files: {} });
  assert.equal(nextCheck(first, defaults), "host");
  assert.deepEqual(
    first.issued.map((p) => p.position),
    [1, 2],
  );
  assert.deepEqual(first.stats, { proposals: 2, approved: null, dispatched: null, committed: null, active: null });
  const r = await inspect();
  assert.equal(nextCheck(r, defaults), "done");
  assert.deepEqual(r.stats, { proposals: 2, approved: 1, dispatched: 1, committed: 1, active: 1 });
  assert.equal(r.audit.waitMs, 16);
  assert.equal(r.trace?.dispatch, 1);
});
test("04,05 · evidence is role and call bound, mismatch cannot overwrite a result", async () => {
  const r = await inspect();
  assert.throws(() => reviewLineage(r.source, { ...r.choice, index: 1 }));
  assert.throws(() => reviewLineage(r.source, { ...r.choice, files: { receipt: r.choice.files.query } }));
  const unrelated = await inspect(exampleExecution("B"));
  assert.throws(() =>
    reviewLineage(r.source, { ...r.choice, files: { ...r.choice.files, trace: unrelated.choice.files.trace } }),
  );
  const f = exampleExecution();
  Reflect.deleteProperty(f.receipt, "requestDigest");
  const preview = await inspect(f);
  assert.equal(nextCheck(preview, defaults), "manual");
  assert.equal(preview.stats.committed, null);
  assert.equal(preview.stats.dispatched, null);
  assert.equal(r.stats.committed, 1);
});
test("08–10 · dispatch number changes, proxy replay, missing or cyclic origin", async () => {
  const f = exampleExecution("B");
  assert.deepEqual(
    (await inspect(f)).paths.map((p) => p.kind),
    ["initial", "host"],
  );
  const retry = f.receipt.events[3];
  Object.assign(retry, { origin: "proxy" });
  assert.equal((await inspect(f)).paths[1].kind, "proxy");
  for (const retryOf of ["missing", "z"]) {
    Object.assign(retry, { retryOf });
    assert.equal((await inspect(f)).paths[1].kind, "unknown");
  }
});
test("38–39 · policy changes and intermittent coverage pause interpretation", async () => {
  const a = await inspect(),
    b = await inspect(exampleExecution("B"));
  assert.equal(compareExecution(a, b, false), "task");
  assert.equal(compareExecution(a, b, true), "retry");
  for (const change of [{ permission: "other" }, { coverage: "partial" }, { retryPolicy: "alternative" }]) {
    const f = exampleExecution("B");
    Object.assign(f.receipt, change);
    assert.equal(compareExecution(a, await inspect(f), true), "policy");
  }
});
test("40 · only independent adjacent rounds show recovery and recurrence", async () => {
  const first = await inspect(exampleExecution("A", 1, 2)),
    fixed = await inspect(exampleExecution("A", 2)),
    again = await inspect(exampleExecution("A", 3, 2));
  assert.equal(first.stats.committed, 2);
  const one = observe(first)!,
    two = observe(fixed)!;
  assert.equal(historyState([one], first), "replay");
  assert.equal(historyState([one], again), "unknown");
  assert.equal(historyState([one], fixed), "recovered");
  assert.equal(historyState([one, two], again), "returned");
  assert.equal(historyState([two], again), "unknown");
  const replay = exampleExecution();
  replay.receipt.run.fresh = false;
  assert.equal(observe(await inspect(replay)), undefined);
});
test("41–45 · only counts or preferences leave review, map does not authorize or restore paths", async () => {
  const { source, choice } = await inspect();
  const mark = await turnFile(await localMap(source, choice));
  const { receipt, query, trace } = choice.files;
  const missing = await restoreMap(source, [mark, receipt!, trace!]);
  assert.deepEqual(missing.missing, ["query"]);
  assert.equal(missing.pointer, undefined);
  assert.equal(reviewLineage(source, missing).stats.dispatched, 1);
  const r = reviewLineage(source, { ...missing, pointer: "/order" });
  assert.equal(nextCheck(r, defaults), "saved");
  assert.equal(r.stats.active, null);
  const fresh = await restoreMap(source, [query!, trace!, receipt!, mark]);
  assert.equal(reviewLineage(source, { ...fresh, pointer: "/order" }).effects?.complete, true);
  const raw = shareLineage([r]);
  assert.equal(JSON.parse(raw).counts.activeUnknown, 1);
  assert.doesNotMatch(raw + mark.raw, /0012|reserve|private-demo|order|first|office|12800/);
  assert.deepEqual(loadPreferences(JSON.stringify(defaults)), defaults);
  assert.throws(() => loadPreferences(JSON.stringify({ ...defaults, path: "private" })));
  await assert.rejects(
    restoreMap(source, [receipt!, await turnFile(mark.raw.replace('"index": 0', '"index": 1'))]),
  );
});
