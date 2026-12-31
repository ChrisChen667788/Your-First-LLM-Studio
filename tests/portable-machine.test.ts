import assert from "node:assert/strict";
import test from "node:test";
import { modelRow, testRead, trialRequest } from "./fixtures/trial-api";
import { collectMachine, machineModel, machineHandler } from "@/features/benchmark/portable-machine-server";
import {
  freshObservation,
  machineLifetime,
  modelChanges,
  machineReload,
  observation,
  snapshotDelta,
  type Observation,
} from "@/features/benchmark/portable-machine";
import { localTrialCatalog } from "@/features/benchmark/trial-catalog";

const cache = { id: "a".repeat(64), bytes: 5000 };
const sample: Observation = {
  source: "db016d50-1742-492b-b82c-a09c51e4c48a",
  at: 5000,
  system: "darwin",
  pressure: null,
  free: 32,
  cache,
  tasks: null,
  temporary: cache,
  models: null,
};

test("06–09 partial readings stay unknown and timestamps expire without implying launch readiness", () => {
  assert.equal(freshObservation(sample, 4999), false);
  assert.equal(freshObservation(sample, 5000 + machineLifetime - 1), true);
  assert.equal(freshObservation(sample, 5000 + machineLifetime), false);
  assert.deepEqual(observation.parse(sample), sample);
  const missing = { ...sample, free: null, pressure: { level: "warning", sensor: "darwin-vm" } };
  assert.equal(observation.parse(missing).free, null);
  for (const bad of [
    { tasks: { ...cache, path: "/path" } },
    { source: "host" },
    { free: -1 },
    { temporary: { ...cache, bytes: 1.5 } },
  ])
    assert.throws(() => observation.parse({ ...sample, ...bad }));
});

