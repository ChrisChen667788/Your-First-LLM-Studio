import assert from "node:assert/strict";
import test from "node:test";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { identityReview, filterIdentity } from "@/features/benchmark/identity-review";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

function fixture() {
  const input = upgradeReportFixture(2, false, 2);
  const items = buildUpgradePairs(input).map((pair, i) => ({ pair, number: i + 1 }));
  const a = input.log.results[0].modelIdentity!,
    b = input.log.results[1].modelIdentity!;
  const readings = items.map(({ pair }) => pair.candidate!.runtimeEvidence!);
  return { items, input, a, b, readings, review: () => identityReview(items, input) };
}

test("4.17 · independent targets and explicit round evidence, no group consensus imputation", () => {
  const { b, review, readings } = fixture();
  Object.assign(b, { actualArtifactRevision: "not-observed", actualQuantization: "not-observed" });
  const initial = review().counts;
  assert.equal(initial.baseline.covered.model, 4);
  assert.equal(initial.candidate.covered.revision, 0);
  assert.equal(initial.candidate.covered.quantization, 0);
  assert.equal(initial.candidate.flags.partial, 4);
  assert.equal(initial.candidate.flags.mixed, 0);
  for (const [i, ev] of readings.entries())
    Object.assign(ev, { actualQuantization: i === 0 ? "Q4_K_M" : " q4-k-m ", actualArtifactRevision: "abc" });
  const updated = review().counts;
  assert.equal(updated.candidate.complete, 4);
  assert.equal(updated.candidate.unique.quantization, 1);
  assert.equal(updated.candidate.unique.revision, 1);
  assert.equal(updated.candidate.flags.conflict, 0);
  assert.equal(updated.baseline.complete, 0);
});

test("4.17–4.18 · conflicting revisions flag all affected rounds and never treat missing evidence as another revision", () => {
  const { items, readings, review } = fixture();
  readings[0].actualArtifactRevision = "r1";
  readings[1].actualArtifactRevision = "r2";
  readings[2].actualModel = "alias";
  readings[2].actualArtifactRevision = "r1";
  readings[3].actualQuantization = "Q8";
  readings[2].actualQuantization = "Q4";
  items.reverse();
  const { counts, rows } = review();
  assert.equal(counts.candidate.unique.model, 2);
  assert.equal(counts.candidate.unique.revision, 2);
  assert.equal(counts.candidate.unique.quantization, 2);
  assert.equal(counts.candidate.flags.mixed, 4);
  assert.deepEqual(
    filterIdentity(rows, "candidate", "sameName").map((row) => row.number),
    [1, 2],
  );
  assert.deepEqual(
    filterIdentity(rows, "candidate", "conflict").map((row) => row.number),
    [3],
  );
  assert.deepEqual(rows[2].candidate.conflicts, ["model"]);
  assert.deepEqual(rows[3].candidate.mixed, ["model", "quantization"]);
  assert.equal(filterIdentity(rows, "baseline", "mixed").length, 0);
});

test("4.18 · missing, skipped, ambiguous dispatch and legacy observations remain uncovered", () => {
  const { items, review } = fixture();
  items[0].pair.candidate = undefined;
  items[1].pair.candidate!.skipped = true;
  items[2].pair.candidate!.dispatchUnknown = true;
  items[3].pair.candidate!.legacyIdentityUnverified = true;
  const { counts, rows } = review();
  assert.equal(counts.total, 4);
  assert.equal(counts.candidate.covered.model, 0);
  assert.equal(counts.candidate.flags.none, 4);
  assert.equal(counts.candidate.flags.mixed, 0);
  assert.equal(filterIdentity(rows, "candidate", "uncovered").length, 4);
  assert.equal(filterIdentity(rows, "candidate", "affected").length, 0);
});

test("4.18 · isolate context, thinking, budget and frozen request conflicts from model identity drift", () => {
  const { input, a, b, review, readings } = fixture();
  input.frozen = { identities: [a, { ...b, artifactRevision: "r0", quantization: "Q4" }], maxTokens: 128 };
  readings[0].actualArtifactRevision = "r1";
  readings[1].actualQuantization = "Q8";
  readings[1].effectiveContextWindow = 2048;
  readings[2].effectiveThinkingMode = "thinking";
  readings[3].actualOutputBudget = 256;
  const { counts, rows } = review();
  assert.equal(counts.candidate.flags.mixed, 0);
  assert.equal(counts.candidate.flags.conflict, 4);
  assert.equal(counts.candidate.flags.conditions, 4);
  assert.equal(counts.candidate.covered.budget, 1);
  assert.equal(counts.candidate.conflicts.budget, 1);
  assert.deepEqual(rows[0].candidate.conflicts, ["revision"]);
  assert.deepEqual(rows[1].candidate.conflicts, ["quantization", "context"]);
  assert.deepEqual(rows[2].candidate.conflicts, ["thinking"]);
  assert.deepEqual(rows[3].candidate.conflicts, ["budget"]);
  assert.deepEqual(rows[0].candidate.varying, ["context", "thinking"]);
});

test("4.18 · group binding and frozen declaration disagreements are distinct from observed differences", () => {
  const { input, a, b, review } = fixture();
  input.frozen = { identities: [a, { ...b, variantKey: "changed", requestedContextWindow: 8192 }], maxTokens: 128 };
  const { counts } = review();
  assert.equal(counts.candidate.flags.unbound, 4);
  assert.equal(counts.candidate.conflicts.context, 4);
  assert.equal(counts.candidate.unique.context, 1);
  assert.equal(counts.candidate.flags.mixed, 0);
  input.baselineId = input.candidateId;
  assert.equal(review().counts.baseline.flags.none, 4);
  assert.equal(review().counts.candidate.flags.none, 4);
});

test("4.19 · original order and side filters protect blind rows, counts do not carry identifiers or values", () => {
  const { items, readings, review } = fixture();
  items[0].pair.preference = true;
  items[1].pair.sameCase = false;
  items[2].pair.candidate!.resumedFromCheckpoint = true;
  readings[2].actualModel = "/Users/host/secret";
  readings[3].actualArtifactRevision = "private-id";
  const { rows, counts } = review();
  assert.equal(counts.total, 2);
  assert.equal(counts.candidate.flags.reused, 1);
  assert.equal(filterIdentity(rows, "either", "affected").length, 2);
  assert.equal(filterIdentity(rows, "baseline", "affected").length, 0);
  assert.deepEqual(
    filterIdentity(rows, "candidate", "reused").map((r) => r.number),
    [3],
  );
  assert.doesNotMatch(JSON.stringify(counts), /private|Users|secret|case-|source-|题目|发票|回答|variantKey/);
  function walk(node: unknown) {
    if (typeof node === "object" && node) Object.values(node).forEach(walk);
    else assert.ok(typeof node === "number" && node >= 0 && Number.isInteger(node));
  }
  walk(counts);
});
