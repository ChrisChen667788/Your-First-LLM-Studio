import test from "node:test";
import assert from "node:assert/strict";
import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { calibration, contrast, controlGap } from "@/features/benchmark/controlled-comparison";
import { citationOutcome, matchedCitationPack } from "@/features/benchmark/long-context";
import { readMlxMeasurement } from "@/features/benchmark/upgrade-performance";
import { parseUpgradePack } from "@/features/benchmark/upgrade-planner";

const sha = (n: number) => String(n).repeat(64);
function batch(window = 4096, quant = false) {
  const input = upgradeReportFixture(4);
  input.changeKind = quant ? "quantization" : "model";
  for (const [i, group] of input.log.results.entries()) {
    const m = group.modelIdentity!;
    Object.assign(m, {
      repository: "org/model@" + sha(4),
      requestedContextWindow: window,
      effectiveContextWindow: window,
      artifactRevision: sha(i),
      quantization: i ? "8-bit" : "4-bit",
    });
    for (const [j, s] of group.samples.entries()) {
      Object.assign(s.runtimeEvidence!, {
        weightsSha256: sha(i),
        actualArtifactRevision: sha(i),
        actualQuantization: m.quantization,
        effectiveContextWindow: window,
        actualAdapterId: null,
        actualAdapterDigest: null,
        templateSha256: sha(5),
        tokenizerSha256: sha(6),
        inputIdsSha256: sha(j),
        inputTruncated: false,
        submittedInputTokens: 30,
        runtimeFingerprint: "build",
        actualOutputBudget: 128,
        residency: "resident",
      });
    }
  }
  scoreFrozenFixture(input);
  input.frozen = {
    identities: [input.log.results[0].modelIdentity!, input.log.results[1].modelIdentity!],
    maxTokens: 128,
  };
  input.cases.forEach((c, i) => {
    c.jsonRule = input.log.personalCaseSnapshot![i].jsonRule;
    c.language = { input: "zh", answer: "zh", format: "plain", rubric: "rule", weight: 1 };
  });
  return { input, pairs: buildUpgradePairs(input) };
}
test("precision checks measured shards, same length token swaps and input truncation, not labels", () => {
  const x = batch(4096, true);
  const [p] = x.pairs;
  assert.equal(contrast(x)[0].verified, 4, JSON.stringify(p.problems));
  const e = p.candidate!.runtimeEvidence!;
  for (const [key, value, issue] of [
    ["tokenizerSha256", undefined, "tokenizer"],
    ["weightsSha256", sha(0), "weights"],
    ["inputIdsSha256", sha(7), "input"],
    ["actualAdapterId", "x", "adapter"],
    ["inputTruncated", true, "delivery"],
    ["effectiveContextWindow", 8192, "window"],
    ["runtimeFingerprint", "build-2", "runtime"],
    ["actualOutputBudget", 256, "decode"],
  ] as const) {
    const left = p.baseline!,
      right = { ...p.candidate!, runtimeEvidence: { ...e, [key]: value } };
    assert.equal(controlGap(left, right, "quantization"), issue);
  }
  e.inputIdsSha256 = sha(7);
  assert.ok(buildUpgradePairs(x.input)[0].problems.some((t) => t.includes("量化")));
  x.input.log.results[1].modelIdentity!.repository = "org/base";
  assert.equal(contrast(x)[0].verified, 0);
});
test("context contrasts bind one model and the same tasks across runs, independent of display side", () => {
  const old = batch(),
    current = batch(8192);
  const [p, q, r, s] = current.pairs;
  p.baseline!.passed = false;
  q.baseline!.runtimeEvidence!.residency = "cold";
  r.baseline!.runtimeEvidence!.weightsSha256 = sha(8);
  s.prompt = "edited";
  const [a, b] = contrast(current, old);
  assert.deepEqual([a.verified, a.timed, a.was, a.win, a.first, a.from, a.to], [2, 1, 2, 1, p.id, 4096, 8192]);
  assert.deepEqual([b.verified, b.timed], [3, 3]);
  assert.equal(contrast(old, old)[0].verified, 0);
  const swapped = batch(8192);
  [swapped.input.baselineId, swapped.input.candidateId] = [swapped.input.candidateId, swapped.input.baselineId];
  for (const row of swapped.pairs) [row.baseline, row.candidate] = [row.candidate, row.baseline];
  assert.equal(contrast(swapped, old)[0].verified, 4);
  old.pairs.push(old.pairs[0]);
  assert.equal(contrast(swapped, old)[0].verified, 3);
});
test("calibration holds out all variants of one source and separates cold, unknown and retry observations", () => {
  const { pairs } = batch();
  pairs[3].sourceGroupId = pairs[2].sourceGroupId;
  pairs.forEach((p, i) => {
    p.baseline!.latencyMs = [100, 200, 300, 500][i];
  });
  const [a] = calibration(pairs);
  assert.deepEqual([a.n, a.count, a.estimate, a.mae], [4, 3, 200, 500 / 3]);
  pairs[0].baseline!.runtimeEvidence!.residency = "cold";
  pairs[1].baseline!.priorAttempts = [{ state: "timeout", elapsedMs: 10 }];
  delete pairs[2].baseline!.runtimeEvidence!.residency;
  pairs[3].baseline!.resumedFromCheckpoint = true;
  const rows = calibration(pairs).filter((r) => r.side === "baseline");
  assert.deepEqual(
    rows.map((r) => r.state),
    ["cold", "unknown"],
  );
  assert.ok(rows.every((r) => r.estimate === null));
});
test("paired layouts share one source and count but separate unknown delivery, unsupported claims and omissions", () => {
  for (const size of [12, 160]) {
    const pack = parseUpgradePack(matchedCitationPack(size));
    assert.equal(new Set(pack.cases.map((c) => c.prompt.length)).size, 1);
    assert.equal(new Set(pack.cases.map((c) => c.sourceGroupId)).size, 1);
    assert.equal(new Set(pack.cases.map((c) => c.prompt)).size, 4);
    assert.ok(!pack.cases[3].prompt.includes("档案室的交接编号为"));
    assert.equal(pack.cases[3].jsonRule?.fields[0].equals, null);
  }
  const s = batch().pairs[0].baseline!;
  s.finishReason = "stop";
  s.passed = false;
  s.outputText = '{"answer":null,"quote":null}';
  assert.equal(citationOutcome(s, 4096, false), "omitted");
  s.outputText = '{"answer":"1","quote":"wrong"}';
  assert.equal(citationOutcome(s, 4096, true), "unsupported");
  s.outputText = "```json\n" + s.outputText + "\n```";
  assert.equal(citationOutcome(s, 4096, true), "unsupportedFormat");
  s.outputText = '{"quote":"wrong"}';
  assert.equal(citationOutcome(s, 4096, true), "format");
  s.finishReason = "length";
  assert.equal(citationOutcome(s, 4096, true), "output-limit");
  s.runtimeEvidence!.inputTruncated = true;
  assert.equal(citationOutcome(s, 4096, true), "input-limit");
  delete s.runtimeEvidence!.inputTruncated;
  s.finishReason = "stop";
  assert.equal(citationOutcome(s, 4096, true), "unknown");
});
test("invalid and absent tokenizer, residency and weight receipts stay unknown", () => {
  assert.deepEqual(
    readMlxMeasurement({ tokenizer_sha256: "name", weights_sha256: "/file", residency: "hot" }),
    {},
  );
  assert.deepEqual(
    readMlxMeasurement({
      tokenizer_sha256: sha(1),
      weights_sha256: sha(2),
      input_ids_sha256: sha(3),
      residency: "cold",
    }),
    { tokenizerSha256: sha(1), weightsSha256: sha(2), inputIdsSha256: sha(3), residency: "cold" },
  );
});
