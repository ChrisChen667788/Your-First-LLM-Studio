import { test } from "node:test";
import assert from "node:assert/strict";
import { diffDrafts, diffOptionsSchema, type DiffOptions } from "@/features/agent/revision-diff";
import { cellFormat, isFormula, revisionTable } from "@/features/agent/revision-diff-table";
import { diffCopy } from "@/features/agent/revision-diff-copy";

const grid = (columns: number[], key = 0): DiffOptions => ({ tables: [{ from: 0, to: 0, key, columns }] });
const due = "ID,Qty,Unit,Due\n0012,12,kg,2026-01-01";
const changed = "Due,Unit,Qty,ID\n2026-01-02,kg,12,0012";
const personal = "编号 0012\n\n数量 12\n\n单位 kg\n\n截止 1 日";
const stable = grid([3, 2, 1, 0]);

test("11 · edited, removed and added passages retain visible positions only", () => {
  const before = "<!-- ignored -->\n甲\n\n乙\n\n丙\n\n丁";
  const after = "乙\n\n丙改\n\n丁\n\n戊";
  const result = diffDrafts(before, after);
  assert.deepEqual(
    result.map((d) => [d.kind, d.beforeParts, d.afterParts]),
    [
      ["removed", [0], []],
      ["same", [1], [0]],
      ["changed", [2], [1]],
      ["same", [3], [2]],
      ["added", [], [3]],
    ],
  );
  assert.doesNotMatch(JSON.stringify(result), /ignored/);
  assert.deepEqual(
    diffDrafts(personal, personal.replace("1 日", "2 日")).map((d) => d.safe),
    [true, true, true, false],
  );
  assert.deepEqual(diffDrafts("", "<!-- unselected -->"), []);
  assert.throws(() => diffDrafts("", "<!-- unclosed"));
  assert.throws(() => diffDrafts("", "x".repeat(131073)));
});
test("12 · one original paragraph split into list items or merged back remains one change", () => {
  const sentence = "Open archive. Check totals.",
    list = "- Open archive.\n- Check totals.";
  for (const [a, b] of [
    [sentence, list],
    [list, sentence],
  ]) {
    const d = diffDrafts(a, b);
    assert.equal(d.length, 1);
    assert.equal(d[0].safe, false);
    assert.equal(d[0].beforeParts.length + d[0].afterParts.length, 3);
  }
  const manual = diffDrafts("备注\n\n地址及联系人", "- 电话\n- 位置\n- 备注", {
    groups: [{ from: [1], to: [0, 1] }],
  });
  assert.equal(manual.length, 2);
  assert.equal(manual.find((d) => d.manual)?.after, "- 电话\n\n- 位置");
  assert.throws(() => diffDrafts("a", "b", { groups: [{ from: [1], to: [0] }] }));
  assert.throws(() => diffDrafts("a", due, { groups: [{ from: [0], to: [0] }] }));
});
test("13–15 · cross-heading moves, repeated content and different conditions cannot inherit approval", () => {
  for (const [before, after] of [
    ["# 国内\n## 指南\n可发货", "## 指南\n可发货"],
    ["# 合作方\n可发货\n# 员工", "# 合作方\n# 员工\n可发货"],
    ["仅限上海\n\n可发货", "仅限苏州\n\n可发货"],
    ["可发货\n\nno discounts", "可发货\n\nno returns"],
    ["可发货\n\n可发货", "可发货"],
    ["可发货", "可发货\n\n可发货"],
  ]) {
    const items = diffDrafts(before, after).filter((d) => d.before === "可发货" || d.after === "可发货");
    assert.ok(items.length);
    assert.ok(items.every((d) => !d.safe && d.kind === "uncertain"));
  }
  const removed = diffDrafts("已发货\n\n必须审核\n\n签收", "已发货\n\n签收").find(
    (d) => d.kind === "removed",
  );
  assert.equal(removed?.before, "必须审核");
  assert.deepEqual(removed?.beforeParts, [1]);
});
test("16 · duplicate or absent row keys block only the affected rows; moved rows retain coordinates", () => {
  const a = "ID,Qty\n1,12\n2,4\n2,4\n3,7\n4,2\n,7";
  const b = "ID,Qty\n2,4\n3,7\n1,21\n5,7\n,7";
  const items = diffDrafts(a, b, grid([0, 1]));
  assert.equal(items.filter((d) => d.kind === "uncertain").length, 5);
  assert.equal(items.filter((d) => d.safe).length, 3);
  const qty = items.find((d) => d.kind === "changed");
  assert.deepEqual(
    [qty?.before, qty?.after, qty?.moved, qty?.beforeRow, qty?.afterRow],
    ["12", "21", true, 0, 2],
  );
  assert.equal(items.find((d) => d.kind === "added")?.after, "5 · 7");
  assert.equal(items.find((d) => d.kind === "removed")?.before, "4 · 2");
  assert.equal(new Set(items.map((d) => d.id)).size, items.length);
});
test("17,46 · explicit stable key, moved columns, one new due date and a reordered copy", () => {
  assert.equal(diffDrafts(due, changed)[0].kind, "uncertain");
  const items = diffDrafts(due, changed, stable);
  assert.equal(items.length, 4);
  assert.equal(items.filter((d) => d.safe).length, 3);
  assert.deepEqual(
    items.filter((d) => !d.safe).map((d) => [d.object, d.name, d.kind]),
    [["0012", "Due", "changed"]],
  );
  assert.ok(
    diffDrafts(due, changed.replace("01-02", "01-01"), stable).every((d) => d.safe && d.kind === "same"),
  );
  const renamed = diffDrafts(due, changed.replace("Qty", "Count"), stable);
  assert.equal(renamed.find((d) => d.name === "Count")?.safe, false);
  assert.ok(renamed.every((d) => d.id.length <= 64 && /^[a-z][0-9.-]{1,63}$/.test(d.id)));
  const columns = diffDrafts("ID,Q\n01,2", "ID,Name\n01,x", grid([0, -1]));
  assert.deepEqual(
    columns.map((c) => c.kind),
    ["same", "removed", "added"],
  );
});
test("18 · keep localized number formats, unlikely dates, leading zeros and width differences literal", () => {
  const a = 'ID,Value,Date,Code\n0012,"1,500",01/02/2025,００４';
  const b = "ID,Value,Date,Code\n0012,1.500,02/01/2025,004";
  const data = diffDrafts(a, b, grid([0, 1, 2, 3]));
  assert.deepEqual(
    data.map((d) => d.before),
    ["0012", "1,500", "01/02/2025", "００４"],
  );
  assert.equal(data.filter((d) => d.safe).length, 1);
  assert.deepEqual(
    data.map((d) => cellFormat(d.before!)),
    ["code", "number", "date", "code"],
  );
  const codes = diffDrafts("ID,Q\n0012,1", "ID,Q\n12,1", grid([0, 1]));
  assert.deepEqual(
    codes.map((d) => d.kind),
    ["removed", "added"],
  );
});
test("19–20 · an independently changed unit invalidates a stable amount; formulas are literal", () => {
  const a = "|ID|Qty|Unit|Cost|\n|---|---|---|---|\n|0012|10|kg|=2*B2|";
  const b = "ID\tQty\tUnit\tCost\n0012\t10\tg\t=2*B2";
  const d = diffDrafts(a, b, grid([0, 1, 2, 3]));
  assert.deepEqual(
    d.map((item) => item.safe),
    [true, false, false, false],
  );
  assert.deepEqual(d[1].unitValues, [["kg", "g"]]);
  assert.equal(d[1].before, "10");
  assert.equal(d[3].after, "=2*B2");
  assert.ok(isFormula(d[3].after));
  assert.equal(isFormula("-120"), false);
  assert.equal(revisionTable("ID,Q\n001,2")?.rows[0][0], "001");
  assert.equal(revisionTable("ID,Q,Q\n001,1,2"), undefined);
  assert.equal(revisionTable("ID,secret\n001,hidden"), undefined);
  assert.equal(diffDrafts(a, a, grid([0, 1, 2, 3])).at(-1)?.safe, false);
});
test("19 · column and inline units must be checked even when a number is identical", () => {
  const headers = diffDrafts("ID,数量(公斤)\n0012,12", "ID,数量(克)\n0012,12", grid([0, 1]));
  assert.deepEqual(headers[1].unitValues, [["公斤", "克"]]);
  assert.equal(headers[1].before, "12");
  assert.equal(headers[1].name, "数量(克)");
  assert.equal(headers[1].safe, false);
  const inline = diffDrafts("ID,Qty\n0012,12 kg", "ID,Qty\n0012,12000 g", grid([0, 1]));
  assert.deepEqual(inline[1].unitValues, [["kg", "g"]]);
  assert.equal(inline[1].kind, "changed");
  assert.equal(revisionTable("ID,secret(kg)\n1,2"), undefined);
});
test("41 · persist only bounded indexes, no content, overlap, duplicate mapping or stale columns", () => {
  for (const invalid of [
    { raw: "text" },
    grid([0, 1, 1]),
    grid([-1, 1]),
    grid([0, 1], 2),
    { tables: [{ from: 0, to: 0, columns: [0, 1], key: 0, name: "ID" }] },
    {
      groups: [
        { from: [0], to: [0] },
        { from: [0], to: [1] },
      ],
    },
    { groups: [{ from: [1, 0], to: [0] }] },
    { groups: [{ from: [0, 0], to: [1] }] },
    { ...stable, groups: [{ from: [0], to: [2] }] },
  ])
    assert.equal(diffOptionsSchema.safeParse(invalid).success, false);
  assert.throws(() => diffDrafts(due, changed, grid([0, 1])));
  assert.throws(() => diffDrafts(due, changed, grid([0, 1, 2, 4])));
  const large = "ID,Qty\n" + Array.from({ length: 257 }, (_, i) => i + ",1").join("\n");
  assert.deepEqual(
    diffDrafts(large, large, grid([0, 1])).map((d) => d.kind),
    ["uncertain"],
  );
});
test("47 · localized review controls distinguish five languages", () => {
  const labels = ["zh-CN", "zh-TW", "en", "ko", "ja"].map(diffCopy);
  assert.equal(new Set(labels.map((c) => c.map)).size, 5);
  for (const { kinds, ...rest } of labels)
    assert.ok([...Object.values(rest), ...Object.values(kinds)].every((t) => t.length));
});
