import assert from "node:assert/strict";
import { test } from "node:test";
import { parseServe, readServeFile, serveIdentity, serveLimit } from "../features/benchmark/vllm-serve";
import {
  accounting,
  failureGroups,
  budgetFromFields,
  byLength,
  compareServe,
  replay,
  reportedClocks,
  selectRows,
  serveProfiles,
  serveTraffic,
  shareServe,
} from "../features/benchmark/vllm-capacity";
import { fixtureServe } from "./fixtures/vllm-serve";

const json = (options: Record<string, unknown> = {}, other = false) =>
  JSON.stringify({ ...fixtureServe(other), ...options });
const run = (options: Record<string, unknown> = {}, other = false) => parseServe(json(options, other))[0];
const a = run(),
  b = run({}, true);
const chat = serveProfiles.chat;
const queued = { ...chat, includeQueue: true };
const trial = replay(a, chat)!;
const comparison = compareServe(a, b, chat, true);

test("3.0.1 generation only and distinct result formats", () => {
  assert.equal(run({ latencies: undefined }).rows, null);
  assert.throws(() => run({ total_input_sequences: 2 }), /format/);
  assert.throws(() => run({ schema: "local-llm-lab.device-check.v1" }), /format/);
});
test("3.0.2 legacy endpoint without a backend", () => {
  assert.equal(serveIdentity(run({ backend: undefined }), a).backend, true);
  assert.throws(() => run({ backend: "another" }), /format/);
});
test("3.0.3 JSONL supports 12 complete runs in order and rejects partial streams", () => {
  assert.deepEqual(
    parseServe("\ufeff" + json() + "\r\n" + json({}, true) + "\n").map((d) => d.seconds),
    [8, 10],
  );
  assert.equal(parseServe(Array(12).fill(json()).join("\n")).length, 12);
  assert.throws(() => parseServe(Array(13).fill(json()).join("\n")), /lines/);
  assert.throws(() => parseServe(json() + "\n{\n"), /format/);
});
test("3.0.4 cap before file access and reject duplicate names", async () => {
  await assert.rejects(
    readServeFile({ size: serveLimit + 1, text: async () => assert.fail("do not read") }),
    /size/,
  );
  assert.throws(() => parseServe('{"completed":4,' + json().slice(1)), /format/);
});
test("3.0.5 no response text, metadata, model names, errors or paths in view model", () => {
  assert.ok(!JSON.stringify(a).includes("sensitive"));
  assert.equal(serveIdentity(a, b).model, true);
});
test("3.1.1 counts distinguish losses, missing and unknown status", () => {
  assert.equal(accounting(run({ num_prompts: 7 })).missing, 2);
  assert.equal(accounting(run({ failed: undefined })).missing, null);
  assert.throws(() => run({ completed: 5 }), /counts/);
});
test("3.1.2 recalculate request rate over all seconds", () => {
  assert.equal(a.requestRps, 0.5);
  assert.throws(() => run({ request_throughput: 0.501 }), /rate/);
  assert.throws(() => run({ duration: 0 }), /rate/);
});
test("3.1.3 output token accounting per successful request", () => {
  assert.equal(a.outTps, 31 / 8);
  assert.equal(accounting(a).avgOutput, 31 / 4);
  assert.throws(() => run({ output_throughput: 4 }), /rate/);
});
test("3.1.4 total tokens include prompts", () => {
  assert.equal(a.totalTps, (31 + 1400) / 8);
  assert.equal(accounting(a).avgInput, 350);
  assert.throws(() => run({ total_token_throughput: 31 / 8 }), /rate/);
});
test("3.1.5 original goodput converts only to a feasible integer", () => {
  assert.equal(accounting(a).met, 3);
  assert.equal(accounting(run({ request_goodput: null })).met, null);
  assert.throws(() => run({ request_goodput: 0.4 }), /rate/);
  assert.throws(() => run({ request_goodput: 1 }), /rate/);
});
test("3.2.1 TTFT summary milliseconds and median alias", () => {
  assert.equal(a.summary.ttft.p50, 150);
  assert.throws(() => run({ p50_ttft_ms: 40 }), /latency/);
});
test("3.2.2 TPOT missing or zero remains unknown", () => {
  assert.equal(run({ median_tpot_ms: 0 }).summary.tpot.p50, null);
  assert.equal(run({ median_tpot_ms: 1 }).summary.tpot.p50, 1);
});
test("3.2.3 ITL independent from decode average with monotone quantiles", () => {
  const s = run({ mean_itl_ms: 20, mean_tpot_ms: 11 }).summary;
  assert.equal(s.itl.mean, 20);
  assert.equal(s.tpot.mean, 11);
  assert.throws(() => run({ p95_itl_ms: 4, p99_itl_ms: 2 }), /latency/);
});
test("3.2.4 queue and combined clocks are not added medians", () => {
  const s = run({
    median_e2el_ms: 3,
    median_client_queue_time_ms: 0,
    median_e2el_including_client_queue_ms: 8,
  }).summary;
  assert.equal(s.client_queue_time.p50, 0);
  assert.equal(s.e2el_including_client_queue.p50, 8);
});
test("3.2.5 reported tails need 20 and 100 completions", () => {
  const summary = (n: number) =>
    reportedClocks(run({ num_prompts: n, completed: n, failed: 0, latencies: null, errors: undefined, p95_ttft_ms: 220 }))[0];
  assert.equal(summary(19).p95, null);
  assert.equal(summary(20).p95, 220);
  assert.equal(summary(99).p99, null);
  assert.equal(summary(100).p99, 248.5);
});
test("3.3.1 seconds convert exactly once and an impossible interval is refused", () => {
  assert.equal(a.rows![0].first, 50);
  assert.equal(a.rows![0].service, 1000);
  assert.throws(() => run({ latencies: [0.03, 6, 1, 2, 0] }), /rows/);
  assert.throws(() => run({ latencies: [9, 6, 1, 2, 0] }), /rows/);
});
test("3.3.2 error vector required with failures", () => {
  assert.equal(run({ errors: undefined }).rows, null);
  assert.throws(() => run({ errors: ["", "", "", "", ""] }), /rows/);
  assert.equal(trial.rows[4].verdict, "error");
});
test("3.3.3 verify input and output sums against successful details", () => {
  assert.throws(() => run({ total_output_tokens: 30 }), /rows/);
  assert.throws(() => run({ input_lens: [100] }), /rows/);
  assert.equal(a.rows![4].output, null);
});
test("3.3.4 no synthetic first token and verify positive measurements", () => {
  assert.equal(run({ ttfts: [0, 0.25, 0.1, 0.2, 0] }).rows![0].first, null);
  assert.throws(() => run({ mean_ttft_ms: 200 }), /rows/);
  assert.throws(() => run({ mean_e2el_ms: 50 }), /rows/);
});
test("3.3.5 per-request queue charged once against both clocks", () => {
  const r = replay(a, queued)!.rows[0];
  assert.equal(r.firstElapsed, 650);
  assert.equal(r.elapsed, 1600);
  assert.equal(r.queue, 600);
});
test("3.4.1 optional and invalid limits", () => {
  assert.deepEqual(budgetFromFields("5000", "500", "", false), chat);
  for (const s of ["0", "", "-1", "1.5", "1e3", "3600001"]) assert.equal(budgetFromFields(s, "", "", true), null);
});
test("3.4.2 queue policy only for capped scheduled traffic", () => {
  for (const changed of [
    { request_rate: "inf" },
    { request_rate: undefined },
    { max_concurrency: null },
    { ramp_up_strategy: "linear" },
  ])
    assert.equal(replay(run(changed), queued), null);
  assert.equal(serveTraffic(run({ request_rate: "inf" })), "closed");
  assert.equal(serveTraffic(run({ request_rate: "inf", max_concurrency: null })), "unpaced");
});
test("3.4.3 three limits jointly with inclusive edges", () => {
  assert.equal(replay(a, { deadline: 1000, first: 50, decode: 106, includeQueue: false })!.stats.pass, 1);
  assert.equal(replay(a, { deadline: 1000, first: 50, decode: 105, includeQueue: false })!.stats.pass, 0);
});
test("3.4.4 one token does not imply zero latency", () => {
  assert.equal(trial.rows[3].decode, null);
  assert.equal(replay(a, { ...chat, decode: 1000 })!.rows[3].verdict, "unknown");
  assert.equal(trial.rows[0].decode, 950 / 9);
});
test("3.4.5 lower and upper bounds exclude known misses and missing requests", () => {
  const x = replay(run({ ttfts: undefined, num_prompts: 6 }), chat)!;
  assert.deepEqual([x.minRps, x.maxRps, x.stats.unknown, x.stats.absent], [0, 3 / 8, 3, 1]);
  assert.equal(x.stats.errors, 1);
});
test("3.5.1 late service locator", () => {
  assert.deepEqual(
    selectRows(trial.rows, "late", "elapsed").map((r) => r.request),
    [2],
  );
});
test("3.5.2 queue-only flips exclude requests already over", () => {
  assert.deepEqual(
    selectRows(replay(a, queued)!.rows, "queueLoss", "queue").map((r) => r.request),
    [1],
  );
});
test("3.5.3 first token misses after queueing", () => {
  const r = replay(a, { ...queued, first: 200 })!;
  assert.deepEqual(
    selectRows(r.rows, "lateFirst", "firstElapsed").map((r) => r.request),
    [1, 4, 2],
  );
});
test("3.5.4 decode misses sorted with unknowns last", () => {
  const r = replay(a, { ...chat, decode: 102 })!;
  assert.deepEqual(
    selectRows(r.rows, "slowDecode", "decode").map((r) => r.request),
    [2, 1],
  );
  assert.deepEqual(
    selectRows(r.rows, "all", "decode").map((r) => r.request),
    [2, 1, 3, 4, 5],
  );
});
test("3.5.5 recoverable deadline excludes unresolved conditions", () => {
  assert.equal(trial.stats.recoverAt, 6000);
  assert.equal(replay(a, { ...chat, first: 100 })!.stats.recoverAt, null);
  assert.equal(replay(a, serveProfiles.batch)!.stats.pass, 4);
});
test("3.6.1 prompt groups include boundary", () => {
  assert.deepEqual(
    byLength(trial.rows, "input", 100)!.map((g) => g.requested),
    [3, 2, 0],
  );
});
test("3.6.2 missing output length kept separate", () => {
  assert.deepEqual(
    byLength(trial.rows, "output", 1)!.map((g) => g.requested),
    [1, 3, 1],
  );
});
test("3.6.3 work split invalid or missing vector", () => {
  assert.equal(byLength(trial.rows, "input", 0), null);
  const sparse = replay(run({ input_lens: undefined }), chat)!;
  assert.equal(byLength(sparse.rows, "input", 10)![2].pass, 3);
});
test("3.6.4 interpolate median successful completions and peak", () => {
  const short = byLength(trial.rows, "input", 100)![0];
  assert.equal(short.p50, 3500);
  assert.equal(short.measured, 2);
  assert.equal(short.peak, 6000);
});
test("3.6.5 tail minimum based on group, not full run", () => {
  const many = Array.from({ length: 100 }, (_, i) => ({ ...trial.rows[0], elapsed: i + 1, input: i + 1 }));
  const pair = byLength(many, "input", 20)!;
  assert.ok(Math.abs(pair[0].p95! - 19.05) < 1e-6);
  assert.equal(pair[1].p99, null);
  assert.equal(byLength(many, "input", 100)![0].p99, 99.01);
});
const blocked = (patch: Record<string, unknown>) => compareServe(a, run(patch, true), chat, true).reasons;
test("3.7.1 arrival and cap cannot drift", () => {
  for (const patch of [
    { max_concurrency: null },
    { request_rate: 1 },
    { burstiness: 0.9 },
    { rps_change_events: [1] },
  ])
    assert.ok(blocked(patch).includes("traffic"));
});
test("3.7.2 masked model equality cannot bypass protocol or tokenizer gates", () => {
  assert.ok(blocked({ backend: "another", endpoint_type: "another" }).includes("backend"));
  assert.ok(blocked({ tokenizer_id: null }).includes("tokenizer"));
  assert.equal(serveIdentity(a, run({ model_id: "another" })).model, false);
});
test("3.7.3 verify ordered input sizes, not totals", () => {
  assert.ok(blocked({ input_lens: [100, 200, 100, 1000, 100] }).includes("length"));
  assert.ok(blocked({ input_lens: undefined }).includes("length"));
});
test("3.7.4 full coverage and timing required", () => {
  assert.ok(blocked({ num_prompts: 6 }).includes("coverage"));
  assert.ok(blocked({ ttfts: undefined }).includes("timing"));
});
test("3.7.5 operator confirmation does not admit identical runs", () => {
  assert.ok(compareServe(a, b, chat, false).reasons.includes("confirmation"));
  assert.ok(compareServe(a, run(), chat, true).reasons.includes("same"));
});
test("3.8.1 completion rate and SLO rate separated", () => {
  assert.ok(Math.abs(comparison.delta!.service + 0.1) < 1e-9);
  assert.ok(Math.abs(comparison.delta!.goodput + 0.075) < 1e-9);
});
test("3.8.2 zero baseline skips percentage", () => {
  assert.equal(compareServe(a, b, { ...chat, deadline: 1 }, true).delta!.relative, null);
  assert.ok(Math.abs(comparison.delta!.relative! + 0.2) < 1e-9);
});
test("3.8.3 recovered request retains original index and delta", () => {
  assert.equal(comparison.delta!.gains[0].request, 2);
  assert.equal(comparison.delta!.gains[0].ms, -5000);
});
test("3.8.4 regressions retained even at net tie", () => {
  assert.equal(comparison.delta!.pass, 0);
  assert.equal(comparison.delta!.losses[0].request, 3);
});
test("3.8.5 changing budget recomputes changes", () => {
  assert.equal(compareServe(a, b, serveProfiles.batch, true).delta!.losses.length, 0);
  assert.equal(compareServe(a, b, serveProfiles.live, true).delta!.goodput, 0);
});
test("3.9.1 minimal external report never contains identifiers", () => {
  const report = shareServe(a, null, chat, false, false);
  assert.equal(report.correctness, "unmeasured");
  assert.doesNotMatch(JSON.stringify(report), /sensitive|model|seconds|tokenizer|queue_times/);
});
test("3.9.2 private metadata and unknown keys cannot overwrite budget", () => {
  const report = shareServe(a, null, { ...chat, label: "sensitive" } as typeof chat, false, false);
  assert.doesNotMatch(JSON.stringify(report), /sensitive/);
  assert.equal(report.baseline.replay!.errors, 1);
});
test("3.9.3 opt in to performance, preserve unavailable percentiles", () => {
  const report = shareServe(a, null, chat, false, true);
  assert.equal(report.baseline.seconds, 8);
  assert.equal(report.baseline.clocksMs![0].p99, null);
});
test("3.9.4 blocked pair never yields a change rate", () => {
  assert.ok(shareServe(a, b, chat, false, true).pair?.blocked);
  const p = shareServe(a, b, chat, true, true).pair;
  assert.ok(p && "gained" in p && p.gained === 1);
  assert.doesNotMatch(JSON.stringify(shareServe(a, b, chat, true, true)), /sensitive|request":/);
});
test("3.9.5 feedback cannot be imported as benchmark", () => {
  assert.throws(() => parseServe(JSON.stringify(shareServe(a, b, chat, true, true))), /format/);
});

test("6.17.0-dev.1 summary-only failed requests retain HTTP counts and unclassified failures", () => {
  const summary = run({ latencies: undefined, errors: undefined, num_prompts: 8, failed: 4,
    failed_by_status: { 429: 2, 503: 1, unknown: 1 } });
  assert.equal(summary.rows, null);
  assert.deepEqual(summary.failuresByStatus, [
    { code: 429, count: 2 }, { code: 503, count: 1 }, { code: null, count: 1 },
  ]);
  assert.equal(a.failuresByStatus, null);
});

test("6.17.0-dev.2 derive a missing failure count without silently filling missing requests", () => {
  const derived = run({ failed: undefined, failed_by_status: { 503: 1 }, num_prompts: 6 });
  assert.equal(derived.failed, 1);
  assert.equal(derived.failuresDerived, true);
  assert.equal(accounting(derived).missing, 1);
  assert.equal(run({ failed: undefined }).failed, null);
  assert.throws(() => run({ failed: undefined, failed_by_status: {} }), /status/);
});

test("6.17.0-dev.3 reject duplicate, arbitrary, malformed and contradictory failure counts", () => {
  for (const failed_by_status of [null, [], { 429: 0 }, { 429: 0.5 }, { 503: 2 }, { "0503": 1 },
    { "sensitive-error": 1 }, { 599: 1, unknown: 1 }, { 600: 1 }, { unknown: "1" }]) {
    assert.throws(() => run({ failed_by_status }), /status/);
  }
  const raw = json({ failed_by_status: { 429: 1 } });
  assert.throws(() => parseServe(raw.replace('"429":1', '"429":1,"\\u003429":1')), /status/);
  assert.throws(() => run({ failed_by_status: { 429: 1 }, errors: ["", "", "", "", ""] }), /status/);
});

test("6.17.0-dev.4 retain failures on HTTP 200 and separate likely access, limit and service issues", () => {
  const summary = run({ latencies: undefined, errors: undefined, num_prompts: 12, failed: 8,
    failed_by_status: { 200: 1, 401: 1, 404: 1, 422: 1, 429: 1, 503: 1, 500: 1, unknown: 1 } });
  assert.deepEqual(failureGroups(summary), { busy: 2, access: 2, client: 1, server: 1, other: 1, unknown: 1 });
  assert.equal(failureGroups(a), null);
});

test("6.17.0-dev.5 portable reports share coarse groups only", () => {
  const data = run({ failed: undefined, failed_by_status: { 401: 1 } });
  for (const detail of [true, false]) {
    const report = shareServe(data, null, chat, false, detail);
    assert.equal(report.baseline.failureGroups?.access, 1);
    assert.equal(report.baseline.failureTotalDerived, true);
    assert.doesNotMatch(JSON.stringify(report), /sensitive|401|start_times|failuresByStatus/);
  }
});

test("6.18.0-dev.1 separate scheduled, observed and failed rates", () => {
  assert.equal(accounting(a).observedRps, 5 / 8);
  assert.equal(accounting(a).failedRps, 1 / 8);
  assert.equal(accounting(run({ failed: undefined })).observedRps, null);
  assert.equal(serveTraffic(run({ request_rate: "inf", max_concurrency: undefined })), "unknown");
  assert.equal(serveTraffic(run({ request_rate: "inf", max_concurrency: null })), "unpaced");
});

test("6.18.0-dev.2 one-second peaks are independent and optional", () => {
  const data = run({ max_concurrent_requests: 4, max_output_tokens_per_s: 12.5 });
  assert.equal(data.peak, 4);
  assert.equal(data.peakTokens, 12.5);
  assert.equal(run({ max_output_tokens_per_s: 0 }).peakTokens, null);
  assert.throws(() => run({ max_output_tokens_per_s: -1 }), /rate/);
  assert.throws(() => run({ max_concurrent_requests: 5 }), /rate/);
});

test("6.18.0-dev.3 simultaneous end and start events never double count", () => {
  const data = run({ start_times: [100, 101, 101, 102, 0] });
  assert.equal(data.successOverlap, 2);
  assert.equal(run({ start_times: [100, 0, 101, 102, 0] }).successOverlap, null);
  assert.throws(() => run({ start_times: [100] }), /rows/);
  assert.ok(!("successfulOverlap" in shareServe(data, null, chat, false, false).baseline));
  assert.equal(shareServe(data, null, chat, false, true).baseline.successfulOverlap, 2);
});

test("6.18.0-dev.4 excess overlap blocks pairing but coarse buckets cannot", () => {
  const over = run({ start_times: [100, 100, 100, 100, 0] });
  assert.ok(compareServe(over, b, chat, true).reasons.includes("peak"));
  assert.ok(compareServe(run({ max_concurrent_requests: 4 }), b, chat, true).delta);
});

test("6.18.0-dev.5 mismatched evidence and renamed copies cannot establish an independent rerun", () => {
  const right = run({ failed_by_status: { 503: 1 } }, true);
  for (const left of [a, run({ failed_by_status: { unknown: 1 } }), run({ failed_by_status: { 401: 1 } })]) {
    assert.ok(compareServe(left, right, chat, true).reasons.includes("evidence"));
    assert.ok(shareServe(left, right, chat, true, true).pair?.blocked?.includes("evidence"));
  }
  assert.ok(compareServe(run({ failed_by_status: { 429: 1 } }), right, chat, true).delta);
  assert.ok(compareServe(a, run({ model_id: "another" }), chat, true).reasons.includes("same"));
});
