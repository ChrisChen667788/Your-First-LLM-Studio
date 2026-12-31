import assert from "node:assert/strict";
import test from "node:test";
import { accounts, jobCost } from "@/features/agent/workload-accounts";
import { exercise, merge, visibleRows } from "@/features/agent/workload-records";
import type { Category, Job } from "@/features/agent/workload-types";

const category = (n: number, id = "routine", high = n): Category => ({
  id,
  name: id,
  original: "A",
  planned: "B",
  frequency: [n, high],
  parts: 1,
  critical: false,
  fixed: false,
});
const job = (id: string, patch: Partial<Job> = {}): Job => ({
  id,
  task: "routine",
  day: 2,
  extra: false,
  result: "planned",
  attempt: "tried",
  reference: { source: "paired", seconds: 60 },
  costs: { wait: 42, read: 10, handoff: 0, human: 0, redo: 0 },
  ...patch,
});

test("26, 46 · timed waits and reading replace manual values and exclude overlaps exactly once", () => {
  const x = jobCost(
    job("item", {
      timing: {
        readable: 0,
        opened: 0,
        decided: 25,
        sent: 26,
        away: [
          [7, 14],
          [8, 11],
        ],
        blocks: [
          [2, 5],
          [3, 8],
        ],
      },
    }),
  );
  // 25 seconds, 7 away, 5 waiting while present, 13 reading
  assert.equal(x.timing?.excluded, 7);
  assert.equal(x.timing?.overlap, 5);
  assert.deepEqual(
    x.parts.map((k) => [k.key, k.timed, k.seconds]),
    [
      ["wait", true, 5],
      ["read", true, 13],
      ["handoff", false, 0],
      ["human", false, 0],
      ["redo", false, 0],
    ],
  );
  assert.equal(x.spent, 18);
  assert.equal(x.net, 42);
  const partial = jobCost(job("partial", { timing: { readable: 0, sent: 25, blocks: [[0, 5]] } }));
  assert.equal(partial.net, undefined);
  assert.equal(partial.spent, 5);
  assert.deepEqual(partial.bounds, [35, 55]);
});

test("27–28, 46 · 12 scheduled jobs yield +72 direct, −80 switching, 0 skipped, −8 overall", () => {
  const jobs = visibleRows(exercise());
  const a = accounts(jobs, [category(12)]);
  assert.equal(a.recorded, 12);
  assert.deepEqual(a.gaps, [0, 0]);
  assert.equal(a.known, 12);
  assert.equal(a.counts.direct, 9);
  assert.equal(a.counts.fallback, 2);
  assert.equal(a.counts.bypass, 1);
  assert.equal(a.byPath.find((x) => x.id === "fallback")!.net, -80);
  assert.equal(a.byPath.find((x) => x.id === "bypass")!.net, 0);
  assert.equal(a.directNet, 72);
  assert.equal(a.knownNet, -8);
  assert.equal(a.spent, 728);
  assert.equal(a.net, -8);
  assert.deepEqual(a.bounds, [-8, -8]);
  assert.ok(a.reversal);
  const gap = accounts(jobs, [category(12), category(1, "incident")]);
  assert.equal(gap.knownNet, -8);
  assert.equal(gap.net, undefined);
  assert.equal(gap.bounds, undefined);
  assert.ok(gap.reversal);
  assert.deepEqual(gap.gaps, [1, 1]);
});

test("27, 46 · copies, trials and extra jobs cannot substitute for missing planned entries", () => {
  const history = exercise();
  const jobs = visibleRows(history),
    cats = [category(12)];
  const binding = "0".repeat(64);
  const merged = merge(
    JSON.stringify({ format: "studio.work.events.v1", binding, sample: true, jobs }),
    binding,
    true,
    history,
    cats,
  );
  assert.equal(merged.duplicates, 12);
  assert.equal(accounts(visibleRows(merged.next), cats).spent, 728);
  const rows = [job("one"), job("one"), job("two", { extra: true }), job("three", { trial: true })];
  const s = accounts(rows, [category(2, "routine", 4)]);
  assert.equal(s.known, 1);
  assert.equal(s.extra, 1);
  assert.equal(s.extraSpent, 52);
  assert.deepEqual(s.gaps, [1, 3]);
  assert.equal(s.net, undefined);
  assert.equal(s.knownNet, 8);
  const collision = accounts([...rows, job("one", { result: "other" })], [category(1)]);
  assert.ok(collision.invalid);
  assert.equal(collision.net, undefined);
  assert.equal(collision.known, 0);
  const overflow = accounts([job("a"), job("b")], [category(1)]);
  assert.ok(overflow.invalid);
  assert.equal(overflow.net, undefined);
});

test("29 · unmatched half-done work is never a baseline and estimates remain separate", () => {
  const legacy = job("legacy", { result: "other", reference: undefined, reuse: "part" });
  const estimate = job("personal", { result: "other", reference: { source: "estimate", seconds: 20 } });
  const week = accounts([legacy, estimate, job("actual")], [category(3)]);
  assert.deepEqual(week.references, { paired: 1, estimate: 1, unknown: 1, estimatedNet: -32, estimatedCount: 1 });
  assert.equal(week.net, undefined);
  assert.equal(week.knownNet, 8);
  assert.equal(jobCost(estimate).net, undefined);
  assert.equal(week.reversal, false);
  assert.equal(jobCost(legacy).estimate, undefined);
});

