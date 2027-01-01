import test from "node:test";
import assert from "node:assert/strict";
import { routes, diff, delta, preview, type Step } from "@/features/agent/resolve-plan";
import { type Grant, investigate } from "@/features/agent/fair-compare";
import { readTrace } from "@/features/agent/fair-source";
import { work, type Signals } from "@/features/agent/resolve-work";
import type { FairContext } from "@/features/agent/fair-workflow";
import { bridge } from "@/features/agent/fair-bridge";
import { original, rules, score } from "./repeat-pair-fixture";
import { chat, A1, B1 } from "./fixtures/fair-case";
const step = (
  id: string,
  covers: string[],
  page = "input",
  requires: string[] = [],
  extra: string[] = [],
): Step => ({ id, covers, page, requires, extra });
const selected = (plans: ReturnType<typeof routes>) => plans.best.map((r) => r.steps[0]?.id);
const grant = (data: unknown): Grant => ({
  rows: readTrace(chat(data)),
  index: 0,
  manual: false,
  collision: false,
  method: "first",
  complete: true,
});
const pair = { a: grant(A1), b: grant(B1) };
const guard = { task: true, sample: false, partial: false, identical: false };
const first = investigate(pair, "first", 1, guard),
  delivery = investigate(pair, "delivery", 0, guard);
