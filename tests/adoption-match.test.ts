import { test } from "node:test";
import assert from "node:assert/strict";
import { documentParts, visibleText, compareText, alignTable, rankSources } from "@/features/agent/adoption-match";
import { matchCopy } from "@/features/agent/adoption-match-copy";
import type { Source } from "@/features/agent/adoption-types";

const grid = "| ID | Qty | Paid |\n| --- | --- | --- |\n| 003 | 20 | yes |\n| 001 | 10 | no |";
const revised = "Paid\tQty\tID\nno\t11\t001\nyes\t20\t003";
const reply = (id: string, text: string, complete = true): Source => ({
  id,
  turn: 1,
  text,
  origin: "manual",
  complete,
});
test("03, 11 · optional copy, disjoint paragraphs, list entries and table; exclude front matter and comments", () => {
  const raw = [
    "---",
    "token: secret",
    "---",
    "# 半年报",
    "",
    "摘要",
    "接续内容",
    "",
    "- 一",
    "- 二",
    "<!--",
    "private",
    "-->",
    grid,
  ].join("\r\n");
  const parts = documentParts(raw);
  assert.deepEqual(
    parts.map((p) => p.kind),
    ["heading", "paragraph", "list", "list", "table"],
  );
  for (const part of parts) {
    assert.equal(raw.slice(part.start, part.end), part.text);
    assert.doesNotMatch(part.text, /secret|private/);
  }
  assert.equal(compareText(raw, "").kind, "none");
  assert.equal(compareText("", "final").kind, "none");
  assert.deepEqual(documentParts("<!-- ignored -->"), []);
  assert.throws(() => documentParts("---\nprivate"));
  assert.throws(() => documentParts("<html>\n<script>bad()"));
  assert.throws(() => documentParts("x".repeat(131073)));
  assert.throws(() => documentParts("a\0"));
  assert.throws(() => documentParts("a\n\n".repeat(513)));
});
test("12, 15 · display normalization preserves combined marks, bidi, widths, punctuation and absolute UTF-16 indices", () => {
  const s = "**數量** ００１㎏, e\u0301, 한글, \u200fעברית 📝";
  const raw = "📝\r\n\r\n" + s;
  const p = documentParts(raw)[1];
  assert.equal(p.start, 6);
  assert.equal(raw.slice(p.start, p.end), s);
  assert.equal(visibleText("   **数量**\r\n001 kg "), "数量 001 kg");
  assert.equal(visibleText(s), s.replaceAll("**", ""));
  assert.equal(compareText("注文００１㎏", "注文1kg").conflict, true);
  assert.notEqual(compareText("e\u0301 英文", "é 英文").kind, "exact");
  assert.notEqual(compareText("a\u200Eb", "ab").kind, "exact");
  assert.equal(compareText("费用 003 元", "费用 03 元").conflict, true);
});
test("13 · align headers and row keys, including CSV and reordered rows; never infer mangled cells", () => {
  assert.deepEqual(alignTable(grid, revised), {
    aligned: true,
    changes: [{ row: "001", column: "Qty", from: "10", to: "11" }],
  });
  assert.equal(compareText(grid, revised).conflict, true);
  const csv = "Paid,Qty,ID\nno,10,001\nyes,20,003";
  assert.deepEqual(alignTable(grid, csv), { aligned: true, changes: [] });
  assert.equal(compareText(grid, csv).kind, "reordered");
  assert.equal(compareText(grid, csv).conflict, false);
  for (const bad of [
    revised.replace("003", "001"),
    revised.replace("11", ""),
    revised.replace("Paid", "Qty"),
    revised.replace("11\t", "11"),
    revised.replaceAll("\t", " "),
    grid + "\n| ID | Qty | Paid |",
    "<td colspan=2>",
    "ID\n001",
  ]) {
    assert.equal(alignTable(grid, bad).aligned, false, bad);
    assert.equal(compareText(grid, bad).kind, "weak", bad);
  }
});
test("14 · headers, signatures, disclaimers and copied introductions do not determine attribution", () => {
  for (const a of ["# 项目总结", "Best regards, Chen", "免责声明：正文", "免責事項", "감사합니다"])
    assert.equal(compareText(a, a).kind, "weak");
  const part = documentParts("Common paragraph")[0];
  const rows = rankSources([reply("a", "Common paragraph\n\nnew"), reply("b", "Common paragraph\n\nold")], part);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.shared));
});
test("16–17 · rank full answers only, keep original passages and surface repeated locations and reordering", () => {
  const lead = "完整保留这句话。";
  const source = "A\n\n" + lead + "\n\nB\n\n" + lead;
  const ranked = rankSources(
    [reply("1", "另一个内容"), reply("2", source), reply("3", lead, false)],
    documentParts(lead)[0],
  );
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].source.id, "2");
  const m = ranked[0].match;
  assert.equal(m.kind, "excerpt");
  assert.equal(m.ambiguous, true);
  assert.equal(m.positions.length, 2);
  for (const p of m.positions) assert.equal(source.slice(p.start, p.end), lead);
  assert.equal(compareText("甲方 20\n\n乙方 30", "乙方 30\n\n甲方 20").kind, "reordered");
  assert.equal(compareText("start\n\nend", "start\n\nend").kind, "exact");
});
test("18 · high overlap never hides money, date, unit, condition or a change of polarity", () => {
  for (const [before, after] of [
    ["¥1,020.00", "¥1,200.00"],
    ["2026-01-01", "2026-01-02"],
    ["该款项必须批准", "该款项不得批准"],
    ["12 kg", "12 g"],
    ["If ready", "Unless ready"],
    ["can", "cannot"],
    ["可用", "不可用"],
    ["発行する", "発行しない"],
    ["조건 없음", "조건 있음"],
  ]) {
    const prefix = "重复内容".repeat(20);
    assert.equal(compareText(prefix + before, prefix + after).conflict, true, before);
  }
});
test("19–20, 46 · report and separate note share an introduction. No attribution, delivery or cost assigned by similarity", () => {
  const lead = "本周按计划交付。",
    notes = "备注已人工核对";
  const [p, q, r] = documentParts(lead + "\n\n" + revised + "\n\n" + notes);
  const sources = [reply("B", lead), reply("copy", lead), reply("A", grid), reply("draft", notes, false)];
  assert.equal(rankSources(sources, p).filter((x) => x.shared).length, 2);
  const first = rankSources(sources, q)[0];
  assert.equal(first.source.id, "A");
  assert.ok(first.match.conflict);
  assert.ok(
    rankSources(sources, r).every((x) => x.source.id !== "draft" && !("credit" in x) && !("minutes" in x)),
  );
  assert.equal(rankSources(sources, documentParts(lead)[0]).filter((x) => x.shared).length, 2);
  assert.equal(new Set(["zh-CN", "zh-TW", "ko", "ja", "en"].map((l) => matchCopy(l).title)).size, 5);
});
test("12, 17–18 · repeated normalized passages keep raw offsets, numeric signs and swapped responsibilities", () => {
  const source = "**出库**   012\n\n出库 012";
  const result = compareText(source, "出库 012");
  assert.equal(result.ambiguous, true);
  assert.deepEqual(
    result.positions.map((v) => source.slice(v.start, v.end)),
    ["出库**   012", "出库 012"],
  );
  assert.equal(visibleText("- 010"), "- 010");
  assert.equal(compareText("甲 12，乙 30", "甲 30，乙 12").conflict, true);
  assert.equal(compareText("甲 12\n\n乙 30", "乙 30\n\n甲 12").conflict, false);
});