test("30 · retain active time on unresolved jobs, bound the week only when all upper limits are known", () => {
  const open = job("pending", { result: "unfinished" });
  const s = accounts([job("done"), open], [category(2)]);
  assert.equal(s.knownNet, 8);
  assert.equal(s.net, undefined);
  assert.equal(s.bounds, undefined);
  assert.equal(s.openSpent, 52);
  assert.equal(s.unfinished, 1);
  assert.equal(s.next?.field, "remaining");
  assert.equal(s.next?.threshold, 16);
  const bounded = accounts([job("done"), { ...open, remaining: 20 }], [category(2)]);
  assert.deepEqual(bounded.bounds, [-4, 16]);
  assert.equal(bounded.net, undefined);
  const unknown = accounts([job("?", { result: "unknown" })], [category(1)]);
  assert.equal(unknown.counts.unknown, 1);
  assert.equal(unknown.spent, 52);
  assert.equal(unknown.net, undefined);
  assert.equal(unknown.knownNet, undefined);
  assert.equal(unknown.next?.field, "route");
});

test("31–32 · prior challenge and deliverable count are independent of later effort and skipped quality", () => {
  const a = job("easy", { before: { difficulty: "easy" }, costs: { wait: 500 } });
  const b = job("hard", {
    task: "essay",
    before: { difficulty: "hard" },
    result: "other",
    attempt: "skipped",
    eligibility: "no",
    reason: "privacy",
  });
  const c = job("habit", { result: "other", attempt: "skipped", eligibility: "yes", reason: "habit" });
  const d = job("unresolved", { result: "human", attempt: "skipped", reason: "privacy" });
  const week = accounts([a, b, c, d], [category(3), { ...category(1, "essay"), parts: 3 }]);
  assert.deepEqual(week.difficulty, [
    { id: "easy", n: 1, tried: 1, direct: 1, skipped: 0 },
    { id: "hard", n: 1, tried: 0, direct: 0, skipped: 1 },
    { id: "unknown", n: 2, tried: 0, direct: 0, skipped: 2 },
  ]);
  assert.deepEqual(
    week.deliverables.map((x) => [x.id, x.tried, x.skipped]),
    [
      [1, 1, 2],
      [3, 0, 1],
    ],
  );
  assert.deepEqual(week.skipped, [
    { id: "privacy", yes: 0, no: 1, unknown: 1 },
    { id: "habit", yes: 1, no: 0, unknown: 0 },
  ]);
  assert.equal(week.counts.fallback, 0);
  assert.equal(week.counts.human, 1);
  assert.equal(week.counts.bypass, 2);
});

test("33–34 · remove an entire incident or one-time exception without editing the original week", () => {
  const jobs = visibleRows(exercise());
  jobs[9].outage = jobs[10].outage = "shared";
  jobs[9].recurrence = "once";
  jobs[10].recurrence = "repeat";
  const original = structuredClone(jobs);
  const w = accounts(jobs, [category(12)]);
  assert.equal(w.outages.length, 1);
  assert.equal(w.outages[0].n, 2);
  assert.equal(w.outages[0].remaining, 72);
  assert.equal(w.byRecurrence.find((x) => x.id === "unknown")?.n, 10);
  assert.equal(w.withoutExceptions.net, 32);
  assert.equal(w.knownNet, -8);
  assert.deepEqual(jobs, original);
});

test("35 · prioritize a missing handoff that can reverse the result, not an arbitrary omission", () => {
  const ready = job("ready");
  const noTime = job("uncertain", { costs: { wait: 4, read: 10 } });
  const handoff = job("handoff", { result: "other", costs: { wait: 48, read: 4, redo: 0, human: 0 } });
  const report = accounts([noTime, ready, handoff], [category(3)]);
  assert.deepEqual(report.next, { field: "handoff", id: "handoff", threshold: 16 });
  assert.equal(report.knownNet, 8);
  assert.equal(report.net, undefined);
  const recovered = structuredClone(handoff);
  recovered.costs.handoff = 17;
  assert.equal(accounts([ready, recovered], [category(2)]).net, -1);
  const human = job("human", { result: "human", costs: { wait: 10, read: 3, redo: 0, handoff: 1 } });
  assert.equal(accounts([human], [category(1)]).next?.field, "human");
});

test("46 · next-week rework revises a mixed delivery once. Confirmed zero is a valid result", () => {
  const initial = job("merged", { attempt: "mixed" });
  const amended: Job = { ...initial, costs: { ...initial.costs, redo: 8 }, redoWeek: 1 };
  const x = accounts([amended], [category(1)]);
  assert.equal(x.recorded, 1);
  assert.equal(x.counts.mixed, 1);
  assert.equal(x.net, 0);
  assert.ok(!x.reversal);
  assert.equal(initial.costs.redo, 0);
  assert.equal(
    jobCost(
      job("tiny", {
        costs: { wait: 0.1, read: 0.2, redo: 0, human: 0, handoff: 0 },
        reference: { source: "paired", seconds: 0.3 },
      }),
    ).net,
    0,
  );
});
