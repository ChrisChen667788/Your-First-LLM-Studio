import assert from "node:assert/strict";
import test from "node:test";
import { sourcePages, answerSheet } from "./fixtures/whole-delivery";
import { defaultRules, type Manifest } from "@/features/agent/batch-types";
import { parseBatch } from "@/features/agent/batch-scope";
import {
  compareBatch,
  freshPair,
  emptySubmission,
  validCost,
  versionChanges,
  affectedBy,
  equalAmountPairs,
  projectCorrection,
  type Snapshot,
  type Submission,
} from "@/features/agent/batch-review";
import {
  rememberBatch,
  manifestKey,
  reconnect,
  revokedScope,
  checkTarget,
  batchRecord,
  batchBands,
  scopeDelta,
} from "@/features/agent/batch-record";
import type { Note } from "@/features/agent/basis-record";
function sheet(): Snapshot {
  const manifest: Manifest = {
    pageIndex: sourcePages.map((_, i) => ({ page: "p" + (i + 1), table: "private", number: i + 1 })),
    rows: sourcePages.flatMap((csv, i) => parseBatch(csv, "p" + (i + 1))),
    complete: true,
    excluded: [],
  };
  return { manifest, rules: defaultRules(), required: { critical: [], must: [] } };
}
function reply(k: "a" | "b", text = answerSheet(k)): Submission {
  const blank = emptySubmission();
  return {
    ...blank,
    text,
    rows: parseBatch(text, k),
    linked: true,
    timing: "same",
    form: { ...blank.form, linked: true, finish: "complete", all: true },
    labor: k === "a" ? "50" : "35.5",
  };
}
const pair = () => ({ a: reply("a"), b: reply("b") });
test("18, 20, 36, 40, 46 · equal totals, four expected, three covered. No cancellation or multiple penalties", () => {
  const scope = sheet(),
    p = pair(),
    r = compareBatch(scope, p, true);
  assert.equal(r.a.status, "pass");
  assert.equal(r.b.status, "fail");
  assert.deepEqual(r.b.audit.missing, ["p2r1"]);
  assert.deepEqual(r.b.audit.repeated, ["br3"]);
  assert.equal(r.b.covered.size, 3);
  assert.deepEqual(
    r.b.audit.groups.map((g) => [g.expected?.value, g.actual?.value, g.status]),
    [
      ["20", "28", "fail"],
      ["10", "2", "fail"],
    ],
  );
  assert.deepEqual(
    [r.b.audit.total.status, r.decision, r.included.length, r.failures, r.net, r.retries],
    ["pass", "keep", 4, 1, 14.5, []],
  );
  assert.deepEqual(affectedBy(scope.manifest, ["p2r1", "p2r1"]), {
    groups: ["乙仓"],
    pages: ["p2"],
    total: true,
  });
  assert.equal(equalAmountPairs(scope.manifest, p.b, r.b.audit)[0].matches[0].key, "0013");
  assert.deepEqual(r.pending, ["甲仓", "乙仓"]);
});
test("19 · multiset changes do not turn later edits into historical failures", () => {
  const s = sheet(),
    m = s.manifest,
    p = pair();
  const prev = { ...m, rows: [...m.rows, m.rows[0]] };
  const delta = versionChanges(prev, {
    ...m,
    rows: [...m.rows].reverse().map((x) => (x.key === "0014" ? { ...x, key: "0016" } : x)),
  });
  assert.deepEqual(
    delta.deleted.map((x) => x.key),
    ["0014", "0012"],
  );
  assert.deepEqual(
    delta.added.map((x) => x.key),
    ["0016"],
  );
  p.b.timing = "earlier";
  const r = compareBatch(s, p, true);
  assert.deepEqual(
    [r.decision, r.net, r.failures, r.b.status, r.retries],
    ["wait", undefined, 0, "unknown", ["b"]],
  );
});
test("36–37 · block only confirmed critical violations. Missing inputs cannot convict a model", () => {
  const s = sheet(),
    p = pair();
  for (const id of ["p2r1", "p1r2"]) {
    s.required.critical = [id];
    assert.equal(compareBatch(s, p, true).decision, "block");
    assert.equal(compareBatch(s, p, false).decision, "wait");
  }
  s.required = { critical: [], must: ["乙仓"] };
  assert.equal(compareBatch(s, p, true).decision, "block");
  p.b.linked = false;
  assert.equal(compareBatch(s, p, true).decision, "wait");
  p.b.linked = true;
  p.b.form = { ...p.b.form, all: false, actual: "p1r1 p1r2", receipt: "rejected", refused: "p2" };
  const r = compareBatch(s, p, true);
  assert.deepEqual(
    [r.b.risk, r.b.status, r.included.length, r.decision, r.net, r.retries],
    ["unknown", "fail", 2, "supply", undefined, ["b"]],
  );
});
test("38 · projecting either correction in isolation exposes the hidden 8 kg residual without a new run", () => {
  const s = sheet(),
    p = pair(),
    before = structuredClone(p),
    r = compareBatch(s, p, true);
  for (const [id, sub, total] of [
    ["p2r1", "10", "38"],
    ["br3", "20", "22"],
  ]) {
    const fix = projectCorrection(s, p.b, r.b, id);
    assert.equal(fix?.subtotal?.value, sub);
    assert.equal(fix?.total?.value, total);
    assert.ok(fix?.refs.includes("br7"));
  }
  assert.equal(projectCorrection(s, p.a, r.a, "p1r1"), undefined);
  assert.deepEqual(p, before);
  assert.equal(r.b.audit.total.actual?.value, "30");
});
test("39–41 · missing references remain pending for offline checks. Retries deduplicate by side", () => {
  const s = sheet(),
    p = pair();
  p.b = reply("b", answerSheet("a"));
  assert.deepEqual(compareBatch(s, p, true).pending, []);
  assert.equal(compareBatch(s, p, true).decision, "fasterB");
  s.rules.citations = true;
  const r = compareBatch(s, p, true);
  assert.deepEqual(r.retries, []);
  assert.deepEqual(r.pending, ["甲仓", "乙仓"]);
  assert.equal(r.decision, "wait");
  p.a.form.finish = "stream";
  p.a.timing = "earlier";
  p.b.form.finish = "export";
  assert.deepEqual(compareBatch(s, p, true).retries, ["a"]);
  assert.deepEqual(compareBatch(s, freshPair(), true).retries, ["a", "b"]);
  for (const cost of ["", "-1", "1e3", "0.0001", "604801", "Infinity"])
    assert.equal(validCost(cost), undefined);
  assert.equal(validCost("0"), 0);
});
test("41–42 · reselect before resuming. Page labels, work, scope and rounding affect continuity", async () => {
  const s = sheet(),
    m = s.manifest,
    n = { id: crypto.randomUUID(), target: "a".repeat(64) };
  const req = { critical: ["p2r2"], must: ["甲仓"] };
  const old = await rememberBatch("week", n, m, s.rules, req, ["乙仓"], "乙仓");
  assert.deepEqual(reconnect(m, await manifestKey("week", n, m), old), {
    ...req,
    pending: ["乙仓"],
    active: "乙仓",
  });
  const changed = { ...m, pageIndex: m.pageIndex?.map((p) => ({ ...p, number: p.number + 1 })) };
  for (const k of [
    await manifestKey("other", n, m),
    await manifestKey("week", n, changed),
    await manifestKey("week", { ...n, id: crypto.randomUUID() }, m),
  ])
    assert.equal(reconnect(m, k, old), undefined);
  assert.equal(reconnect(m, old.source, { ...old, focus: 33 }), undefined);
  assert.equal(batchRecord.safeParse({ ...old, pending: [0, 0] }).success, false);
  assert.equal(batchRecord.safeParse({ ...old, text: "private" }).success, false);
  assert.doesNotMatch(JSON.stringify(old), /仓|private|kg|p2r2/);
  const newer = await rememberBatch("week", n, m, { ...s.rules, rounding: "line" }, req, ["乙仓"]);
  assert.equal(scopeDelta([{ ...n, batch: old } as Note], [{ ...n, batch: newer } as Note]), true);
});
test("43–45 · joined rows are withdrawn transitively. Small cells and complements are suppressed", () => {
  const s = sheet(),
    m = s.manifest;
  m.rows[1].pages = ["p1", "p3"];
  const result = revokedScope(m, "p3");
  assert.deepEqual(result.groups, ["甲仓"]);
  assert.equal(result.remaining.complete, false);
  assert.deepEqual(
    result.remaining.rows.map((x) => x.key),
    ["0014", "0015", ""],
  );
  assert.doesNotMatch(JSON.stringify(result.remaining), /p1|p3|甲仓|private|"kind":"total"/);
  const seen = [{ batch: {} } as Note];
  assert.deepEqual(batchBands([seen, seen, [], [], [], []]), {});
  assert.deepEqual(batchBands([seen, seen, seen, [], []]), {});
  assert.deepEqual(batchBands([seen, seen, seen, [], [], []]), { batchReviews: "3–9" });
  assert.deepEqual(checkTarget(s.rules, { critical: ["p2r2"], must: ["乙仓"] }), {
    critical: true,
    subtotal: true,
    mode: "both",
    precision: 2,
    rounding: "unknown",
    splits: false,
    citations: false,
  });
});
