import test from "node:test";
import assert from "node:assert/strict";
import { observationSample } from "./fixtures/observation-sample";
import { readInput, observeFiles } from "@/features/benchmark/observation-files";
import {
  parseObservation,
  encodeObservation,
  saveObservation,
  type SavedObservation,
} from "@/features/benchmark/observation-receipt";
import { timingDigest } from "@/features/benchmark/portable-client-clock";
import {
  states,
  serviceBreakdown,
  differences,
  summarizeRows,
  scenarioCondition,
  observationSamples,
} from "@/features/benchmark/observation-analysis";
import { afterSample } from "@/features/benchmark/public-capture-server";
import { captureOnce } from "@/features/benchmark/public-capture";
const read = async (...args: string[]) =>
  observeFiles(await Promise.all(args.map((s, i) => readInput(new File([s], "same.json"), i + 1))));

test("a response alone, time added, receipt added and removed are separate evidence levels", async () => {
  const { raw, clock, receipt } = await observationSample();
  assert.equal((await read(raw)).rows[0].state, "missing");
  const bare = await read(clock, raw);
  assert.equal(bare.rows[0].state, "clock");
  assert.equal(bare.rows[0].timing?.visible, 20);
  assert.equal(bare.rows[0].receipt, undefined);
  assert.deepEqual(observationSamples(bare.rows), []);
  const bound = await read(clock, receipt, raw);
  assert.equal(bound.rows[0].state, "verified");
  assert.deepEqual([bound.rows[0].clockKey, bound.rows[0].receiptKey], [1, 2]);
  assert.equal(bound.rows[0].receipt?.ready, 310);
  assert.equal((await read(raw, clock)).rows[0].state, "clock");
  assert.equal((await read(raw, clock, receipt, receipt)).rows[0].state, "ambiguous");
  assert.equal((await read(raw, clock, clock, receipt)).rows[0].state, "ambiguous");
  assert.equal((await read(raw + "\n", clock, receipt)).attached.size, 0);
});
test("mismatched clocks, logs, metadata, chronology and wrong grades cannot promote a record", async () => {
  const { record, raw, clock, receipt } = await observationSample();
  const other = await observationSample(2);
  const edits: Partial<SavedObservation>[] = [
    { response: other.record.response },
    { timing: other.record.timing },
    { status: "fail" },
    { model: "other:1b" },
    { rendered: 19 },
    { graded: 299 },
    { ready: 304 },
  ];
  for (const edit of edits) {
    const { rows, attached } = await read(raw, clock, await encodeObservation({ ...record, ...edit }));
    assert.equal(rows[0].state, "conflict", JSON.stringify(edit));
    assert.equal(rows[0].receipt, undefined);
    assert.equal(attached.has(3), false);
  }
  assert.equal((await read(raw, clock + " ", receipt)).rows[0].state, "conflict");
  const { rows } = await read(raw, clock, await encodeObservation({ ...record, rendered: null, ready: null }));
  assert.equal(rows[0].receipt?.ready, null);
});
test("no paths, duplicate fields, foreign prompts, bad seals or future protocols in v1", async () => {
  const { record, receipt } = await observationSample();
  for (const bad of [
    receipt.replace("v1", "v2"),
    receipt.replace("0.31.1", "0.31.2"),
    receipt.replace("{", '{ "bytes":1000000000,'),
    receipt.replace("{", '{ "path":"/home/folder",'),
    await encodeObservation({ ...record, prompt: "e".repeat(64) }),
    await encodeObservation({ ...record, beforeContext: 512 }),
  ]) {
    await assert.rejects(parseObservation(bad));
    assert.equal((await readInput(new File([bad], "receipt.json"), 1)).kind, "invalid");
  }
  const tooBig = await readInput(
    { size: 1_048_577, name: "a", arrayBuffer: async () => assert.fail("oversize") },
    1,
  );
  assert.ok(tooBig.kind === "invalid" && tooBig.problem === "size");
});
test("conflicting request identity removes both verified observations, even when digests match", async () => {
  const a = await observationSample(),
    b = await observationSample(2);
  const clock = b.clock.replace("req-2", "req-1");
  const pair = await read(
    ...a.files,
    b.raw,
    clock,
    await encodeObservation({ ...b.record, timing: await timingDigest(clock) }),
  );
  assert.ok(pair.rows.length === 2 && pair.rows.every((r) => r.reusedId && !r.receipt));
  assert.equal(summarizeRows(pair.rows).length, 0);
});
test("same artifact and aliases pool only for matched sampling, templates, session, load and context", async () => {
  const a = await observationSample(),
    b = await observationSample(2, 200, { model: "alias:1b" }),
    c = await observationSample(3, 400);
  const two = await read(...a.files, ...b.files);
  assert.equal(summarizeRows(two.rows)[0].delta, -100);
  assert.equal(summarizeRows(two.rows)[0].range, null);
  const three = await read(...a.files, ...b.files, ...c.files);
  assert.deepEqual(summarizeRows(three.rows)[0].range, [200, 300, 400]);
  const { record: r } = a;
  assert.deepEqual(
    differences(r, { ...r, session: null, temperature: 0.2 })
      .filter((f) => f.state !== "same")
      .map((f) => f.field),
    ["session", "temperature"],
  );
  for (const edit of [
    { temperature: 0.1 },
    { template: "f".repeat(64) },
    { engine: "0.31.2" },
    { json: false },
    { session: null },
    { prompt: "a".repeat(64) },
  ])
    assert.notEqual(scenarioCondition(r), scenarioCondition({ ...r, ...edit }));
  for (const edit of [
    { template: null },
    { shared: true },
    { shared: null },
    { afterAge: 60_000 },
    { beforeAge: 60_000 },
    { afterContext: 2048 },
    { before: "resident" as const, beforeContext: 2048 },
  ])
    assert.equal(scenarioCondition({ ...r, ...edit }), "");
});
test("residency snapshots expire independently and never imply prefix hits", async () => {
  const { record: r } = await observationSample();
  assert.equal(states(r).change, "loaded");
  assert.equal(states({ ...r, beforeAge: 60_000 }).change, "unknown");
  assert.equal(states({ ...r, before: "resident", after: "absent" }).change, "evicted");
  assert.equal(states({ ...r, after: "changed" }).change, "changed");
  assert.equal(states({ ...r, afterAge: null }).shared, null);
  const target = { name: r.model, version: r.engine, bytes: r.bytes, digest: r.artifact, quantization: r.quant };
  const m = { name: r.model, digest: r.artifact, context_length: 1024 };
  assert.equal(afterSample(target, null, 2).state, "unknown");
  assert.equal(afterSample(target, { models: [] }, 2).state, "absent");
  assert.equal(afterSample(target, { models: [m, m] }, 2).state, "unknown");
  assert.equal(afterSample(target, { models: [{ ...m, digest: "f".repeat(64) }] }, 2).state, "changed");
  assert.deepEqual(afterSample(target, { models: [m, { ...m, name: "other:1b" }] }, 2), {
    state: "resident",
    age: 2,
    context: 1024,
    shared: true,
  });
});
test("load and full service time are independent of client time, impossible partitions stay unknown", async () => {
  const { files } = await observationSample();
  const s = (await read(...files)).rows[0].log.stats;
  assert.equal(s.prefix, "unknown");
  assert.deepEqual(serviceBreakdown(s), { total: 120, load: 30, other: 90, share: 25, prompt: 10, output: 70 });
  for (const edit of [
    { totalNs: 0 },
    { loadNs: -1 },
    { promptNs: 20_000_001 },
    { totalNs: null },
    { invalid: true },
  ])
    assert.equal(serviceBreakdown({ ...s, ...edit }), undefined);
  assert.equal(serviceBreakdown({ ...s, loadNs: null })?.other, null);
});
test("one local capture protocol round trip keeps the receipt body-free and preserves evidence", async () => {
  const { record: r, raw } = await observationSample();
  const wire =
    [
      { stage: "directory", ms: 1 },
      { stage: "device", ms: 1, resident: "absent", session: r.session },
      { stage: "artifact", ms: 1 },
      { stage: "sent" },
      { stage: "headers" },
      { stage: "chunk", data: Buffer.from(raw).toString("base64") },
      { stage: "end" },
      {
        stage: "verified",
        beforeAge: 3,
        template: r.template,
        post: { state: "resident", age: 5, context: 1024, shared: false },
      },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n") + "\n";
  let i = 0;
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
    now: () => i++,
    progress: () => {},
    send: async () => new Response(wire),
  });
  assert.equal(result.status, "pass");
  const saved = await saveObservation(result);
  assert.doesNotMatch(saved, /left|req-|response\.ndjson/);
  const { rows } = await read(saved, raw, result.timing!);
  assert.equal(rows[0].state, "verified");
  assert.equal(states(rows[0].receipt).change, "loaded");
  await assert.rejects(saveObservation({ ...result, bytes: new Uint8Array() }));
});
