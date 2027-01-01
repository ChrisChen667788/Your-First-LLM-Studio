import test from "node:test";
import assert from "node:assert/strict";
import { sourceGrid, sourceOptions, locateSource, type SourceRow } from "@/features/agent/basis-source";
import type { Target } from "@/features/agent/basis-types";

const target: Target = { object: "0012", field: "Qty", unit: "kg", expected: "12", previous: "21" };
const version = (n: string) => "ID,Qty,Unit,Due\n0012," + n + ",kg,2026-01-02";
const before = version("21"),
  now = version("12");
function row(raw: string, focus = target): SourceRow {
  const grid = sourceGrid(raw);
  assert.ok(grid);
  const selected = sourceOptions(grid, focus).selected;
  assert.ok(selected);
  return selected;
}
const supplied = row(now);
function inspect(segments: string[], source = supplied, confirmed = true) {
  return locateSource({ target, source, segments, confirmed });
}

test("06 · project the authorized row and headings without unrelated columns or another ID", () => {
  const table =
    "ID,Name,Qty,Unit,privatekey,Due\n0099,Item,99,kg,other-note,2099-01-01\n0012,Item,12,kg,local-only,2026-01-02";
  const range = sourceGrid(table)!;
  assert.ok(range);
  assert.equal(sourceOptions(range, target, { key: "Name" }).selected, undefined);
  assert.equal(sourceOptions(range, target, { row: 0 }).selected, undefined);
  const evidence = inspect([table], row(table)).evidence;
  assert.equal(evidence.state, "full");
  assert.match(evidence.authorized, /0012/);
  assert.doesNotMatch(JSON.stringify(evidence), /0099|other-note|local-only|2026-01-02|privatekey/);
  assert.equal(sourceOptions(range, { ...target, object: "12" }).selected, undefined);
});

test("06 · non-measure fields do not inherit kg from another column", () => {
  for (const [field, expected] of [
    ["Due", "2026-01-02"],
    ["Unit", "kg"],
    ["ID", "0012"],
  ]) {
    const focus = { ...target, field, expected, unit: "" };
    const source = row(now, focus);
    assert.equal(source.unit, "");
    const { evidence } = locateSource({ target: focus, source, segments: [now], confirmed: true });
    assert.deepEqual([evidence.state, evidence.unit, evidence.value], ["full", "", expected]);
  }
});

test("07 · content, range and headings determine local reconnection, never a filename", () => {
  const base = inspect([before], row(before)).evidence;
  const next = inspect([now]).evidence;
  assert.equal(base.context, next.context);
  assert.equal(base.qualifier, next.qualifier);
  assert.notEqual(base.authorized, next.authorized);
  const unrelated = "ID,Qty,Unit,Due\n0012,12,kg,2028-12-31";
  assert.equal(inspect([unrelated], row(unrelated)).evidence.authorized, next.authorized);
  const duplicated = sourceGrid(now + "\n0012,12,kg,2026-01-02")!;
  assert.equal(sourceOptions(duplicated, target).selected, undefined);
  const other = sourceOptions(duplicated, target, { row: 1 }).selected!;
  assert.notEqual(inspect([now], other).evidence.authorized, next.authorized);
});

test("08 · scope, effective date, multiplier and explicit footnote must match in that excerpt", () => {
  const table = "ID,Qty,Unit,Scale,Effective date\n0012,12,kg,1000,2026-01-02";
  const excerpt = row(table);
  assert.equal(inspect([table], excerpt).evidence.state, "full");
  for (const text of [table.replace("1000", "100"), table.replace("01-02", "01-03"), now]) {
    assert.equal(inspect([text], excerpt).evidence.state, "partial");
  }
  assert.equal(inspect([table], row(table.replace("1000,", " ,"))).evidence.state, "partial");
  const withFootnote = (segments: string[]) =>
    locateSource({ target, source: supplied, segments, qualifier: "Only for Q1", confirmed: true });
  assert.equal(withFootnote([now, "Only for Q1"]).evidence.state, "partial");
  assert.equal(withFootnote([now + "\nOnly for Q1"]).evidence.state, "full");
});

test("09–10 · explicit notice precedence and withdrawal only affect that comparison", () => {
  const initial = row(before);
  const review = { target, source: initial, notice: supplied, segments: [now], confirmed: true };
  assert.equal(locateSource(review).reason, "priority");
  const chosen = locateSource({ ...review, priority: "notice" });
  assert.equal(chosen.evidence.value, "12");
  assert.equal(chosen.evidence.state, "full");
  assert.equal(locateSource({ ...review, priority: "table" }).evidence.state, "ambiguous");
  assert.equal(inspect([before], initial).evidence.value, "21");
  assert.equal(inspect([before], initial).evidence.authorized.includes('"12"'), false);
});

