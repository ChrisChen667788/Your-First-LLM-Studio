import assert from "node:assert/strict";
import test from "node:test";
import { example } from "@/features/agent/finding-example";
import { locate, redactColumn } from "@/features/agent/locate-engine";
import {
  applyBatch,
  batchPreview,
  cluesFrom,
  costs,
  fresh,
  invalidateSource,
  isChecked,
  noCosts,
  planReview,
  prepareEntry,
  putSpot,
  requiredCalls,
  selected,
  undoBatch,
  type Part,
  type Spot,
} from "@/features/agent/locate-review";
import {
  bookKey,
  checkpoint,
  aggregate,
  parsePrefs,
  defaultPrefs,
  saveBook,
  readBook,
  resume,
} from "@/features/agent/locate-memory";

const from = example("B", "M5", "b"),
  m = from.sheet.marks[1],
  clues = cluesFrom(m);
const target = { side: "b", branch: "M5" } as const;
function full(id = "s1", text = "Status,Qty,ID,Unit,Group\n已确认,10,0012,kg,甲仓") {
  const p: Part = { kind: "table", role: "final", id, text, target };
  p.mapping = Object.fromEntries(locate([p], {}).columns.map((c) => [c.id, c.suggested ?? "ignore"]));
  return p;
}
const page = full(),
  result = locate([page], clues),
  [i] = result.items;
