import assert from "node:assert/strict";
import { test } from "node:test";
import { readVllm } from "@/features/benchmark/portable-service-vllm";
import { readLoadBatch } from "@/features/benchmark/observation-load-vllm";
import { parseServe } from "@/features/benchmark/vllm-serve";
import { missingServiceEvents, readLms } from "@/features/benchmark/portable-service-lms";
import { ServiceFault, serviceBytes, serviceRows } from "@/features/benchmark/portable-service-parser";

const bench = (data: unknown) => readVllm(JSON.stringify(data), "vllm");
const logs = (...data: unknown[]) => readLms(data.map((entry) => JSON.stringify(entry)).join("\r\n"));
const event = (event: string, instanceId = "instanceA", requestId = "requestA") => ({
  format: "fls.lms.v1",
  event,
  instanceId,
  requestId,
});
const native = (content: string) => ({ timestamp: 1, data: { type: "server.log", content, level: "info" } });

test("TTFT-only vLLM logs cannot bypass outcome checks at any import entry", () => {
  const base = {
    backend: "openai",
    num_prompts: 2,
    completed: 2,
    failed: 0,
    duration: 10,
    total_input_tokens: 2,
    total_output_tokens: 2,
    ttfts: [0.1, 8],
    mean_ttft_ms: 4050,
  };
  for (const change of [
    { errors: ["", "timeout"] },
    { errors: ["", ""], failed_by_status: { 503: 1 } },
    { failed_by_status: { "0503": 1 } },
    { num_prompts: 1 },
    { completed: 1, failed: undefined, failed_by_status: { 503: 1 }, errors: ["", ""] },
  ]) {
    const raw = JSON.stringify({ ...base, ...change });
    assert.throws(() => parseServe(raw), /rows|status|counts/);
    assert.throws(() => readLoadBatch(raw), ServiceFault);
    const summary = readVllm(raw, "vllm");
    assert.equal(summary.metrics[0].reported, 4050);
    assert.equal(summary.metrics[0].observed, null);
    assert.deepEqual(summary.samples, []);
  }
  const raw = JSON.stringify({ ...base, failed: undefined });
  assert.equal(parseServe(raw)[0].rows, null);
  assert.deepEqual(
    readLoadBatch(raw).samples.map((s) => s.failed),
    [false, false],
  );
  assert.equal(readVllm(raw, "vllm").metrics[0].n, 2);
  const partial = JSON.stringify({ ...base, completed: 1, failed: undefined, failed_by_status: { 503: 1 } });
  assert.equal(readVllm(partial, "vllm").metrics[0].n, 0);
  assert.deepEqual(
    readLoadBatch(partial).samples.map((s) => s.failed),
    [null, null],
  );
  assert.throws(
    () => readLoadBatch(JSON.stringify({ ttfts: [1, 2], command: "vllm bench serve --num-prompts 1" })),
    ServiceFault,
  );
});

test("9.174: bench serve details use seconds and reported means retain milliseconds", () => {
  const report = bench({
    mean_ttft_ms: 987,
    ttfts: [0.01, 0.012],
    latencies: [1, 1.5],
    start_times: [12.5, 12],
    errors: ["", ""],
    generated_texts: ["secret"],
  });
  assert.deepEqual(report.metrics[0], { key: "clientFirst", reported: 987, observed: 11, n: 2 });
  assert.deepEqual(
    report.samples.map((s) => [s.startOffset, s.latency]),
    [
      [500, 1000],
      [0, 1500],
    ],
  );
  assert.doesNotMatch(JSON.stringify(report), /secret/);
  const ms = JSON.stringify({ format: "fls.vllm.v1", unit: "ms", ttfts: [0.1] });
  assert.equal(readVllm(ms, "vllm-ms").samples[0].clientFirst, 0.1);
  assert.throws(() => readVllm(ms, "vllm"), { issue: "unit" });
  assert.throws(() => readVllm(ms.replace(".v1", ".v2"), "vllm-ms"), { issue: "unit" });
  assert.throws(() => bench({ unit: "ms", ttfts: [1] }), { issue: "unit" });
});

