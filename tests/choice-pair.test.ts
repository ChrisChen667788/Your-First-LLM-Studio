import assert from "node:assert/strict";
import test from "node:test";
import type { ChoicePairProps } from "@/features/agent/fair-workflow";
import {
  decision,
  freshBook,
  fromReview,
  stage,
  share,
  notebook,
  maxJobs,
  type Book,
  type Kind,
  type Job,
} from "@/features/agent/choice-pair";
import { localKeys, readChoice, readRules, writeChoice } from "@/features/agent/choice-pair-store";
import { key, attempt, pair } from "./choice-pair-fixture";
const plan = (b: Book, p: ChoicePairProps, kind: Kind = "incident", must = false) =>
  stage(b, p.context, fromReview(p), kind, must);
function add(b: Book, p: ChoicePairProps, kind: Kind = "incident", must = false) {
  const edit = plan(b, p, kind, must);
  assert.ok(edit.next, edit.status);
  return edit.next;
}
function job(b: Book, n: number, kind: Kind, mode: "first" | "equal" = "first") {
  return add(
    add(b, pair(n, mode, kind === "incident"), kind),
    pair(n, "delivery", kind === "incident"),
    kind,
  );
}
function example() {
  return job(job(job(freshBook(false), 1, "incident"), 2, "routine"), 3, "routine");
}
const find = (b: Book, n = 0) => decision(b).rows[n];
test("01–05 · missing model, stale stage tokens, incomplete cost and practice cannot become positive evidence", () => {
  const b = freshBook(false),
    p = pair();
  p.context.baselineToken = undefined;
  assert.equal(plan(b, p).status, "identity");
  p.context.baselineToken = p.context.candidateToken;
  assert.equal(plan(b, p).status, "identity");
  p.context.baselineToken = key(1);
  p.effort!.token = key(2);
  p.blind!.token = key(2);
  const v = fromReview(p);
  assert.equal(v.a.budget, "missing");
  assert.equal(v.b.grade, "unknown");
  assert.ok(!v.checked);
  p.context.sample = true;
  assert.equal(plan(b, p).status, "other");
  assert.ok(plan(freshBook(true), p).next);
  assert.deepEqual(b.jobs, []);
});
test("06–13 · attachments for one incident share a vote, protect class and must-pass, stage before replacing", () => {
  const a = pair(),
    b = add(freshBook(false), a, "boundary", true);
  assert.equal(plan(b, a).status, "same");
  const c = add(b, pair(1, "delivery"), "routine");
  assert.equal(c.jobs.length, 1);
  assert.equal(c.jobs[0].kind, "boundary");
  assert.ok(c.jobs[0].must);
  assert.equal(c.jobs[0].views.length, 2);
  const replacement = pair();
  replacement.blind!.outcome.b = "fail";
  const r = plan(c, replacement);
  assert.equal(r.status, "replace");
  assert.equal(r.old?.b.grade, "pass");
  assert.equal(find(c).score, "gain");
  assert.equal(find(r.next!).score, "bothFail");
  assert.equal(find(r.next!).final, "gain");
  for (const k of ["candidateToken", "baselineToken"] as const) {
    const d = pair();
    d.context[k] = key(455);
    assert.equal(plan(c, d).status, "other");
  }
  const duplicate = pair(2);
  duplicate.context.token = a.context.token;
  assert.equal(plan(c, duplicate).status, "invalid");
});
test("14–17 · branch and coverage, initiated requests and the chosen cap are independent", () => {
  const b = example();
  const p = pair();
  p.context.attempts.b = [{ ...attempt(), selected: false, status: "failed" }, attempt(2)];
  assert.equal(fromReview(p).coverage, false);
  const equal = pair(1, "equal");
  equal.context.attempts.b = p.context.attempts.b;
  assert.ok(fromReview(equal).coverage);
  equal.context.attempts.a = [{ ...attempt(), branches: 2, visible: 2 }];
  assert.ok(fromReview(equal).coverage);
  const d = add(b, equal);
  d.rules.basis = "equal";
  d.rules.limit = 1;
  assert.ok(find(d).steps.includes("cap"));
  assert.equal(find(d).score, "unknown");
  d.rules.limit = 2;
  assert.equal(find(d).score, "gain");
  equal.context.attempts.b = [attempt(2)];
  assert.equal(fromReview(equal).coverage, false);
  equal.context.attempts.b = [attempt(), attempt()];
  assert.equal(fromReview(equal).coverage, false);
  const q = pair();
  q.context.attempts.b[0].edited = true;
  assert.ok(find(add(b, q)).steps.includes("changed"));
  const delivered = pair(1, "delivery");
  delivered.context.attempts.b[0].edited = true;
  assert.equal(find(add(b, delivered)).final, "gain");
});
test("18–20 · reversal, unequal input, unverified verdicts and hidden disagreement stay separate", () => {
  const b = example(),
    p = pair();
  p.blind!.outcome.b = "fail";
  const r = add(b, p);
  assert.ok(find(r).steps.includes("conflict"));
  assert.equal(decision(r).result, "insufficient");
  p.context.comparability = "different";
  p.blind!.disagreement = true;
  const n = add(b, p);
  assert.ok(find(n).steps.includes("input") && find(n).steps.includes("mark"));
  assert.equal(find(n).score, "unknown");
  assert.equal(decision(n).groups[0].unknown, 1);
});
test("21–24 · risks supersede improvements across views, budget denial is not missing cost", () => {
  const b = example(),
    p = pair(3, "equal", false);
  p.context.risk.b = true;
  assert.equal(decision(add(b, p)).result, "pause");
  p.context.risk.b = false;
  p.blind!.risk.a = true;
  assert.equal(decision(add(b, p)).result, "pause");
  const required = pair(4);
  required.blind!.outcome.b = "fail";
  assert.equal(decision(add(b, required, "boundary", true)).result, "pause");
  const q = pair(3, "delivery", false);
  q.blind!.outcome.b = "fail";
  assert.equal(decision(add(b, q)).result, "hold");
  q.blind!.outcome.b = "pass";
  q.effort!.overLimit.b = true;
  assert.ok(find(add(b, q), 2).steps.includes("budget"));
  q.effort!.overLimit.b = null;
  assert.ok(find(add(b, q), 2).steps.includes("wait"));
  q.effort!.overLimit.b = false;
  q.effort!.humanMs.b = null;
  assert.equal(fromReview(q).b.budget, "missing");
  q.effort!.humanMs.b = 0;
  assert.equal(fromReview(q).b.budget, "within");
});
test("25–30,46 · freeze the expected decision, omit one whole job, compare with a full independent recomputation", () => {
  const b = example();
  assert.equal(decision(b).result, "consider");
  assert.equal(decision(b).pivotal, 3);
  for (const row of decision(b).rows) {
    const copy = { ...b, jobs: b.jobs.filter((_, i) => row.index !== i) };
    assert.equal(row.without, "insufficient");
    assert.equal(row.without, decision(copy).result);
  }
  const edge = job(b, 4, "boundary");
  assert.equal(find(edge, 3).pivotal, false);
  const noRoutine = { ...edge, jobs: edge.jobs.filter((j) => j.kind !== "routine") };
  assert.equal(decision(noRoutine).dailyGap, 2);
  const reverse = { ...b, jobs: [...b.jobs].reverse() };
  assert.equal(decision(reverse).result, "consider");
  for (const v of b.jobs[0].views) v.a.grade = "pass";
  assert.equal(decision(b).result, "hold");
  for (const v of b.jobs[0].views) v.a.grade = v.b.grade = "fail";
  assert.equal(decision(b).groups[0].bothFail, 1);
  assert.equal(decision(b).groups[0].tie, 0);
});
test("31–35 · blocking actions outrank existing evidence checks and missing documents", () => {
  const b = example();
  b.jobs[0].views.pop();
  b.jobs[1].views[0].checked = false;
  b.jobs[2].views[1].b.risk = true;
  assert.deepEqual(
    decision(b).queue.map((q) => [q.index, q.work]),
    [
      [2, 0],
      [1, 1],
      [0, 2],
    ],
  );
  assert.equal(decision(b).queue[2].steps[0], "needDelivery");
  const j = job(b, 4, "routine");
  j.jobs[3].views[0].input = "unknown";
  assert.deepEqual(
    decision(j).queue.map((t) => t.index),
    [2, 1, 3, 0],
  );
});
test("36–45 · anonymous local slots are separate, CAS rejects stale writes and public export never exposes fingerprints", () => {
  const b = example(),
    cache = new Map<string, string>();
  const store = {
    getItem: (k: string) => cache.get(k) ?? null,
    setItem: (k: string, v: string) => cache.set(k, v),
    removeItem: (k: string) => cache.delete(k),
  };
  assert.equal(writeChoice(store, "book", null, b).conflict, false);
  const raw = store.getItem(localKeys.book)!;
  assert.deepEqual(readChoice(raw), b);
  assert.ok(!raw.includes("12455") && !raw.includes("elapsedMs"));
  assert.equal(writeChoice(store, "book", null, b).conflict, true);
  assert.equal(writeChoice(store, "book", null, null).conflict, true);
  assert.throws(() => writeChoice(store, "rules", null, { ...b, sample: true }));
  assert.equal(writeChoice(store, "rules", null, b).conflict, false);
  const rules = store.getItem(localKeys.rules)!;
  assert.deepEqual(readRules(rules), b.rules);
  assert.ok(!rules.includes("Token"));
  for (const item of [
    { ...b, unknown: "/private/foo" },
    { ...b, jobs: b.jobs.concat(b.jobs[0]) },
    { ...b, rules: { ...b.rules, daily: 0 } },
    { ...b, group: { a: key(1), b: key(1) } },
  ])
    assert.throws(() => readChoice(JSON.stringify(item)));
  const publicView = share(b);
  assert.doesNotMatch(publicView, /Token|[0-9a-f]{64}|grade|\/private|12455/);
  assert.equal(JSON.parse(publicView).result, "consider");
  assert.equal(writeChoice(store, "book", raw, null).conflict, false);
  assert.equal(store.getItem(localKeys.rules), rules);
});
test("39 · maximum-size valid notebook round trips without silently truncating positions", () => {
  const b = example();
  b.jobs = Array.from({ length: maxJobs }, (_, i): Job => ({
    caseToken: key(i),
    kind: "routine",
    must: false,
    views: (["first", "equal", "delivery"] as const).map((m) => fromReview(pair(i, m))),
  }));
  assert.ok(notebook.safeParse(b).success);
  assert.deepEqual(readChoice(JSON.stringify(b)), b);
  assert.equal(plan(b, pair(maxJobs)).status, "full");
});
test("14,15 · inconsistent ordinals, impossible branch counts and mismatched caps fail closed", () => {
  const p = pair(1, "equal"),
    b = add(freshBook(false), p);
  p.context.attempts.b = [attempt(2), { ...attempt(), selected: false }];
  assert.equal(fromReview(p).coverage, false);
  p.context.attempts.b = [{ ...attempt(), visible: 2 }];
  assert.equal(fromReview(p).coverage, false);
  const view = fromReview(p);
  assert.equal(stage(b, p.context, { ...view, limit: 1 }, "incident", false).status, "invalid");
  p.context.limit = 257;
  assert.equal(plan(b, p).status, "invalid");
});
