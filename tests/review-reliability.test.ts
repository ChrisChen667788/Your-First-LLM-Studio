import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  defaultUpgradePolicy,
  prepareUpgradeReview,
  type UpgradeVote,
} from "@/features/benchmark/upgrade-report";
import { reviewIndex, selectReviews } from "@/features/benchmark/review-queue";
import { calibrationReport } from "@/features/benchmark/review-calibration";
import { repeatTasks, summarizeRepeats, observedSubsets } from "@/features/benchmark/repeat-reliability";
import { scoreFrozenFixture, upgradeReportFixture } from "./fixtures/upgrade-report";

function worksheet() {
  const x = upgradeReportFixture(4, false, 3);
  const [a, b] = x.log.results.map((g) => g.samples);
  a[0].passed = false;
  b[1].passed = false;
  b[3].latencyMs = 0;
  b[4].latencyMs = 3000;
  a[6].passed = false;
  b[9].passed = false;
  scoreFrozenFixture(x);
  return x;
}

function audits() {
  const input = upgradeReportFixture(6, true);
  input.cases.forEach((c, i) => {
    c.language = { input: "fr", answer: "en", format: "plain", rubric: "translation", weight: 1 };
    c.holdout = i >= 3;
  });
  const pairs = buildUpgradePairs(input);
  const votes: UpgradeVote[] = pairs.map((p, i) => ({
    pairId: p.id,
    choice: "candidate",
    reason: "private note",
    check: {
      left: "baseline",
      baseline: i === 2 ? "fail" : "pass",
      candidate: "pass",
      judge: i === 2 ? "baseline" : "candidate",
      binding: { digest: "0".repeat(64), modelRevision: "j", promptVersion: "1" },
      evidence: { quote: p.prompt, unavailable: "", reviewerLanguage: "ja" },
    },
  }));
  return { pairs, votes };
}