test("9.174: queue clocks keep indices, missing slots, invalid readings and a measured zero", () => {
  const run = bench({
    max_concurrency: 2,
    ttfts: [0.2, 0.2, 0.3],
    queue_times: [0, null, 0.02],
    server_queue_times: [null, 0.123, -1],
    server_ttfts: [0.1, "0.1", 0.2],
  });
  assert.deepEqual(
    run.samples.map((s) => [s.index, s.clientQueue, s.serverQueue, s.serverFirst]),
    [
      [0, 0, null, 100],
      [1, null, 123, null],
      [2, 20, null, 200],
    ],
  );
  assert.equal(bench({ max_concurrency: null, queue_times: [0] }).samples[0].clientQueue, null);
  const aggregate = bench({ mean_client_queue_time_ms: 12, mean_server_queue_time_ms: 42, completed: 23 });
  assert.deepEqual(aggregate.samples, []);
  assert.deepEqual(bench({ mean_ttft_ms: 8, input_lens: [12], errors: [""] }).samples, []);
  assert.deepEqual(bench({ ttfts: [0.4], mean_server_queue_time_ms: 7 }).detailed, ["clientFirst"]);
  assert.deepEqual(
    aggregate.metrics.map((m) => [m.reported, m.observed, m.n]),
    [
      [12, null, 0],
      [42, null, 0],
    ],
  );
});

test("9.174: compaction or count conflicts cannot silently shift a column", () => {
  const run = bench({ ttfts: [1, 2, 3], server_queue_times: [1, 2], start_times: [1], errors: ["", "timeout"] });
  assert.deepEqual(run.excluded, ["errors", "start_times", "server_queue_times"]);
  assert.ok(run.samples.every((s) => s.startOffset === null && s.serverQueue === null && s.failed === null));
  assert.ok(run.metrics.every((m) => m.observed === null));
  const conflict = bench({ ttfts: [1, 2], completed: 2, failed: 1, mean_ttft_ms: 7 });
  assert.deepEqual(conflict.samples, []);
  assert.deepEqual(conflict.excluded, ["completed + failed"]);
  assert.equal(conflict.metrics[0].reported, 7);
});

test("9.174/9.185: outcome counts must agree with aligned errors before timing or cache comparisons", () => {
  const base = { ttfts: [0.02, 0.01], mean_ttft_ms: 18, cached_tokens: [0, 7] };
  for (const counts of [
    { completed: 1, failed: 1, errors: ["", ""] },
    { failed: 0, errors: ["", "timeout"] },
    { completed: 2, errors: ["timeout", null] },
    { completed: 3 },
    { failed: 3 },
  ]) {
    const input = { ...base, ...counts };
    const run = bench(input);
    assert.equal(run.excluded.length, 1);
    assert.deepEqual(run.samples, []);
    assert.deepEqual(run.metrics[0], { key: "clientFirst", reported: 18, observed: null, n: 0 });
    assert.throws(() => readLoadBatch(JSON.stringify(input)), { issue: "format" });
  }
  assert.equal(bench({ ...base, completed: 1 }).metrics[0].n, 0);
  assert.equal(bench({ ...base, completed: 2 }).metrics[0].n, 2);
  assert.equal(bench({ ...base, completed: 1, errors: ["", null] }).metrics[0].observed, 20);
  for (const failed of [-1, 0.5, "0"]) assert.throws(() => bench({ ...base, failed }), { issue: "format" });
});

test("9.174: profiling never silently falls into a standard run", () => {
  const raw = JSON.stringify({ profile: true, ttfts: [1] });
  assert.equal(readVllm(raw, "vllm").round, "profile");
  assert.equal(bench({ ttfts: [0.1] }).round, "unknown");
  assert.throws(() => readVllm(raw, "vllm", "regular"), { issue: "profile" });
  assert.throws(() => bench({ profile: "maybe", ttfts: [1] }), { issue: "profile" });
  assert.throws(() => bench({ profile: "true", profiling: false, ttfts: [1] }), { issue: "profile" });
});

test("9.174: legacy fallback excludes explicit failures and TTFT placeholders from its own denominator", () => {
  const report = bench({ ttfts: [0.1, null, 0, 0.3, 9], errors: ["", "", "", "", "secret"] });
  assert.deepEqual(report.metrics[0], { key: "clientFirst", reported: null, observed: 200, n: 2 });
  assert.equal(report.samples.length, 5);
  assert.equal(report.samples[4].failed, true);
  assert.doesNotMatch(JSON.stringify(report), /secret/);
  assert.equal(bench({ ttfts: [1, 2], failed: 1 }).metrics[0].n, 0);
});

