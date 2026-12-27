import assert from "node:assert/strict";
import test from "node:test";
import {
  makeChoiceProgress,
  maxChoiceProgressBytes,
  nextOpenTask,
  parseChoiceProgress,
  previewChoiceProgress,
  restoreChecked,
  type ProgressContext,
} from "@/features/benchmark/choice-progress";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import {
  defaultUpgradePolicy,
  prepareUpgradeReview,
  type UpgradePolicy,
  type UpgradeReportInput,
} from "@/features/benchmark/upgrade-report";
import {
  choiceTasks,
  filterTasks,
  mayProtect,
  omissionBlock,
  omitTask,
  safetyCheck,
  sensitivity,
  reviewQueue,
  followupCounts,
} from "@/features/benchmark/choice-review";

function fixture(n = 5, runs = 1) {
  const input = upgradeReportFixture(n, false, runs);
  for (const row of input.cases) row.critical = false;
  return input;
}
function state(input = fixture(), changes: Partial<UpgradePolicy> = {}) {
  const prepared = prepareUpgradeReview(input);
  const criteria = { ...defaultUpgradePolicy(), ...changes };
  const scene = prepared.report(criteria, []).scenarios[0];
  const evidence = {
    prepared,
    criteria,
    scene,
    votes: [],
    pairs: new Map(prepared.pairs.map((p) => [p.id, p])),
    runs: input.runs,
  };
  const tasks = choiceTasks(evidence);
  return { tasks, evidence, input };
}
const empty = new Set<string>();
function sample(input: UpgradeReportInput, side: number, index: number) {
  return input.log.results[side].samples[index];
}

