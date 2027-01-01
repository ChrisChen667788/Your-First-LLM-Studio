import assert from "node:assert/strict";
import test from "node:test";
import { replay } from "@/features/agent/revision-review";
import { jobCost } from "@/features/agent/workload-accounts";
import { jobSchema, type Entry } from "@/features/agent/workload-records";
import { confirm, match, observation, trialState, type Exception } from "@/features/agent/workload-trial";

const rule: Exception = { task: "report", stop: "miss", veto: "risk" };
const study = { days: 3, learning: 0, check: 0 };
function trial(patch: Partial<Exception> = {}) {
  return trialState.parse({ draft: { ...rule, ...patch }, study });
}
function item(id: string, patch: Partial<Entry> = {}): Entry {
  return jobSchema.parse({
    id,
    task: "report",
    day: 1,
    slot: 1,
    extra: false,
    trial: true,
    before: { stage: "draft", privacy: true, gap: 15 },
    result: "other",
    attempt: "skipped",
    late: false,
    risk: false,
    reference: { source: "paired", seconds: 30 },
    costs: { wait: 10, read: 5, handoff: 1, human: 2, redo: 2 },
    ...patch,
  });
}

test("39 · replay starts with a registered tracking week, never with the previous week's deliveries", () => {
  const jobs = [
    item("old", { trial: false, risk: true }),
    item("old-legacy", { trial: undefined }),
    item("other-task", { task: "note" }),
    item("first"),
    item("last", { day: study.days }),
    item("next", { day: study.days + 1, risk: true }),
  ];
  assert.deepEqual(replay(undefined, jobs), []);
  assert.deepEqual(replay({ draft: rule }, jobs), []);
  assert.deepEqual(
    replay(trial(), jobs).map(({ j }) => j.id),
    ["first", "last"],
  );
});

test("39 · candidate fallback, direct use and takeover do not prove that a planned bypass helped", () => {
  const jobs = [
    item("bypass"),
    item("fallback", { attempt: "tried" }),
    item("direct", { attempt: "tried", result: "planned" }),
    item("human", { result: "human" }),
    item("unclear", { attempt: "unknown" }),
  ];
  assert.deepEqual(
    observation(rule, study, jobs).applied.map((j) => j.id),
    ["bypass"],
  );
  assert.deepEqual(
    replay(trial(), jobs).map((r) => r.effect),
    ["help", "unknown", "unknown", "unknown", "unknown"],
  );
});

test("39 · a confirmed narrower rule uses the dispatch values, including the exact threshold", () => {
  const base = trial();
  const scope: Exception = { ...rule, stage: "draft", privacy: true, gap: 15 };
  const jobs = [
    item("exact"),
    item("shorter", { before: { stage: "draft", privacy: true, gap: 14 } }),
    item("public", { before: { stage: "draft", privacy: false, gap: 18 } }),
    item("final", { before: { stage: "final", privacy: true, gap: 18 } }),
    item("post-hoc", { before: undefined, reason: "privacy" }),
    item("extra", { extra: true, slot: undefined }),
  ];
  const narrower = confirm(base, { action: "narrow", reason: "fit", scope }, jobs, true);
  assert.deepEqual(
    jobs.map((j) => match(scope, j)),
    ["inside", "outside", "outside", "outside", "unverified", "outside"],
  );
  const effects = replay(narrower, jobs).map((row) => row.effect);
  assert.deepEqual(effects, ["help", "unknown", "unknown", "unknown", "unknown", "unknown"]);
  assert.deepEqual(base.draft, rule);
});

test("39–40 · an in-scope veto or stopping condition overrides positive time and missing evidence", () => {
  for (const [condition, patch] of [
    [{}, { risk: true }],
    [{ veto: "riskLate" }, { late: true }],
    [{ stop: "late" }, { late: true, risk: undefined }],
    [{ stop: "incident" }, { outage: "connection" }],
    [{ stop: "miss" }, { result: "unfinished" }],
    [{}, { risk: true, reference: undefined, attempt: "tried" }],
  ] as const) {
    const row = item("blocked", patch);
    const active = trial(condition);
    assert.equal(replay(active, [row])[0].effect, "veto");
    assert.equal(observation(active.draft, study, [row]).safe, false);
    assert.throws(() => confirm(active, { action: "keep", reason: "time" }, [row], true), /evidence/);
  }
});

test("40 · unpaired baselines, missing costs, risk and lateness stay unresolved", () => {
  const jobs = [
    item("estimate", { reference: { source: "estimate", seconds: 90 } }),
    item("no-pair", { reference: undefined }),
    item("missing-redo", { costs: { wait: 10, read: 5, handoff: 1, human: 2 } }),
    item("unknown-risk", { risk: undefined }),
    item("unknown-late", { late: undefined }),
  ];
  assert.equal(jobCost(jobs[0]).estimate, 70);
  assert.deepEqual(
    replay(trial(), jobs).map(({ net, effect }) => [net, effect]),
    [
      [undefined, "unknown"],
      [undefined, "unknown"],
      [undefined, "unknown"],
      [10, "unknown"],
      [10, "unknown"],
    ],
  );
});

test("40 · show both gains and losses against each delivery, retaining ties and excluding paused time", () => {
  const jobs = [
    item("saved"),
    item("cost", { reference: { source: "paired", seconds: 8 } }),
    item("unchanged", { reference: { source: "paired", seconds: 20 } }),
    item("timed", {
      costs: { handoff: 1, human: 2, redo: 2 },
      timing: { opened: 0, decided: 24, away: [[1, 6]], blocks: [[2, 8]] },
    }),
  ];
  const snapshot = structuredClone(jobs);
  const rows = replay(trial(), jobs);
  assert.deepEqual(
    rows.map(({ j, net, effect }) => [j.id, net, effect]),
    [
      ["saved", 10, "help"],
      ["cost", -12, "hurt"],
      ["unchanged", 0, "even"],
      ["timed", 6, "help"],
    ],
  );
  assert.equal(observation(rule, study, jobs).net, 4);
  assert.deepEqual(jobs, snapshot);
});

test("39–40 · warn on out-of-scope risk without assigning it to a narrowed exception", () => {
  const jobs = [
    item("applied"),
    item("outside", { before: { stage: "final" }, risk: true }),
    item("extra", { extra: true, slot: undefined, risk: true }),
    item("unknown", { before: undefined, risk: true }),
  ];
  const scope: Exception = { ...rule, stage: "draft" };
  const narrower = confirm(trial(), { action: "narrow", reason: "risk", scope }, jobs, true);
  const result = replay(narrower, jobs);
  assert.equal(result[0].effect, "help");
  assert.deepEqual(observation(scope, study, jobs).risks, []);
  for (const row of result.slice(1)) {
    assert.equal(row.effect, "unknown", row.j.id);
    assert.equal(row.flagged, true, row.j.id);
  }
});