test("10 only explicit local requests can read sensors, with empty body and no parallel refresh", async (t) => {
  const names = ["FIRST_LLM_WEB_HOST", "FIRST_LLM_OPERATOR_TOKEN", "FIRST_LLM_DEVICE_CHECK"];
  const previous = names.map((k) => process.env[k]);
  t.after(() =>
    names.forEach((k, i) => {
      if (previous[i] === undefined) delete process.env[k];
      else process.env[k] = previous[i];
    }),
  );
  delete process.env.FIRST_LLM_OPERATOR_TOKEN;
  delete process.env.FIRST_LLM_DEVICE_CHECK;
  process.env.FIRST_LLM_WEB_HOST = "127.0.0.1";
  let calls = 0;
  const entered = Promise.withResolvers<void>();
  const wait = Promise.withResolvers<void>();
  const inspect = machineHandler(async (_, digest) => {
    assert.equal(digest, null);
    calls++;
    entered.resolve();
    await wait.promise;
    return sample;
  });
  const request = (h: Record<string, string> = {}, body?: string) =>
    inspect(trialRequest("resource-snapshot", "", h, body));
  assert.equal((await request()).status, 403);
  process.env.FIRST_LLM_DEVICE_CHECK = "1";
  for (const h of [
    { origin: "http://example.com" },
    { "sec-fetch-site": "cross-site" },
    { "x-forwarded-for": "10.1.1.1" },
  ] as Record<string, string>[])
    assert.equal((await request(h)).status, 403);
  assert.equal((await request({}, "prompt")).status, 403);
  assert.equal((await request({ "x-machine-digest": "arbitrary/path" })).status, 400);
  assert.equal((await inspect(trialRequest("start"))).status, 403);
  assert.equal(calls, 0);
  const active = request();
  await entered.promise;
  assert.equal((await request()).status, 409);
  wait.resolve();
  const result = await active;
  assert.match(result.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(await result.json(), sample);
  assert.equal(calls, 1);
});

test("10–11 no inference or model load routes, no path leaks, partial readings survive catalog failure", async () => {
  const calls: string[] = [];
  const signal = new AbortController().signal;
  const row = await collectMachine(
    signal,
    "a".repeat(64),
    async (...args) => {
      calls.push(args[0]);
      if (args[0] === "/api/show") assert.equal(args[2], "qwen3.5:0.8b");
      return testRead(...args);
    },
    async () => ({ models: [] }),
  );
  assert.deepEqual(calls.sort(), ["/api/show", "/api/tags", "/api/version"]);
  assert.equal(row.models?.[0].resident, "absent");
  assert.equal(row.models?.[0].capability, "completion");
  assert.doesNotMatch(JSON.stringify(observation.parse(row)), /\/Users\/|\/home\/|[a-z]:\\/i);
  const fail = async () => {
    throw Error("not available");
  };
  assert.equal((await collectMachine(signal, null, fail, fail)).models, null);
  const other = await collectMachine(signal, "b".repeat(64), testRead, fail);
  assert.equal(other.models?.[0].capability, "unknown");
  assert.equal(other.models?.[0].resident, "unknown");
});

test("12 different volumes, read failures, time reversal and server restart suppress deltas", () => {
  const b = { ...sample, at: 5100, cache: { ...cache, bytes: 5010 }, free: 4 };
  assert.equal(snapshotDelta(sample, b, "free"), -28);
  assert.equal(snapshotDelta(sample, b, "cache"), 10);
  assert.equal(snapshotDelta(sample, b, "temporary"), 0);
  assert.equal(snapshotDelta(sample, b, "tasks"), null);
  assert.equal(snapshotDelta(sample, { ...b, cache: { ...cache, id: "b".repeat(64) } }, "cache"), null);
  assert.equal(snapshotDelta(sample, { ...b, source: "other" }, "free"), null);
  assert.equal(snapshotDelta(b, sample, "free"), null);
});

test("11–14 distinguish capability, residency, previous unload and identity conflict", async () => {
  const m = (await localTrialCatalog(new AbortController().signal, testRead)).targets[0];
  const ps = { models: [{ ...modelRow(), context_length: 2048 }] };
  const absent = machineModel(m, { models: [] });
  const loaded = machineModel(m, ps, { capabilities: ["completion"] });
  assert.equal(loaded.context, 2048);
  assert.equal(machineReload(loaded, absent), true);
  assert.equal(machineReload(loaded, { ...absent, digest: "b".repeat(64) }), false);
  const unsupported = machineModel(m, ps, { capabilities: ["embedding"] });
  assert.equal(unsupported.resident, "resident");
  assert.equal(unsupported.capability, "unsupported");
  assert.equal(machineModel(m, { models: [{}] }).resident, "unknown");
  assert.equal(machineModel(m, { models: [modelRow(), modelRow()] }).resident, "disputed");
  for (const patch of [
    { remote: true },
    { name: "other:1" },
    { digest: "b".repeat(64) },
    { details: { quantization_level: "Q2" } },
  ]) {
    const mismatch = machineModel(m, { models: [{ ...modelRow(), ...patch }] }, patch);
    assert.equal(mismatch.resident, "disputed");
    assert.equal(mismatch.capability, "disputed");
    assert.equal(machineReload(loaded, mismatch), false);
  }
});

test("14–15 frozen settings survive changes of artifact, quantization, context or planned input", async () => {
  const m = (await localTrialCatalog(new AbortController().signal, testRead)).targets[0];
  const model = machineModel(m, { models: [{ ...modelRow(), context_length: 2048 }] });
  const a = Object.freeze({ model, limit: "32", template: "one" });
  assert.deepEqual(modelChanges(a, a), []);
  const replacement = { ...model, context: 1024, digest: "b".repeat(64), quantization: "Q4_0" };
  assert.deepEqual(modelChanges(a, { model: replacement, limit: "64", template: "two" }), [
    "digest",
    "quantization",
    "context",
    "limit",
    "template",
  ]);
  assert.equal(a.limit, "32");
  assert.equal(a.model.context, 2048);
});