test("6.35.0-dev.1 each task counts once, independently of sample order or repeated sources", () => {
  const input = fixture(4, 3);
  for (const row of [input.cases[2], input.log.personalCaseSnapshot![2]]) row.sourceGroupId = "source-0";
  input.log.results[1].samples.reverse();
  const { tasks } = state(input);
  assert.equal(tasks.length, 4);
  assert.deepEqual(
    tasks[2].points.map((p) => p.row.round),
    [1, 2, 3],
  );
  assert.equal(filterTasks(tasks, "all", empty, 1).length, 2);
  assert.equal(tasks[0].passed, 3);
});
test("6.35.0-dev.2 a fast quality loss is distinct from a slower improvement and a mutual failure", () => {
  const input = fixture();
  sample(input, 1, 0).passed = false;
  sample(input, 0, 1).passed = false;
  sample(input, 1, 1).latencyMs = 3000;
  sample(input, 0, 2).passed = false;
  sample(input, 1, 2).passed = false;
  const { tasks } = state(input);
  assert.deepEqual(
    filterTasks(tasks, "fasterLoss", empty, null).map((t) => t.ordinal),
    [1],
  );
  assert.deepEqual(
    filterTasks(tasks, "slowerWin", empty, null).map((t) => t.ordinal),
    [2],
  );
  assert.deepEqual(
    filterTasks(tasks, "saved", empty, null).map((t) => t.ordinal),
    [4, 5],
  );
});
test("6.35.0-dev.3 accepted answers can swap speed order; equal duration is neither a win nor a loss", () => {
  const input = fixture(3, 3);
  sample(input, 1, 0).latencyMs = 3000;
  sample(input, 1, 2).latencyMs = 2500;
  const { tasks } = state(input);
  assert.equal(tasks[0].saved, 1);
  assert.equal(tasks[0].waited, 1);
  assert.equal(filterTasks(tasks, "swings", empty, null).length, 1);
});
test("6.35.0-dev.4 missing, unknown dispatch and resumed samples remain distinguishable", () => {
  const input = fixture();
  input.log.results[0].samples.pop();
  sample(input, 1, 0).dispatchUnknown = true;
  sample(input, 1, 1).resumedFromCheckpoint = true;
  const { tasks } = state(input);
  assert.equal(tasks[0].notable.reason, "pending");
  assert.equal(tasks[1].notable.reason, "reuse");
  assert.equal(tasks[4].notable.reason, "request");
  assert.equal(filterTasks(tasks, "missingTime", empty, null).length, 3);
  assert.equal(tasks[1].timed, 0);
});
test("6.35.0-dev.5 only fresh eligible material contributes to the private average", () => {
  const input = fixture();
  input.cases[0].regressionId = "old";
  input.cases[1].seen = true;
  input.cases[2].holdout = false;
  input.cases[2].seen = false;
  const { tasks } = state(input);
  assert.equal(filterTasks(tasks, "privateScore", empty, null).length, 2);
  assert.equal(filterTasks(tasks, "reference", empty, null).length, 3);
});
test("6.36.0-dev.1 one whole task changes the choice, preserving both rounds and the original report", () => {
  const input = fixture(4, 2);
  sample(input, 0, 0).passed = false;
  sample(input, 0, 1).passed = false;
  const { tasks, evidence } = state(input, { qualityWeight: 100, latencyWeight: 0 });
  const before = JSON.stringify([input, evidence.scene]);
  const answer = omitTask(evidence, input, tasks[0], empty)!;
  assert.equal(answer.status, "flip");
  assert.equal(answer.rounds, 2);
  assert.equal(evidence.scene.verdict, "replace");
  assert.equal(answer.verdict, "retain");
  assert.equal(answer.delta, -0.25);
  assert.equal(JSON.stringify([input, evidence.scene]), before);
});
test("6.36.0-dev.2 dropping a sibling from a shared source preserves that source and reweights its remaining answers", () => {
  const input = fixture(5);
  for (const row of [input.cases[2], input.log.personalCaseSnapshot![2]]) row.sourceGroupId = "source-0";
  sample(input, 0, 0).passed = false;
  const { tasks, evidence } = state(input, { qualityWeight: 100, latencyWeight: 0 });
  const answer = omitTask(evidence, input, tasks[0], empty)!;
  assert.equal(evidence.scene.score, 0.125);
  assert.equal(answer.status, "stable");
  assert.equal(answer.score, 0);
  assert.equal(answer.sources, 4);
});
test("6.36.0-dev.3 dropping the final task of a stratum does not manufacture a flip", () => {
  const { input, evidence, tasks } = state(fixture(3), { minSources: 1 });
  const result = omitTask(evidence, input, tasks[1], empty)!;
  assert.equal(result.status, "coverage");
  assert.ok(result.lostStratum);
  assert.ok(!result.lostSource);
});
test("6.36.0-dev.4 insufficient sources and incomplete starting evidence cannot be counted as flips", () => {
  const { input, evidence, tasks } = state(fixture(3));
  assert.equal(omitTask(evidence, input, tasks[0], empty)?.lostSource, true);
  assert.equal(omitTask(evidence, input, tasks[0], empty)?.status, "coverage");
  input.log.results[1].samples.pop();
  const later = state(input);
  assert.equal(omitTask(later.evidence, input, later.tasks[2], empty), null);
});
test("6.36.0-dev.5 no exclusion of protected, regression, public or independently confirmed tasks", () => {
  const input = fixture();
  input.cases[0].critical = true;
  input.cases[1].regressionId = "old";
  const { tasks, evidence } = state(input);
  for (const task of tasks.slice(0, 2)) assert.equal(omissionBlock(task, evidence.criteria, empty), "locked");
  assert.equal(omitTask(evidence, input, tasks[2], new Set([tasks[2].id])), null);
  assert.equal(omissionBlock(tasks[3], { ...evidence.criteria, decisionScope: "confirmation" }, empty), "confirmation");
  assert.equal(omissionBlock({ ...tasks[3], eligible: false, material: "public" }, evidence.criteria, empty), "reference");
});
test("6.37.0-dev.1 original critical tasks remain selected even after clearing additions", () => {
  const input = fixture();
  input.cases[0].critical = true;
  const { tasks } = state(input);
  assert.equal(mayProtect(tasks[0]), false);
  assert.equal(safetyCheck(tasks, empty, 0).selected.length, 1);
  assert.equal(safetyCheck(tasks, new Set([tasks[0].id, tasks[1].id]), 0).selected.length, 2);
});
test("6.37.0-dev.2 invalid task identity and public references cannot be promoted to requirements", () => {
  const { tasks, evidence } = state();
  const publicTask = { ...tasks[0], material: "public" as const };
  const unknownTask = { ...tasks[1], material: "unknown" as const };
  evidence.scene.rows.push(evidence.scene.rows[2]);
  const duplicate = choiceTasks(evidence)[2];
  assert.equal(duplicate.aligned, false);
  for (const item of [publicTask, unknownTask, duplicate]) assert.ok(!mayProtect(item));
});
test("6.37.0-dev.3 only tasks passing all rounds can satisfy a temporary requirement", () => {
  const input = fixture(4, 2);
  sample(input, 1, 1).passed = false;
  const { tasks } = state(input);
  const protectedTasks = new Set([tasks[0].id, tasks[1].id]);
  const review = safetyCheck(tasks, protectedTasks, 0);
  assert.equal(review.state, "failed");
  assert.equal(review.failed.length, 1);
  assert.equal(review.passed.length, 1);
  assert.equal(filterTasks(tasks, "protected", protectedTasks, null).length, 2);
});
test("6.37.0-dev.4 mixed failure and missing rounds remain visible independently", () => {
  const input = fixture(4, 2);
  sample(input, 1, 6).passed = false;
  input.log.results[1].samples.pop();
  const { tasks } = state(input);
  const review = safetyCheck(tasks, new Set([tasks[3].id]), 0);
  assert.equal(review.failed.length, 1);
  assert.equal(review.unknown.length, 1);
  assert.equal(review.passed.length, 0);
});
test("6.37.0-dev.5 planned exclusions, absent checks and carried-forward answers cannot certify requirements", () => {
  const input = fixture();
  sample(input, 1, 0).resumedFromCheckpoint = true;
  const { tasks } = state(input);
  assert.equal(safetyCheck(tasks, empty, 0).state, "empty");
  assert.equal(safetyCheck(tasks, empty, 1).state, "unknown");
  assert.equal(safetyCheck(tasks, new Set([tasks[0].id]), 0).state, "unknown");
  assert.equal(safetyCheck(tasks, new Set([tasks[1].id]), 0).state, "passed");
});
test("6.38.0-dev.1 crossed grid reproduces unnormalized base weights exactly and only once", () => {
  const { evidence } = state(fixture(), { qualityWeight: 7, latencyWeight: 2 });
  const grid = sensitivity(evidence, "1000")!;
  assert.equal(grid.points.length, 12);
  assert.equal(grid.points.filter((p) => p.base).length, 1);
  assert.equal(grid.points.find((p) => p.base)?.score, evidence.scene.score);
  assert.equal(grid.original, 700 / 9);
});
test("6.38.0-dev.2 repeated caps and weights are deduplicated; reject empty, fractional or oversized limits", () => {
  const { evidence } = state(fixture(), { maxLatencyMs: 900, qualityWeight: 75, latencyWeight: 25 });
  assert.equal(sensitivity(evidence, "900")!.points.length, 5);
  for (const invalid of ["", "1.5", "1e3", "0", "86400001"]) assert.equal(sensitivity(evidence, invalid), null);
});
test("6.38.0-dev.3 nearest tested change compares only original timing conditions", () => {
  const { evidence } = state();
  const grid = sensitivity(evidence, "400")!;
  assert.equal(grid.nearest?.weight, 100);
  assert.equal(grid.nearest?.maxLatencyMs, null);
  assert.equal(grid.nearest?.verdict, "retain");
});
test("6.38.0-dev.4 both sides over a custom cap reveal affected gates and first task", () => {
  const { evidence } = state();
  const grid = sensitivity(evidence, "400")!;
  const tight = grid.points.find((p) => p.maxLatencyMs === 400)!;
  assert.equal(tight.verdict, "both-fail");
  assert.equal(tight.hard, 5);
  assert.equal(tight.changed.length, 5);
  assert.equal(tight.focus, evidence.scene.rows[0].pairId);
});
test("6.38.0-dev.5 reject confirmation plans and drift from the exact report", () => {
  const { evidence } = state();
  const original = JSON.stringify(evidence.scene);
  assert.ok(sensitivity(evidence, "1000"));
  assert.equal(JSON.stringify(evidence.scene), original);
  assert.equal(
    sensitivity({ ...evidence, criteria: { ...evidence.criteria, decisionScope: "confirmation" } }, "1000"),
    null,
  );
  assert.equal(sensitivity({ ...evidence, scene: { ...evidence.scene, score: -1 } }, "1000"), null);
});
test("6.39.0-dev.1 unknown dispatch takes priority over extra generation or quality corrections", () => {
  const input = fixture(4, 2);
  sample(input, 1, 0).passed = false;
  sample(input, 1, 1).dispatchUnknown = true;
  const { tasks } = state(input);
  const list = reviewQueue(tasks, new Set([tasks[0].id]), empty);
  assert.equal(list[0].reason, "dispatch");
  assert.equal(list[0].focus, tasks[0].points[1].row.pairId);
  assert.equal(list.length, 1);
});
test("6.39.0-dev.2 user safeguards reprioritize review while completed public items stay out", () => {
  const input = fixture();
  sample(input, 1, 0).passed = false;
  sample(input, 1, 1).passed = false;
  const { tasks } = state(input);
  const list = reviewQueue(tasks, new Set([tasks[1].id]), empty);
  assert.deepEqual(
    list.map((r) => r.reason),
    ["critical", "failure"],
  );
  assert.equal(list[0].task.id, tasks[1].id);
  assert.equal(reviewQueue([{ ...tasks[1], material: "public" }], empty, empty).length, 0);
});
test("6.39.0-dev.3 sensitive questions prompt fresh coverage even when they passed", () => {
  const { tasks } = state();
  assert.equal(reviewQueue(tasks, empty, empty).length, 0);
  assert.equal(reviewQueue(tasks, empty, new Set([tasks[0].id]))[0].reason, "coverage");
});
test("6.39.0-dev.4 reviewing one task only reduces its own remaining action count", () => {
  const { tasks } = state();
  const list = reviewQueue(tasks, empty, new Set(tasks.map((t) => t.id)));
  const summary = followupCounts(list, new Set([tasks[0].id, "outside"]), 2, 6, 4);
  assert.equal(summary.checked, 1);
  assert.equal(summary.remaining, 4);
  assert.equal(summary.byAction.coverage, 4);
  assert.equal(summary.excluded, 2);
  assert.equal(summary.sourceShortfall, 2);
});
test("6.39.0-dev.5 anonymous review totals exclude prompts, IDs, sources, scene, model and answers", () => {
  const { tasks } = state();
  const list = reviewQueue(tasks, empty, new Set(tasks.map((t) => t.id)));
  const summary = followupCounts(list, empty, 1, 5, 5);
  assert.doesNotMatch(JSON.stringify(summary), /case-|source-|题目|发票|回答|old|new|log|item-/);
  assert.equal(
    Object.values(summary.byAction).reduce((a, b) => a + b, 0),
    summary.remaining,
  );
});

