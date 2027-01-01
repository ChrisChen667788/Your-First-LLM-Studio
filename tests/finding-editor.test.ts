import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import { emptySheet, type Mark } from "@/features/agent/finding-types";
import { arrowRange, correspondence, qualifiers } from "@/features/agent/finding-editor-map";
import {
  addRegion,
  addMark,
  remove,
  context,
  replaceCopy,
  labelMark,
  corrections,
} from "@/features/agent/finding-editor";
import { findingEditorWords } from "@/features/agent/finding-editor-copy";

test("02 · Keep visible regions separate. No implicit full-answer selection or out-of-region context", () => {
  const raw = "hidden🤖\n演示 12 kg\nomit tool\n本次未确认 12 kg\nsecret";
  const start = raw.indexOf("演示"),
    end = raw.indexOf("\nomit");
  const a = addRegion(raw, emptySheet(), { start, end }, "body", "a")!;
  const b = addRegion(
    raw,
    a,
    { start: raw.indexOf("本次"), end: raw.indexOf("\nsecret") },
    "attachment",
    "b",
  )!;
  const pos = raw.lastIndexOf("12");
  const next = addMark(raw, b, "b", { start: pos, end: pos + 2 }, "m")!;
  assert.deepEqual(context(raw, b.regions[1], next.marks[0]), {
    before: "本次未确认 ",
    text: "12",
    after: " kg",
  });
  assert.equal(context(raw, b.regions[0], next.marks[0]), undefined);
  assert.equal(addMark(raw, b, "a", { start: pos, end: pos + 2 }, "m"), undefined);
  for (const range of [
    { start, end: start },
    { start, end },
    { start: 0, end: 7 },
    { start: -1, end: 4 },
    { start: 0, end: 200 },
  ]) {
    assert.equal(addRegion(raw, b, range, "body", "other"), undefined);
  }
  assert.equal(addRegion("a\u202eb", emptySheet(), { start: 0, end: 3 }, "body", "x"), undefined);
  assert.equal(next.marks[0].polarity, "unknown");
  assert.equal(next.marks[0].use, "unknown");
});
test("03 · distinct empty, cut off and quote-only explanations across five locales", () => {
  const copies = APP_LOCALES.map(findingEditorWords);
  for (const { notes } of copies) assert.equal(new Set(Object.values(notes)).size, 3);
  for (const key of ["empty", "truncated", "quotes"] as const)
    assert.equal(new Set(copies.map((c) => c.notes[key])).size, 5);
});
test("04–05 · exact offsets in the second occurrence despite line endings, punctuation, escaped entities and astral code points", () => {
  const raw = "📄 引文，12 kg\r\n<单> & 12 kg。";
  const copy = "&#x1f4c4; 引文,12 kg\n&lt;单&gt; &amp; 12 kg.";
  const map = correspondence(raw, copy);
  assert.equal(map.aligned, true);
  const first = raw.indexOf("12 kg"),
    second = raw.lastIndexOf("12 kg");
  for (const [a, b] of [
    [first, copy.indexOf("12 kg")],
    [second, copy.lastIndexOf("12 kg")],
  ]) {
    const span = { start: b, end: b + 5 };
    const selection = map.selection(span)!;
    assert.equal(selection.start, a);
    assert.equal(selection.end, a + 5);
    assert.deepEqual(map.highlight(selection), span);
  }
  assert.equal(map.selection({ start: copy.indexOf("&lt;") + 1, end: copy.indexOf("&lt;") + 4 }), undefined);
  assert.equal(map.highlight({ start: 1, end: 6 }), undefined);
  assert.equal(correspondence(raw).selection({ start: 0, end: 1 }), undefined);
  assert.equal(correspondence(raw).selection({ start: 0, end: second - 1 })?.end, second);
  assert.equal(correspondence("&#60;id&gt;", "<id>").aligned, true);
  assert.equal(correspondence(raw, "12 kg").selection({ start: 0, end: 5 }), undefined);
  for (const edit of [
    copy + " ",
    copy.replace("12", "21"),
    copy.replace("12", "１２"),
    copy.replace("kg", "g"),
  ]) {
    assert.equal(correspondence(raw, edit).aligned, false);
  }
});
test("05–06 · source replacement invalidates previous positions. Multiple independent spans support identical text", () => {
  const raw = "12 kg + 12 kg";
  let s = addRegion(raw, emptySheet(), { start: 0, end: raw.length }, "table", "r")!;
  s = addMark(raw, s, "r", { start: 0, end: 2 }, "a")!;
  s = addMark(raw, s, "r", { start: 8, end: 10 }, "b")!;
  assert.deepEqual(
    s.marks.map((m) => m.start),
    [0, 8],
  );
  assert.equal(addMark(raw, s, "r", { start: 0, end: 2 }, "c"), undefined);
  assert.deepEqual(replaceCopy({ ...s, final: "r", ending: "complete" }, raw), {
    ...emptySheet(),
    copy: raw,
  });
  assert.equal(replaceCopy(s), s);
});
test("07–08 · layered speech and examples cannot inherit previous adoption state", () => {
  const raw = "例如 12 kg";
  let s = addRegion(raw, emptySheet(), { start: 0, end: raw.length }, "json", "r")!;
  s = addMark(raw, s, "r", { start: 0, end: raw.length }, "a")!;
  for (const layer of ["quote", "nested", "speaker"] as const) {
    const m = labelMark(
      { ...s, marks: [{ ...s.marks[0], receipt: true, status: "confirmed", chosen: true }] },
      "a",
      { layer, use: "example" },
    ).marks[0];
    assert.equal(m.layer, layer);
    assert.equal(m.status, undefined);
    assert.equal(m.receipt, undefined);
    assert.equal(m.chosen, undefined);
  }
});
test("09 · five-language qualifier pairs keep ambiguous scope under human control", () => {
  const samples = [
    ["暂未采用 12", "采用 12", "若改为 12"],
    ["不再維持 12", "維持 12", "假設改為 12"],
    ["12 is not confirmed", "12 is confirmed", "If 12 is confirmed"],
    ["12를 채택하지 않음", "12를 채택함", "12라면"],
    ["12 は未確定", "12 は確定", "12 なら"],
  ];
  for (const [negative, affirmative, option] of samples) {
    assert.equal(qualifiers(negative).negative, true);
    assert.equal(qualifiers(affirmative).negative, false);
    assert.equal(qualifiers(option).conditional, true);
  }
});
test("10 · explicit correction can refer to an earlier authored passage. Removal clears dependent links", () => {
  const text = "先写 12，现更正为 10";
  const index = text.indexOf("现");
  let s = addRegion(text, emptySheet(), { start: 0, end: text.length }, "body", "r")!;
  s = addMark(text, s, "r", { start: index, end: text.length }, "new")!;
  s = addMark(text, s, "r", { start: 0, end: index }, "old")!;
  assert.deepEqual(
    corrections(s, s.marks[0]).map((m) => m.id),
    ["old"],
  );
  assert.equal(labelMark(s, "new", { replaces: "old" }).marks[0].replaces, undefined);
  s = labelMark(s, "new", { use: "correction", polarity: "affirm" });
  s = labelMark(s, "new", { replaces: "old" });
  assert.equal(s.marks[0].replaces, "old");
  assert.equal(s.marks.length, 2);
  const next: Mark = { ...s.marks[0], parent: "old", links: "old" };
  assert.equal(labelMark(s, "old", { layer: "quote" }).marks[0].replaces, undefined);
  assert.equal(
    remove({ ...s, marks: [next, s.marks[1]] }, "r", "old").marks.some(
      (m) => m.replaces || m.parent || m.links,
    ),
    false,
  );
  assert.deepEqual(remove({ ...s, final: "r" }, "r").marks, []);
});
test("47 · keyboard selection preserves the anchor and whole graphemes in read-only text", () => {
  const value = "a🇰🇷e\u0301";
  const n = value.length;
  assert.deepEqual(arrowRange(value, 0, n, false, false, false), [n, n, "none"]);
  assert.deepEqual(arrowRange(value, n, n, false, true, true), [n - 2, n, "backward"]);
  assert.deepEqual(arrowRange(value, n - 2, n, true, true, true), [1, n, "backward"]);
  assert.deepEqual(arrowRange(value, 1, n, true, false, true), [n - 2, n, "backward"]);
  assert.deepEqual(arrowRange(value, 1, n, true, true, false), [1, 1, "none"]);
});
