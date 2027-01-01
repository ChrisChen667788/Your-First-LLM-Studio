import assert from "node:assert/strict";
import test from "node:test";
import {
  compareCopies,
  objectChoices,
  restoreWarehouse,
  rowChoices,
  sameSource,
  selectFields,
} from "@/features/agent/excerpt-compare";
import { copyWords } from "@/features/agent/excerpt-compare-copy";
import { APP_LOCALES } from "@/lib/i18n";

test("9.372 · 14–15 · missing, clipped, folded and reflowed bodies remain distinct", () => {
  const absent = compareCopies("", "甲仓 0012");
  assert.equal(absent.kind, "missing");
  assert.equal(absent.leftMissingStart, true);
  assert.equal(absent.leftMissingEnd, true);
  const clipped = compareCopies("甲仓 0012", "表头：甲仓 0012 待核");
  assert.deepEqual([clipped.kind, clipped.leftMissingStart, clipped.leftMissingEnd], ["partial", true, true]);
  assert.equal(compareCopies("甲仓 0012", "甲仓").rightMissingEnd, true);
  assert.equal(compareCopies("甲仓 0012", "0012").rightMissingStart, true);
  assert.equal(compareCopies("甲仓\n0012", "甲仓\r\n0012").kind, "newline");
  assert.equal(compareCopies("甲仓\n0012", "甲仓0012").kind, "newline");
  assert.equal(compareCopies("甲仓…", "甲仓 0012").folded, true);
  assert.equal(compareCopies("甲仓", "甲仓").kind, "same");
});
test("9.373 · 16 · order, duplicates, gaps, and contradictory values retain separate line references", () => {
  const r = compareCopies("A\nB\nB\nC\nD\nE", "A\nB\nC\n12\nE");
  assert.equal(r.kind, "conflict");
  assert.deepEqual(r.rows, [
    { left: 1, right: 1, kind: "same" },
    { left: 2, right: 2, kind: "same" },
    { left: 3, kind: "missing" },
    { left: 4, right: 3, kind: "same" },
    { left: 5, right: 4, kind: "conflict" },
    { left: 6, right: 5, kind: "same" },
  ]);
  const large = "line\n".repeat(3000) + "last secret";
  const diff = compareCopies(large, "line\n".repeat(2999) + "last secret");
  assert.ok(diff.rows.some((r) => r.kind === "missing"));
  assert.doesNotMatch(JSON.stringify(diff), /secret/u);
  assert.deepEqual(diff.rows.at(-1), { left: 3001, right: 3000, kind: "same" });
});
const paste = "ID,Qty,Unit,Status\n0012,10,kg,待核\n0013,4,kg,已确认";
const clean = "Unit,Status,Group,Qty,ID\nkg,已确认,乙仓,4,0013\nkg,待核,甲仓,10,0012";
test("9.373 · 17 · one-to-one restoration requires same attempt, intact columns and independent identifiers", () => {
  assert.equal(restoreWarehouse(paste, clean, false), undefined);
  const result = restoreWarehouse(paste, clean, true)!;
  assert.equal(result.text, "ID,Qty,Unit,Status,Group\n0012,10,kg,待核,甲仓\n0013,4,kg,已确认,乙仓");
  assert.deepEqual(
    result.origin.map((o) => clean.slice(o.start, o.end)),
    ["kg,待核,甲仓,10,0012", "kg,已确认,乙仓,4,0013"],
  );
  for (const altered of [
    clean.replace("0012", "12"),
    clean.replace("待核", "已确认"),
    clean.replace("甲仓", ""),
    clean.replace("Qty", "Value"),
    clean.replace("kg,待核", "待核,kg"),
    clean.replace("Unit", "Qty"),
    clean.replace(",10,", ",12,"),
    clean.replace("Group", "Zone"),
  ]) {
    assert.equal(restoreWarehouse(paste, altered, true), undefined);
  }
  assert.equal(restoreWarehouse("ID,Qty\n0012,10\n0012,10", "ID,Qty,Group\n0012,10,甲", true), undefined);
});
test("9.373 · 18–19 · no join on status, quantity or ordinal across duplicate warehouses or subtotals", () => {
  const duplicate = "ID,Qty,Group\n0012,10,甲仓\n0012,5,乙仓";
  assert.equal(restoreWarehouse("ID,Qty\n0012,10", duplicate, true), undefined);
  assert.equal(restoreWarehouse("ID,Qty\n0012,10", "ID,Qty,Group\n小计,10,甲仓", true), undefined);
  assert.equal(restoreWarehouse("ID,Qty\n0012,10\n小计,10", duplicate, true), undefined);
  assert.equal(
    restoreWarehouse("ID,Qty\n0012,10\n这行是说明", "ID,Qty,Group\n0012,10,甲仓", true),
    undefined,
  );
  const split = "ID,Row ID,Qty,Group\n0012,ab,10,甲仓\n0012,ac,5,乙仓";
  assert.equal(
    restoreWarehouse("ID,Qty,Row ID\n0012,5,ac", split, true)?.text,
    "ID,Qty,Row ID,Group\n0012,5,ac,乙仓",
  );
  assert.equal(restoreWarehouse("ID,Qty\n0012,5", split, true), undefined);
  assert.equal(
    restoreWarehouse("ID,Qty\n0012,5", split.replace("0012,ab", "0013,ab"), true)?.text,
    "ID,Qty,Group\n0012,5,乙仓",
  );
});
test("9.373 · 19–20 · one manually chosen detail and header exclude all other rows and footers", () => {
  const original =
    "| 货号 | 仓别 | 数量 |\n| -- | -- | -- |\n| 0012 | 甲仓 | 10 |\n| 小计 | 甲仓 | 10 |\n\n| 货号 | 仓别 | 数量 |\n| -- | -- | -- |\n| 0012 | 乙仓 | 7 |\n| 总计 | 全仓 | 17 |";
  const rows = rowChoices(original);
  assert.deepEqual(
    rows.map((r) => r.text),
    ["货号,仓别,数量\n0012,甲仓,10", "货号,仓别,数量\n0012,乙仓,7"],
  );
  assert.equal(restoreWarehouse("货号,数量\n0012,10", original, true), undefined);
  const quoted = 'ID,Group,Qty\n0012,"A,B",12';
  assert.equal(rowChoices(quoted)[0]?.text, quoted);
  assert.equal(restoreWarehouse("ID,Qty\n0012,12", quoted, true)?.text, 'ID,Qty,Group\n0012,12,"A,B"');
  assert.equal(restoreWarehouse("ID,Qty\n0012,12", quoted + "\n0012,3", true), undefined);
  assert.deepEqual(rowChoices("ID,Group,Group\n0012,甲,乙"), []);
  assert.deepEqual(rowChoices("0012,甲,12"), []);
});
test("9.374 · 22 · hand-picked primitive fields preserve raw JSON without siblings, nested notes or rounding", () => {
  const data =
    '{"comment":"do not copy","lines":[{"id":"0012","qty":9007199254740993,"x.y":false,"extra":{"note":"private"},"nil":null,"empty":""},{"id":"0013","qty":12}]}';
  const objects = objectChoices(data);
  const idx = objects.findIndex((r) => r.path === "$.lines[0]");
  assert.equal(
    selectFields(data, idx, [0, 1, 2, 3, 4]),
    '{"id":"0012","qty":9007199254740993,"x.y":false,"nil":null,"empty":""}',
  );
  assert.equal(selectFields(data, idx, [1, 0]), '{"id":"0012","qty":9007199254740993}');
  assert.equal(selectFields(data, idx, []), undefined);
  assert.equal(selectFields(data, idx, [0, 0]), undefined);
  assert.equal(selectFields(data, idx, [1, 10]), undefined);
  assert.deepEqual(objectChoices('{"id":2,"id":3}'), []);
  assert.deepEqual(objectChoices('{"a":{"id":1},"a":{"id":2}}'), []);
  assert.deepEqual(objectChoices('{"id":1,"qty":'), []);
  assert.equal(selectFields('{"a\\\"b":"☃","":0}', 0, [0, 1]), '{"a\\\"b":"☃","":0}');
});
test("9.374 · 23–25 · explicit identity conflicts cannot be repaired by human checkbox or matching text", () => {
  const a = { kind: "stream", identity: "e1", model: "M", evidence: "R1" };
  assert.ok(!sameSource(a, a, false));
  assert.ok(sameSource(a, a, true));
  assert.ok(sameSource(a, {}, true));
  for (const patch of [{ identity: "e2" }, { model: "N" }, { evidence: "R2" }])
    assert.ok(!sameSource(a, { ...a, ...patch }, true));
  assert.equal(compareCopies("a\nb", "a\nb\nc").kind, "partial");
  assert.equal(compareCopies("a\nb", "a\nchanged").kind, "conflict");
});
test("9.379 · 46 · old 0012, missing warehouse, original evidence and later material are separate decisions", () => {
  const copied = "货号,状态\n0012,已确认";
  const original = "货号,仓别,状态\n0012,甲仓,已确认\n0012,乙仓,待核";
  assert.equal(restoreWarehouse(copied, original, true), undefined);
  assert.equal(rowChoices(original)[0].text, "货号,仓别,状态\n0012,甲仓,已确认");
  assert.equal(rowChoices(original)[1].text, "货号,仓别,状态\n0012,乙仓,待核");
  assert.equal(sameSource({ evidence: "M5" }, { evidence: "M6" }, true), false);
  assert.equal(compareCopies("0012 待核", "0012 已确认").kind, "conflict");
});
test("9.379 · 47 · five localized controls include identity, scope and copy disclaimers", () => {
  assert.equal(new Set(APP_LOCALES.map((locale) => copyWords(locale).title)).size, 5);
  for (const locale of APP_LOCALES)
    for (const value of Object.values(copyWords(locale))) assert.ok(value.trim());
});