test("search and combined blind filters never match private answers, model IDs or vote reasons", () => {
  const { pairs, votes } = audits();
  votes[0].swap = { left: "candidate", original: "candidate", reversed: "baseline" };
  votes[3].choice = "skip";
  pairs[2].prompt = "Café · " + pairs[2].prompt;
  pairs[1].critical = false;
  const rows = reviewIndex(pairs, new Map(votes.slice(0, -1).map((v) => [v.pairId, v])));
  for (const text of ["private note", "回答old", "key-new", "[.*]"])
    assert.equal(selectReviews(rows, "", false, text, "").rows.length, 0);
  const matches = selectReviews(rows, "en", true, "CAFE\u0301", "missed");
  assert.equal(matches.rows[0].id, pairs[2].id);
  assert.equal(matches.counts.get("disagree"), 1);
  assert.equal(selectReviews(rows, "fr", false, "", "missed").rows.length, 0);
  const { counts, total } = selectReviews(rows, "en", true, "", "");
  assert.equal(total, 5);
  assert.equal(counts.get("skipped"), 1);
  assert.equal(counts.get("pending"), 1);
  assert.equal(counts.get("changed"), 1);
});
test("separate rubrics and languages, let one source contribute only one mean and withhold incomplete diagnostics", () => {
  const { pairs, votes } = audits();
  pairs[1].sourceGroupId = pairs[0].sourceGroupId;
  let report = calibrationReport(pairs, votes)!;
  assert.equal(report.groups[0].calibration.sources, 2);
  assert.equal(report.groups[0].calibration.disagreementBySource, 0.5);
  assert.equal(report.groups[0].calibration.disagreements, 1);
  assert.deepEqual(report.groups[0].calibration.reviewerLanguages, ["ja"]);
  assert.equal(report.incomplete, false);
  pairs[4].language!.rubric = "minutes";
  report = calibrationReport(pairs, votes)!;
  assert.equal(report.groups.length, 2);
  assert(report.incomplete);
  assert.equal(report.groups[1].independent.disagreementBySource, null);
  pairs[3].sourceGroupId = pairs[2].sourceGroupId;
  pairs[2].preference = false;
  assert(calibrationReport(pairs, votes)?.leaked);
});
test("duplicate ballots, old failures, drifted identities and missing outputs add no external evidence", () => {
  const { pairs, votes } = audits();
  pairs[3].candidateVerified = false;
  pairs[4].canVote = false;
  pairs[1].regressionId = "prior";
  const report = calibrationReport(pairs, [...votes, votes[0]])!;
  assert.equal(report.groups[0].calibration.reused, 1);
  assert.equal(report.groups[0].calibration.omitted, 1);
  assert.equal(report.groups[0].calibration.sources, 1);
  assert.equal(report.groups[0].independent.omitted, 2);
  assert(report.incomplete);
});
test("sampling without replacement agrees with exhaustive enumeration for every supported task size", () => {
  for (let n = 1; n <= 10; n++)
    for (let hits = 0; hits <= n; hits++)
      for (let k = 1; k <= n; k++) {
        let total = 0,
          all = 0,
          any = 0;
        for (let bits = 1; bits < 2 ** n; bits++) {
          if (bits.toString(2).replaceAll("0", "").length !== k) continue;
          const passBits = bits & ((1 << hits) - 1);
          total++;
          all += Number(passBits === bits);
          any += Number(!!passBits);
        }
        const result = observedSubsets(n, hits, k);
        assert(Math.abs(result.all - all / total) < 1e-12);
        assert(Math.abs(result.any - any / total) < 1e-12);
      }
  for (const k of [0, 1.5, 4, NaN, Infinity]) assert.throws(() => observedSubsets(3, 2, k));
});
function run(input = worksheet()) {
  const prepared = prepareUpgradeReview(input);
  const pairs = new Map(prepared.pairs.map((p) => [p.id, p]));
  const policy = defaultUpgradePolicy();
  const report = prepared.report(policy, []);
  assert.deepEqual(report, buildUpgradeReport(input, policy, []));
  const rows = report.scenarios[0].rows;
  return { items: repeatTasks(rows, pairs, input.runs), rows, pairs };
}
test("paired wins reverse and timing counts only jointly correct answers, including zero ms", () => {
  const { items } = run();
  assert.equal(items.length, 4);
  assert(items[0].reversal);
  assert.equal(items[0].regression, items[0].points[1].id);
  assert.equal(items[0].candidate.texts, 2);
  assert.deepEqual(items[0].latency, [2000]);
  assert.deepEqual(items[1].latency, [-500, 2000, 2500]);
  assert(items[1].slowerAndFaster);
  const stats = summarizeRepeats(items, 3);
  assert.equal(stats.complete, 4);
  assert.equal(stats.gained, 1);
  assert.equal(stats.lost, 1);
  assert.equal(stats.critical, 2);
  assert.equal(stats.estimates[1].variable, 2);
  assert.equal(stats.estimates[1].all, 0.5);
  assert.equal(stats.estimates[1].any, 1);
});
test("missing, duplicated and truncated records never contribute a partial success", () => {
  const x = worksheet();
  x.log.results[0].samples.pop();
  x.log.results[1].samples[4].outputTruncated = true;
  x.log.results[1].samples[6].dispatchUnknown = true;
  const { items, rows, pairs } = run(x);
  assert.equal(summarizeRepeats(items, 1).missing, 3);
  const stats = summarizeRepeats(repeatTasks([...rows, rows[0]], pairs, 3), 2);
  assert.equal(stats.complete, 0);
  assert.equal(stats.estimates[0].any, null);
  assert.equal(stats.estimates[1].all, null);
  assert.deepEqual(repeatTasks(rows, pairs, 1), []);
});
test("a fresh source repeated across tasks counts once, and preferences and saved failures never mix with rule statistics", () => {
  const x = worksheet();
  x.cases[0].sourceGroupId = x.log.personalCaseSnapshot![0].sourceGroupId = x.cases[1].sourceGroupId;
  x.cases[3].regressionId = "prior";
  const { items } = run(x);
  assert.equal(items.length, 3);
  assert.equal(summarizeRepeats(items, 2).sources, 2);
  assert.equal(run(upgradeReportFixture(3, true, 3)).items.length, 0);
});
test("reweighting a prepared report never mutates a previous decision or the input", () => {
  const x = worksheet();
  const original = JSON.stringify(x);
  const prepared = prepareUpgradeReview(x);
  const initial = prepared.report(defaultUpgradePolicy(), []);
  const snapshot = JSON.stringify(initial);
  for (const latencyWeight of [0, 10, 100]) {
    const policy = { ...defaultUpgradePolicy(), latencyWeight };
    assert.deepEqual(prepared.report(policy, []), buildUpgradeReport(x, policy, []));
  }
  assert.equal(JSON.stringify(x), original);
  assert.equal(JSON.stringify(initial), snapshot);
});

test("reused answers cannot change the judge version or swap statistics", () => {
  const { pairs, votes } = audits();
  pairs[1].seen = true;
  votes[1].swap = { left: "candidate", original: "baseline", reversed: "candidate" };
  votes[1].check!.binding!.modelRevision = "other";
  const report = calibrationReport(pairs, votes)!;
  const g = report.groups[0].calibration;
  assert.equal(g.swapped, 0);
  assert.equal(g.flips, 0);
  assert.equal(g.reused, 1);
  assert.equal(g.judged, 2);
  assert.equal(report.drift, false);
});

