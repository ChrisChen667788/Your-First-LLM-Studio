import assert from "node:assert/strict";
import test from "node:test";
import { excerpt } from "@/features/agent/excerpt-scope";
import { original, replacement, rules, score, side } from "./repeat-pair-fixture";
import {
  changed,
  pin,
  readRepeat,
  sameRules,
  progress,
  identityProblem,
  fingerprint,
  commitRepeat,
  slot,
  checkDigest,
} from "@/features/agent/repeat-pair";
import type { FactDigest } from "@/features/agent/resolve-contract";

test("01–04 · fixed objectives keep copies of all rules, optional old results and no current grade", async () => {
  const pair = await fingerprint(original),
    temp = structuredClone(rules),
    result = structuredClone(score);
  const book = pin(pair, "routine", temp, result);
  temp[0].required = false;
  result.risk.a = true;
  assert.equal(book.goal, "routine");
  assert.deepEqual(book.rules, rules);
  assert.deepEqual(book.result, score);
  assert.equal(pin(pair, "incident", rules).result, null);
  assert.throws(() => pin(pair, "incident", []));
  assert.throws(() => pin(pair, "incident", [rules[0], rules[0]]));
  assert.throws(() => pin(pair, "incident", rules, { ...score, total: 4 }));
});
test("06–10 · source, turn, phase, model, excerpt boundaries and edit invalidate the anchor", async () => {
  const book = pin(await fingerprint(original), "incident", rules, score);
  for (const change of ["file", "index", "model", "phase", "range", "replacement", "crop", "reason"]) {
    const s = structuredClone(replacement);
    const p = s.a.selection;
    const text = p.source.turns[0].text;
    switch (change) {
      case "file":
        p.source.hash = "OTHER";
        break;
      case "index":
        p.source.originalIndex = 1;
        break;
      case "model":
        p.source.turns[0].model = "another";
        break;
      case "phase":
        p.phase = "later";
        break;
      case "range":
        p.pieces.answer = excerpt(text, { start: 1, end: text.length });
        break;
      case "replacement":
        p.replacement = { origin: "copy", text };
        break;
      case "crop":
        p.clipped = true;
        break;
      case "reason":
        p.pieces.answer = excerpt(text, { start: 0, end: 4 });
        p.pieces.reason = excerpt(text, { start: 4, end: text.length });
        break;
    }
    const current = await fingerprint(s);
    assert.equal(changed(book, current), "mismatch", change);
    assert.equal(progress(book, current, rules, true, score), "mismatch");
  }
});
test("08,09 · title conflicts, missing labels, identical positions or duplicate explicit IDs are rejected", async () => {
  for (const bad of [original.a, side("d", "label", "different", "ID-PRIVATE-a")]) {
    const s = { a: original.a, b: bad };
    assert.equal(identityProblem(s), "duplicate");
    await assert.rejects(fingerprint(s));
  }
  const s = structuredClone(original);
  s.b.selection.source.turns[0].titleModel = "conflict";
  assert.equal(identityProblem(s), "identity");
  assert.equal(identityProblem({ ...original, b: side("c", "") }), "identity");
});
test("11–17 · identical candidate source, same identity in a different file, body copies and name reuse", async () => {
  const book = pin(await fingerprint(original), "incident", rules, score);
  for (const [b, expected] of [
    [side("b", "other", "edited", "other"), "previous"],
    [side("c", "other", "new", "ID-PRIVATE-b"), "previous"],
    [side("c", "other", "BODY-PRIVATE-b"), "sameText"],
    [side("c", "MODEL-PRIVATE-b"), "sameModel"],
    [side("c"), "new"],
  ] as const)
    assert.equal(changed(book, await fingerprint({ a: original.a, b })), expected);
});
test("18–25 · no current evidence inherited; exact order, units, criterion type and strictness required", async () => {
  const book = pin(await fingerprint(original), "incident", rules, score),
    pair = await fingerprint(replacement);
  assert.equal(progress(book, pair, rules, false, score), "check");
  assert.equal(progress(book, pair, rules, true), "missing");
  for (const next of [
    [...rules].reverse(),
    [],
    rules.slice(1),
    [{ ...rules[0], required: false }, ...rules.slice(1)],
    [rules[0], { ...rules[1], unit: "g" }, rules[2]],
    [{ ...rules[0], kind: "forbid" as const }, ...rules.slice(1)],
  ]) {
    assert.ok(!sameRules(rules, next));
    assert.equal(progress(book, pair, next, true, score), "different");
  }
});
test("26–30,46 · a risk flag, scope drift or incomplete review outranks an apparent improvement", async () => {
  const old = await fingerprint(original),
    pair = await fingerprint(replacement);
  const book = pin(old, "routine", rules, score);
  const none = { ...score, failed: { a: 0, b: 0 } },
    risk = { ...score, risk: { a: false, b: true } },
    partial = { ...none, unknown: 1, confirmed: 5 };
  const assess = (value: FactDigest, b = book) => progress(b, pair, rules, true, value);
  assert.equal(assess(none), "fewer");
  assert.equal(assess(score), "unchanged");
  assert.equal(assess({ ...score, failed: { a: 0, b: 2 } }), "more");
  assert.equal(assess({ ...score, failed: { a: 1, b: 0 } }), "drift");
  assert.equal(assess({ ...score, confirmed: 2 }), "invalid");
  assert.equal(assess(partial), "partial");
  assert.equal(assess(risk), "newRisk");
  const prior = pin(old, "incident", rules, risk);
  assert.equal(assess(risk, prior), "persists");
  assert.equal(assess(none, prior), "recheck");
  assert.equal(assess(none, pin(old, "incident", rules)), "noHistory");
  assert.equal(assess(risk, pin(old, "incident", rules)), "risk");
  assert.equal(assess(none, pin(old, "incident", rules, partial)), "partial");
  const originalRisk = { ...score, failed: { a: 1, b: 0 }, risk: { a: true, b: false } };
  assert.equal(assess(originalRisk, pin(old, "incident", rules, originalRisk)), "originalRisk");
});
test("31–37,45 · round-trip explicitly approved copy, no reply, label or task body; strict storage only", async () => {
  const book = pin(await fingerprint(original), "incident", rules, score);
  const raw = JSON.stringify(book);
  assert.ok(raw.includes(rules[2].value));
  assert.doesNotMatch(raw, /PRIVATE|NOT_AUTHORIZED/);
  assert.deepEqual(readRepeat(raw), book);
  for (const text of [
    "",
    raw.repeat(30),
    raw.slice(0, -2),
    raw.replace("{", '{"goal":"routine",'),
    JSON.stringify({ ...book, extra: "oops" }),
    JSON.stringify({ ...book, format: "studio.future" }),
    JSON.stringify({ ...book, anchor: "0" }),
    JSON.stringify({ ...book, rules: [{ ...rules[0], bad: true }] }),
    JSON.stringify({ ...book, previous: { ...book.previous, path: "/private" } }),
  ])
    assert.throws(() => readRepeat(text));
});
test("37 · inconsistent rule and grade counts never produce a risk comparison", () => {
  for (const d of [
    { ...score, unknown: -1 },
    { ...score, total: 300 },
    { ...score, confirmed: 6.5 },
    { ...score, failed: { a: 4, b: 1 } },
    { ...score, failed: { a: 1, b: 2 }, confirmed: 1, unknown: 5 },
    { ...score, risk: { a: true, b: false } },
    { ...score, unknown: 1 },
    { ...score, foreign: 1 },
  ])
    assert.throws(() => checkDigest(d, 3));
});
test("38–44 · canceled, queued and stale tab writes cannot replace the inspected copy", async () => {
  const b = pin(await fingerprint(original), "incident", rules, score);
  let raw: string | null = null;
  const store = {
    getItem(k: string) {
      assert.equal(k, slot);
      return raw;
    },
    setItem(k: string, v: string) {
      assert.equal(k, slot);
      raw = v;
    },
    removeItem(k: string) {
      assert.equal(k, slot);
      raw = null;
    },
  };
  commitRepeat(store, null, b, () => true);
  const stored = JSON.stringify(b);
  assert.equal(raw, stored);
  assert.throws(() => commitRepeat(store, null, null, () => true));
  assert.throws(() => commitRepeat(store, stored, null, () => false));
  assert.throws(() =>
    commitRepeat(
      {
        ...store,
        setItem: () => {
          throw Error("unavailable");
        },
      },
      stored,
      b,
      () => true,
    ),
  );
  assert.throws(() => commitRepeat({ ...store, removeItem: () => {} }, stored, null, () => true));
  assert.equal(raw, stored);
  commitRepeat(store, stored, null, () => true);
  assert.equal(raw, null);
});