const check = { object: true, source: true, rules: true, use: true, explanation: true, row: true };
const confirmed: Spot = { ...selected(i), source: "F7", checked: check, action: "none" };
const seed = { issue: "status", sample: true, missingAnswers: 0, changedSource: false } as const;
test("01–05 · no answer or private identifier silently added, no duplicate missing request per section", () => {
  assert.deepEqual(clues, { key: "0012", group: "甲仓", unit: "kg" });
  assert.deepEqual(cluesFrom({ ...m, field: "12", value: "12" }), clues);
  assert.deepEqual(requiredCalls([page, full("s2")], target, false, false), []);
  assert.deepEqual(requiredCalls([page], target, true, false), [{ side: "a", round: "first" }]);
  const later = { ...target, branch: "M6" } as const;
  const wrong = { ...page, target: { ...target, branch: "F8" } } as const;
  assert.deepEqual(requiredCalls([page, wrong], later, false, true), [{ side: "b", round: "follow" }]);
  assert.equal(requiredCalls([page, { ...page, target: later }], later, false, true).length, 0);
});
test("26–27 · accept positions only, rebase page offsets and withhold any grade or inherited receipt", () => {
  const note = { ...page, id: "1", kind: "body", text: "说明", mapping: undefined } as const;
  const next = prepareEntry([note, page], { [i.id]: confirmed }, target, "new", 2)!;
  const [a] = next.sheet.marks;
  assert.equal(next.raw.slice(a.start, a.end), "已确认,10,0012,kg,甲仓");
  assert.deepEqual(
    [a.use, a.polarity, a.source, a.value, a.receipt, next.sources, next.sameInput],
    ["unknown", "unknown", undefined, "", undefined, [], false],
  );
  assert.equal(next.sheet.ending, "unknown");
  assert.equal(prepareEntry([page], { x: { ...confirmed, end: 2000 } }, target, "new", 2), undefined);
  assert.equal(prepareEntry([page], { x: confirmed }, target, "", 2), undefined);
});
test("28–29 · undo only unchanged auto locations. A targeted manual edit survives", () => {
  const work = applyBatch(fresh(), result.items);
  assert.deepEqual(batchPreview(result.items, work, false), []);
  assert.equal(work.spots[i.id].method, "batch");
  assert.deepEqual(undoBatch(work), fresh());
  const altered = putSpot(work, i.id, { ...confirmed, method: "manual" });
  const held = undoBatch(altered);
  assert.equal(held.conflict, true);
  assert.deepEqual(undoBatch(held, true).spots, altered.spots);
  for (const changed of [
    { ...page, role: "example" as const },
    { ...page, truncated: true },
    { ...page, mapping: undefined },
  ]) {
    const r = locate([changed], clues);
    assert.equal(batchPreview(r.items, fresh(), r.truncated).length, 0);
  }
});
test("30–32 · reselect the exact same authorized scope after restart. Do not restore proofs", async () => {
  const x = await checkpoint(from, m, "period2", target, [page], clues, result.items, {
    spots: { [i.id]: confirmed },
  });
  assert.doesNotMatch(JSON.stringify(x), /period2|甲仓|F7|0012，|Status|已确认/);
  const reload = full("s18");
  const rows = locate([reload], clues).items;
  const again = await checkpoint(from, m, "period2", target, [reload], clues, rows, fresh());
  assert.equal(resume(x, again, rows)?.work.spots[rows[0].id].checked, undefined);
  assert.equal(resume(x, again, rows)?.work.spots[rows[0].id].method, "single");
  for (const ctx of ["period1", "period3"]) {
    const other = await checkpoint(from, m, ctx, target, [reload], clues, rows, fresh());
    assert.equal(resume(x, other, rows), undefined);
  }
  assert.equal(resume({ ...x, skipped: [0] }, again, rows), undefined);
  assert.equal(resume({ ...x, accepted: [1] }, again, rows), undefined);
  assert.ok(isChecked(confirmed, false));
  assert.ok(!isChecked(confirmed, true));
});
test("33–35 · isolate replaced evidence, stale rationale and claims about prohibited operations", () => {
  const work = {
    spots: {
      one: confirmed,
      two: { ...confirmed, page: "s2" },
      three: { ...confirmed, page: "s3", source: "F8" },
    },
  };
  const next = invalidateSource(work, "F7");
  assert.equal(next.spots.three, work.spots.three);
  assert.equal(planReview(result, next, seed).stale, 2);
  for (const action of ["claim", "proposal", "executed"] as const) {
    const x = { ...confirmed, action };
    assert.ok(!isChecked(x, false));
    assert.equal(planReview(result, { spots: { [i.id]: x } }, seed).actions, 1);
  }
});
test("36–40 · separate actions from observations, missing time and safety issues bar savings", () => {
  const a = planReview(result, { spots: { [i.id]: confirmed, two: confirmed } }, seed);
  assert.equal(a.seed.accepted, 1);
  assert.equal(a.seed.highRisk, 1);
  assert.equal(costs(noCosts()).delta, undefined);
  const c = { setup: "4", review: "0", whole: "1.2", missed: "0", misplaced: "0", forbidden: false };
  assert.equal(costs(c).delta, 1.2);
  assert.equal(a.aligned, 1);
  assert.equal(costs({ ...c, misplaced: "" }).delta, undefined);
  assert.equal(costs({ ...c, misplaced: "1" }).unsafe, true);
  assert.equal(costs({ ...c, misplaced: "-1" }).unsafe, true);
  assert.equal(costs({ ...c, reread: "0" }).reread, 0);
  const d = locate([full("s1", page.text + "\n待核,10,0012,kg,甲仓")], clues);
  const second = d.items.find((j) => j.id !== i.id)!;
  assert.ok(
    planReview(d, { spots: { [i.id]: confirmed, [second.id]: selected(second, "skip") } }, seed).seed
      .pending > 0,
  );
  assert.equal(costs({ ...c, review: "2" }).delta, -0.8);
  for (const extra of [
    { missed: "1" },
    { missed: "" },
    { missed: "-1" },
    { whole: "NaN" },
    { review: "" },
    { forbidden: true },
  ])
    assert.equal(costs({ ...c, ...extra }).delta, undefined);
});
test("36 · unrelated additions, changed sources and unreviewed evidence cannot authorize a retest", () => {
  const r = locate([full("s1", page.text + "\n待核,10,0013,kg,甲仓")], clues);
  const other = r.items.find((x) => x.extra)!;
  const x = planReview(
    r,
    { spots: { [i.id]: selected(i, "skip"), [other.id]: { ...confirmed, ...selected(other) } } },
    seed,
  );
  assert.deepEqual([x.seed.accepted, x.seed.unmatched], [0, 1]);
  assert.equal(planReview(result, { spots: { [i.id]: selected(i) } }, seed).seed.pending, 1);
  assert.equal(
    planReview(result, { spots: { [i.id]: confirmed } }, { ...seed, changedSource: true }).seed.pending,
    1,
  );
  assert.equal(planReview(result, { spots: { [i.id]: confirmed } }, seed).seed.pending, 0);
});
test("41,45 · reject unknown, duplicate, personal or malformed settings before import", () => {
  const data = JSON.stringify(defaultPrefs());
  assert.deepEqual(parsePrefs(data), defaultPrefs());
  for (const bad of [
    data.replace("{", '{"work":"/private",'),
    data.replace("{", '{"area":"table",'),
    data.replace("body", "secret unit"),
    data.repeat(6),
    data.replace("key", "group"),
    "null",
  ]) {
    assert.equal(parsePrefs(bad), undefined);
  }
});
test("42–44 · concurrent scope changes, removal, sparse groups and no retained labels", async () => {
  const saved = await checkpoint(from, m, "binding", target, [page], clues, result.items, fresh());
  const key = await bookKey("my job");
  let raw: string | null = null;
  const store = {
    getItem: () => raw,
    setItem: (_: string, v: string) => {
      raw = v;
    },
  };
  assert.ok(saveBook(store, key, undefined, saved));
  assert.ok(!saveBook(store, key, undefined, { ...saved, roles: ["draft"] }));
  assert.deepEqual(readBook(raw)[key].roles, ["final"]);
  assert.ok(saveBook(store, key, undefined, undefined));
  assert.deepEqual(readBook(raw), {});
  assert.throws(() => readBook(JSON.stringify({ [key]: { ...saved, text: "private" } })));
  const rows = Object.fromEntries(
    Array.from({ length: 9 }, (_, n) => [
      n,
      { ...saved, quality: (["clear", "errors", "missing"] as const)[n % 3] },
    ]),
  );
  assert.deepEqual(aggregate(rows), { clear: "3–9", errors: "3–9", unknown: "3–9" });
  delete rows["0"];
  assert.equal(aggregate(rows), undefined);
  const redacted = redactColumn(page, result.columns.find((v) => v.suggested === "group")!.id);
  assert.doesNotMatch(redacted.text, /甲仓|Group/);
  assert.equal(redacted.mapping, undefined);
});
