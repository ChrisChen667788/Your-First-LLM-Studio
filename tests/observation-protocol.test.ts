import assert from "node:assert/strict";
import test from "node:test";
import { observationSample } from "./fixtures/observation-sample";
import { observationSamples } from "@/features/benchmark/observation-analysis";
import { observeFiles, readInput } from "@/features/benchmark/observation-files";
import { encodeObservation, saveObservation } from "@/features/benchmark/observation-receipt";
import { timingDigest } from "@/features/benchmark/portable-client-clock";
import { captureOnce } from "@/features/benchmark/public-capture";

// Recompute all checksums, so a rejection must come from validating the protocol.
async function imported(log: string, edits: Record<string, unknown> = {}) {
  const { record, clock } = await observationSample();
  const response = await timingDigest(log);
  const timing = JSON.stringify({ ...JSON.parse(clock), digest: response, ...edits });
  const receipt = await encodeObservation({
    ...record,
    rendered: null,
    response,
    timing: await timingDigest(timing),
  });
  const files = await Promise.all(
    [log, timing, receipt].map((text, index) => readInput(new File([text], "sample.json"), index + 1)),
  );
  return { full: observeFiles(files), legacy: observeFiles(files.slice(0, 2)) };
}
async function manualOnly(raw: string, edits?: Record<string, unknown>) {
  const { full, legacy } = await imported(raw, edits);
  assert.equal(legacy.rows[0].state, "clock");
  assert.equal(full.rows[0].state, "conflict");
  assert.equal(full.rows[0].receipt, undefined);
  assert.equal(full.attached.has(3), false);
  assert.equal(full.rows[0].pass, true);
  assert.deepEqual(observationSamples(full.rows), []);
}

test("Ollama chat and missing per-frame identities are reviewable but cannot bind public receipts", async () => {
  const { raw } = await observationSample();
  const lines = raw
    .trim()
    .split("\n")
    .map((v) => JSON.parse(v));
  const chat = lines.map(({ response, ...rest }) =>
    JSON.stringify({ ...rest, message: { role: "assistant", content: response } }),
  );
  await manualOnly(chat.join("\n"));
  for (const index of [0, 1])
    await manualOnly(lines.map((v, i) => JSON.stringify(i === index ? { ...v, model: undefined } : v)).join("\n"));
});

test("a receipt needs first byte and first visible text even when paint was not observed", async () => {
  const { raw } = await observationSample();
  await manualOnly(raw, { firstByte: undefined });
  await manualOnly(raw, {
    frames: [
      { seq: 1, at: null },
      { seq: 2, at: 299 },
    ],
  });
  const invalid = await imported(raw, { firstByte: 21 });
  assert.equal(invalid.full.rows[0].state, "conflict");
  assert.deepEqual(observationSamples(invalid.full.rows), []);
  const valid = await imported("\uFEFF" + raw.replaceAll("\n", "\r\n"), {
    sent: 0,
    firstByte: 0,
    frames: [
      { seq: 1, at: 0 },
      { seq: 2, at: 0 },
    ],
  });
  assert.equal(valid.full.rows[0].state, "verified");
  assert.equal(valid.full.rows[0].timing?.visible, 0);
});

test("a live sample cannot export a substituted timing file even with a matching response", async () => {
  const { raw, record: r, clock } = await observationSample();
  const events = [
    { stage: "directory", ms: 1 },
    { stage: "device", ms: 1, resident: "absent" },
    { stage: "artifact", ms: 1 },
    { stage: "sent" },
    { stage: "headers" },
    { stage: "chunk", data: Buffer.from(raw).toString("base64") },
    { stage: "end" },
    { stage: "verified" },
  ];
  const result = await captureOnce({
    model: {
      label: r.model,
      version: r.engine,
      bytes: r.bytes,
      digest: r.artifact,
      quantization: r.quant,
      id: crypto.randomUUID(),
    },
    signal: new AbortController().signal,
    now: () => 10,
    progress: () => {},
    send: async () => new Response(events.map((e) => JSON.stringify(e)).join("\n")),
  });
  assert.equal(result.status, "pass");
  await saveObservation(result);
  await assert.rejects(saveObservation({ ...result, timing: clock }));
  const timing = JSON.parse(result.timing!);
  for (const edit of [{ firstByte: undefined }, { ended: 11 }, { request: crypto.randomUUID() }])
    await assert.rejects(saveObservation({ ...result, timing: JSON.stringify({ ...timing, ...edit }) }));
});
