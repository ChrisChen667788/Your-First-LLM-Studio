import test from "node:test";
import assert from "node:assert/strict";
import { timingDigest } from "@/features/benchmark/portable-client-clock";
import { parseRecheck } from "@/features/benchmark/recheck-trace";
import { gradePair } from "@/features/benchmark/recheck-rules";
import { toolClockFormat, readToolClock, clockDeltas, unionMs } from "@/features/benchmark/recheck-time";
import {
  summarizeToolRounds,
  readTimeFile,
  readToolHistory,
  type GradedRound,
} from "@/features/benchmark/recheck-time-history";

const line = (delta: unknown, finish_reason: string | null = null) =>
  JSON.stringify({ id: "reply1", model: "model1", choices: [{ delta, finish_reason, index: 0 }] });
const streamed = [
  line({ role: "assistant", reasoning_content: "private" }),
  line({ content: "helper" }),
  line({
    tool_calls: [{ index: 0, id: "first", type: "function", function: { name: "lookup", arguments: '{"sku":' } }],
  }),
  line({ tool_calls: [{ index: 0, function: { arguments: '"0032"}' } }] }),
  line({}, "tool_calls"),
  "[DONE]",
]
  .map((s) => "data: " + s + "\r\n\r\n")
  .join("");
const full = (sku: string) =>
  JSON.stringify({
    done: true,
    model: "local",
    done_reason: "stop",
    message: {
      role: "assistant",
      content: "",
      tool_calls: [{ function: { name: "lookup", arguments: { sku } } }],
    },
  });
const ready = async (raw: string) => ({ raw, digest: await timingDigest(raw), trace: parseRecheck(raw) });
const run = { task: "task1", candidate: "model1", round: 1, kind: "fresh" as const };
const sets = (...times: (number | null)[]) => times.map((at, i) => ({ at, seq: i + 1 }));
const timing = (digest: string, edit = {}) =>
  JSON.stringify({
    format: toolClockFormat,
    unit: "ms",
    clock: "client",
    request: "r1",
    digest,
    started: 100,
    ended: 300,
    run,
    service: "host1",
    ...edit,
  });