test("inconsistent or resumed repeats cannot establish a change in reliability", () => {
  for (const key of ["version", "config", "budget", "resumed"]) {
    const x = worksheet();
    for (const result of x.log.results) {
      const sample = result.samples[1];
      if (key === "version") sample.evaluation!.evaluatorVersion = "2";
      if (key === "config") sample.evaluation!.configId = "DIFF";
      if (key === "budget") sample.outputBudgetTokens = 64;
      if (key === "resumed") sample.resumedFromCheckpoint = true;
    }
    const { items } = run(x);
    assert.equal(items[0].complete, false, key);
    assert.ok(!items[0].regression);
    assert.equal(summarizeRepeats(items, 3).complete, 3);
  }
});

test("calibration collapses renamed source aliases and excludes all linked development copies once seen", () => {
  const { pairs, votes } = audits();
  pairs[0].prompt = "Café\n金额";
  pairs[1].prompt = "Cafe\u0301\r\n金额";
  for (const i of [0, 1]) votes[i].check!.evidence!.quote = "金额";
  const group = () => calibrationReport(pairs, votes)!.groups[0].calibration;
  assert.equal(group().sources, 2);
  assert.equal(group().mergedAliases, 1);
  assert.equal(group().disagreementBySource, 0.5);
  pairs[0].seen = true;
  assert.equal(group().reused, 2);
  assert.equal(group().sources, 1);
  assert.equal(group().disagreementBySource, null);
});

test("cross-split aliases through unlabeled tasks invalidate both rates without exposing the prompt or identifiers", () => {
  const { pairs, votes } = audits();
  const bridge = { ...pairs[0], language: undefined, preference: false, id: "bridge", caseId: "alias", prompt: pairs[4].prompt };
  const report = calibrationReport([...pairs, bridge], votes)!;
  assert.equal(report.leaked, true);
  assert.equal(report.incomplete, true);
  for (const split of [report.groups[0].calibration, report.groups[0].independent])
    assert.equal(split.disagreementBySource, null);
  assert.doesNotMatch(JSON.stringify(report), /题目|source-|private note|bridge|alias"/);
});

test("repeated pair IDs cannot supply extra agreement evidence, incomplete groups have no rate", () => {
  const { pairs, votes } = audits();
  const duplicate = { ...pairs[0], sourceGroupId: "duplicate-source", prompt: pairs[0].prompt + "!" };
  const report = calibrationReport([...pairs, duplicate], votes)!;
  const dev = report.groups[0].calibration;
  assert.equal(dev.omitted, 2);
  assert.equal(dev.judged, 2);
  assert.equal(dev.disagreementBySource, null);
  assert.equal(report.incomplete, true);
});

test("separate directions and regional rules never pool same-answer-language reviews", () => {
  const { pairs, votes } = audits();
  pairs[1].language = { ...pairs[1].language!, input:"de" };
  pairs[2].language = { ...pairs[2].language!, format:"regional", locale:"en-US" };
  const report = calibrationReport(pairs, votes)!;
  assert.equal(report.groups.length,3);
  assert.ok(report.incomplete);
  assert.ok(report.groups.every(g => g.calibration.sources === 1));
});

test("five localized calibration panels disclose merged sources and distinguish holdouts from independent reviewers", async () => {
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement } = await import("react");
  const { CalibrationResult } = await import("@/features/benchmark/LanguageReview");
  const { pairs, votes } = audits();
  pairs[1].prompt = votes[1].check!.evidence!.quote = pairs[0].prompt;
  const data = calibrationReport(pairs, votes)!;
  for (const [locale, notice, merged, check] of [
    ["en", "independent reviewers", "Duplicate sources merged", "Holdout check"],
    ["zh-CN", "多位评审者", "已合并重复来源", "留出复核"],
    ["zh-TW", "多位評審者", "已合併重複來源", "留出複核"],
    ["ja", "複数の評価者", "統合した重複出典", "未使用資料の確認"],
    ["ko", "독립 평가자", "중복 출처 통합", "검증 자료 확인"],
  ] as const) {
    const html = renderToStaticMarkup(createElement(CalibrationResult, { locale, data, en:locale === "en" }));
    for (const token of [notice, merged, check, "fr → en", "50%", "100%"]) assert.ok(html.includes(token), token);
    assert.doesNotMatch(html, /题目|source-|private note/);
  }
  pairs[3].prompt = votes[3].check!.evidence!.quote = pairs[0].prompt;
  const blocked = calibrationReport(pairs,votes);
  const html = renderToStaticMarkup(createElement(CalibrationResult, { locale:"en", en:true, data:blocked }));
  assert.match(html,/Retest with new holdout sources/);
  assert.doesNotMatch(html, /%|judge-stratum/);
});