test("9.175: native lms log stream content, paths and prediction names never enter the view", () => {
  const trace = logs(
    {
      timestamp: 1,
      data: {
        type: "llm.prediction.input",
        input: "secret",
        modelIdentifier: "private",
        modelPath: "/Users/name",
      },
    },
    {
      timestamp: 1,
      data: { type: "llm.prediction.output", output: "Finished streaming response.", modelIdentifier: "private" },
    },
    native("[2025-12-17][INFO] Client disconnected. Stopping generation..."),
    native("[INFO][private] Finished streaming response"),
    native("user said: Finished streaming response"),
    { timestamp: 1, data: { type: "runtime.log", message: "secret" } },
  );
  assert.deepEqual([trace.server, trace.model, trace.client, trace.ignored, trace.pending], [3, 2, 0, 1, 5]);
  assert.deepEqual(
    trace.traces.map((r) => r.observations[0].event),
    ["model-input", "model-output", "client-disconnected", "server-finished", "server-log"],
  );
  assert.doesNotMatch(JSON.stringify(trace), /secret|private|Users|Finished streaming/);
  assert.deepEqual(JSON.parse(missingServiceEvents(trace)), { requestId: 5, instanceId: 5 });
});

test("9.175: interleaved requests require both IDs, server completion and client disconnect coexist", () => {
  const trace = logs(
    event("client-disconnected"),
    event("client-received", "instanceB"),
    event("server-finished"),
    event("server-finished", "instanceA", "requestB"),
    event("model-output", "instanceB"),
  );
  assert.deepEqual(trace.traces[0], {
    observations: [
      { line: 1, event: "client-disconnected" },
      { line: 3, event: "server-finished" },
    ],
    missing: [],
  });
  assert.deepEqual(trace.traces[1].missing, ["server-terminal"]);
  assert.deepEqual(trace.traces[2].missing, ["client-terminal"]);
  assert.equal(trace.pending, 2);
  assert.deepEqual(JSON.parse(missingServiceEvents(trace)), { "server-terminal": 1, "client-terminal": 1 });
});

test("9.175: timestamps, missing identities, duplicate events and conflicting terminals stay pending", () => {
  const trace = logs(
    event("client-started", ""),
    event("server-finished", ""),
    event("client-received"),
    event("client-disconnected"),
    event("server-finished"),
    event("server-finished"),
  );
  assert.equal(trace.traces.length, 3);
  assert.equal(trace.pending, 3);
  const summary = missingServiceEvents(trace);
  assert.deepEqual(JSON.parse(summary), { instanceId: 2, "unique-events": 1 });
  assert.doesNotMatch(summary, /instanceA|requestA|observations|line/);
});

test("service logs: reject duplicate decoded keys, wrong schemas, unknown normalized fields and bad IDs", () => {
  assert.throws(() => readVllm('{"ttfts":[1],"ttft\\u0073":[2]}', "vllm"), { issue: "format" });
  assert.throws(
    () => readLms(JSON.stringify(native("private")) + "\n" + '{"event":"sensitive","event":1}'),
    (error: unknown) => error instanceof ServiceFault && error.line === 2 && !error.message.includes("sensitive"),
  );
  assert.throws(() => logs({ ...event("server-finished"), body: "secret" }), { issue: "format" });
  assert.throws(() => logs(event("server-finished", "/Users/secret")), { issue: "format" });
  assert.throws(() => logs(event("unknown")), { issue: "format" });
  assert.throws(() => readLms(" 　"), { issue: "format" });
  assert.throws(() => bench({ queue_times: { 0: 1 } }), { issue: "format" });
  assert.throws(() => bench({ input_lens: [1] }), { issue: "format" });
});

test("service logs: bounded documents still accept large real-world detail arrays", () => {
  assert.equal(bench({ latencies: Array(2048).fill(0.03) }).metrics[0].n, 2048);
  assert.throws(() => bench({ latencies: Array(serviceRows + 1).fill(1) }), { issue: "length" });
  assert.throws(() => readLms("\n".repeat(serviceRows + 2)), { issue: "length" });
  assert.throws(() => readLms("a".repeat(serviceBytes + 1)), { issue: "length" });
});