const load = async (edit = {}, raw = streamed) => {
  const source = await ready(raw);
  return readToolClock(source, timing(source.digest, edit));
};
const file = (raw: string) => new File([raw], "same.json");
test("31 · first text, complete arguments and finish use distinct SSE lines. Untimed markers remain null", async () => {
  const frames = sets(102, 111, 120, 131, 140, 140);
  for (const config of [
    { frames },
    { format: "studio.client-clock.v1", frames, run: undefined, service: undefined, sent: 100 },
  ]) {
    const t = await load(config);
    assert.deepEqual([t.ms.first, t.ms.args, t.ms.done], [11, 31, 40]);
    assert.doesNotMatch(JSON.stringify(t), /private|helper|lookup|sku/);
  }
  const sparse = await load({ frames: sets(100, null, 100, null, 140, 150) });
  assert.equal(sparse.ms.args, null);
  assert.equal(sparse.ms.first, null);
  assert.equal(sparse.ms.done, 40);
  assert.equal(sparse.gaps, true);
  const same = await load({ frames: sets(100, 100, 100, 100, 100, 100) });
  assert.equal(same.ms.first, 0);
  assert.equal(same.ms.args, 0);
  assert.equal((await load()).ms.done, null);
});
test("31 · block wrong bytes, duplicate JSON keys, malformed clocks, missing and reordered frame indices", async () => {
  const a = await ready(streamed),
    raw = timing(a.digest);
  for (const bad of [
    raw.replace("100", "100.000000000000001"),
    raw.replace("{", '{ "unit":"ms",'),
    raw.replace("r1", "/Users/example"),
  ])
    await assert.rejects(readToolClock(a, bad));
  await assert.rejects(readToolClock({ ...a, raw: a.raw + " " }, raw));
  await assert.rejects(readToolClock(a, timing("0".repeat(64))));
  await assert.rejects(load({ frames: sets(125) }));
  await assert.rejects(load({ frames: sets(110, 109, 124, 128, 129, 135) }));
  await assert.rejects(load({ frames: sets(110, 119, 124, 128, 129, 135).reverse() }));
  await assert.rejects(load({ prompt: "untrusted" }));
  await assert.rejects(readTimeFile({ size: 900000, arrayBuffer: async () => assert.fail() }));
});
test("32 · exact calibration, uncertain alignment and out-of-range times", async () => {
  const spans = [
    { phase: "host", start: 110, end: 140, endClock: "remote" },
    { phase: "model", start: 110, end: 128 },
  ];
  const sync = { clock: "remote", offset: 12, error: 0 };
  assert.equal((await load({ spans, calibrations: [sync] })).ms.host, 42);
  for (const calibrations of [[], [{ ...sync, error: 1 }]]) {
    const t = await load({ spans, calibrations });
    assert.equal(t.ms.host, null);
    assert.equal(t.ms.model, 18);
    assert.ok(t.unaligned);
  }
  await assert.rejects(load({ spans, calibrations: [{ ...sync, offset: 200 }] }));
  await assert.rejects(load({ spans, calibrations: [sync, sync] }));
});
test("33 · count an overlapping host window only once and keep client elapsed time separate", async () => {
  const spans = [
    [140, 180],
    [140, 160],
    [115, 165],
    [190, 200],
    [200, 200],
  ].map(([start, end]) => ({ phase: "host", start, end }));
  assert.equal(unionMs(spans), 75);
  const t = await load({ spans: [...spans, { phase: "model", start: 110, end: 200 }] });
  assert.deepEqual([t.ms.host, t.ms.model, t.ms.total], [75, 90, 200]);
});
test("34 · previous failures and idle gaps stay in end-to-end cost, with identities and sequence checked", async () => {
  const prior = [
    { request: "r0", started: 1, ended: 9, status: "failed" },
    { request: "r2", started: 10, ended: 40, status: "cancelled" },
  ];
  const { ms } = await load({ prior });
  assert.deepEqual([ms.initial, ms.retry, ms.failed, ms.final, ms.total], [8, 291, 38, 200, 299]);
  assert.equal((await load()).ms.retry, null);
  assert.equal((await load({ prior: [] })).ms.retry, 0);
  await assert.rejects(load({ prior: [{ ...prior[0], request: "r1" }] }));
  await assert.rejects(load({ prior: [...prior].reverse() }));
  await assert.rejects(load({ prior: [{ ...prior[0], ended: 111 }] }));
});
test("35 · compare the same service and returned data only. Missing results are not equivalent", async () => {
  const a = await ready(full("0032"));
  const b = await ready(full("0032") + " ");
  const x = await load({ spans: [{ phase: "host", start: 110, end: 120 }] }, a.raw);
  const y = await load({ request: "r2", spans: [{ phase: "host", start: 110, end: 122 }] }, b.raw);
  assert.equal(clockDeltas(a, b, x, y, true), undefined);
  for (const src of [a, b]) Object.assign(src.trace.calls[0], { state: "returned", result: "value" });
  assert.deepEqual(clockDeltas(a, b, x, y, true), { host: 2, model: null });
  assert.equal(clockDeltas(a, b, x, { ...y, service: "different" }, true), undefined);
  assert.equal(clockDeltas(a, b, x, y, false), undefined);
  assert.equal(clockDeltas(a, b, x, { ...y, run: { ...run, kind: "cached" } }, true), undefined);
  b.trace.calls[0].args.sku = "0033";
  assert.equal(clockDeltas(a, b, x, y, true), undefined);
  b.trace.calls[0].args.sku = "0032";
  b.trace.calls[0].result = "changed";
  assert.equal(clockDeltas(a, b, x, y, true), undefined);
});
const grade = (round: number, pass: boolean): GradedRound => ({
  request: "r" + round,
  run: { ...run, round },
  digest: round.toString().padStart(64, "0"),
  grade: { critical: !pass, paths: pass ? [] : ["/steps/1/arguments/sku"], verdict: pass ? "pass" : "fail" },
});
test("38 · only unique fresh attempts count. Cached and regraded rows cannot establish stability", () => {
  const a = grade(1, false),
    b = grade(2, true),
    c = grade(3, true);
  const report = summarizeToolRounds([
    a,
    b,
    b,
    { ...c, run: { ...c.run, kind: "cached" } },
    { ...b, run: { ...b.run, kind: "regraded" } },
  ]);
  assert.deepEqual(report.counts, {
    fresh: 2,
    cached: 1,
    duplicate: 1,
    regraded: 1,
    unknown: 0,
    conflict: 0,
    recovered: 1,
    relapsed: 0,
    stable: 0,
  });
  assert.equal(summarizeToolRounds([c, b, a]).counts.stable, 1);
  assert.equal(summarizeToolRounds([a, c]).counts.recovered, 0);
  assert.equal(summarizeToolRounds([a, { ...b, request: a.request }]).counts.fresh, 0);
});
test("39 · order by round, isolate contradictory rounds, preserve path and both transitions", () => {
  const a = grade(1, false),
    b = grade(2, true),
    c = grade(3, false);
  const report = summarizeToolRounds([c, b, a]);
  assert.deepEqual(report.changes, [{ path: "/steps/1/arguments/sku", bad: 1, recovered: 2, relapsed: 3 }]);
  assert.equal(report.counts.relapsed, 1);
  const disputed = summarizeToolRounds([a, b, { ...b, digest: "different" }, c]);
  assert.equal(disputed.counts.conflict, 2);
  assert.equal(disputed.counts.relapsed, 0);
  assert.equal(disputed.counts.recovered, 0);
});
test("38–39 · pair historical raw logs by digest and score under current rules without trusting external totals", async () => {
  const now = await ready(full("0032")),
    past = await ready(full("032"));
  const clock = await readToolClock(now, timing(now.digest, { request: "r2", run: { ...run, round: 2 } }));
  const rules = JSON.stringify({ steps: [{ name: "lookup", arguments: { sku: "0032" } }] });
  const originals = [file(timing(past.digest)), file(past.raw)];
  const prior = await readToolHistory(now, clock, rules, originals);
  assert.ok(prior);
  assert.equal(prior[0].grade?.verdict, "fail");
  const current = {
    request: clock.request,
    digest: clock.digest,
    run: clock.run!,
    grade: gradePair({ A: now }, rules).A,
  };
  assert.equal(summarizeToolRounds([current, ...prior]).counts.recovered, 1);
  await assert.rejects(readToolHistory(now, clock, rules, [file(past.raw)]));
  await assert.rejects(
    readToolHistory(now, clock, rules, [
      file(timing(past.digest, { run: { ...run, candidate: "other" } })),
      file(past.raw),
    ]),
  );
  assert.equal(await readToolHistory(now, clock, rules, originals, () => false), undefined);
});
test("38 · translated aliases, mixed sessions and identical round IDs with opposite grades never imply repair", async () => {
  const a = await ready(full("0032"));
  const clock = await readToolClock(a, timing(a.digest));
  a.trace.calls[0].name = "mapped";
  await assert.rejects(readToolHistory(a, clock, "", []), { reason: "scope" });
  a.trace.calls[0].name = "lookup";
  a.trace.calls.push({ ...a.trace.calls[0], session: "other" });
  await assert.rejects(readToolHistory(a, clock, "", []), { reason: "scope" });
  const { counts } = summarizeToolRounds([grade(1, false), grade(1, true), grade(2, true)]);
  assert.equal(counts.conflict, 2);
  assert.equal(counts.recovered, 0);
});
