import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { parseUpgradePack, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  defaultUpgradePolicy,
  parseUpgradeVote,
  type UpgradeVote,
} from "@/features/benchmark/upgrade-report";
import { recordBlindVote } from "@/features/benchmark/blind-review";
import { assertReviewBinding } from "@/features/benchmark/review-binding-server";
import { judgePayload, calibrationReport } from "@/features/benchmark/review-calibration";
import { reportInput, type UpgradeDetail } from "@/features/benchmark/upgrade-session";
import { exportUpgradePackage, inspectPackage } from "@/features/benchmark/upgrade-portable";
import { portableView } from "@/features/benchmark/upgrade-portable-store";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function fixture(n = 4) {
  const x = upgradeReportFixture(n, true);
  for (const [i, c] of x.cases.entries()) {
    c.critical = false;
    c.language = {
      input: "zh-Hans",
      answer: i % 2 ? "en" : "zh-Hans",
      weight: i % 2 ? 1 : 3,
      rubric: i % 2 ? "translation" : "minutes",
      format: "plain",
    };
    if (i === 1) {
      c.language.translationOf = x.cases[0].caseId;
      c.sourceGroupId = x.cases[0].sourceGroupId;
      x.log.personalCaseSnapshot![i].sourceGroupId = c.sourceGroupId;
    }
  }
  const pairs = buildUpgradePairs(x);
  const votes: UpgradeVote[] = pairs.map((p, i) =>
    parseUpgradeVote(
      {
        pairId: p.id,
        choice: i % 2 ? "baseline" : "candidate",
        reason: "private review",
        check: {
          baseline: "pass",
          candidate: "pass",
          left: "candidate",
          evidence: { reviewerLanguage: "ja", quote: p.prompt, unavailable: "" },
        },
      },
      x,
    ),
  );
  const policy = { ...defaultUpgradePolicy(), minSources: 2, latencyWeight: 0 };
  const report = () => buildUpgradeReport(x, policy, votes).scenarios[0];
  return { x, pairs, votes, policy, report };
}
const detail = () => {
  const { x, votes, policy } = fixture();
  const input = {
    pack: { label: "local", cases: x.cases.map((c) => ({ ...c, source: "local" })) },
    baselineId: x.baselineId,
    candidateId: x.candidateId,
    rounds: 1,
    seed: "s",
    mode: "stratified",
    holdoutPercent: 100,
    subset: "all",
    budget: { kind: "calls", calls: 8 },
  };
  const plan = rebuildUpgradePlan({ input });
  const session = {
    plan,
    identities: x.log.results.map((r) => r.modelIdentity),
    settings: { contextWindow: 4096, maxTokens: 128, thinkingMode: "standard", changeKind: "model" },
    policy,
    votes,
    revisions: [],
    jobs: {},
  };
  return { session, evaluation: x.log } as unknown as UpgradeDetail;
};
test("sources cross languages once, weights freeze per language and missing entries block recommendations", () => {
  const { x, report } = fixture();
  assert.equal(report().sources, 3);
  assert.equal(report().score, 0.5);
  assert.equal(report().verdict, "replace");
  x.requiredLanguages = [{ scenario: x.cases[0].scenario, answer: "fr", weight: 2 }];
  assert.equal(report().score, null);
  assert.equal(report().verdict, "insufficient");
  x.requiredLanguages = [];
  x.cases[1].critical = true;
  assert.equal(report().verdict, "retain");
  assert.equal(report().languageResults?.groups[1].candidateFailures, 1);
});
test("source linkage, language tags, regional ambiguity and weights fail closed", () => {
  const { x, report } = fixture();
  const pack = { label: "private", cases: x.cases.map((c) => ({ ...c, source: "test" })) };
  assert.equal(parseUpgradePack(pack).cases[1].language?.translationOf, "case-0");
  pack.cases[1].sourceGroupId = "other";
  assert.throws(() => parseUpgradePack(pack), /译本/);
  pack.cases[1].sourceGroupId = pack.cases[0].sourceGroupId;
  pack.cases[1].language!.weight = 2;
  assert.throws(() => parseUpgradePack(pack), /权重/);
  pack.cases[1].language!.weight = 1;
  pack.cases[0].language!.locale = "invalid-tag-!";
  assert.throws(() => parseUpgradePack(pack));
  delete x.cases[0].language!.locale;
  x.cases[0].language!.format = "regional";
  assert.equal(report().verdict, "insufficient");
  x.cases[0].language!.locale = "en-GB";
  assert.equal(report().verdict, "replace");
});
test("fact error, evidence excerpt, skip reason and judge attachment cannot bypass the human vote", () => {
  const { x, votes, pairs } = fixture();
  const human = votes[0],
    p = pairs[0],
    check = human.check!;
  assert.throws(() => parseUpgradeVote({ ...human, check: { ...check, candidate: "fail" } }, x));
  assert.throws(() =>
    parseUpgradeVote(
      { ...human, check: { ...check, evidence: { ...check.evidence, quote: "fabricated" } } },
      x,
    ),
  );
  assert.throws(() => parseUpgradeVote({ ...human, choice: "skip" }, x));
  const locked = structuredClone(human);
  locked.check!.judge = "baseline";
  locked.check!.binding = { modelRevision: "revision 1", promptVersion: "v1", digest: "" };
  locked.check!.binding.digest = createHash("sha256").update(judgePayload(p, locked)).digest("hex");
  assert.throws(() => recordBlindVote([], locked));
  assertReviewBinding(p, locked);
  const updated = recordBlindVote(votes, locked);
  assert.equal(updated.at(-1)?.choice, human.choice);
  assert.throws(() => recordBlindVote(updated, human));
  assert.throws(() =>
    assertReviewBinding({ ...p, candidate: { ...p.candidate!, outputText: "drift" } }, locked),
  );
  assert.throws(() => assertReviewBinding(p, { ...locked, reason: "changed" }));
  assert.throws(() => recordBlindVote(votes, { ...locked, reason: "edited after reviewing the judge" }));
});
test("judge diagnostics expose mixed revisions, swaps, abstentions and translation leakage", () => {
  const { pairs, votes } = fixture();
  pairs[1].holdout = false;
  for (const [i, v] of votes.entries()) {
    v.check!.judge = "baseline";
    v.check!.binding = { modelRevision: "r" + i, promptVersion: "v", digest: "a".repeat(64) };
  }
  votes[0].check!.baseline = "fail";
  votes[0].swap = { left: "candidate", original: "baseline", reversed: "candidate" };
  votes[3].choice = "skip";
  delete votes[3].check!.binding;
  delete votes[3].check!.judge;
  votes[3].check!.evidence!.unavailable = "cannot verify";
  const result = calibrationReport(pairs, votes)!;
  assert(result.leaked && result.drift && result.incomplete);
  const first = result.groups[0].independent;
  assert.equal(first.flips, 1);
  assert.equal(first.accepted, 1);
  assert.equal(first.disagreements, 2);
  assert.equal(result.groups[1].independent.abstained, 1);
});
test("private replay preserves languages and reviewers, the anonymous summary omits evidence and identity", () => {
  const d = detail();
  assert.equal(reportInput(d.session, d.evaluation!).requiredLanguages?.length, 2);
  const original = exportUpgradePackage(d, "private", undefined, "unknown");
  const checked = inspectPackage(original);
  const view = portableView(checked);
  assert.equal(view.kind, "private");
  if (view.kind !== "private") throw Error();
  assert.equal(view.calibration?.groups.length, 2);
  assert.equal(view.answers[0].review?.evidence?.reviewerLanguage, "ja");
  assert.equal(view.report.scenarios[0].score, 0.5);
  assert.equal(view.report.scenarios[0].verdict, view.original[0].verdict);
  assert.equal(view.taskPack.cases.find((c) => c.caseId === "case-1")!.language?.translationOf, "case-0");
  const summary = JSON.stringify(exportUpgradePackage(d, "summary"));
  assert.doesNotMatch(summary, /private review|题目0|reviewerLanguage|quote|modelRevision/);
});
