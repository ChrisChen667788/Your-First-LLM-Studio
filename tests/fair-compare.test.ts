import assert from "node:assert/strict";
import test from "node:test";
import { A1, B1, B2, B3, attempt, chat, original } from "./fixtures/fair-case";
import { readTrace } from "@/features/agent/fair-source";
import {
  type Grant,
  type Pair,
  annotate,
  balance,
  chain,
  cover,
  differ,
  investigate,
  outline,
  referenced,
  reselect,
  share,
  suggest,
  without,
} from "@/features/agent/fair-compare";
const guard = { task: true, identical: false, partial: false, sample: false };
const grant = (reply: string, ...data: unknown[]): Grant => {
  const rows = readTrace(chat(...data));
  const index = rows.findIndex((r) => r.reply === reply);
  return { rows, index, manual: false, collision: false, method: rows[index].method, complete: true };
};
const a = grant("a1", A1),
  b = grant("b3", B1, B2, B3, B3),
  first = grant("b1", B1, B2, B3);
const check = (pair: Pair) => investigate(pair, "first", 1, guard);
test("01–05,39–40,43–45 · no implicit grants, no attribution or leak from an incomplete pair", () => {
  assert.deepEqual(check({}).reasons, ["input"]);
  assert.equal(check(without({ a, b }, "b")).comparability, "unknown");
  assert.equal(investigate({ a, b: first }, "delivery", 1, guard).comparability, "unknown");
  for (const flags of [{ identical: true }, { partial: true }, { task: false }])
    assert.equal(investigate({ a, b: first }, "first", 1, { ...guard, ...flags }).comparability, "unknown");
  const result = share(check({ a, b }), "first");
  assert.doesNotMatch(result, /LOCAL_ONLY|甲仓|0012|M6|req-|a1|deliveredMs|temperature|startMs|token|hash/u);
  assert.equal(JSON.parse(result).counts[1].failed, 1);
});
test("16–19 · draft, clarification, extra exchange and answer leakage remain distinct", () => {
  const r = b.rows[2];
  assert.equal(r.layers.actual![1].note, "correction");
  assert.equal(outline(b).attempts[2].clarifications, 1);
  assert.ok(check({ a, b }).reasons.includes("materials"));
  const asked = annotate(r, "actual", 1, "asked");
  assert.equal(asked.layers.actual![1].note, "asked");
  assert.equal(r.layers.actual![1].note, "correction");
  for (const n of ["hint", "answer", "annotation"] as const) {
    const row = annotate(first.rows[0], "actual", 0, n);
    assert.ok(check({ a, b: { ...first, rows: [row] } }).reasons.includes("leak"));
  }
  const v = grant("b1", { ...B1, judge: "hint", draft: [{ ...original[0], content: "edited" }] });
  assert.equal(check({ a, b: v }).comparability, "same");
  assert.equal(v.rows[0].layers.sent![0].text, original[0].content);
});
test("21–25 · relative order, duplicate content, line endings and opaque placeholders", () => {
  const x = a.rows[0].layers.actual![0],
    y = { ...x, text: "乙仓" },
    z = { ...x, text: "file", hidden: true };
  assert.deepEqual(differ([x, y], [y, x]).moves, [
    { from: 0, to: 1 },
    { from: 1, to: 0 },
  ]);
  assert.equal(differ([x, y], [y, x]).added, 0);
  assert.equal(differ([x, x], [x]).removed, 1);
  assert.equal(differ([x, y], [{ ...x, text: x.text + y.text }]).split, true);
  const diff = differ([{ ...x, text: "a\r\nb" }], [{ ...x, text: "a\nb" }]);
  assert.ok(diff.lines && !diff.different);
  assert.equal(differ([x, z], [x, z]).opaque, true);
  for (const data of [
    [x, y],
    [y, x],
  ]) {
    const points = referenced(data, "第二份和上表");
    assert.equal(data[points[0].position! - 1], data[1]);
    assert.equal(points[1].position, 2);
  }
  assert.equal(referenced([z, y], "第二份")[0].position, undefined);
});
test("20,42 · a masked signature stays excluded until its subtotal is relevant", () => {
  const signature = { role: "user", content: "signature", note: "unrelated", group: "row" };
  const side = grant("a1", { ...A1, actual: [signature, ...original] });
  const masked = cover(side.rows[0], "actual", 0, 0, 9, true);
  assert.equal(check({ a: { ...side, rows: [masked] }, b: first }).comparability, "same");
  const retagged = annotate(masked, "actual", 1, "correction");
  assert.equal(check({ a: { ...side, rows: [retagged] }, b: first }).comparability, "same");
  assert.ok(
    check({ a: { ...side, rows: [annotate(retagged, "actual", 1, "subtotal")] }, b: first }).reasons.includes(
      "coverage",
    ),
  );
});
test("26–30 · effective budget, overrides, failure plus omission and unknown sharing", () => {
  assert.equal(balance(a.rows[0]), 1964);
  const partial = grant("a1", { ...A1, effective: {}, context_limit: 64000 });
  assert.equal(balance(partial.rows[0]), undefined);
  assert.ok(check({ a: partial, b: first }).reasons.includes("budget"));
  const def = grant("a1", {
    ...A1,
    request: {},
    effective: { ...A1.effective, output: 64, source: "default" },
  });
  assert.equal(def.rows[0].budget.source, "default");
  const bad = grant("a1", {
    ...A1,
    rejected: true,
    interrupted: true,
    actual: [{ ...original[0], omitted: true }],
  });
  assert.equal(bad.rows[0].state, "rejected");
  assert.equal(bad.rows[0].interrupted, true);
  assert.ok(["coverage", "failed"].every((k) => check({ a: bad, b: first }).reasons.some((r) => r === k)));
  assert.deepEqual(chain(b).changes, ["output"]);
  assert.equal(chain(b).updated, true);
});
test("31–35,38 · request totals, known gaps, late deliveries, editing and selection bias", () => {
  assert.deepEqual(
    outline(b).attempts.map((v) => v.status),
    ["success", "failed", "success"],
  );
  assert.equal(outline(b).requests, 3);
  assert.equal(outline(b).visible, 2);
  assert.equal(outline(b).late, 0);
  assert.equal(outline(grant("b3", B1, B3)).lower, true);
  assert.equal(outline(grant("b3", { ...B1, status: "late" }, B2, B3)).late, 1);
  assert.ok(check({ a, b: grant("b1", { ...B1, edited: true }) }).reasons.includes("edited"));
  for (const method of ["best", "unknown"] as const)
    assert.ok(check({ a, b: { ...first, method } }).reasons.includes("picked"));
  const two = grant("a2", A1, attempt("A", 2, { method: "fixed" }));
  const report = investigate({ a: two, b }, "equal", 2, guard);
  assert.ok(report.reasons.includes("limited"));
  assert.equal(report.histories.b!.failed, 1);
  assert.deepEqual(
    suggest({ a: two, b }, "equal", 2).map((x) => x.b),
    [0],
  );
});
test("36–39,46 · predeclared first attempt, ties, concealed material and reversed import", () => {
  for (const rows of [
    [B1, B2, B3],
    [B3, B2, B1],
  ]) {
    const source = { a, b: grant("b3", ...rows) };
    assert.equal(check(source).comparability, "different");
    const best = suggest(source, "first", 1);
    assert.equal(best.length, 1);
    const chosen = reselect(source, best[0]);
    assert.equal(chosen.b!.rows[chosen.b!.index].reply, "b1");
    assert.equal(check(chosen).comparability, "same");
    assert.equal(source.b.rows[source.b.index].reply, "b3");
    const masked = source.b.rows.map((r) => (r.reply === "b3" ? cover(r, "actual", 0, 2, 4, false) : r));
    assert.ok(check({ a, b: { ...source.b, rows: masked } }).reasons.includes("coverage"));
  }
  const tie = grant("b3", B1, { ...B1, response_id: "second", branch: "1" }, B2, B3);
  assert.equal(suggest({ a, b: tie }, "first", 1).length, 2);
  assert.equal(suggest({ a, b }, "delivery", 0).length, 0);
});
