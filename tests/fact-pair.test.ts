import assert from "node:assert/strict";
import test from "node:test";
import {
  around,
  createBook,
  decide,
  digest,
  maxHits,
  parseFactRules,
  problem,
  rulesOf,
  scan,
  updateRule,
} from "@/features/agent/fact-pair";
import type { FactRule } from "@/features/agent/resolve-contract";

const exact = (value: string, required = false): FactRule => ({ kind: "exact", value, required, unit: "" });
const forbid = (value: string): FactRule => ({ ...exact(value), kind: "forbid" });
const qty = (value: string, unit = "kg"): FactRule => ({ value, unit, kind: "quantity", required: false });
const id = exact("0012"),
  amount = qty("12"),
  ban = forbid("已付款");
test("01–05,41 · the absence of rules or human confirmation never produces a pass", () => {
  assert.equal(digest([]), undefined);
  assert.deepEqual(parseFactRules([]), []);
  const book = createBook([id, amount, ban]);
  assert.deepEqual(digest(book), {
    total: 6,
    confirmed: 0,
    unknown: 6,
    risk: { a: false, b: false },
    failed: { a: 0, b: 0 },
  });
  assert.deepEqual(rulesOf(book), [id, amount, ban]);
  assert.equal(problem({ ...id, unit: "kg" }, []), "unit");
  assert.equal(problem(qty("0", ""), []), "unit");
});
test("06–10,42 · strict local rule set rejects copied judgements, conflicting goals and coercion", () => {
  const many = Array.from({ length: 8 }, (_, n) => exact(String(n)));
  assert.equal(parseFactRules(many).length, 8);
  for (const bad of [
    null,
    {},
    [null],
    [1],
    [{ ...id, extra: true }],
    [{ ...id, required: null }],
    [{ ...id, value: 12 }],
    [{ ...id, unit: undefined }],
    [{ ...id, kind: "prefix" }],
    [{ ...id, marks: { a: "pass" } }],
    many.concat(id),
    [amount, qty("+012.0")],
    [id, exact("0012", true)],
    [id, forbid("0012")],
    [qty("1e2")],
    [qty("1", "2")],
    [qty("9", "a".repeat(25))],
  ])
    assert.throws(() => parseFactRules(bad));
  for (const value of [
    "",
    " ",
    "12 ",
    "X".repeat(121),
    "\u0000",
    "A\u200B1",
    "A\u202E",
    "甲\uFFFD",
    "\uD800",
    "\uDE00",
    "甲\n乙",
  ])
    assert.throws(() => parseFactRules([exact(value)]));
  assert.equal(parseFactRules([exact("😀".repeat(60))])[0].value.length, 120);
  assert.equal(parseFactRules([qty("0", "°C"), qty("0", "℃")]).length, 2);
  assert.equal(problem(ban, [exact(ban.value)]), "conflict");
  assert.throws(() => updateRule([], 2, id));
});
test("11–15 · literal identifiers, contained matches and overlapping passages", () => {
  assert.deepEqual(
    scan("甲仓 10012 和 0012，００１２", id).hits.map((x) => x.kind),
    ["inside", "literal"],
  );
  assert.equal(scan("aB AB Ab", exact("AB")).count, 1);
  const text = String.raw`A.*[()\] B`;
  assert.equal(scan(text, exact(text)).count, 1);
  assert.deepEqual(
    scan("哈哈哈", exact("哈哈")).hits.map((x) => x.start),
    [0, 1],
  );
  const many = scan("X".repeat(32000), exact("X"));
  assert.equal(many.hits.length, maxHits);
  assert.equal(many.count, 32000);
});
test("16–20 · strict decimal ranges, signs, adjacent units and precision", () => {
  const large = "9007199254740993";
  assert.deepEqual(
    scan("9007199254740992 kg  9007199254740993 kg", qty(large)).hits.map((x) => x.kind),
    ["related", "literal"],
  );
  assert.equal(
    scan("0.000000000000000000000002 kg", qty("0.000000000000000000000001")).hits[0].kind,
    "related",
  );
  assert.equal(scan("-12kg", amount).hits[0].kind, "related");
  assert.equal(scan("-12.0kg", qty("-12")).hits[0].kind, "literal");
  assert.equal(scan("甲 12.00\u00a0kg", amount).hits[0].kind, "literal");
  assert.equal(scan("0.00%", qty("0", "%")).hits[0].kind, "literal");
  assert.equal(
    scan("12 kgf 或 12 kg/m²", amount).hits.some((m) => m.kind === "literal"),
    false,
  );
  for (const text of ["1,012 kg", "7–12kg", "1e12kg", "7 - 12 kg", "−12 kg"])
    assert.equal(scan(text, amount).hits[0].kind, "inside", text);
  for (const text of ["12kgf", "12 KG", "12 kgf 12 g", "12\nkg", "12公斤"])
    assert.equal(scan(text, amount).hits.filter((m) => m.kind === "literal").length, 0);
  for (const value of [".1", "NaN", "Infinity", "1,000", "12.", "1e3", "0".repeat(49), "0." + "1".repeat(25)])
    assert.equal(problem(qty(value), []), "number");
});
test("21–30 · quotes, hidden text, normalised line numbers and safe Unicode snippets", () => {
  const src = "旧版写“已付款”\r\n并非已付款\r已付款",
    r = scan(src, ban);
  assert.deepEqual(
    r.hits.map((x) => x.line),
    [1, 2, 3],
  );
  assert.deepEqual(
    r.hits.map((x) => x.caution),
    [true, true, false],
  );
  assert.ok(scan("00\u200B12", id).suspicious);
  assert.equal(scan("00\u200B12", id).count, 0);
  const s = scan("😀" + "a".repeat(51) + id.value + "b".repeat(51) + "🤔", id);
  const parts = around(s.text, s.hits[0]);
  assert.equal(parts.match, id.value);
  assert.equal(parts.before[0], "😀"[0]);
  assert.equal(parts.after.at(-1), "🤔".at(-1));
  assert.equal(scan("", ban).hits.length, 0);
  assert.ok(scan("A\ufffdb", amount).suspicious);
});
test("31–36,41 · only operator votes enter the summary, with compulsory and prohibited risks per side", () => {
  const before = createBook([id, amount, ban, exact("LOCK", true)]);
  const marked = decide(
    decide(decide(decide(before, 1, "b", { result: "fail", at: 12 }), 2, "b", { result: "fail" }), 0, "a", {
      result: "unknown",
    }),
    3,
    "a",
    { result: "fail" },
  );
  const result = digest(marked)!;
  assert.equal(before[1].marks.b, undefined);
  assert.equal(marked[1].marks.b?.at, 12);
  assert.deepEqual(result, {
    total: 8,
    confirmed: 3,
    unknown: 5,
    risk: { a: true, b: true },
    failed: { a: 1, b: 2 },
  });
  assert.doesNotMatch(JSON.stringify(result), /0012|LOCK|kg|已付款|at|marks/u);
  assert.equal(digest(decide(marked, 2, "b", { result: "pass" }))?.risk.b, false);
  assert.equal(digest(marked)?.risk.b, true);
});
test("37–40,42 · changing one requirement keeps unrelated decisions. Reusing rules copies no grades", () => {
  const before = decide(decide(createBook([id, ban]), 1, "b", { result: "fail" }), 0, "a", {
    result: "pass",
  });
  assert.equal(updateRule(before, 1, ban), before);
  const after = updateRule(before, 0, exact("0013"));
  assert.equal(after[1], before[1]);
  assert.equal(digest(after)?.risk.b, true);
  assert.equal(digest(after)?.confirmed, 1);
  assert.equal(digest(createBook(rulesOf(after)))?.confirmed, 0);
  assert.equal(digest(before)?.confirmed, 2);
  const copy = rulesOf(before);
  copy[0].value = "alternate";
  assert.equal(before[0].rule.value, "0012");
});
test("46 · predeclared example remains symmetric under side reversal", () => {
  const texts = ["原稿 0012 12 kg", "10012 21 kg。旧版曾写已付款，现否认。"];
  const [a, b] = texts.map((s) => [id, amount, ban].map((r) => scan(s, r).hits.map((h) => h.kind)));
  assert.deepEqual(a, [["literal"], ["literal"], []]);
  assert.deepEqual(b, [["inside"], ["related"], ["literal"]]);
  for (const side of ["a", "b"] as const) {
    const other = side === "a" ? "b" : "a";
    let book = createBook([id, amount, ban]);
    for (const i of [0, 1, 2]) book = decide(book, i, side, { result: "pass" });
    for (const i of [0, 1]) book = decide(book, i, other, { result: "fail" });
    const d = digest(decide(book, 2, other, { result: "unknown" }))!;
    assert.equal(d.failed[side], 0);
    assert.equal(d.failed[other], 2);
    assert.equal(d.unknown, 1);
    assert.equal(d.risk[other], false);
  }
});
