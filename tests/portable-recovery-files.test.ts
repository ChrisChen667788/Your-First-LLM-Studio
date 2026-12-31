import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget } from "@/features/benchmark/portable-scope";
import { readMaterial } from "@/features/benchmark/portable-intake";
import {
  compareRecoveryContext,
  recoveryManifest,
  readRecoveryManifest,
  matchRecoveryFiles,
  recoveryInspection,
} from "@/features/benchmark/portable-recovery-files";

async function fixture() {
  const plan = createPortablePlan(
    {
      scenario: "PrivateCase",
      draft: null,
      at: null,
      tasks: [1, 2].map((n) => ({
        source: "PrivateSource",
        prompt: "PrivatePrompt" + n,
        critical: true,
        exact: true,
        fields: [{ key: "count", type: "number" as const, value: "11" }],
      })),
    },
    [1, 2],
    "zh-CN",
    "PrivateBatch",
  );
  const active = await freezeScope(plan, [], makeBudget(plan, [1], "both"), 2, [], "2026-01-01T00:00:00.000Z");
  const input = { plan, active, side: "A" as const, mode: "pair" as const };
  const { id, prompt, expected } = plan.tasks[0];
  const create = (o: object) => new File([JSON.stringify(o)], "same-name.jsonl");
  const request = create({ custom_id: id, prompt });
  const reply = create({ custom_id: id, status: "complete", output: expected });
  const files = (await readMaterial([request, reply], () => true))!;
  const raw = await recoveryManifest(input, files, {
    system: "macOS",
    operator: "PrivateOperator",
    backend: "PrivateBackend",
  });
  const state = readRecoveryManifest(input, raw);
  return { input, request, reply, files, state, raw };
}
test("31 · recovery checklist discloses roles and hashes only, rejects ambiguous formats", async () => {
  const { state, raw, input } = await fixture();
  assert.deepEqual(
    state.manifest.parts.map((p) => p.purpose),
    ["input", "answer"],
  );
  assert.doesNotMatch(raw, /Private|same-name|macOS|count/);
  assert.equal(state.files.filter(Boolean).length, 0);
  for (const data of [
    { ...state.manifest, path: "/Users/private" },
    { ...state.manifest, scope: "c".repeat(64) },
    { ...state.manifest, mode: "plain" },
    { ...state.manifest, side: "B" },
    { ...state.manifest, parts: [{ hash: "/tmp/example", purpose: "input" }] },
    { ...state.manifest, fingerprints: { system: "/private" } },
  ]) {
    assert.throws(() => readRecoveryManifest(input, JSON.stringify(data)));
  }
  assert.throws(() => readRecoveryManifest(input, raw.replace('"side"', '"side":"A","side"')));
});
test("32 · same name with changed content never matches, reversed files restore by slot", async () => {
  const { request, reply, state, files } = await fixture();
  const wrong = new File([await request.text(), "\n"], request.name);
  const matched = (await matchRecoveryFiles(state, [wrong, reply, request]))!;
  assert.deepEqual(matched.files, files);
  assert.equal(matched.skipped, 1);
  const duplicate = {
    ...state,
    manifest: { ...state.manifest, parts: [state.manifest.parts[0], state.manifest.parts[0]] },
  };
  assert.equal((await matchRecoveryFiles(duplicate, [request]))!.files.filter(Boolean).length, 1);
});
test("33 · partial recovery supports only a bounded local inspection", async () => {
  const { state, request, reply, input } = await fixture();
  await assert.rejects(() => recoveryInspection(input, state));
  const partial = (await matchRecoveryFiles(state, [request]))!;
  assert.deepEqual(await recoveryInspection(input, partial), { paired: 0, inspect: 1, missing: 1 });
  const done = (await matchRecoveryFiles(partial, [reply]))!;
  assert.deepEqual(await recoveryInspection(input, done), { paired: 1, inspect: 0, missing: 0 });
  await assert.rejects(() => recoveryInspection({ ...input, side: "B" }, done));
  assert.equal(input.active.total, 2);
});
test("34 · check operator and environment labels separately, absence never confirms a match", async () => {
  const { state } = await fixture();
  const comparison = await compareRecoveryContext(state.manifest, {
    system: " macOS ",
    operator: "SomeoneElse",
    artifact: "model",
  });
  assert.deepEqual(
    comparison.map((p) => p.state),
    ["same", "unknown", "unknown", "different"],
  );
});
test("35 · no mutation on partial restore, canceled read or undo", async () => {
  const { state, request, reply } = await fixture();
  const previous = (await matchRecoveryFiles(state, [request]))!;
  const complete = (await matchRecoveryFiles(previous, [reply]))!;
  assert.equal(await matchRecoveryFiles(previous, [reply], () => false), undefined);
  assert.deepEqual(state.files, [null, null]);
  assert.deepEqual(previous.files, [complete.files[0], null]);
  assert.ok(complete.files[1]);
});