test("11–12 · an exported attachment or rendered preview cannot establish receipt", () => {
  assert.equal(inspect([now], supplied, false).evidence.state, "unknown");
  assert.equal(inspect([]).evidence.state, "unknown");
  assert.equal(inspect(["ID,Qty,Unit", "0012,12,kg"]).evidence.state, "partial");
  assert.equal(inspect(["ID,Qty,Unit\n0012,12,kg"]).evidence.state, "full");
});

test("13 · count repetitions in order, do not infer which of two versions was relied on", () => {
  const found = inspect([before, before, now]);
  assert.equal(found.evidence.order, "mixed");
  assert.equal(found.evidence.state, "ambiguous");
  assert.deepEqual(
    found.hits.map((x) => [x.segment, x.value]),
    [
      [0, "21"],
      [1, "21"],
      [2, "12"],
    ],
  );
  assert.equal(inspect([before]).evidence.state, "ambiguous");
  assert.equal(inspect([now, now]).evidence.state, "full");
});

test("14–15 · an ID and a number on different rows or in another field cannot be assembled", () => {
  assert.equal(inspect(["ID,Qty,Unit\n0099,12,kg", "ID,Due\n0012,2026-01-02"]).evidence.state, "partial");
  assert.equal(inspect(["ID,Qty,Unit\n0012,21,kg\n0099,12,kg"]).evidence.state, "ambiguous");
  const focus = { ...target, field: "Due", unit: "", expected: "2026-01-02" };
  const result = locateSource({
    target: focus,
    source: row(now, focus),
    segments: ["ID,Qty,Unit\n0012,12,kg"],
    confirmed: true,
  });
  assert.equal(result.evidence.state, "partial");
});

test("17 · templates, literal numbers and examples do not satisfy a business field", () => {
  for (const prefix of ["System:", "Example:", "示例", "[template]", "<|im_start|>system"]) {
    assert.equal(inspect([prefix + "\n" + now]).evidence.state, "unknown");
  }
  assert.equal(inspect(["12 kg for 0012"]).evidence.state, "partial");
  assert.equal(inspect(["ID: 0012; Qty: 12; Unit: kg"]).evidence.state, "full");
  const c = { ...target, field: "数量" };
  const chinese = "编号：0012，数量：12，单位：kg";
  assert.equal(
    locateSource({ target: c, source: row(chinese, c), confirmed: true, segments: [chinese] }).evidence.state,
    "full",
  );
});

test("18 · a missing row requires a receipt, not a length, untrusted export or blank input", () => {
  const cut = "ID,Qty,Unit\n0056,12,kg";
  assert.equal(inspect([cut], supplied, false).evidence.state, "unknown");
  const missing = inspect([cut]);
  assert.deepEqual([missing.evidence.value, missing.evidence.state], ["12", "missing"]);
  assert.equal(inspect(["    "]).evidence.state, "unknown");
  assert.equal(inspect(["Answer using my workbook"]).evidence.state, "unknown");
  assert.equal(inspect(["x".repeat(131073)]).reason, "limit");
  assert.throws(() => sourceGrid("x".repeat(131073)));
});

test("19 · absent, differing and conflicting units require manual attention", () => {
  assert.equal(inspect(["ID,Qty\n0012,12"]).evidence.state, "partial");
  assert.equal(inspect([now.replace("kg", "g")]).evidence.state, "partial");
  assert.equal(inspect([now], row("ID,Qty\n0012,12")).evidence.state, "partial");
  const inline = "ID,Qty (kg)\n0012,12";
  assert.equal(inspect([inline], row(inline)).evidence.state, "full");
  const disagree = "ID,Qty (g),Unit\n0012,12,kg";
  assert.equal(inspect([disagree], row(disagree)).evidence.state, "partial");
});

test("06 · source limits and literal markup boundaries fail closed", () => {
  for (const v of ["=1+2", "@SUM", "-label", "+SUM"]) {
    const g = sourceGrid(version(v))!;
    assert.equal(sourceOptions(g, target).selected, undefined);
  }
  assert.equal(sourceGrid("ID,Qty,Qty\n0012,12,13"), undefined);
  assert.equal(inspect(["|ID|Qty|Unit|\n|---|---|---|\n|0012|12|kg|"]).evidence.state, "full");
  assert.equal(inspect(["ID\tQty\tUnit\n0012\t12\tkg"]).evidence.state, "full");
});

test("17–19 · a budget or a token counter is not a missing row, and cents are not quantities", () => {
  for (const count of ["4096", "input_tokens: 128", "输入长度：512", "96 tokens"])
    assert.equal(inspect([count]).evidence.state, "unknown");
  const grams = now.replace("kg", "g");
  assert.equal(inspect([grams], row(grams)).evidence.state, "partial");
  const currency = sourceGrid("ID,Currency\n0012,CNY")!;
  assert.equal(sourceOptions(currency, { ...target, field: "Unit", unit: "" }).selected, undefined);
});
