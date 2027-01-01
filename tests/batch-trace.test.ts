import assert from "node:assert/strict";
import test from "node:test";
import { defaultRules, type BatchRow, type Manifest } from "@/features/agent/batch-types";
import { createTrace, traceBatch, type TraceForm } from "@/features/agent/batch-trace";

function row(
  page: string,
  line: number,
  key: string,
  group: string,
  value: string,
  refs: string[] = [],
): BatchRow {
  return {
    page,
    line,
    id: page + "r" + line,
    key,
    group,
    value,
    refs,
    unit: "kg",
    order: "",
    kind: key ? "detail" : group ? "subtotal" : "total",
  };
}
const rows = [
  row("p1", 1, "0012", "甲", "12"),
  row("p1", 2, "0013", "甲", "8"),
  row("p2", 1, "0014", "乙", "8"),
  row("p2", 2, "0015", "乙", "2"),
];
const ids = rows.map((r) => r.id);
const excluded = row("p2", 9, "private", "乙", "5");
const total = row("p2", 3, "", "", "30");
const manifest: Manifest = { rows: [...rows, total], excluded: [excluded], complete: true };
const claims = [
  row("c", 1, "", "甲", "20", ids.slice(0, 2)),
  row("c", 2, "", "乙", "10", ids.slice(2)),
  row("c", 3, "", "", "30", ["@cr1", "@cr2"]),
];
const view = (patch: Partial<TraceForm> = {}, m = manifest, a = claims) =>
  traceBatch(m, a, defaultRules(), { ...createTrace(), finish: "complete", linked: true, ...patch });