const ctx: FairContext = {
  mode: "first",
  limit: 1,
  sample: false,
  comparability: "same",
  complete: { a: true, b: true },
  attempts: { a: first.histories.a!.attempts, b: first.histories.b!.attempts },
  risk: { a: false, b: false },
  token: "current",
  caseToken: "case",
};
const own = { a: true, b: true };
const verified: Signals = {
  token: ctx.token,
  blind: {
    token: ctx.token,
    verified: true,
    deliveryVerified: true,
    outcome: { a: "pass", b: "pass" },
    disagreement: false,
    risk: { a: false, b: false },
  },
};
test("05/12/36 · equal totals cannot authorize reuse across different rule sets", async () => {
  const bind = (r: typeof rules) =>
    bridge(original, pair, pair, first, "first", false, "quantity", {}, score, r);
  const a = await bind(rules);
  const b = await bind(rules.map((r, i) => (i === 0 ? { ...r, value: "0099" } : r)));
  assert.equal(a.context.caseToken, b.context.caseToken);
  assert.notEqual(a.context.token, b.context.token);
  assert.equal(a.context.token, (await bind(structuredClone(rules))).context.token);
  for (const value of [a.context, b.context]) {
    assert.deepEqual(value.checkedFailures, score.failed);
    assert.doesNotMatch(JSON.stringify(value), /私有试验|NOT_AUTHORIZED|BODY-PRIVATE|MODEL-PRIVATE/);
  }
  const switched = { ...pair, b: { ...pair.b, index: 1, rows: [...pair.b.rows, ...pair.b.rows] } };
  const off = await bridge(original, pair, switched, first, "first", false, "quantity", {}, score, rules);
  assert.equal(off.context.checkedFailures, undefined);
  assert.equal(off.context.comparability, "unknown");
  assert.equal(off.context.factsChanged, true);
});
test("02/24/26 · B-only gaps, immutable differences and independent corrections", () => {
  const data = work(
    ctx,
    { ...first, reasons: ["partial", "role"], partialSides: ["b"] },
    pair,
    undefined,
    own,
    false,
  );
  assert.deepEqual(
    data.actions.filter((a) => a.task === "partial").map((a) => a.target),
    ["ex-edit=b"],
  );
  assert.ok(!data.actions.some((a) => a.target.startsWith("fi-need")));
  const review = work(
    { ...ctx, mode: "delivery" },
    delivery,
    pair,
    {
      ...verified,
      effort: {
        token: ctx.token,
        fields: { a: ["event-0", "queue", "event-1", "ready", "add"], b: [] },
        complete: { a: false, b: true },
        elapsedMs: { a: null, b: 1 },
        humanMs: { a: null, b: 0 },
        interactions: { a: null, b: 0 },
        overLimit: { a: null, b: false },
      },
    },
    own,
    false,
  );
  const edits = review.actions.filter((a) => a.side === "a" && a.page === "effort" && a.covers.length === 1);
  assert.equal(new Set(edits.flatMap((a) => a.covers)).size, 5);
  assert.ok(edits.some((a) => a.target === "ep-input=a-work-1-start"));
});
test("01–05,31–36 · isolate scope and preference, never clear risk by timing or by an old review", () => {
  const pending = work(ctx, first, pair, { ...verified, token: "prior" }, own, false);
  assert.ok(pending.tasks.some((t) => t.kind === "grade"));
  assert.ok(
    pending.tasks.filter((t) => t.kind === "preference" || t.kind === "cost").every((t) => t.optional),
  );
  const confirmed = work(ctx, first, pair, verified, own, false);
  assert.deepEqual(
    confirmed.tasks.filter((t) => !t.optional).map((t) => t.kind),
    ["decision"],
  );
  assert.ok(
    work({ ...ctx, mode: "delivery" }, delivery, pair, verified, own, false).tasks.some(
      (t) => t.kind === "cost" && !t.optional,
    ),
  );
  for (const data of [
    { ...verified, choice: "pause" },
    { ...verified, blind: { ...verified.blind!, risk: { a: false, b: true } } },
  ]) {
    const blocked = work(ctx, first, pair, data, own, false);
    assert.ok(blocked.stop);
    assert.deepEqual(
      blocked.tasks.map((t) => t.kind),
      ["risk"],
    );
  }
  assert.ok(
    work(ctx, first, pair, verified, own, false, {
      total: 2,
      confirmed: 2,
      unknown: 0,
      risk: { a: false, b: false },
      failed: { a: 0, b: 1 },
    }).tasks.some((t) => t.kind === "fact"),
  );
});
test("06–10,16 · a conflict blocks dependent reviews, one grant cannot resolve the other side", () => {
  const conflicting = { ...pair, b: { ...pair.b, collision: true, complete: false } };
  const data = work(ctx, investigate(conflicting, "first", 1, guard), conflicting, undefined, own, false);
  const input = data.actions.find((a) => a.source === "log")!;
  assert.equal(input.side, "b");
  assert.equal(input.extra.length, 2);
  const keys = data.tasks.filter((t) => !t.optional).map((t) => t.key);
  const future = preview(input, keys, data.actions);
  assert.ok(future.remains.some((k) => k.startsWith("grade")));
  assert.ok(future.downstream.length);
  assert.equal(routes(keys, data.actions, "input", { local: true }).best[0].steps.length, 0);
  assert.equal(keys.length, 4);
});
test("11–15 · shared fragments and nonadjacent columns within a bound source", () => {
  const field = (side: string, attempt: number, n: number) =>
    [side, attempt, "branch2", "actual", n].join("/");
  const a = field("a", 1, 1),
    b = field("a", 1, 3),
    c = field("b", 1, 1),
    d = field("a", 2, 1);
  assert.deepEqual(delta([a, b, a, c, b, d], new Set([a])), [b, d, c]);
  const empty = work(ctx, investigate({}, "first", 1, guard), {}, undefined, { a: false, b: false }, false);
  assert.ok(empty.actions.filter((a) => a.page === "input").every((a) => a.source === "log"));
  assert.doesNotMatch(JSON.stringify(empty), /甲仓|0012|LOCAL_ONLY|req-a1/u);
});
test("17–19 · no new grant beats fewer switches, incomparable grants stay distinct", () => {
  const actions = [
      step("one", ["start"]),
      step("two", ["end"], "clock"),
      step("all", ["start", "end"], "input", [], ["log"]),
    ],
    keys = ["start", "end"];
  const result = routes(keys, actions, "input");
  assert.equal(result.best.length, 1);
  assert.equal(result.best[0].steps.length, 2);
  assert.deepEqual(selected(routes(keys, actions, "input", { granted: ["log"] })), ["all"]);
  const tied = routes(keys, [actions[2], step("private", keys, "input", [], ["a", "b"])], "input");
  assert.deepEqual(new Set(selected(tied)), new Set(["all", "private"]));
});
test("20–25 · cycles, exhausted search, narrow scope, skip and undo never mutate a plan", () => {
  const blocked = [step("a", ["A"], "input", ["B"]), step("b", ["B"], "input", ["A"])];
  assert.ok(routes(["A", "B"], blocked, "input").cycle);
  const steps = [step("a", ["A"]), step("b", ["B"]), step("c", ["A", "B"])],
    keys = ["A", "B"];
  const before = structuredClone(steps);
  assert.ok(routes(keys, steps, "input", { bound: 1 }).bounded);
  assert.deepEqual(selected(routes(keys, steps, "input", { skip: ["c"] })).sort(), ["a", "b"]);
  assert.deepEqual(selected(routes(keys, steps, "input")), ["c"]);
  assert.deepEqual(diff(keys, ["B", "C"]), { resolved: ["A"], added: ["C"] });
  assert.deepEqual(steps, before);
});
test("26–30,37–45 · delivery timestamps are side and attempt scoped, shared review cannot confirm for a user", () => {
  const data = work(
    { ...ctx, mode: "delivery" },
    delivery,
    pair,
    {
      ...verified,
      effort: {
        token: "current",
        fields: { a: [], b: ["0-start", "0-end", "0-delivery", "confirm"] },
        complete: { a: true, b: false },
        elapsedMs: { a: 1, b: null },
        humanMs: { a: 0, b: null },
        interactions: { a: 0, b: null },
        overLimit: { a: false, b: null },
      },
    },
    own,
    false,
  );
  const keys = data.tasks.filter((t) => !t.optional).map((t) => t.key);
  const best = routes(keys, data.actions, "input").best[0].steps;
  assert.equal(best.length, 3);
  assert.equal(best[0].covers.length, 3);
  assert.equal((best[0] as (typeof data.actions)[number]).target, "ep-input=b-0-start");
  assert.ok(best[1].covers[0].startsWith("confirm"));
  assert.ok(best[2].covers[0].startsWith("decision"));
  assert.ok(!best.some((a) => a.extra.length));
});
test("46 · independent exhaustive oracle for all nonempty combinations of single and shared actions", () => {
  const keys = ["A", "B", "C"];
  for (let seed = 1; seed < 128; seed++) {
    const steps = Array.from({ length: 7 }, (_, i) =>
      step(
        String(i),
        keys.filter((_, j) => (i + 1) & (1 << j)),
        i % 2 ? "input" : "clock",
        [],
        i % 3 ? [] : ["log"],
      ),
    ).filter((_, i) => seed & (1 << i));
    const all = keys.filter((k) => steps.some((a) => a.covers.includes(k)));
    const paths: { first: string; cost: number }[] = [];
    function enumerate(taken: Step[], todo: string[]) {
      if (!todo.length) {
        const switches = taken.filter((s, i) => s.page !== (taken[i - 1]?.page ?? "input")).length;
        paths.push({
          first: taken[0].id,
          cost: Number(taken.some((s) => !!s.extra.length)) * 100 + switches * 10 + taken.length,
        });
        return;
      }
      for (const s of steps)
        if (s.covers.some((k) => todo.includes(k)))
          enumerate(
            [...taken, s],
            todo.filter((k) => !s.covers.includes(k)),
          );
    }
    enumerate([], all);
    const min = Math.min(...paths.map((p) => p.cost));
    const actual = routes(all, steps, "input");
    assert.equal(actual.bounded, false);
    assert.deepEqual(
      new Set(selected(actual)),
      new Set(paths.filter((p) => p.cost === min).map((p) => p.first)),
    );
  }
});
