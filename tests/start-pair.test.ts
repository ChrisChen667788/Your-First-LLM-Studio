import assert from "node:assert/strict";
import test from "node:test";
import { APP_LOCALES } from "@/lib/i18n";
import {
  blank,
  changed,
  keep,
  lines,
  maxText,
  normalize,
  notices,
  pair,
  prepare,
  problem,
  revise,
  type Draft,
} from "@/features/agent/start-pair";
import { startWords } from "@/features/agent/start-pair-copy";
import {
  blankLane,
  complete,
  delivery,
  deliveryToken,
  evaluate,
  modelOf,
  pieceError,
  sameReply,
  turnOf,
} from "@/features/agent/excerpt-scope";
import { investigate } from "@/features/agent/fair-compare";
import { originalFile } from "@/features/agent/fair-source";

const a = { ...blank(), text: "会议信息 · 14:00" },
  b = { ...blank(), text: "会议信息 · 15:00" };
const both = { a: true, b: true };
const check = (text: string) => problem({ ...a, text });
test("01–09 · native copy is empty, optional model, practice cannot appear in the personal flow", async () => {
  const start = pair();
  assert.notEqual(start.a, start.b);
  assert.ok(!changed(start.a));
  assert.equal(new Set(APP_LOCALES.map((l) => startWords(l).heading)).size, 5);
  for (const locale of APP_LOCALES) {
    const p = startWords(locale);
    assert.notEqual(p.example.a.text, p.example.b.text);
    await assert.rejects(prepare(p.example, both, true, false));
    const [left, right] = await prepare(p.example, both, true, true);
    assert.equal(modelOf(left), "");
    assert.ok(delivery(left).includes("14:00") && delivery(right).includes("15:00"));
  }
  for (const raw of ["", " ", "\t\r\n", "\u200b\u2060"]) assert.equal(check(raw), "empty");
  assert.equal(lines(""), 0);
  assert.equal(lines("1\r\n2\r3\n4"), 4);
  assert.equal(lines("a".repeat(5100)), 1);
});
test("10–15 · reject overlong, malformed, multi-speaker, hidden or ambiguous input without extracting a guessed reply", () => {
  assert.equal(check("a".repeat(maxText)), undefined);
  assert.equal(check("a".repeat(maxText + 1)), "limit");
  for (const body of ["x\u0000y", "x\uFFFDy", "x\uDC00", "x\uD800"]) assert.equal(check(body), "invalid");
  for (const name of [
    "user",
    "Tool",
    "**Assistant**",
    "Developer",
    "### System",
    "模型",
    "用户",
    "助手",
    "用戶",
    "アシスタント",
    "시스템",
  ])
    assert.equal(check("hello\n" + name + ": ok"), "roles", name);
  for (const x of [
    "<think>private</think>ok",
    "<think>unfinished",
    "</analysis>ok",
    "[思考]test",
    "<tool_result>hello",
    "<|im_start|>",
    '{"item":"<mm:think>"}',
    "<attachment>private</attachment>",
    "<!-- hidden -->",
  ])
    assert.equal(check(x), "hidden", x);
  for (const x of [
    'data: {"x":true}',
    "event: response.created",
    '{"role":"assistant","content":"hi"}',
    '{"choices":[]}',
    '{"messages":[]}',
    '{"thinking":"secret"}',
    '{"tool_calls":[]}',
  ])
    assert.equal(check(x), "envelope");
  assert.equal(check('literal: <a href="https://example.invalid">tag</a>'), undefined);
});
test("16–20 · selection uses textarea positions, correction can be undone once and stale recovery is cleared", () => {
  const d = { ...a, text: "user: private\r\n🙂 ok" };
  const start = normalize(d.text).indexOf("🙂");
  const s = keep(d, start, start + 5)!;
  assert.equal(s.text, "🙂 ok");
  assert.equal(keep(d, start, start + 1), undefined);
  assert.equal(keep(d, start, start), undefined);
  assert.equal(keep(d, start + 1, start + 4), undefined);
  const selected = revise({ current: d }, { selection: s });
  assert.deepEqual(revise(selected, "undo"), { current: d });
  const cleared = revise(selected, "clear");
  assert.ok(!changed(cleared.current));
  assert.deepEqual(revise(cleared, "undo"), { current: s });
  const fresh = revise(cleared, { edit: { text: "replacement" } });
  assert.equal(revise(fresh, "undo"), fresh);
});
test("21–25 · preserve spacing, format, provided model label and declared phase without inventing metadata", async () => {
  for (const model of ["name@example.com", "../secret", "/private/data", "C:/test", "x".repeat(161)])
    assert.equal(problem({ ...a, model }), "model");
  const data = {
    a: {
      ...a,
      text: "id\tquantity\r\n0012\t12  ",
      kind: "table",
      model: "Local/Q4_K:latest",
      phase: "later",
    } as Draft,
    b: { ...b, text: ' {"id":"0012", "quantity":12} ', kind: "json" } as Draft,
  };
  const [x, y] = await prepare(data, both, false, false);
  assert.equal(delivery(x), "id\tquantity\n0012\t12  ");
  assert.equal(delivery(y), data.b.text);
  assert.equal(x.kind, "table");
  assert.equal(x.phase, "later");
  assert.equal(y.kind, "json");
  assert.equal(modelOf(x), "Local/Q4_K:latest");
  assert.equal(turnOf(x).model, undefined);
});
test("26–30,36 · whitespace and label differences cannot manufacture two generations", async () => {
  const reply = { ...a, model: "A" };
  assert.deepEqual(notices({ a: reply, b: reply }), ["duplicate", "shared", "phase"]);
  assert.deepEqual(notices({ a, b: { ...a, text: " " + a.text } }), ["space", "phase"]);
  assert.deepEqual(notices({ a: { ...a, phase: "first" }, b: { ...b, phase: "later", text: "later…" } }), [
    "phase",
    "cut",
  ]);
  const [x, y] = await prepare(
    { a: reply, b: { ...reply, text: " " + reply.text, model: "B" } },
    both,
    false,
    false,
  );
  assert.ok(sameReply(x, y));
  assert.notEqual(delivery(x), delivery(y));
});
test("31–38 · partial consent or one damaged side cannot deliver half a pair or the unselected original", async () => {
  const selected = keep({ ...a, text: "secret answer" }, 7, 13)!;
  for (const cons of [
    { a: true, b: false },
    { a: false, b: true },
    { a: false, b: false },
  ])
    await assert.rejects(prepare({ a: selected, b }, cons, false, false));
  await assert.rejects(prepare({ a: selected, b: blank() }, both, false, false));
  const [x, y] = await prepare({ a: selected, b }, both, false, false);
  assert.doesNotMatch(JSON.stringify(x), /secret/);
  for (const side of [x, y]) {
    assert.equal(await deliveryToken(side), undefined);
    assert.equal(originalFile(side), undefined);
    assert.equal(complete(side), false);
    assert.equal(pieceError(side), undefined);
    assert.equal(side.adopted, false);
    assert.equal(turnOf(side).identity, undefined);
  }
});
test("46 · sealed meeting-time example stays unverified in both directions without request records", async () => {
  const [x, y] = await prepare({ a, b }, both, false, false),
    [r, l] = await prepare({ a: b, b: a }, both, false, false);
  assert.deepEqual([x, y], [l, r]);
  const report = evaluate(
    { a: blankLane(x), b: blankLane(y) },
    { paired: true, sameTask: true, relation: "distinct", issue: "status", clues: {} },
    false,
  );
  for (const gap of ["align", "model", "identity", "partial"] as const) assert.ok(report.needs.includes(gap));
  assert.ok(!report.entire && !report.matched);
  const verdict = investigate({}, "first", 1, { task: true, identical: false, partial: true, sample: false });
  assert.deepEqual(verdict.reasons, ["input", "partial"]);
  assert.equal(verdict.comparability, "unknown");
});