test("26 · ambiguous page and excluded or remote locators remain unresolved", () => {
  for (const r of [
    "p1",
    "p2r9",
    "https://invalid.example/index",
    "file:///test",
    "@unknown",
    "abc".repeat(100),
  ]) {
    const v = view({ refs: { cr1: r } });
    assert.equal(v.citation, "unknown", r);
    assert.deepEqual(v.references[0].supported, []);
    assert.ok(v.references[0].unresolved);
    assert.doesNotMatch(JSON.stringify(v.references), /invalid\.example|private/);
  }
  assert.equal(view({}, { ...manifest, complete: false }).citation, "unknown");
});
test("27 · overlapping ranges deduplicate source members, not business amounts", () => {
  const v = view({ refs: { cr1: "p1r1 p1r1,p1r1" } });
  assert.equal(v.citation, "fail");
  assert.deepEqual(v.references[0].expected, ids.slice(0, 2));
  assert.deepEqual(v.references[0].supported, ["p1r1"]);
  assert.deepEqual(v.references[0].missing, ["p1r2"]);
  assert.deepEqual(v.references[2].missing, ["p1r2"]);
  assert.equal(view({ refs: { cr1: "p1r2 p1r1 p1r2" } }).citation, "pass");
});
test("28 · a same-quantity source from the wrong group gives no credit", () => {
  const v = view({ refs: { cr1: "p1r1 p2r1" } });
  assert.equal(v.citation, "fail");
  assert.deepEqual(v.references[0].misplaced, ["p2r1"]);
  assert.deepEqual(v.references[0].missing, ["p1r2"]);
  assert.equal(v.references[1].status, "pass");
  assert.deepEqual(claims[0].refs, ["p1r1", "p1r2"]);
});
test("29 · trace through named subtotals, handle summary-only sources and cycles", () => {
  const v = view();
  assert.equal(v.citation, "pass");
  assert.deepEqual(v.references[2].supported, ids);
  const only = view({ refs: { cr3: "p2r3" } }).references[2];
  assert.equal(only.status, "unknown");
  assert.deepEqual(only.summaries, ["p2r3"]);
  assert.equal(only.supported.length, 0);
  const loop = view({ refs: { cr1: "@cr2", cr2: "@cr1" } });
  assert.ok(loop.references.every((r) => r.cycle));
  const recursive = { ...manifest, rows: [...rows, { ...total, refs: ["p2r3"] }] };
  assert.equal(view({ refs: { cr3: "p2r3" } }, recursive).references[2].cycle, true);
  const upstream = { ...manifest, rows: [...rows, { ...total, refs: ids }] };
  assert.equal(view({ refs: { cr3: "p2r3" } }, upstream).references[2].status, "pass");
});
test("30 · a numeric error does not remove valid references", () => {
  const bad = claims.map((r) => ({ ...r, value: "999" }));
  assert.equal(view({}, manifest, bad).citation, "pass");
  assert.equal(view({ refs: { cr1: "p1r1 p2r1" } }, manifest, bad).citation, "fail");
});
test("31 · overlapping fragments and omitted stages give only the earliest confirmed interval", () => {
  const v = view({ transcribed: "p1r1 p1r2 -p2r1", retrieved: "p1r1,p1r1", actual: "p1r1 -p1r2 -p2r1" });
  assert.deepEqual(v.stage.retrieved.present, ["p1r1"]);
  assert.deepEqual(v.gaps, [
    { id: "p1r2", from: "transcribed", to: "actual", missing: ["actual"] },
    { id: "p2r1", from: "source", to: "transcribed", missing: ["transcribed", "actual"] },
    { id: "p2r2", from: "source", to: "unresolved", missing: [] },
  ]);
  assert.deepEqual(v.unknown, ["p2r2"]);
});
test("32 · page rejection requires the same attempt and explicit affected scope", () => {
  for (const p of [
    { receipt: "preview" },
    { receipt: "other" },
    { linked: false },
    { refused: "p3" },
    { receipt: "partial" },
  ] as const) {
    const v = view({ receipt: "rejected", refused: "p2", actual: "p1r1", ...p });
    assert.deepEqual(v.unknown, ids);
    assert.deepEqual(v.missing, []);
  }
  const v = view({ receipt: "rejected", refused: "p2", actual: "p1r1 p1r2" });
  assert.deepEqual(v.missing, ids.slice(2));
  assert.deepEqual(v.received, ids.slice(0, 2));
  const joint = { ...manifest, rows: [{ ...rows[0], pages: ["p1", "p2"] }, ...rows.slice(1)] };
  assert.deepEqual(view({ receipt: "rejected", refused: "p2" }, joint).missing, ["p1r1", "p2r1", "p2r2"]);
  assert.deepEqual(view({ receipt: "partial", refused: "p2r1" }).missing, ["p2r1"]);
  assert.deepEqual(view({ receipt: "rejected", refused: "p2", all: true }).unknown, ids.slice(2));
});
test("33 · answer completion cannot be inferred from received rows", () => {
  for (const finish of ["unknown", "stream", "export"] as const)
    assert.equal(view({ finish, all: true }).complete, false);
  assert.equal(view({ finish: "complete", linked: false }).complete, false);
  assert.equal(view({ finish: "complete" }).complete, true);
});
test("34 · overlapping judgments never restore coverage, original score is kept", () => {
  const v = view({ verdicts: "p1r1=1 p1r2=1 p2r1=0 p1r1=1", score: "0.876" });
  assert.deepEqual(v.judged, ids.slice(0, 3));
  assert.equal(v.score, "0.876");
  const conflict = view({ verdicts: "p1r1=1 p1r1=0 p2r1 p2r9 p1r2=" });
  assert.deepEqual(conflict.judged, ["p2r1"]);
  assert.deepEqual(conflict.conflicts, ["p1r1"]);
  assert.equal(conflict.invalidVerdict, true);
  assert.deepEqual(view({ linked: false, verdicts: ids.join(" ") }).judged, []);
});
test("35 · conflicting and unrecognized receipts never fill an absent row", () => {
  const v = view({ actual: "p1r1 -p1r1 p1r2" });
  assert.deepEqual(v.received, ["p1r2"]);
  assert.deepEqual(v.missing, []);
  assert.equal(v.gaps[0].to, "conflict");
  assert.deepEqual(view({ actual: "p1r1 p2r9" }).unknown, ids);
});
