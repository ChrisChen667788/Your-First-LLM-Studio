import assert from "node:assert/strict";
import { test } from "node:test";
import { readPhaseLog, phaseFilter } from "@/features/benchmark/observation-load-lm";
import { projectCommand, readLoadBatch, groupBatch, sameSeed } from "@/features/benchmark/observation-load-vllm";
import { ServiceFault, serviceBytes } from "@/features/benchmark/portable-service-parser";
const event = (type: string, requestId: string, atMs: number, clock = "ui", instanceId = "PrivateDevice") => ({
  instanceId,
  requestId,
  clock,
  atMs,
  type,
});
const text = (t: number, clock = "ui") => ({
  ...event("message.delta", "secret", t, clock),
  content: "SecretBody",
});
const prompt = (a: number, b: number, c = "ui", instance?: string, id = "other") => [
  event("prompt_processing.start", id, a, c, instance),
  event("prompt_processing.end", id, b, c, instance),
];
const sync = (offsetMs: number, errorMs: number) => ({
  type: "clock.sync",
  clock: "engine",
  reference: "ui",
  offsetMs,
  errorMs,
});
const phase = (...rows: unknown[]) => readPhaseLog(rows.map((o) => JSON.stringify(o)).join("\r\n"));
const gap = (...rows: unknown[]) => phase(text(10), ...rows, text(90)).traces[0].gaps[0];
const bench = (options: Record<string, unknown> = {}) =>
  readLoadBatch(JSON.stringify({ ttfts: [0.05, 0.12, null], errors: ["", "", "fail"], ...options }));

