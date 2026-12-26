import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { followUpSummary, makeFollowUp } from "@/features/benchmark/follow-up";
import type { FirstUseReceipt } from "@/features/benchmark/first-use";
import { recordBlindVote, reviewCounts, canChoose, type Assessment } from "@/features/benchmark/blind-review";
import { reuseUpgrade } from "@/features/benchmark/reuse-upgrade";
import { readPersonalImport } from "@/features/benchmark/upgrade-import";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  defaultUpgradePolicy,
  parseUpgradeVote,
  type UpgradeVote,
} from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { exportUpgradePackage, inspectPackage } from "@/features/benchmark/upgrade-portable";
import type { UpgradeDetail } from "@/features/benchmark/upgrade-session";

function first(): FirstUseReceipt {
  return {
    schema: "studio.first-use.v1",
    participant: randomUUID(),
    kind: "participant",
    attempt: "first",
    seconds: [0, 12, 24, 36],
    blockedAt: null,
    problem: "无",
    helped: false,
    outcome: "能说明缺口",
  };
}

test("second opportunity counts people, excludes unknown outcomes, includes non-use and assisted runs", () => {
  const answers = (["self", "reminded", "assisted", "declined", "none", "lost"] as const).map((k) =>
    makeFollowUp(first(), k),
  );
  const [self] = answers;
  const summary = followUpSummary([
    ...answers,
    self,
    self.first,
    { ...self, first: { ...self.first, participant: self.first.participant.toUpperCase() } },
    { ...self.first, attempt: "retest" },
    first(),
    makeFollowUp({ ...first(), kind: "internal" }, "self"),
  ]);
  assert.deepEqual(summary, {
    participants: 7,
    opportunities: 4,
    pending: 1,
    internal: 1,
    totals: { self: 1, reminded: 1, assisted: 1, declined: 1, none: 1, lost: 1 },
  });
  assert.equal(followUpSummary([answers[5], first(), answers[4]]).opportunities, 0);
  assert.throws(() => followUpSummary([self, makeFollowUp(self.first, "lost")]), /冲突/);
  assert.throws(() => followUpSummary([self, { ...self.first, kind: "internal" }]), /冲突/);
  assert.throws(() => makeFollowUp({ ...self.first, attempt: "retest" }, "self"));
  assert.throws(() => followUpSummary([{ ...self, answer: "not allowed" }]));
  assert.throws(() => followUpSummary([{ ...self, first: { ...self.first, model: "not allowed" } }]));
});

test("reuse retains project, material exposure and limits but reloads active failures and clears candidate", () => {
  const scope = { projectId: "甲", lineageId: "季度" };
  const pack = { ...readPersonalImport("提取总额\t发票\t一月\n提取金额\t发票\t二月", "lines"), scope };
  const old = {
    id: "old",
    active: true,
    scope,
    item: { ...pack.cases[0], caseId: "old", sourceGroupId: "other", prompt: "旧题" },
  };
  const prior = rebuildUpgradePlan(
    {
      input: {
        pack,
        baselineId: "old",
        candidateId: "candidate-1",
        seed: "seed",
        mode: "stratified",
        holdoutPercent: 100,
        subset: "holdout",
        rounds: 2,
        budget: { kind: "minutes", minutes: 3, secondsPerCall: 10 },
      },
    },
    [old],
  );
  assert.equal(reuseUpgrade(prior), null);
  prior.manifestDigest = "a".repeat(64);
  const before = JSON.stringify(prior);
  const draft = reuseUpgrade(prior)!;
  assert.equal("candidateId" in draft, false);
  assert.equal("regressionIds" in draft, false);
  assert.deepEqual(draft.budget, prior.input.budget);
  assert.equal(draft.subset, "development");
  const current = { ...old, id: "latest", item: { ...old.item, prompt: "这次的错题" } };
  const next = rebuildUpgradePlan({ input: { ...draft, candidateId: "candidate-2" } }, [
    { ...old, active: false },
    current,
    { ...old, scope: { ...scope, projectId: "乙" } },
  ]);
  assert.deepEqual(next.input.regressionIds, ["latest"]);
  assert.equal(next.selected.length, 3);
  assert.ok(next.selected.every((item) => item.partition === "development" && item.prompt !== "旧题"));
  assert.equal(JSON.stringify(prior), before);
});

