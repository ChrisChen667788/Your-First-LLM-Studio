import assert from "node:assert/strict";
import test from "node:test";
import { returnVisit, stopFixture } from "./fixtures/recovery-visit";
import { attachInterruption, readObservation, withFeedback } from "@/features/benchmark/follow-up";
import { auditBatch, inspectReceipts, repeatImpact } from "@/features/benchmark/return-audit";
import {
  readStopNote,
  stopNote,
  stopBatch,
  restoreChecklist,
  reviewKey,
  directRetry,
  retryGroup,
  deferredChecks,
} from "@/features/benchmark/stop-review";
import type { DeviceRow } from "@/features/benchmark/device-breakdown";
const file = (x: unknown) => new File([typeof x === "string" ? x : JSON.stringify(x)], "private.json");
const note = { cause: "pressure", retries: 2 } as const;
const batch = async (rows: unknown[]) => auditBatch(await inspectReceipts(rows.map(file)));

test("3.48 | voluntary stop summary never exposes type of hardware, run ID or timing by default", async () => {
  const { a, b } = stopFixture();
  assert.throws(() => stopNote(b));
  const minimal = stopNote(a),
    timed = stopNote(a, true);
  assert.equal(minimal.elapsedSeconds, undefined);
  assert.equal(timed.elapsedSeconds, 45);
  assert.equal(await readStopNote(file(minimal)).then((x) => x.cause), "pressure");
  assert.deepEqual(Object.keys(minimal), [
    "schema",
    "cause",
    "planned",
    "notStarted",
    "notSent",
    "unfinished",
    "completed",
  ]);
  assert.deepEqual(await stopBatch([minimal, timed, minimal].map(file)), { files: 3, unique: 1, pressure: 1 });
});
test("3.48 | stop intake rejects hidden fields, repeated keys, invalid numerics or broken arithmetic as one batch", async () => {
  const a = stopNote(stopFixture().a);
  for (const value of [
    { ...a, runId: "id" },
    { ...a, planned: a.planned + 1 },
    { ...a, cause: "empty" },
    "{",
    JSON.stringify(a).replace("{", '{"cause":"pressure",'),
    JSON.stringify(a).replace('"planned":' + a.planned, '"planned":' + a.planned + ".000000000000000001"),
  ]) {
    await assert.rejects(stopBatch([file(a), file(value)]));
  }
  await assert.rejects(stopBatch(Array.from({ length: 51 }, () => file(a))));
  await assert.rejects(readStopNote(file(" ".repeat(2049))));
});
test("3.49 | a local checklist belongs to an exact run and recipe", () => {
  const { a, b } = stopFixture();
  const storage = { getItem: (k: string) => (k === reviewKey(a) ? '["files","deferred"]' : null) };
  assert.deepEqual(restoreChecklist(a, storage), ["files", "deferred"]);
  assert.deepEqual(restoreChecklist(b, storage), []);
  assert.deepEqual(restoreChecklist({ ...a, recipeSha256: b.recipeSha256 + "x" }, storage), []);
  assert.throws(() => restoreChecklist(a, { getItem: () => '["private"]' }));
});
test("3.49 | one origin, no duplicate retry and no same-name silent change", async () => {
  const { a, b } = stopFixture();
  assert.deepEqual(await retryGroup([b, a, b].map(file)), { cause: "pressure", retries: 1 });
  assert.ok(b.artifact?.status === "catalog-match");
  await assert.rejects(
    retryGroup([
      file({ ...a, artifact: { status: "unknown" } }),
      file(b),
      file({
        ...b,
        runId: "00000000-0000-4000-a000-000000000047",
        artifact: { ...b.artifact, digest: "a".repeat(64) },
      }),
    ]),
    /conflict/,
  );
  assert.equal(directRetry(a, { ...b, artifact: { status: "changed" } }), false);
  assert.equal(directRetry(a, { ...b, modelHash: "changed" }), false);
  assert.equal(directRetry(a, { ...b, repeat: { originRunId: a.runId, restart: false } }), false);
  assert.equal(
    directRetry(a, {
      ...b,
      artifact: { ...b.artifact!, status: "catalog-match", digest: "other", version: "1.2.3", quantization: "Q8" },
    }),
    false,
  );
  await assert.rejects(retryGroup([file(a), file({ ...b, repeat: undefined })]));
  await assert.rejects(retryGroup([file(a), file(b), file({ ...b, elapsedMs: b.elapsedMs + 1 })]));
});
test("3.49 | unsent, successful retries and repeat transport failures cannot become wrong answers", () => {
  const { a, b } = stopFixture();
  const row = (index: number, status: DeviceRow["status"], correct = false): DeviceRow => ({
    index,
    status,
    correct,
    dispatchedMs: status === "unsent" ? null : 0,
    timely: false,
    plannedMs: 0,
    firstDeltaMs: null,
    firstVisibleMs: null,
    endedMs: 10,
    promptTokens: null,
  });
  const later = b.stages.map(() => [
    row(2, "timeout"),
    row(3, "success", true),
    row(4, "success"),
    row(1, "success"),
  ]);
  const rows = [[row(1, "unsent"), row(2, "timeout"), row(3, "cancelled"), row(4, "incomplete")]];
  assert.deepEqual(
    deferredChecks(a, rows, b, later).map((x) => x.state),
    ["unverified", "ok", "wrong"],
  );
  assert.throws(() => deferredChecks({ ...a, artifact: undefined }, rows, b, later));
  assert.throws(() => deferredChecks(a, rows, { ...b, stopped: "budget" }, later));
});
test("3.49 | explicit opportunity, decline and optional reason keep the five-person consent gate", async () => {
  const x = attachInterruption(returnVisit(), note);
  const rows = [
    x,
    x,
    withFeedback(returnVisit("declined"), "interrupted"),
    returnVisit("reminded"),
    returnVisit("assisted"),
  ];
  const short = await batch(rows);
  assert.equal(repeatImpact(short, true)?.comparison, null);
  const full = await batch([...rows, returnVisit("self")]);
  assert.equal(full.summary?.opportunities, 5);
  assert.equal(repeatImpact(full, false)?.comparison, null);
  assert.deepEqual(repeatImpact(full, true), {
    declared: 2,
    pressureIncomplete: 0,
    pressure: 1,
    unspecified: 1,
    retries: 2,
    comparison: { actual: 2 / 5, inflated: 4 / 7 },
  });
  assert.equal(JSON.stringify(repeatImpact(full, true)).includes("participant"), false);
});
test("3.49 | conflicts or malformed links cannot inflate participation", async () => {
  const one = returnVisit(),
    f = attachInterruption(one, note);
  const audit = await batch([f, attachInterruption(one, { ...note, retries: 0 })]);
  assert.equal(audit.summary, null);
  for (const x of [
    attachInterruption(returnVisit("none"), note),
    attachInterruption(returnVisit("lost"), note),
    attachInterruption(f, note),
    attachInterruption({ ...one, first: { ...one.first, kind: "internal" } }, note),
  ]) {
    await assert.rejects(readObservation(x));
  }
});
test("self-reported interruption and a switch left incomplete have separate counts", async () => {
  const stopped = attachInterruption(withFeedback(returnVisit("declined"), "interrupted"), note);
  const result = repeatImpact(await batch([stopped, stopped, attachInterruption(returnVisit(), note)]), true);
  assert.equal(result?.pressure, 2);
  assert.equal(result?.pressureIncomplete, 1);
  assert.equal(result?.comparison, null);
  const invalid = JSON.stringify(stopped).replace('"retries":2', '"retries":2.000000000000000000001');
  assert.equal((await inspectReceipts([file(invalid)]))[0].issue, "json");
});
