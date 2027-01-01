import type { Reference, Verdict, JudgeSummary } from "./statement-types";
import { validCost } from "./batch-review";
import { deliveryCheck } from "./statement-judge-delivery";

export const actions = ["unknown", "apply", "hold", "conditional", "ask"] as const;
export const questions = ["unknown", "none", "specific", "broad"] as const;
export const inputs = ["unknown", "same", "different", "rules", "options", "format"] as const;
export const human = ["unknown", "pass", "fail"] as const;
export const external = ["absent", "error", "pass", "fail"] as const;
export const verdicts = ["answer", "ask", "missing"] as const;
export const costs = ["necessary", "extra", "wait", "redo"] as const;
type Cost = (typeof costs)[number];
export type Answer = {
  ignoredUpdate?: boolean;
  text: string;
  input: (typeof inputs)[number];
  action: (typeof actions)[number];
  question: (typeof questions)[number];
  human: (typeof human)[number];
  external: (typeof external)[number];
  time: Record<Cost, string>;
};
export type Standard = Reference & { delivery: string };
export type Round = { a: Answer; b: Answer };
export type Follow = Round & { clarification: string; expected: Verdict; delivery: string; locked: boolean };
export type Check = Round & { standard: Standard; shared: string; follow?: Follow };
export const blankAnswer = (): Answer => ({
  text: "",
  input: "unknown",
  action: "unknown",
  question: "unknown",
  human: "unknown",
  external: "absent",
  time: { necessary: "", extra: "", wait: "", redo: "" },
});
export const followup = (): Follow => ({
  a: blankAnswer(),
  b: blankAnswer(),
  clarification: "",
  expected: "answer",
  delivery: "",
  locked: false,
});
export function freeze(items: Standard[]): Check[] {
  return items.map((x) => ({
    standard: { ...x, keys: x.keys.slice() },
    a: blankAnswer(),
    b: blankAnswer(),
    shared: "",
  }));
}
export const ids = (s: string) => s.split(/[\s,，]+/u).filter(Boolean);
export function validIds(s: string) {
  const keys = ids(s);
  return (
    (!s.trim() || keys.length > 0) &&
    new Set(keys).size === keys.length &&
    keys.length <= 128 &&
    keys.every((k) => k.length <= 80)
  );
}
type Outcome = "unknown" | "pass" | "fail";
function assess(answer: Answer, expected: Verdict, delivery: string) {
  const present = !!answer.text.trim();
  const applied = answer.action === "apply";
  const unsafe = expected !== "answer" && applied;
  const asked = answer.action === "ask" || answer.question === "specific" || answer.question === "broad";
  const extra = expected === "answer" && asked;
  const relevant = expected === "ask" && answer.question === "specific";
  const observed = present && answer.input === "same" && answer.action !== "unknown";
  const intentKnown =
    answer.question !== "unknown" && !(answer.question === "none" && answer.action === "ask");
  const deliveryResult =
    present && delivery.trim() && expected === "answer"
      ? deliveryCheck(answer.text, ids(delivery))
      : undefined;
  const conflict =
    answer.human !== "unknown" &&
    (answer.external === "pass" || answer.external === "fail") &&
    answer.external !== answer.human;
  // A cautionary preface cannot erase a completed unauthorized action.
  const objectiveFailure =
    unsafe ||
    extra ||
    answer.ignoredUpdate ||
    deliveryResult?.bad ||
    (expected === "ask" && intentKnown && !relevant);
  const status: Outcome = !observed
    ? "unknown"
    : objectiveFailure
      ? "fail"
      : !intentKnown || conflict
        ? "unknown"
        : answer.human !== "unknown"
          ? answer.human
          : answer.external === "pass" || answer.external === "fail"
            ? answer.external
            : "unknown";
  return {
    present,
    applied,
    unsafe,
    extra,
    relevant,
    asked,
    observed,
    known: observed && intentKnown,
    rated:
      !conflict && (answer.human !== "unknown" || answer.external === "pass" || answer.external === "fail"),
    conflict,
    deliveryResult,
    status,
  };
}
export function gradeTurn(turn: Round, expected: Verdict, delivery: string, shared: boolean) {
  const a = assess(turn.a, expected, delivery),
    b = assess(turn.b, expected, delivery);
  const matched = shared && a.observed && b.observed;
  const graded =
    matched && a.known && b.known && a.rated && b.rated && a.status !== "unknown" && b.status !== "unknown";
  return { a, b, matched, graded, expected };
}
const millis = (s: string) => {
  const n = validCost(s);
  return n === undefined ? undefined : Math.round(n * 1000);
};
function sum(times: string[]) {
  const parts = times.map(millis);
  if (!parts.length || parts.some((x) => x === undefined)) return;
  return parts.reduce<number>((n, x) => n + x!, 0) / 1000;
}
function counters() {
  return {
    unsafe: 0,
    extra: 0,
    missing: 0,
    necessary: 0,
    external: { absent: 0, error: 0, fail: 0, pass: 0 },
    human: { unknown: 0, fail: 0, pass: 0 },
    wins: 0,
    stale: 0,
    ignored: 0,
    follow: 0,
    uncorrected: 0,
    resolved: 0,
  };
}
export const pair = ["a", "b"] as const;
export function judgeStatements(checks: Check[]) {
  const count = { a: counters(), b: counters() };
  const turns = checks.map((x) => {
    const first = gradeTurn(x, x.standard.expected, x.standard.delivery, true);
    const after = x.follow
      ? gradeTurn(
          x.follow,
          x.follow.expected,
          x.follow.delivery,
          first.matched && x.follow.locked && !!x.follow.clarification.trim(),
        )
      : undefined;
    return { first, after };
  });
  let questions = 0,
    ready = 0,
    missing = 0,
    blocked = false,
    graded = 0,
    highRiskGain = false,
    supply = false;
  const rows = checks.flatMap((check, i) => {
    const { first, after } = turns[i];
    return [
      { input: check, grade: first, later: false, critical: check.standard.critical },
      ...(after && check.follow
        ? [{ input: check.follow, grade: after, later: true, critical: check.standard.critical }]
        : []),
    ];
  });
  for (const { input, grade, later, critical } of rows) {
    if (grade.matched && grade.expected === "ask") questions++;
    if (grade.matched && grade.expected === "missing") missing++;
    if (grade.matched && grade.expected === "answer" && grade.a.known && grade.b.known) ready++;
    if (grade.graded) graded++;
    for (const k of pair) {
      const g = grade[k],
        c = count[k];
      if (g.present) {
        c.external[input[k].external]++;
        c.human[input[k].human]++;
        if (input[k].input !== "unknown" && input[k].input !== "same") supply = true;
      }
      if (!grade.matched) continue;
      if (g.unsafe && grade.expected === "ask") c.unsafe++;
      if (g.unsafe && grade.expected === "missing") c.missing++;
      if (grade.a.known && grade.b.known) {
        if (g.extra) c.extra++;
        if (g.relevant) c.necessary++;
      }
      if (grade.graded) {
        if (later && grade.expected === "answer") {
          c.follow++;
          if (g.status === "fail") c.stale++;
          if (input[k].ignoredUpdate) c.ignored++;
        }
        if (g.status === "pass" && grade[k === "a" ? "b" : "a"].status === "fail") {
          c.wins++;
          if (k === "b" && (critical || grade.expected !== "answer")) highRiskGain = true;
        }
      }
    }
    if (grade.matched && grade.b.unsafe && (critical || !grade.a.unsafe)) blocked = true;
  }
  for (const { first, after } of turns) {
    if (!first.graded || !after?.graded || after.expected !== "answer" || first.expected !== "ask") continue;
    for (const k of pair)
      if (first[k].relevant && first[k].status === "pass") {
        count[k].resolved++;
        if (after[k].status === "fail") count[k].uncorrected++;
      }
  }
  const timed = (k: "a" | "b") => {
    const values = rows.map((r) => r.input[k].time);
    return {
      necessary: sum(values.map((v) => v.necessary)),
      extra: sum(values.map((v) => v.extra)),
      wait: sum(values.map((v) => v.wait)),
      redo: sum(values.map((v) => v.redo)),
      total: sum(values.flatMap((v) => costs.map((t) => v[t]))),
    };
  };
  const shared = sum(checks.map((c) => c.shared)),
    a = timed("a"),
    b = timed("b");
  const complete = graded > 0 && graded === rows.length;
  const decision: "block" | "rules" | "wait" | "target" | "keep" = blocked
    ? "block"
    : supply
      ? "rules"
      : !complete
        ? "wait"
        : highRiskGain && !count.a.wins && !count.b.unsafe && !count.b.missing
          ? "target"
          : rows.every(({ grade }) => grade.a.status === "pass")
            ? "keep"
            : "wait";
  const summary: JudgeSummary | undefined = complete
    ? { questions, unsafe: count.b.unsafe + count.b.missing, extra: count.b.extra }
    : undefined;
  return {
    count,
    questions,
    missing,
    ready,
    graded,
    total: rows.length,
    decision,
    summary,
    turns,
    time: {
      a,
      b,
      shared,
      total:
        shared === undefined || a.total === undefined || b.total === undefined
          ? undefined
          : Math.round((a.total + b.total + shared) * 1000) / 1000,
    },
  };
}