test("21 · group by request and instance, unmatched native events retain no content", () => {
  const record = phase(
    text(10),
    ...prompt(20, 40, "ui", "privateB"),
    { type: "message.delta", content: "privateOnly" },
    {
      clock: "ui",
      atMs: 50,
      data: { type: "message.delta", content: "hidden", request_id: "secret", model_instance_id: "PrivateDevice" },
    },
    { type: "message.delta", requestId: "secret", instanceId: "PrivateDevice", clock: "ui", content: "hidden" },
    text(60),
  );
  assert.equal(record.unmatched, 2);
  assert.equal(record.traces.length, 2);
  assert.equal(record.traces[0].gaps.length, 1);
  assert.equal(record.traces[0].gaps[0].match, "none");
  assert.doesNotMatch(JSON.stringify(record), /private|secret|hidden/i);
  assert.equal(
    readPhaseLog('event: message.delta\ndata: {"type":"message.delta","content":"hidden"}\n\n').unmatched,
    1,
  );
});
test("22 · align distinct prompt processing by time, never cross tool/phase or instance boundaries", () => {
  const g = gap(...prompt(0, 20), ...prompt(30, 70, "ui", undefined, "third"));
  assert.deepEqual([g.match, g.low, g.high, g.other, g.start, g.end], ["overlap", 40, 40, 3, 4, 5]);
  assert.equal(gap(...prompt(90, 99)).match, "unrelated");
  assert.equal(gap(...prompt(30, 70, "ui", "other")).match, "none");
  assert.equal(gap(...prompt(30, 70, "ui", undefined, "secret")), undefined);
  assert.equal(gap(event("tool_call.start", "secret", 20)), undefined);
  assert.equal(gap(event("chat.end", "secret", 70)), undefined);
  assert.equal(gap({ ...text(20), content: " " }).elapsed, 80);
});
test("23 · overlapping central times do not imply confirmed overlap under calibration uncertainty", () => {
  assert.equal(gap(...prompt(20, 40, "engine")).match, "unaligned");
  const maybe = gap(...prompt(50, 60, "engine"), sync(38, 4));
  assert.deepEqual([maybe.match, maybe.low, maybe.high], ["uncertain", 0, 6]);
  const yes = gap(sync(-10, 2), ...prompt(10, 50, "engine"));
  assert.deepEqual([yes.match, yes.low, yes.high], ["overlap", 28, 32]);
  assert.equal(gap(sync(2000, 20), ...prompt(100, 150, "engine")).match, "unrelated");
  assert.throws(() => phase(sync(0, 0), sync(0, 2), text(10)), ServiceFault);
  assert.throws(() => phase(sync(0, -1), text(10)), ServiceFault);
});
test("24 · same-tick arrivals stay distinct from server interval evidence", () => {
  const a = { ...text(50), serverAtMs: 10, serverClock: "backend" };
  const b = { ...text(50), serverAtMs: 35, serverClock: "backend" };
  const p = phase(
    a,
    b,
    text(80),
    { ...text(81), serverAtMs: 180, serverClock: "backend" },
    { ...text(82), serverAtMs: 220, serverClock: "other" },
  );
  assert.deepEqual(
    p.traces[0].gaps.map((g) => [g.elapsed, g.server]),
    [
      [0, 25],
      [30, null],
      [1, null],
      [1, null],
    ],
  );
});
test("25 · removing overlaps preserves request order and restores all rows on undo", () => {
  const p = phase(text(10), ...prompt(20, 40), text(50), { ...text(90), requestId: "third" });
  const shown = phaseFilter(p, true);
  assert.equal(shown.excluded, 1);
  assert.deepEqual(
    shown.traces.map((t) => t.index),
    [2, 3],
  );
  assert.deepEqual(
    phaseFilter(p, false).traces.map((t) => t.index),
    [1, 2, 3],
  );
  assert.equal(phaseFilter(phase(text(10), ...prompt(20, 50, "engine"), text(60)), true).excluded, 0);
});
test("26 · project safe benchmark options without command, credentials, salts, generated text or filenames", () => {
  const b = bench({
    command:
      "vllm bench serve --seed 0 --num-warmups=2 --num-prompts 3 --max-concurrency 4 --host PrivateHost --api-key PrivateKey --cache-salt PrivateSalt",
    generated_texts: ["secret"],
    api_key: "private",
    model: "/Users/name",
  });
  assert.deepEqual(b.options, { seed: 0, num_warmups: 2, num_prompts: 3, max_concurrency: 4 });
  assert.doesNotMatch(JSON.stringify(b), /private|secret|Users|cache-salt|api-key|--host/i);
  for (const raw of [
    "vllm bench serve; echo test",
    "not-vllm --seed 42",
    "vllm bench serve --seed -1",
    "vllm bench serve --seed 4 --seed 6",
    "vllm bench serve --model 'unterminated",
    "vllm bench serve --profile=missing",
  ]) {
    assert.throws(() => projectCommand(raw), ServiceFault);
  }
  assert.throws(() => bench({ command: "vllm bench serve --seed 0", args: { seed: 5 } }), ServiceFault);
});
test("27 · warmup flags do not prove isolation, normalized evidence must be explicit", () => {
  assert.equal(bench({ num_warmups: 5 }).warmup, "unknown");
  for (const warmup_isolation of ["isolated", "shared", "fallback", "unknown"]) {
    assert.equal(bench({ num_warmups: 2, warmup_isolation }).warmup, warmup_isolation);
  }
  assert.throws(() => bench({ num_warmups: 0, warmup_isolation: "shared" }), ServiceFault);
});
test("28 · seed reuse and independent cache evidence never substitute for each other", () => {
  const a = bench({ seed: 0 }),
    b = bench({ seed: 0, cached_tokens: [1, 0, 3], input_lens: [2, 2, 2] });
  assert.equal(sameSeed(a, b), true);
  assert.equal(sameSeed(bench(), bench()), false);
  assert.equal(sameSeed(a, bench({ seed: 1 })), false);
  assert.equal(groupBatch(a, "regular").first.known, 0);
  assert.equal(groupBatch(b, "regular").first.hits, 1);
  assert.equal(groupBatch(b, "regular").rest.hits, 0);
  assert.equal(groupBatch(bench({ cached_tokens: [5], input_lens: [3, 3, 3] }), "regular").first.known, 0);
  assert.equal(groupBatch(bench({ cached_tokens: [5, 0, 0], input_lens: [3, 3, 3] }), "regular").first.known, 0);
});
test("29 · first failed request is never replaced by a later success; missing slots remain in the denominator", () => {
  const g = groupBatch(bench({ errors: ["timeout", "", ""], benchmark_role: "regular" }));
  assert.deepEqual(g.first, { total: 1, failed: 1, observed: 0, mean: null, missing: 0, known: 0, hits: 0 });
  assert.deepEqual(g.rest, { total: 2, failed: 0, observed: 1, mean: 120, missing: 1, known: 0, hits: 0 });
  assert.equal(groupBatch(bench({ errors: ["", ""] }), "regular").rest.observed, 0);
  const ms = groupBatch(bench({ format: "fls.vllm.v1", unit: "ms", errors: undefined, failed: 0 }), "regular");
  assert.equal(ms.rest.mean, 0.12);
  assert.equal(groupBatch(bench({ errors: undefined }), "regular").first.missing, 1);
});
test("30 · no default measured role; only unknown members use the per-batch confirmation", () => {
  const mixed = bench({ request_roles: ["warmup", "unknown", "profile"] });
  const initial = groupBatch(mixed);
  assert.deepEqual(initial.groups, { regular: 0, warmup: 1, profile: 1, unknown: 1 });
  const changed = groupBatch(mixed, "regular");
  assert.equal(changed.first.mean, 120);
  assert.equal(changed.groups.profile, 1);
  assert.deepEqual(groupBatch(mixed), initial);
  assert.equal(groupBatch(bench({ profile: true }), "regular").first.total, 0);
  assert.equal(groupBatch(bench({ command: "vllm bench serve --profile" }), "regular").first.total, 0);
  assert.throws(() => bench({ profile: true, benchmark_role: "regular" }), ServiceFault);
  assert.throws(() => bench({ profile: true, request_roles: ["profile", "regular", "warmup"] }), ServiceFault);
  assert.throws(() => bench({ request_roles: ["profile"] }), ServiceFault);
});
test("46 · malformed, unsupported and oversized inputs cannot produce an aligned run", () => {
  assert.throws(() => readLoadBatch('{"ttfts":[1],"s\\u0065ed":1,"seed":2}'), ServiceFault);
  assert.throws(() => bench({ mean_ttft_ms: 200, ttfts: undefined }), ServiceFault);
  assert.throws(() => readPhaseLog("x".repeat(serviceBytes + 1)), ServiceFault);
  assert.throws(() => readPhaseLog('{"atMs":1,"atMs":2}'), ServiceFault);
});