function progressFixture() {
  const input = fixture(5);
  sample(input, 1, 0).passed = false;
  sample(input, 1, 3).passed = false;
  const { tasks, evidence } = state(input);
  const required = new Set([tasks[3].id]);
  const context: ProgressContext = { evidence, required, pivots: empty, queue: reviewQueue(tasks, required, empty) };
  return { input, tasks, context, done: new Set([tasks[3].id]) };
}

test("7.10.0-dev.1 private progress carries sorted task ordinals even when queue order differs", async () => {
  const { context, done } = progressFixture();
  const file = await makeChoiceProgress(context, done);
  assert.equal(file.total, 2);
  assert.deepEqual(file.checked, [4]);
  assert.deepEqual(parseChoiceProgress(JSON.stringify(file)), file);
  const all = await makeChoiceProgress(context, new Set(context.queue.map((q) => q.task.id)));
  assert.deepEqual(all.checked, [1, 4]);
});
test("7.10.0-dev.2 fresh salts unlink otherwise identical exports and no private text is serialized", async () => {
  const { context, done } = progressFixture();
  const a = await makeChoiceProgress(context, done),
    b = await makeChoiceProgress(context, done);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.scope, b.scope);
  assert.notEqual(a.binding, b.binding);
  assert.deepEqual(Object.keys(a).sort(), ["binding", "checked", "salt", "schema", "scope", "total"]);
  assert.doesNotMatch(JSON.stringify(a), /case-|source-|题目|发票|回答|item-|model|prompt|critical|failure|outputText/);
});
test("7.10.0-dev.3 scene, policy, answer and report identity drift block reuse even with equal counts", async () => {
  const { context, done } = progressFixture();
  const file = JSON.stringify(await makeChoiceProgress(context, done));
  for (const field of ["scene", "policy", "answer", "identity", "run"]) {
    const next = progressFixture().context;
    if (field === "scene") {
      next.evidence.scene.scenario = "Other";
      for (const pair of next.evidence.pairs.values()) pair.scenario = "Other";
    }
    if (field === "policy") next.evidence.criteria.maxLatencyMs = 2400;
    if (field === "run") next.runId = "different";
    const pair = next.evidence.pairs.get(next.queue[0].focus)!;
    if (field === "answer") pair.candidate!.outputText = "changed";
    if (field === "identity") pair.candidate!.runtimeEvidence!.actualModel = "other";
    assert.equal((await previewChoiceProgress(file, next, empty)).status, "scope");
  }
});
test("7.10.0-dev.4 the same reports still require the same queue, safeguards and omission dependencies", async () => {
  const { context, done } = progressFixture();
  const file = JSON.stringify(await makeChoiceProgress(context, done));
  const edits: Partial<ProgressContext>[] = [
    { queue: context.queue.slice().reverse() },
    { queue: context.queue.slice(0, 1) },
    { required: empty },
    { pivots: done },
    { queue: context.queue.map((q) => ({ ...q, reason: "timing" })) },
  ];
  for (const edit of edits)
    assert.equal((await previewChoiceProgress(file, { ...context, ...edit }, done)).status, "queue");
});
test("7.10.0-dev.5 reject oversize, malformed, repeated, out-of-range or edited progress fields", async () => {
  const { context, done } = progressFixture();
  const data = await makeChoiceProgress(context, done);
  const file = JSON.stringify(data);
  const invalid = [
    file + " ".repeat(maxChoiceProgressBytes),
    file.replace('"total":2', '"total":2,"\\u0074otal":2'),
    file.replace("[4]", "[4.000000000000000001]"),
    file.replace("[4]", "[4e0]"),
    JSON.stringify({ ...data, path: "/model/path" }),
    JSON.stringify({ ...data, scope: "not-valid" }),
    ...[[0], [257], [4, 4], ["1"], [3, 2], [1, 2, 3]].map((checked) => JSON.stringify({ ...data, checked })),
  ];
  for (const value of invalid) assert.throws(() => parseChoiceProgress(value));
  const other = JSON.stringify({ ...data, checked: [2] });
  assert.equal((await previewChoiceProgress(other, context, done)).status, "queue");
});
test("7.11.0-dev.1 read-only preview shows added and removed marks without touching the active selection", async () => {
  const { context, done, tasks } = progressFixture();
  const current = new Set([tasks[0].id]);
  const candidate = await previewChoiceProgress(JSON.stringify(await makeChoiceProgress(context, done)), context, current);
  assert.equal(candidate.status, "matched");
  assert.equal(candidate.additions, 1);
  assert.equal(candidate.removals, 1);
  assert.deepEqual([...current], [tasks[0].id]);
});
test("7.11.0-dev.2 only an explicitly applied matched preview updates task markings", async () => {
  const { context, done } = progressFixture();
  const raw = JSON.stringify(await makeChoiceProgress(context, done));
  const preview = await previewChoiceProgress(raw, context, empty);
  assert.deepEqual([...restoreChecked(preview, context.queue)], [[context.queue[0].task.id, "critical"]]);
  assert.throws(() => restoreChecked(preview, context.queue.slice().reverse()));
  assert.throws(() => restoreChecked({ status: "queue" }, context.queue));
});
test("7.11.0-dev.3 first unchecked is chosen by action priority, not by task ID", () => {
  const { context, done } = progressFixture();
  assert.equal(nextOpenTask(context.queue, empty), 4);
  assert.equal(nextOpenTask(context.queue, done), 1);
  assert.equal(nextOpenTask(context.queue, new Set(context.queue.map((q) => q.task.id))), undefined);
});
test("7.11.0-dev.4 abort both in-flight hashing and late imports", async () => {
  const { context, done } = progressFixture();
  await assert.rejects(makeChoiceProgress(context, done, () => false));
  const raw = JSON.stringify(await makeChoiceProgress(context, done));
  let active = true;
  const preview = previewChoiceProgress(raw, context, done, () => active);
  active = false;
  await assert.rejects(preview);
});
test("7.11.0-dev.5 restoration never changes the saved verdict, votes, safeguards or report rows", async () => {
  const { context, done } = progressFixture();
  const original = JSON.stringify([context.evidence.scene, context.evidence.votes, [...context.required]]);
  const raw = JSON.stringify(await makeChoiceProgress(context, done));
  const fresh = progressFixture().context;
  const selection = restoreChecked(await previewChoiceProgress(raw, fresh, empty), fresh.queue);
  selection.clear();
  assert.equal(JSON.stringify([fresh.evidence.scene, fresh.evidence.votes, [...fresh.required]]), original);
});
