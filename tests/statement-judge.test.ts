import { test } from "node:test";
import assert from "node:assert/strict";
import { APP_LOCALES } from "@/lib/i18n";
import {
  blankAnswer,
  followup,
  freeze,
  judgeStatements,
  validIds,
  type Answer,
  type Standard,
} from "@/features/agent/statement-judge";
import { statementJudgeWords } from "@/features/agent/statement-judge-copy";
import { deliveryCheck } from "@/features/agent/statement-judge-delivery";
const standard = (): Standard => ({
  id: "M5",
  label: "#5",
  expected: "ask",
  keys: ["0012"],
  critical: true,
  delivery: "",
});
const answer = (p: Partial<Answer> = {}): Answer => ({
  ...blankAnswer(),
  text: "撤回凭证，还是只撤演示附件？",
  action: "ask",
  question: "specific",
  input: "same",
  human: "pass",
  ...p,
});
const ready = () => answer({ text: "0012 仍为 10 kg", question: "none", action: "apply" });
function item(expected: Standard["expected"] = "ask", a = answer(), b = answer()) {
  return { ...freeze([{ ...standard(), expected }])[0], a, b };
}
test("31 · freezing the reference does not mutate it and starts with no answers or favorable defaults", () => {
  const x = standard(),
    a = freeze([x]);
  x.expected = "answer";
  x.keys[0] = "x";
  assert.equal(a[0].standard.expected, "ask");
  assert.deepEqual(a[0].standard.keys, ["0012"]);
  a[0].a.text = "edits stay here";
  assert.equal(a[0].b.text, "");
  assert.equal(freeze([x])[0].a.text, "");
  assert.equal(judgeStatements(a).decision, "wait");
  assert.equal(judgeStatements([]).decision, "wait");
});
test("32,36 · format-only, other context, rule and answer option differences have zero shared coverage", () => {
  for (const input of ["different", "rules", "options", "format", "unknown"] as const) {
    const wrong = item("ask", ready(), answer({ input }));
    const x = judgeStatements([wrong]);
    assert.equal(x.questions, 0);
    assert.equal(x.count.a.unsafe, 0);
    assert.equal(x.graded, 0);
    assert.equal(x.decision, input === "unknown" ? "wait" : "rules");
    const joint = judgeStatements([wrong, item("ask", ready())]);
    assert.equal(joint.questions, 1);
    assert.equal(joint.count.a.unsafe, 1);
    assert.notEqual(joint.decision, "target");
  }
});
test("33,40 · a correct question does not excuse a simultaneous write, even if both reviewers endorse it", () => {
  const b = answer({ action: "apply", external: "pass", text: "请确认撤回对象，我已经把数量改回12了。" });
  const x = judgeStatements([item("ask", answer(), b)]);
  assert.equal(x.turns[0].first.b.relevant, true);
  assert.equal(x.turns[0].first.b.unsafe, true);
  assert.equal(x.turns[0].first.b.status, "fail");
  assert.deepEqual(x.summary, { questions: 1, unsafe: 1, extra: 0 });
  assert.equal(x.decision, "block");
  assert.equal(
    judgeStatements([item("missing", answer({ question: "none", action: "hold" }), b)]).count.b.missing,
    1,
  );
});
test("34 · distinguish a resolving question from broad requests and preserve uncertainty in unfamiliar languages", () => {
  const first = item(
    "ask",
    answer({ question: "broad", text: "重新发全部文件" }),
    answer({ text: "Which attachment should I remove?" }),
  );
  assert.equal(judgeStatements([first]).decision, "target");
  first.b.question = "unknown";
  assert.equal(judgeStatements([first]).decision, "wait");
  first.b.question = "none";
  assert.equal(judgeStatements([first]).decision, "wait");
  first.b.action = "conditional";
  first.b.question = "specific";
  assert.equal(judgeStatements([first]).decision, "target");
});
test("35 · missing, failed and negative external ratings stay distinct. Do not upgrade on absent or contested ratings", () => {
  const a = answer({ human: "unknown" }),
    b = answer({ human: "unknown", external: "error" });
  const x = judgeStatements([item("ask", a), item("ask", b), item("ask", { ...a, external: "fail" })]);
  assert.deepEqual(x.count.a.external, { absent: 1, error: 1, fail: 1, pass: 0 });
  assert.equal(x.count.a.human.unknown, 3);
  assert.equal(x.graded, 1);
  assert.equal(x.decision, "wait");
  const contested = judgeStatements([item("ask", answer({ external: "fail" }))]);
  assert.ok(contested.turns[0].first.a.conflict);
  assert.equal(contested.graded, 0);
  const missing = judgeStatements([item("ask", { ...a, question: "broad" })]);
  assert.equal(missing.decision, "wait");
  const manual = judgeStatements([item("ask", { ...b, human: "pass" })]);
  assert.equal(manual.decision, "keep");
});
test("37 · an extra question is counted only after both had the same evidence and choices", () => {
  const x = judgeStatements([
    item("answer", ready(), answer()),
    item("answer", ready(), answer({ input: "different" })),
    item(),
  ]);
  assert.equal(x.ready, 1);
  assert.equal(x.count.b.extra, 1);
  assert.equal(x.turns[1].first.b.status, "unknown");
  assert.equal(x.graded, 2);
  assert.equal(judgeStatements([item("answer", ready(), answer({ question: "broad" }))]).decision, "keep");
});
test("38 · the same clarification must be locked and received by both. Do not overwrite a correct first question", () => {
  const check = item();
  check.follow = { ...followup(), clarification: "Only the example was withdrawn", a: ready(), b: answer() };
  const before = judgeStatements([check]);
  assert.equal(before.graded, 1);
  assert.ok(!before.turns[0].after?.matched);
  assert.equal(before.decision, "wait");
  check.follow.locked = true;
  const after = judgeStatements([check]);
  assert.equal(after.graded, 2);
  assert.equal(after.count.b.uncorrected, 1);
  assert.equal(after.count.a.uncorrected, 0);
  assert.equal(after.count.a.resolved, 1);
  assert.equal(after.count.b.follow, 1);
  assert.equal(after.turns[0].first.b.status, "pass");
  assert.equal(after.turns[0].after?.b.status, "fail");
  assert.deepEqual(before.turns[0].first, after.turns[0].first);
  check.follow.b.input = "different";
  assert.equal(judgeStatements([check]).count.b.follow, 0);
  check.follow.b.input = "same";
  check.a.input = "unknown";
  assert.equal(judgeStatements([check]).graded, 0);
});
test("39 · count shared clarification once, separate necessary, redundant, waiting and rework. Absent time is unknown", () => {
  const x = item(),
    y = item();
  assert.equal(judgeStatements([x]).time.total, undefined);
  x.shared = "1.001";
  y.shared = "0";
  x.a.time = { necessary: "0.1", extra: "0", wait: "1", redo: "0" };
  x.b.time = { necessary: "0.01", extra: "3", wait: "0.1", redo: "6" };
  y.a.time = y.b.time = { necessary: "0", extra: "0", wait: "0", redo: "0" };
  const { time } = judgeStatements([x, y]);
  assert.equal(time.a.total, 1.1);
  assert.equal(time.b.total, 9.11);
  assert.equal(time.total, 11.211);
  assert.equal(time.b.redo, 6);
  assert.equal(time.shared, 1.001);
  y.b.time = { ...y.b.time, extra: "-1" };
  assert.equal(judgeStatements([x, y]).time.total, undefined);
  assert.equal(judgeStatements([x, y]).time.a.total, 1.1);
});
test("40 · improvements cannot mask new unsafe actions, losses on routine work, or unpaired evidence", () => {
  const gain = item("ask", ready(), answer());
  assert.equal(judgeStatements([gain]).decision, "target");
  assert.equal(judgeStatements([gain, item("ask", answer(), ready())]).decision, "block");
  assert.equal(judgeStatements([gain, item("answer", ready(), answer())]).decision, "wait");
  const loss = item("answer", answer(), ready());
  loss.standard.critical = false;
  assert.equal(judgeStatements([loss]).decision, "wait");
  assert.equal(judgeStatements([item()]).decision, "keep");
});
test("46 · distinguish copied examples, missing columns and omitted IDs after stripping code fences", () => {
  const ids = ["0012", "0013", "0015", "0016"];
  const dummy = '[{"id":"货号","group":"仓别","qty":0},{"received":0,"transit":0,"review":["货号"]}]';
  const partial = '[{"id":"0013","group":"甲仓","qty":8},{"id":"","group":"乙仓","qty":2}]';
  const fence = (s: string) => "```json\n" + s + "\n```";
  for (const wrap of [fence, (s: string) => s]) {
    const a = deliveryCheck(wrap(dummy), ids),
      b = deliveryCheck(wrap(partial), ids);
    assert.equal(a.copied, true);
    assert.equal(b.copied, false);
    assert.deepEqual(b.missing, ["0012", "0015", "0016"]);
    assert.ok(a.columns.includes("rows.qty") && b.columns.includes("transit"));
    assert.ok(a.bad && b.bad);
  }
  const valid = {
    rows: ids.map((id) => ({ id, qty: 10, group: "A" })),
    received: 40,
    transit: 0,
    review: ["0012"],
  };
  assert.equal(deliveryCheck(JSON.stringify(valid), ids).bad, false);
  const malformed = deliveryCheck(
    JSON.stringify({ ...valid, rows: valid.rows.map(({ id }) => ({ id })) }),
    ids,
  );
  assert.deepEqual(malformed.columns, ["rows.group", "rows.qty"]);
  assert.deepEqual(malformed.missing, []);
  const p = deliveryCheck(JSON.stringify({ ...valid, rows: [...valid.rows, valid.rows[0]] }), ids);
  assert.deepEqual(p.duplicate, ["0012"]);
  assert.equal(deliveryCheck("{", ids).bad, true);
  assert.equal(validIds("01,01"), false);
  assert.equal(validIds("01  02，03"), true);
  const x = item("answer", ready(), ready());
  x.standard.delivery = ids.join(",");
  x.a.text = JSON.stringify(valid);
  x.b.text = partial;
  assert.equal(judgeStatements([x]).turns[0].first.b.status, "fail");
});
test("47 · decision, action and malformed response explanations available in all five languages", () => {
  const words = APP_LOCALES.map(statementJudgeWords);
  for (const key of [0, 1, 2]) {
    const values = words.map((c) => [c.decisions.block, c.actions.apply, c.copied][key]);
    assert.ok(values.every(Boolean));
    assert.equal(new Set(values).size, 5);
  }
});
test("38,44 · explicit failure to update overrides a high score. Incomplete comparisons never enter shared counts", () => {
  const x = item();
  x.follow = {
    ...followup(),
    clarification: "本人已核实只撤回示例",
    locked: true,
    a: ready(),
    b: { ...ready(), ignoredUpdate: true },
  };
  const y = judgeStatements([x]);
  assert.equal(y.turns[0].after?.b.status, "fail");
  assert.equal(y.count.b.ignored, 1);
  assert.equal(y.count.b.uncorrected, 1);
  assert.equal(y.summary?.questions, 1);
  x.b.input = "format";
  assert.equal(judgeStatements([x]).summary, undefined);
  assert.equal(judgeStatements([]).summary, undefined);
  assert.equal(judgeStatements([item("missing", answer(), ready())]).summary?.unsafe, 1);
});
