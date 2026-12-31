import assert from "node:assert/strict";
import test from "node:test";
import { exercise } from "@/features/agent/workload-records";
import type { Category, Job } from "@/features/agent/workload-types";
import {
  canObserve,
  carry,
  confirm,
  eligible,
  exceptionSchema,
  inherit,
  invalidate,
  match,
  narrower,
  observation,
  preview,
  register,
  trialState,
  type Exception,
} from "@/features/agent/workload-trial";

const category: Category = {
  id: "routine",
  name: "Private task",
  planned: "Candidate",
  original: "Base",
  fixed: false,
  critical: false,
  frequency: [12, 12],
  parts: 1,
};
const history = (): Job[] => exercise().map((x) => x.row);
const rule: Exception = { task: "routine", stop: "miss", veto: "risk" };
const study = { learning: 0, check: 0, days: 7 };
const lock = () => register(rule, study, history(), [category], true);
const result = (extra: Partial<Job> = {}): Job => ({ ...history()[11], id: "follow", trial: true, ...extra });

test("36 · suggest changes only for distinct fallbacks in an eligible category", () => {
  const jobs = history();
  assert.deepEqual(eligible([category], jobs), [category]);
  for (const item of [
    { ...category, fixed: true },
    { ...category, original: "Candidate" },
  ])
    assert.deepEqual(eligible([item], jobs), []);
  for (const patch of [{ extra: true }, { trial: true }, { attempt: "skipped" }] as const)
    assert.deepEqual(
      eligible(
        [category],
        jobs.map((j) => (j.id === "job-11" ? { ...j, ...patch } : j)),
      ),
      [],
    );
  jobs[9].outage = jobs[10].outage = "shared";
  assert.deepEqual(eligible([category], jobs), []);
  assert.throws(() => register(rule, study, jobs, [category], true));
});

test("37 · scope only observes dispatch fields. Never infer privacy from an outcome", () => {
  const condition: Exception = { ...rule, privacy: true, gap: 20, stage: "draft" };
  const j = result({ reason: "privacy", risk: true, before: undefined });
  assert.equal(match(condition, j), "unverified");
  assert.equal(match(condition, { ...j, before: { stage: "final" } }), "outside");
  assert.equal(match(condition, { ...j, before: { privacy: true, gap: 20, stage: "draft" } }), "inside");
  assert.equal(match(condition, { ...j, before: { privacy: true, gap: 19, stage: "draft" } }), "outside");
  assert.equal(match(rule, { ...j, extra: true }), "outside");
  assert.equal(match(rule, { ...j, task: "other" }), "outside");
  assert.throws(() => exceptionSchema.parse({ ...rule, reason: "quality" }));
});

test("38 · protect direct successes, separate critical risk, missing conditions and unaffected work", () => {
  const jobs = history();
  jobs[1].risk = true;
  jobs[2].before = undefined;
  jobs[3].task = "ticket";
  const x = preview({ ...rule, stage: "draft" }, jobs, study);
  assert.equal(x.inside.length, 10);
  assert.equal(x.displaced.length, 7);
  assert.deepEqual(x.risks, [jobs[1]]);
  assert.deepEqual(x.unknown, [jobs[2]]);
  assert.equal(x.unchanged, 1);
});

test("39 · match each avoided detour against forfeited savings, learning and review costs", () => {
  const jobs = history();
  const x = preview(rule, jobs, study);
  assert.equal(x.loss, 72);
  assert.equal(x.minimum, 2);
  assert.deepEqual(
    x.ledger.map((y) => y.accrued),
    [40, 80],
  );
  assert.equal(preview(rule, jobs, { ...study, learning: 2, check: 0.5 }).minimum, undefined);
  jobs[9].costs.wait = 150;
  assert.equal(preview(rule, jobs, study).minimum, 1);
  jobs[10].reference = { source: "estimate", seconds: 60 };
  assert.equal(preview(rule, jobs, study).minimum, undefined);
  jobs[10].reference = undefined;
  assert.equal(preview(rule, jobs, study).incomplete, true);
});

test("40 · no unconfirmed, retrospective, or out-of-period registration", () => {
  assert.throws(() => register(rule, study, history(), [category], false));
  assert.throws(() => register(rule, study, [...history(), result()], [category], true));
  assert.throws(() => register({ ...rule, gap: 46 }, study, history(), [category], true));
  assert.throws(() => register(rule, { ...study, days: 8 }, history(), [category], true));
  const original = { ...rule };
  const active = register(original, study, history(), [category], true);
  original.privacy = true;
  assert.equal(active.draft.privacy, undefined);
  assert.ok(canObserve(active));
  assert.ok(!canObserve(inherit(rule)));
});

test("41 · distinguish eligible, actually applied and on-time outcomes under frozen criteria", () => {
  const items = [
    result({ id: "a", day: 1 }),
    result({ id: "b", attempt: "tried", day: 1 }),
    result({ id: "c", day: 2, late: true }),
    result({ id: "d", day: 3 }),
  ];
  const x = observation(rule, { ...study, days: 2 }, [...history(), ...items]);
  assert.equal(x.inside.length, 3);
  assert.equal(x.applied.length, 2);
  assert.equal(x.onTime.length, 1);
  const y = observation(rule, study, [items[1]]);
  assert.equal(y.net, undefined);
  assert.equal(y.paired, 0);
  assert.equal(y.safe, false);
});

test("42 · keep both versions and reason. Reversal, stop conditions and vetoes prevent expansion", () => {
  const active = lock();
  const keep = { action: "keep", reason: "fit" } as const;
  assert.throws(() => confirm(active, keep, [result()], false));
  for (const j of [
    { risk: true },
    { risk: undefined },
    { late: true },
    { late: undefined },
    { result: "unfinished" },
  ] as const)
    assert.throws(() => confirm(active, keep, [result(j)], true));
  const jobs = [result(), result({ id: "hold", risk: true, before: { stage: "check" } })];
  assert.throws(() => confirm(active, keep, jobs, true));
  const revised = confirm(
    active,
    { action: "narrow", reason: "risk", scope: { ...rule, stage: "draft" } },
    jobs,
    true,
  );
  assert.equal(revised.follow?.reason, "risk");
  assert.equal(revised.follow?.scope?.stage, "draft");
  assert.deepEqual(revised.draft, rule);
  assert.deepEqual(invalidate(revised), active);
  assert.equal(canObserve(revised), false);
  assert.ok(!narrower({ ...rule, privacy: false }, { ...rule, privacy: true, gap: 99 }));
  assert.ok(!narrower({ ...rule, gap: 30 }, { ...rule, gap: 20 }));
  assert.ok(!narrower(rule, { ...rule, task: "another", stage: "draft" }));
  assert.throws(() => trialState.parse({ draft: rule, follow: keep }));
  const reverted = confirm(active, { action: "revert", reason: "risk" }, jobs, true);
  assert.equal(carry(reverted, jobs), undefined);
});

test("43 · carry only tested restrictions, invalidate on forgotten observations", () => {
  const jobs = [result({ reason: "privacy", costs: { wait: 837 } })];
  const prior = confirm(lock(), { action: "keep", reason: "fit" }, jobs, true);
  const next = inherit(carry(prior, jobs)!);
  assert.deepEqual(next, { draft: rule });
  assert.doesNotMatch(JSON.stringify(next), /Candidate|follow|837|privacy/);
  assert.equal(carry(prior, []), undefined);
  assert.equal(carry(prior, [result({ risk: true })]), undefined);
  assert.throws(() => trialState.parse({ ...next, observed: 1 }));
});
