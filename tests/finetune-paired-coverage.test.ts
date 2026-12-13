import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateFineTunePairedQuality } from "@/features/finetune/paired-quality-contract";
import { resolvePairedRunSeed } from "@/features/finetune/quality-export-acceptance";
import { prepareFineTuneDataset } from "@/lib/finetune/job-service";
import { splitFineTuneSources } from "@/lib/finetune/dataset-split";

const seeds = [10, 20, 30];
const expectedSampleIds = ["a", "b", "c"];
const observations = expectedSampleIds.flatMap(sampleId =>
  seeds.map(seed => ({ sampleId, seed, baselineScore: 0, adapterScore: 1 })),
);
const base = {
  datasetId: "receipts", datasetRevision: "1", promptSetSha256: "1".repeat(64),
  baseModelId: "small", baseModelRevision: "1", adapterId: "a",
  checkpointSha256: "2".repeat(64), evaluatorId: "json", evaluatorVersion: "1",
  seeds, expectedSampleIds, observations, effectiveSeedsVerified: true,
};

test("missing observations are held, repeated seeds cannot replace missing cells", () => {
  const report = evaluateFineTunePairedQuality({ ...base, observations: observations.slice(1) });
  assert.equal(report.decision, "hold");
  assert.equal(report.coverage.observations, 8);
  assert.equal(report.coverage.expected, 9);
  assert.deepEqual(report.coverage.missing, [{ sampleId: "a", seed: 10 }]);
  assert.throws(() => evaluateFineTunePairedQuality({ ...base, observations: [...observations, observations[0]] }), /Duplicate/);
});

test("hold ties and unverified seeds, reject critical losses, group repeated sources", () => {
  assert.equal(evaluateFineTunePairedQuality(base).decision, "promote");
  assert.equal(evaluateFineTunePairedQuality({ ...base, effectiveSeedsVerified: false }).decision, "hold");
  assert.equal(evaluateFineTunePairedQuality({ ...base, effectiveSeedsVerified: undefined }).decision, "hold");
  assert.equal(evaluateFineTunePairedQuality({ ...base, observations: observations.map(o => ({ ...o, adapterScore: 0 })) }).decision, "hold");
  assert.equal(evaluateFineTunePairedQuality({ ...base, observations: observations.map(o => ({ ...o, criticalRegression: o.sampleId === "a" })) }).decision, "reject");
  const grouped = evaluateFineTunePairedQuality({ ...base, observations: observations.map(o => ({ ...o, sourceGroupId: "one" })) });
  assert.equal(grouped.coverage.independentSources, 1);
  assert.equal(grouped.decision, "hold");
});

test("verify all effective seed receipts on both sides without trusting a run note", () => {
  const left = [{runtimeEvidence:{effectiveSeed:0}}];
  const right = [{runtimeEvidence:{actualSeed:0}}];
  assert.deepEqual(resolvePairedRunSeed(undefined,left,right), {seed:0, verified:true});
  assert.deepEqual(resolvePairedRunSeed("seed 10",[{}],[{}]), {seed:10, verified:false});
  assert.equal(resolvePairedRunSeed("seed 1",left,right).verified,false);
  assert.equal(resolvePairedRunSeed("seed 0",left,[...right, {}]).verified,false);
  assert.equal(resolvePairedRunSeed("seed 0",left,[{runtimeEvidence:{actualSeed:1}}]).verified,false);
  assert.throws(() => resolvePairedRunSeed(undefined,[{}],[{}]), /Missing seed/);
});

test("source group and normalized prompt aliases remain in one partition", () => {
  const rows = ["other", "shared", "third", "same", "shared"].map((prompt, index) => ({
    prompt, completion: "same", sourceGroupId: index === 1 || index === 3 ? "s" : String(index),
  }));
  const split = splitFineTuneSources(rows.map(x => JSON.stringify(x)), rows, 1, 1);
  const partitions = [split.train, split.valid, split.test];
  const containing = partitions.filter(group => [1,3,4].some(i => group.includes(rows[i])));
  assert.equal(containing.length, 1);
  assert.deepEqual(containing[0], [rows[1],rows[3],rows[4]]);
  assert.equal(split.audit(false).testAnswersSeen, split.test.length);
  assert.equal(split.audit(true).validationAnswersSeen, 0);
});

test("chat aliases stay together and relabelling a source changes the audit digest", () => {
  const rows = ["Ａ  B", "other", "A B"].map((content, i) => ({
    messages: [{role:"user",content}, {role:"assistant",content:String(i)}],
  }));
  const split = (prefix: string) => splitFineTuneSources(
    rows.map((_, i) => JSON.stringify({meta:{sourceGroupId:prefix + i}})), rows, 1, 0,
  );
  assert.equal(split("customer").audit(false).sourceGroups, 2);
  assert.notEqual(split("customer").audit(false).contentDigest, split("other").audit(false).contentDigest);
});

test("Alpaca input survives preparation, merged validation loses independent status", () => {
  const dir = mkdtempSync(join(tmpdir(), "llm-lab-split-"));
  try {
    const sourcePath = join(dir, "input.jsonl");
    const raw = Array.from({length: 12}, (_, i) => JSON.stringify({ instruction: "请提取", input: i + "元", output: "金额" }));
    writeFileSync(sourcePath, raw.join("\n"));
    const summary = prepareFineTuneDataset({sourcePath} as Parameters<typeof prepareFineTuneDataset>[0], dir, {minEvalBatchSize: 2});
    assert.equal(summary.validSamples, 0);
    assert.equal(JSON.parse(readFileSync(join(dir, "train.jsonl"), "utf8").split("\n")[0]).prompt, "请提取\n\n0元");
    assert.equal(JSON.parse(readFileSync(join(dir, "source-audit.json"), "utf8")).mergedValidation, true);
  } finally { rmSync(dir, {recursive:true,force:true}); }
});
