import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import {
  aggregateReceipt,
  auditBatch,
  inspectReceipt,
  inspectReceipts,
  firstJourney,
} from "@/features/benchmark/return-audit";
import { linkedRecord } from "@/features/benchmark/return-evidence";
import { makeFollowUp, returnSummary, withFeedback } from "@/features/benchmark/follow-up";
import { type FirstUseReceipt } from "@/features/benchmark/first-use";
import { homeQuery, homeRecords, nextLink } from "@/features/benchmark/home-evaluations";
import {
  appendVariant,
  axes,
  exportVariants,
  originalValue,
  previewVariant,
  sampledBoundary,
  trialCriteria,
} from "@/features/benchmark/decision-preview";
import { defaultUpgradePolicy, prepareUpgradeReview, scenarioPolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const trial = (data: Partial<FirstUseReceipt> = {}): FirstUseReceipt => ({
  schema: "studio.first-use.v1",
  participant: randomUUID(),
  kind: "participant",
  attempt: "first",
  seconds: [0, 3, 8, 40],
  blockedAt: null,
  problem: "无",
  helped: false,
  outcome: "能说明缺口",
  ...data,
});
const asFile = (data: unknown) => new File([JSON.stringify(data)], "private.json");
const batch = async (data: unknown[]) => auditBatch(await inspectReceipts(data.map(asFile)));
const answer = () => makeFollowUp(trial(), "self");

test("first-use timelines count people, distinguish unfinished steps from barriers and use paired durations", () => {
  const j = firstJourney([
    trial(),
    trial({ seconds: [0, 2, 2, 10, 12] }),
    trial({ helped: true }),
    trial({ attempt: "retest" }),
    trial({ kind: "internal" }),
    trial({ seconds: [0], blockedAt: 1, problem: "依赖缺失", outcome: "还没判断" }),
  ]);
  assert.deepEqual(
    [j.users, j.compared, j.independent, j.explained, j.assisted, j.toCompare],
    [4, 3, 2, 2, 1, 25],
  );
  assert.equal(j.stages[0].stopped, 1);
  assert.equal(j.stages[1].blocked, 1);
  assert.equal(j.stages[2].medianSeconds, 5);
  assert.equal(firstJourney([]).stages[1].medianSeconds, null);
  assert.equal(firstJourney([trial({ seconds: [0, 0, 0, 0] })]).toCompare, 0);
});

test("audit ignores unusable proof for the eligibility threshold and exports only confirmed aggregates", async () => {
  const replies = Array.from({ length: 4 }, answer);
  const digest = (i: number) => createHash("sha256").update(String(i)).digest("hex");
  const run = (i: number) => ({
    report: digest(i),
    job: digest(i + 1),
    log: digest(i + 2),
    current: digest(0),
    candidate: digest(i + 3),
    pack: digest(100),
  });
  const first = trial();
  const record = await linkedRecord({ first, pair: { before: run(10), after: run(20), common: 1 } }, null);
  const short = await batch([replies[0], ...replies, record, first]);
  assert.deepEqual(short.duplicates, [2]);
  assert.equal(short.journey?.users, 5);
  assert.equal(short.summary?.opportunities, 4);
  assert.equal(short.summary?.unknownOrigin, 1);
  assert.equal(aggregateReceipt(short, true), null);
  const complete = await batch([...replies, record, makeFollowUp(first, "reminded"), trial({ kind: "internal" })]);
  assert.deepEqual(complete.opportunities.at(-1), { index: 6, result: "reminded", evidenceIndex: 5 });
  assert.equal(complete.opportunities[0].evidenceIndex, undefined);
  const split = await batch([makeFollowUp(first, "self"), record, record]);
  assert.deepEqual(split.opportunities, [{ index: 1, result: "self", evidenceIndex: 2 }]);
  const joined = await batch([await linkedRecord({ first, pair: record.pair }, "self")]);
  assert.deepEqual(joined.opportunities, [{ index: 1, result: "self", evidenceIndex: 1 }]);
  assert.equal(aggregateReceipt(complete, false), null);
  const data = aggregateReceipt(complete, true)!;
  assert.equal(data.voluntaryRate, 0.8);
  assert.equal(data.voluntaryIntervalPercent.low, 37.55);
  assert.equal(data.opportunities, 5);
  assert.equal(data.unknownOrigin, 0);
  assert.doesNotMatch(JSON.stringify(data), /private\.json|checksum|[0-9a-f]{8}-|[0-9a-f]{64}|seconds|first-use/);
  const second = await linkedRecord({ first: trial(), pair: record.pair }, "self");
  assert.deepEqual([...(await batch([record, second])).issues.values()], ["shared", "shared"]);
});

test("errors retain only file ordinals, no filenames, arbitrary fields or invalid records", async () => {
  const a = answer();
  const conflict = await batch([a, makeFollowUp(a.first, "declined"), a, { ...a, secret: "keep-private" }]);
  assert.equal(conflict.summary, null);
  assert.equal(conflict.issues.get(2), "conflict");
  assert.equal(conflict.issues.get(4), "invalid");
  const inputs = [
    new File(["".padStart(8193)], "private"),
    new File(["{"], "private"),
    new File(["\uFEFF" + JSON.stringify(a)], "private"),
  ];
  const files = await inspectReceipts(inputs);
  assert.deepEqual(
    files.map((f) => f.issue),
    ["size", "json", undefined],
  );
  assert.doesNotMatch(JSON.stringify(files), /private|keep-private/);
  await assert.rejects(inspectReceipts(Array.from({ length: 101 }, () => inputs[0])));
  assert.equal(
    (
      await inspectReceipt(
        {
          size: 1,
          text: async () => {
            throw Error("path");
          },
        },
        4,
      )
    ).issue,
    "json",
  );
  const repaired = await batch([a, a.first, withFeedback(a, "confirmed")]);
  assert.deepEqual(repaired.summary, await returnSummary([a, withFeedback(a, "confirmed")]));
});

test("home never invents reuse links or issues a wide fetch for no bookmarks", () => {
  const id = randomUUID(),
    other = randomUUID();
  const row = {
    id,
    label: "Text",
    createdAt: new Date().toISOString(),
    planned: 5,
    state: "reuse",
    secret: "omit",
  };
  assert.equal(homeQuery("pinned", []), null);
  assert.match(homeQuery("pinned", [id])!, /order=pinned/);
  assert.deepEqual(homeRecords({ sessions: [row] }, "pinned", [other]), []);
  assert.deepEqual(homeRecords({ sessions: [row] }, "pending", []), []);
  const [valid] = homeRecords({ sessions: [row] }, "reuse", []);
  assert.equal(nextLink(valid), "/benchmarks/upgrade?id=" + id + "&reuse=1");
  assert.equal("secret" in valid, false);
  const [legacy] = homeRecords({ sessions: [{ ...row, state: undefined, planned: -1 }] }, "all", []);
  assert.equal(legacy.planned, undefined);
  assert.doesNotMatch(nextLink(legacy), /reuse/);
  assert.throws(() => homeRecords({ sessions: [{ ...row, id: "bad&reuse=1" }] }, "all", []));
  assert.throws(() => homeRecords({ sessions: [row, row] }, "all", []));
});

test("each single-variable simulation matches the full scorer without touching votes, case coverage or saved settings", () => {
  const input = upgradeReportFixture(4, false, 2);
  const prepared = prepareUpgradeReview(input);
  const policy = { ...defaultUpgradePolicy(), qualityWeight: 25, latencyWeight: 75 };
  const base = prepared.report(policy, []).scenarios[0];
  const before = JSON.stringify([policy, input]);
  const current = scenarioPolicy(policy, base.scenario);
  const samples = ["500", "80", "10", "75", "1.25", "9", "4", "1200"];
  let rows: ReturnType<typeof previewVariant>[] = [];
  for (const [i, axis] of axes.entries()) {
    const trial = trialCriteria(current, axis, samples[i])!;
    const projected = prepared.preview(base.scenario, trial.settings, []);
    const expected = prepared.report({ ...policy, byScenario: { [base.scenario]: trial.settings } }, [])
      .scenarios[0];
    assert.deepEqual(projected, expected, axis);
    const variant = previewVariant(base, projected, axis, trial.value);
    rows = appendVariant(rows, variant);
    assert.equal(appendVariant(rows, variant).length, rows.length);
  }
  assert.equal(JSON.stringify([policy, input]), before);
  assert.equal(rows.length, 6);
  assert.doesNotMatch(
    JSON.stringify(exportVariants(rows, policy, base)),
    /发票|prompt|reason|case-|source-|item-|pairId/,
  );
  assert.equal(originalValue(policy, "qualityWeight"), 25);
  assert.equal(originalValue(policy, "minGain"), 20);
  assert.throws(() => prepared.preview("missing", current, []));
  assert.throws(() => previewVariant(base, { ...base, scenario: "other" }, "minSources", 1));
});

test("only explicitly tested values can be called a change, invalid, unknown and confirmation combinations fail closed", () => {
  const policy = defaultUpgradePolicy();
  for (const axis of axes)
    for (const text of ["", "-1", "1e3", "Infinity", "50%", "   "])
      assert.equal(trialCriteria(policy, axis, text), null);
  assert.equal(trialCriteria(policy, "maxMemoryGiB", "0"), null);
  assert.equal(trialCriteria(policy, "minSources", "1.1"), null);
  assert.equal(trialCriteria(policy, "minGain", "120"), null);
  assert.equal(trialCriteria({ ...policy, decisionScope: "confirmation" }, "qualityWeight", "90"), null);
  const prepared = prepareUpgradeReview(upgradeReportFixture(4));
  const base = prepared.report(policy, []).scenarios[0];
  const preview = previewVariant(base, base, "minGain", 40);
  assert.equal(sampledBoundary([preview], "minGain", policy, base.verdict), null);
  const opposite = {
    ...preview,
    verdict: base.verdict === "replace" ? ("retain" as const) : ("replace" as const),
  };
  assert.equal(
    sampledBoundary([opposite, { ...opposite, value: 25 }], "minGain", policy, base.verdict)?.value,
    25,
  );
  assert.equal(sampledBoundary([opposite], "maxLatencyMs", policy, base.verdict), null);
});

test("2.9.0-dev.3 · replay separates hard failures from added and resolved evidence gaps", () => {
  const report = prepareUpgradeReview(upgradeReportFixture(3, false, 2));
  const policy = defaultUpgradePolicy();
  const base = report.report(policy, []).scenarios[0];
  const criteria = scenarioPolicy(policy, base.scenario);
  const short = report.preview(base.scenario, { ...criteria, maxLatencyMs: 200 }, []);
  const scarce = report.preview(base.scenario, { ...criteria, minSources: 9 }, []);
  const hard = previewVariant(base, short, "maxLatencyMs", 200);
  const gap = previewVariant(base, scarce, "minSources", 9);
  const restored = previewVariant(scarce, base, "minSources", criteria.minSources);
  assert.equal(hard.hard, 6);
  assert.equal(gap.hard, 0);
  assert.ok(gap.addedGaps > 0);
  assert.equal(gap.resolvedGaps, 0);
  assert.equal(restored.addedGaps, 0);
  assert.equal(restored.resolvedGaps, gap.addedGaps);
});

test("2.9.0-dev.4 · the second round of a repeated question keeps its own pair ID", () => {
  const input = upgradeReportFixture(3, false, 2);
  input.log.results[1].samples[3].latencyMs = 1500;
  const report = prepareUpgradeReview(input);
  const policy = defaultUpgradePolicy();
  const base = report.report(policy, []).scenarios[0];
  const criteria = scenarioPolicy(policy, base.scenario);
  const projected = report.preview(base.scenario, { ...criteria, maxLatencyMs: 1000 }, []);
  const row = projected.rows.find(r => r.caseId === "case-1" && r.round === 2)!;
  const other = projected.rows.find(r => r.caseId === "case-1" && r.round === 1)!;
  assert.equal(row.candidateHard, true);
  assert.equal(other.candidateHard, false);
  assert.notEqual(row.pairId, other.pairId);
  assert.ok(previewVariant(base, projected, "maxLatencyMs", 1000).changed.includes(row.pairId));
});
