import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestKey } from "@/features/agent/batch-record";
import {
  assemble,
  parseBatch,
  newPage,
  compareTranscript,
  maxBatchPages,
  type PageDraft,
} from "@/features/agent/batch-scope";

const header = "ID,Group,Qty,Unit";
const first = header + "\n0012,甲仓,12,kg\n0013,甲仓,8,kg\n,甲仓,20,kg";
const second = header + "\n0014,乙仓,8,kg\n0015,乙仓,2,kg\n,乙仓,10,kg\n,,30,kg";
const page = (number: number, text: string, patch: Partial<PageDraft> = {}) => ({
  ...newPage(number),
  text,
  ...patch,
});
const a = page(1, first),
  b = page(2, second);

test("03 · selection, row corrections and true exclusions come from the source only", () => {
  const check = assemble([a, b], [], true);
  assert.equal(check.count, 4);
  assert.equal(check.manifest.complete, true);
  assert.deepEqual(
    check.manifest.rows.filter((r) => r.kind === "detail").map((x) => x.id),
    ["p1r1", "p1r2", "p2r1", "p2r2"],
  );
  const partial = assemble(
    [
      { ...a, first: "2" },
      { ...b, last: "2", omit: ["p2r1"] },
    ],
    [],
    false,
  );
  assert.equal(partial.count, 2);
  assert.equal(partial.manifest.complete, false);
  assert.deepEqual(
    partial.manifest.excluded.filter((r) => r.kind === "detail").map((r) => r.key),
    ["0012", "0014"],
  );
  assert.equal(assemble([{ ...a, last: "4" }], [], true).invalid, true);
  assert.equal(assemble([{ ...a, first: "2", last: "1" }], [], true).invalid, true);
  assert.equal(assemble([{ ...a, kinds: { p1r1: "subtotal" } }], [], true).count, 1);
});
test("04 · no selection, a confirmed empty table and one zero-valued record are distinct", () => {
  assert.equal(assemble([], [], true).invalid, true);
  assert.equal(assemble([newPage(1)], [], true).invalid, true);
  const empty = assemble([page(1, header)], [], true);
  assert.equal(empty.invalid, false);
  assert.deepEqual(empty.manifest, {
    rows: [],
    excluded: [],
    complete: true,
    pageIndex: [{ page: "p1", table: "1", number: 1 }],
  });
  assert.equal(assemble([page(1, header + "\n0012,甲仓,0,kg")], [], true).count, 1);
  assert.equal(assemble([page(1, header + "\n0012,甲仓,,kg")], [], true).manifest.complete, false);
});
test("06 · identical page numbers require different file/table labels; missing pages and backwards ranges cannot pass", () => {
  assert.equal(assemble([a, a], [], true).invalid, true);
  const both = assemble([a, { ...a, label: "2" }], [], true);
  assert.equal(both.invalid, false);
  assert.equal(both.manifest.complete, true);
  assert.notEqual(both.manifest.rows[0].page, both.manifest.rows[3].page);
  const gap = assemble([a, { ...b, number: "3" }], [], true);
  assert.equal(gap.pages[1]?.gap, true);
  assert.equal(gap.pages[1]?.gapRange, "2");
  assert.equal(assemble([a, { ...b, number: "6" }], [], true).pages[1]?.gapRange, "2–5");
  assert.equal(gap.manifest.complete, false);
  assert.equal(assemble([b], [], true).manifest.complete, false);
  assert.equal(assemble([a, { ...b, number: "2.5" }], [], true).invalid, true);
  assert.equal(assemble([b, a], [], true).invalid, true);
});
test("07 · repeated headers, brought-forward lines, subtotals and totals do not enter detail counts", () => {
  const sample =
    header +
    "\n0012,甲仓,12,kg\n" +
    header +
    "\n上页结转,,12,kg\n0013,甲仓,8,kg\n小计,甲仓,20,kg\n总计,,20,kg";
  const result = assemble([page(1, sample)], [], true);
  assert.equal(result.count, 2);
  assert.deepEqual(
    result.manifest.rows.map((r) => r.kind),
    ["detail", "detail", "subtotal", "total"],
  );
  assert.deepEqual(
    result.pages[0]?.rows.map((r) => r.kind),
    ["detail", "header", "carry", "detail", "subtotal", "total"],
  );
  assert.equal(result.manifest.rows[1].id, "p1r4");
  assert.equal(result.manifest.rows[1].key, "0013");
});
test("08 · joins are explicit, adjacent, reversible and retain both page IDs", () => {
  const left = page(1, header + "\n0012,甲仓,,kg");
  const right = page(2, header + "\n0012,,12,kg");
  const merged = assemble([left, right], [0], true);
  assert.equal(merged.count, 1);
  assert.equal(merged.manifest.complete, true);
  const [r] = merged.manifest.rows;
  assert.deepEqual(
    [r.id, r.key, r.group, r.value, r.unit, r.pages],
    ["p1r1", "0012", "甲仓", "12", "kg", ["p1", "p2"]],
  );
  const again = assemble([left, right], [], true);
  assert.equal(again.count, 2);
  assert.equal(again.manifest.complete, false);
  assert.equal(again.manifest.rows[0].value, "");
  assert.equal(again.manifest.rows[1].group, "");
  for (const patch of [
    { number: "3" },
    { label: "2" },
    { omit: ["p2r1"] },
    { text: right.text.replace("0012", "0014") },
    { text: right.text.replace("kg", "g") },
  ])
    assert.equal(assemble([left, { ...right, ...patch }], [0], true).invalid, true);
  assert.equal(assemble([{ ...right, number: "1" }, right], [0], true).invalid, true);
});
test("09 · warehouse expansion ends at the chosen cell and never crosses an unverified boundary", () => {
  const sample = header + "\n0012,甲仓,12,kg\n0013,,8,kg\n0014,,3,kg\n\n0015,,1,kg";
  const input = page(1, sample, { fill: { p1r1: 1 } });
  const result = assemble([input, b], [], true);
  assert.deepEqual(
    result.pages[0]?.rows.map((r) => r.group),
    ["甲仓", "甲仓", "", "", ""],
  );
  const over = assemble([{ ...input, fill: { p1r1: 3 } }], [], true);
  assert.equal(over.manifest.rows[1].group, "");
  const excluded = assemble([{ ...input, omit: ["p1r2"] }], [], true);
  assert.equal(excluded.manifest.rows[1].group, "");
  assert.equal(
    assemble([{ ...input, text: sample.replace("0013,,", "0013,乙仓,") }], [], true).manifest.rows[1].group,
    "乙仓",
  );
});
test("10 · transcription covers all four source records yet misses one subtotal", () => {
  const audit = assemble(
    [
      { ...a, copy: first },
      { ...b, copy: second.replace(",乙仓,10,kg\n", "") },
    ],
    [],
    true,
  );
  assert.equal(audit.pages.flatMap((p) => p!.copy!.covered).length, 4);
  assert.deepEqual(
    audit.pages.flatMap((p) => p!.copy!.missedTotals),
    ["p2r3"],
  );
  assert.equal(audit.pages[1]?.copy?.extra, 0);
  assert.equal(assemble([{ ...a, copy: "bad format" }], [], true).invalid, true);
  const rows = parseBatch(first, "p1");
  const moved = compareTranscript(rows, [rows[1], rows[1], rows[2]]);
  assert.deepEqual(moved.missing, ["p1r1"]);
  assert.equal(moved.extra, 1);
});
test("03,06 · multilingual structured text preserves IDs and projects only approved columns", () => {
  for (const input of [
    "货号,仓库,数量,单位\n0012,A,12,kg",
    "貨號,倉庫,數量,單位\n0012,A,12,kg",
    "品番,倉庫,数量,単位\n0012,A,12,kg",
    "상품코드,창고,수량,단위\n0012,A,12,kg",
    "SKU\tWarehouse\tAmount\tCurrency\n0012\tA\t12\tkg",
    "|ID|Group|Qty|Unit|\n|---|---|---|---|\n|0012|A|12|kg|",
    "\uFEFFID,Group,Qty,Unit,token\r\n0012,A,12,kg,secret\r\n",
  ]) {
    const [r] = parseBatch(input, "a");
    assert.deepEqual([r.key, r.group, r.value, r.unit], ["0012", "A", "12", "kg"]);
    assert.doesNotMatch(JSON.stringify(r), /secret/);
  }
  const [r] = parseBatch(
    'ID,Group,Qty,Unit,Order,Kind,Refs\n0012,"A,B",-1.04,kg,0001,detail,p1r1 p1r2;p2',
    "x",
  );
  assert.deepEqual([r.group, r.order, r.value, r.refs], ["A,B", "0001", "-1.04", ["p1r1", "p1r2", "p2"]]);
});
test("03–10 · no silent fallback on malformed headers, formulas, row or byte overflows", () => {
  for (const s of [
    "",
    "[]",
    "A,B\n12,21",
    "ID,Qty,Quantity\n1,2,3",
    header + "\n0012,甲仓,=B2,kg",
    header + "\n0012,甲仓,7",
    "ID,Kind,Qty\n3,wrong,3",
    header + "\n1,A,5,kg".repeat(513),
    header + "\n" + "汉".repeat(45000) + ",A,1,kg",
  ])
    assert.throws(() => parseBatch(s, "p1"));
  assert.equal(
    assemble(
      Array.from({ length: maxBatchPages + 1 }, (_, i) => page(i + 1, first)),
      [],
      true,
    ).tooLarge,
    true,
  );
  assert.equal(assemble([page(1, header + "\n1,A,5,kg".repeat(512)), b], [], true).tooLarge, true);
});

test("06,41 · switching the file label or page number invalidates a saved range even when selected cells match", async () => {
  const note = { id: crypto.randomUUID(), target: "b".repeat(64) };
  const binding = "c".repeat(64);
  const stamp = (d: PageDraft) => manifestKey(binding, note, assemble([d], [], false).manifest);
  const first = await stamp(a);
  assert.equal(first, await stamp({ ...a }));
  assert.notEqual(first, await stamp({ ...a, label: "file-b" }));
  assert.notEqual(first, await stamp({ ...a, number: "3" }));
  assert.match(first, /^[a-f0-9]{64}$/);
});