test("unknown facts and accepted factual errors cannot be scored; old votes stay readable, never count as calibrated", () => {
  const input = upgradeReportFixture(3, true);
  const pair = buildUpgradePairs(input)[0];
  const legacy = parseUpgradeVote({ pairId: pair.id, choice: "candidate", reason: "" }, input);
  assert.equal(buildUpgradeReport(input, defaultUpgradePolicy(), [legacy]).scenarios[0].reviewed, 1);
  assert.equal(reviewCounts([legacy]).reviewed, 0);
  assert.throws(() => recordBlindVote([], legacy));
  const check: Assessment = { left: "candidate", candidate: "fail", baseline: "pass" };
  assert.throws(() => parseUpgradeVote({ ...legacy, check }, input), /事实/);
  assert.throws(() => recordBlindVote([], { ...legacy, check }));
  assert.equal(canChoose("tie", check), false);
  assert.equal(canChoose("baseline", check), true);
  assert.equal(canChoose("skip", { ...check, baseline: "unknown" }), true);
  assert.equal(canChoose("candidate", { ...check, baseline: "unknown", candidate: "pass" }), false);
  assert.throws(() =>
    parseUpgradeVote({ ...legacy, check: { ...check, candidate: "na", judgeId: "private" } }, input),
  );
});

test("blind swaps refer to canonical sides, re-votes have one denominator and judge suggestions do not score", () => {
  const input = upgradeReportFixture(3, true);
  const ids = buildUpgradePairs(input).map((x) => x.id);
  let votes: UpgradeVote[] = [];
  const cast = (i: number, choice: UpgradeVote["choice"], change: Partial<Assessment> = {}) => {
    votes = recordBlindVote(
      votes,
      parseUpgradeVote(
        {
          pairId: ids[i],
          reason: "",
          choice,
          check: { baseline: "pass", candidate: "pass", left: "baseline", ...change },
          swap: { original: "candidate", left: "candidate", reversed: "baseline" },
        },
        input,
      ),
    );
  };
  cast(0, "baseline");
  cast(0, "baseline");
  assert.equal(reviewCounts(votes).swapped, 0);
  cast(0, "baseline", { left: "candidate" });
  cast(1, "baseline");
  cast(1, "candidate", { left: "candidate" });
  cast(1, "candidate", { left: "candidate" });
  cast(2, "baseline", { candidate: "fail", judge: "candidate" });
  assert.equal(votes.length, 3);
  assert.deepEqual(reviewCounts([...votes, ...votes]), {
    reviewed: 3,
    matched: 1,
    disagreement: 1,
    errors: 1,
    allowed: 1,
    swapped: 2,
    flips: 1,
  });
  const report = buildUpgradeReport(input, defaultUpgradePolicy(), votes).scenarios[0];
  assert.equal(report.reviewed, 3);
  assert.equal(report.regressed, 2);
  cast(2, "skip");
  assert.equal(reviewCounts(votes).errors, 0);
  assert.equal(reviewCounts(votes).matched, 0);
});

test("private archives retain fact checks and swap comparisons, summaries omit human justifications", () => {
  const input = upgradeReportFixture(3, true);
  const id = buildUpgradePairs(input)[0].id;
  const vote: UpgradeVote = {
    pairId: id,
    choice: "candidate",
    reason: "不公开的理由",
    check: { baseline: "fail", candidate: "pass", left: "baseline", judge: "tie" },
  };
  const votes = recordBlindVote(recordBlindVote([], vote), {
    ...vote,
    check: { ...vote.check!, left: "candidate" },
  });
  const plan = rebuildUpgradePlan({
    input: {
      pack: { label: "复核", cases: input.cases.map((row) => ({ ...row, source: "测试材料" })) },
      baselineId: "old",
      candidateId: "new",
      seed: "seed",
      mode: "stratified",
      holdoutPercent: 100,
      subset: "all",
      rounds: 1,
      budget: { kind: "calls", calls: 6 },
    },
  });
  const detail: UpgradeDetail = {
    pilot: null,
    evaluation: input.log,
    progress: null,
    session: {
      id: "demo",
      createdAt: "now",
      settings: { contextWindow: 4096, maxTokens: 128, thinkingMode: "standard", changeKind: "model" },
      identities: [input.log.results[0].modelIdentity!, input.log.results[1].modelIdentity!],
      plan,
      policy: defaultUpgradePolicy(),
      votes,
      revisions: [],
      jobs: {},
    },
  };
  const archived = inspectPackage(exportUpgradePackage(detail, "private"));
  assert.equal(archived.kind, "private");
  assert.deepEqual(archived.data.votes, votes);
  assert.equal(reviewCounts(archived.data.votes).allowed, 1);
  assert.doesNotMatch(JSON.stringify(exportUpgradePackage(detail, "summary")), /不公开的理由|judge|reversed/);
});

test("anonymous IDs are case insensitive in both onboarding and follow-up summaries", async () => {
  const { summarizeObservations } = await import("@/features/benchmark/first-use");
  const single = { ...first(), participant: "abcdef11-1234-4bab-babc-111111111111" };
  const duplicate = { ...single, participant: single.participant.toUpperCase() };
  assert.equal(summarizeObservations([single, duplicate]).participants, 1);
  assert.equal(summarizeObservations([single,{...duplicate,attempt:"retest"}]).retests, 1);
  assert.equal(followUpSummary([single, makeFollowUp(duplicate, "self")]).participants, 1);
});
