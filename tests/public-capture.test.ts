import test from "node:test";
import assert from "node:assert/strict";
import { publicCaptureHandler, sampleBody, exclusiveResidents } from "@/features/benchmark/public-capture-server";
import {
  captureOnce,
  firstRecovery,
  readPublicList,
  type PublicOption,
} from "@/features/benchmark/public-capture";
import { parseTiming } from "@/features/benchmark/portable-client-clock";
import { publicWaitPlan } from "@/features/benchmark/capture-sample";
import type { Observation } from "@/features/benchmark/portable-machine";
import { choiceLifetime } from "@/features/benchmark/trial-profile";

const target = {
  name: "test:1b",
  bytes: 1_000_000_000,
  quantization: "Q8_0",
  digest: "a".repeat(64),
  version: "0.20.1",
};
const model: PublicOption = { ...target, label: target.name, id: crypto.randomUUID() };
const base: Observation = {
  models: [{ ...target, capability: "completion", resident: "absent", context: null }],
  at: 1,
  system: "other",
  source: crypto.randomUUID(),
  pressure: { sensor: "available-ratio", level: "normal" },
  cache: null,
  tasks: null,
  temporary: null,
  free: null,
};
const line = (response: string, done: boolean, extra = {}) =>
  JSON.stringify({ model: target.name, response, done, ...extra }) + "\r\n";
const answer =
  line("", false, { thinking: "private" }) + line('{"left":', false) + line("5}", true, { done_reason: "stop" });
const encode = (text: string | Buffer) => Buffer.from(text).toString("base64");
const req = (action: string, id?: string, consent = true) =>
  new Request("http://127.0.0.1/api/benchmarks/capture", {
    method: "POST",
    headers: {
      "x-device-action": action,
      ...(id ? { "x-device-ticket": id } : {}),
      ...(consent ? { "x-capture-consent": "public-one-v1" } : {}),
    },
  });
type Overrides = NonNullable<Parameters<typeof publicCaptureHandler>[0]>;
function fixture(overrides: Overrides = {}) {
  let generated = 0;
  const route = publicCaptureHandler({
    allow: async () => true,
    catalog: async () => ({ targets: [target], excluded: 0 }),
    inspect: async () => base,
    check: async () => "ready",
    generate: async (_target, signal, emit) => {
      signal.throwIfAborted();
      generated++;
      emit({ stage: "sent" });
      emit({ stage: "headers" });
      emit({ stage: "chunk", data: encode(answer) });
      emit({ stage: "end" });
    },
    ...overrides,
  });
  async function scan() {
    const res = await route(req("catalog"));
    assert.equal(res.status, 200);
    return readPublicList(await res.json());
  }
  async function once(id?: string) {
    const opt = id ? { ...model, id } : (await scan()).options[0];
    let t = 0;
    return captureOnce({
      model: opt,
      signal: new AbortController().signal,
      now: () => t++,
      progress: () => {},
      send: async (action, _, ticket) => route(req(action, ticket)),
    });
  }
  return { route, scan, once, count: () => generated };
}

test("fixed prompt, bounded and local. No API opt-in or opaque token means no generation", async () => {
  const body = sampleBody(target.name);
  assert.deepEqual(body, {
    model: target.name,
    prompt: publicWaitPlan().tasks[0].prompt,
    stream: true,
    think: false,
    format: "json",
    keep_alive: "2m",
    options: { num_ctx: 1024, temperature: 0, num_predict: 48 },
  });
  // Use the actual guard without changing the developer's environment.
  const guarded = publicCaptureHandler({
    catalog: async () => {
      throw Error("unexpected");
    },
  });
  assert.equal((await guarded(req("catalog"))).status, 403);
  const f = fixture(),
    opt = (await f.scan()).options[0];
  assert.equal((await f.route(req("run", opt.id, false))).status, 400);
  assert.equal((await f.route(req("run", target.name))).status, 400);
  assert.equal((await f.route(req("run", crypto.randomUUID()))).status, 409);
  assert.equal(f.count(), 0);
});

test("catalog excludes oversized targets and ambiguous artifacts without probing", async () => {
  const f = fixture({
    catalog: async () => ({
      targets: [
        target,
        { ...target, name: "alias:latest" },
        { ...target, digest: "b".repeat(64), name: "heavy:latest", bytes: 2_000_000_001 },
      ],
      excluded: 1,
    }),
  });
  assert.deepEqual(await f.scan(), { options: [], excluded: 4, ttlMs: choiceLifetime });
  assert.equal(f.count(), 0);
  assert.throws(() =>
    readPublicList({ options: [{ ...model, digest: "unknown" }], ttlMs: choiceLifetime, excluded: 0 }),
  );
});

test("reject another resident even if it is missing from the local catalog", async () => {
  const list = (text: string) =>
    exclusiveResidents(new AbortController().signal, target.name, async (url, init) => {
      assert.equal(url, "http://127.0.0.1:11434/api/ps");
      assert.equal(init.method, "GET");
      return new Response(text);
    });
  assert.deepEqual(await list('{"models":[]}'), { models: [] });
  await assert.rejects(list('{"models":[{"name":"other:model"}]}'));
  await assert.rejects(list('{"models":[{"name":"other:model"}],"models":[]}'));
  await assert.rejects(list('{"models":null}'));
});

test("a stop arriving before dispatch revokes the ticket without claiming Ollama stopped", async () => {
  const f = fixture();
  const { id } = (await f.scan()).options[0];
  assert.deepEqual(await (await f.route(req("stop", id))).json(), { requested: false });
  assert.equal((await f.once(id)).status, "expired");
  assert.equal(f.count(), 0);
});

test("a single ticket works once and receipts round-trip through replay", async () => {
  const f = fixture();
  const option = (await f.scan()).options[0];
  const result = await f.once(option.id);
  assert.equal(result.status, "pass");
  assert.equal(f.count(), 1);
  assert.equal(result.resident, "absent");
  assert.equal(result.answer, '{"left":5}');
  assert.equal(result.run?.line, 1);
  assert.equal(result.run?.visibleLine, 2);
  assert.equal(result.run?.pass, true);
  assert.equal(new TextDecoder().decode(result.bytes), answer);
  const timing = await parseTiming(answer, result.timing!);
  assert.equal(timing.frameCount, 3);
  assert.equal(timing.started, 0);
  assert.equal(timing.visible, result.run?.visible);
  assert.ok(result.times.sent! <= result.times.headers! && result.times.headers! <= result.times.firstByte!);
  assert.ok(result.times.end! <= result.times.graded!);
  assert.ok(!result.timing!.includes("private"));
  await assert.rejects(parseTiming(answer.trim(), result.timing!));
  assert.equal((await f.once(option.id)).status, "expired");
  assert.equal(f.count(), 1);
});

test("expiry and missing or changed evidence cannot silently spend a new request", async () => {
  let time = 0;
  const stale = fixture({ clock: () => time });
  const id = (await stale.scan()).options[0].id;
  time = choiceLifetime;
  assert.equal((await stale.once(id)).status, "expired");
  assert.equal(stale.count(), 0);
  for (const inspect of [
    { ...base, pressure: null },
    { ...base, models: null },
    ...[{ capability: "unknown" }, { digest: "b".repeat(64) }, { resident: "unknown" }, { version: "0.21.0" }].map(
      (edit) => ({ ...base, models: [{ ...base.models![0], ...edit }] }) as Observation,
    ),
  ]) {
    const f = fixture({ inspect: async () => inspect });
    const r = await f.once();
    assert.ok(["changed", "occupied", "pressure"].includes(r.status));
    assert.equal(r.times.sent, undefined);
    assert.equal(f.count(), 0);
  }
  const f = fixture({ check: async () => "unsupported" });
  assert.equal((await f.once()).status, "changed");
  assert.equal(f.count(), 0);
});

test("postflight identity failure preserves raw log without publishing a score", async () => {
  let checks = 0;
  const f = fixture({ check: async () => (checks++ === 0 ? "ready" : "changed") });
  const r = await f.once();
  assert.equal(f.count(), 1);
  assert.equal(r.status, "changed");
  assert.equal(r.run, undefined);
  assert.equal(r.timing, undefined);
  assert.equal(new TextDecoder().decode(r.bytes), answer);
});

test("server holds its busy lock through cancellation. Stop acknowledges only an abort request", async () => {
  let reached!: () => void;
  const started = new Promise<void>((resolve) => {
    reached = resolve;
  });
  let sends = 0;
  const f = fixture({
    generate: async (_, signal, emit) => {
      sends++;
      emit({ stage: "sent" });
      reached();
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      signal.throwIfAborted();
    },
  });
  const id = (await f.scan()).options[0].id;
  const response = await f.route(req("run", id));
  await started;
  assert.equal((await f.route(req("run", id))).status, 409);
  assert.equal((await f.route(req("catalog"))).status, 409);
  assert.deepEqual(await (await f.route(req("stop", crypto.randomUUID()))).json(), { requested: false });
  assert.deepEqual(await (await f.route(req("stop", id))).json(), { requested: true });
  assert.match(await response.text(), /"issue":"cancelled"/);
  assert.equal((await f.route(req("run", id))).status, 409);
  assert.equal(sends, 1);
  assert.equal((await f.scan()).options.length, 1);
});

const pre = [
  { stage: "directory", ms: 5 },
  { stage: "device", ms: 7, resident: "resident" },
  { stage: "artifact", ms: 8 },
  { stage: "sent" },
];
const post = [{ stage: "end" }, { stage: "verified" }];
const chunk = (data: string | Buffer) => ({ stage: "chunk", data: encode(data) });
const wire = (events: unknown[]) => new TextEncoder().encode(events.map((e) => JSON.stringify(e) + "\n").join(""));
async function simulated(events: unknown[]) {
  let time = 0;
  return captureOnce({
    model,
    signal: new AbortController().signal,
    now: () => time++,
    progress: () => {},
    send: async () => new Response(wire(events)),
  });
}

test("missing headers, bundled frames and split Unicode do not fabricate gaps or marks", async () => {
  const raw = line('{"left":"五"}', true);
  const data = Buffer.from(raw);
  const middle = data.indexOf("五") + 1;
  const r = await simulated([...pre, chunk(data.subarray(0, middle)), chunk(data.subarray(middle)), ...post]);
  assert.equal(r.status, "fail");
  assert.equal(r.answer, '{"left":"五"}');
  assert.equal(r.resident, "resident");
  assert.equal(r.times.headers, undefined);
  assert.equal(r.times.firstByte, 0);
  assert.equal(r.times.directory, 5);
  assert.equal(r.run?.visible, 0);
  assert.equal(r.times.end, 0);
  assert.equal((await simulated([...pre, { stage: "headers" }, ...post])).times.firstByte, undefined);
});

test("aborting a partial response retains received bytes and excludes late frames and scores", async () => {
  const abort = new AbortController();
  const fragment = line("first", false);
  let timestamp = 0;
  const r = await captureOnce({
    model,
    signal: abort.signal,
    now: () => timestamp++,
    progress: (text) => {
      assert.equal(text, "first");
      abort.abort();
    },
    send: async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(wire([...pre, chunk(fragment)]));
            controller.enqueue(wire([chunk(line("second", true)), ...post]));
          },
        }),
      ),
  });
  assert.equal(r.status, "cancelled");
  assert.equal(r.run, undefined);
  assert.equal(r.times.graded, undefined);
  assert.equal(r.times.end, undefined);
  assert.ok(r.times.cancelled! >= r.times.firstByte!);
  assert.equal(r.answer, "first");
  assert.equal(new TextDecoder().decode(r.bytes), fragment);
  assert.equal((await parseTiming(fragment, r.timing!)).frameCount, 1);
});

test("no success without a terminal generation, matching model and final confirmation", async () => {
  for (const events of [
    [{ stage: "error", issue: "pass" }],
    [{ stage: "device", ms: 2, resident: "disputed" }, ...pre, chunk(answer), ...post],
    [...pre, chunk(answer)],
    [...pre, chunk(line("x", false)), ...post],
    [...pre, chunk(line("x", true, { model: "other:1b" })), ...post],
    [...pre, chunk(line("x", true, { done_reason: "length" })), ...post],
    [...pre, chunk(answer), ...post, ...post],
    [...pre, chunk(Buffer.from([0xf0, 0x9f])), ...post],
  ]) {
    const r = await simulated(events);
    assert.equal(r.status, "interrupted");
    assert.equal(r.times.graded, undefined);
    assert.ok(!r.run?.pass);
  }
});

test("a restored model's first complete probe is distinct from a new model, another candidate or later probes", async () => {
  const a = await simulated([...pre, chunk(answer), ...post]);
  const b = await simulated([...pre, { stage: "error", issue: "cancelled" }]);
  const c = { ...b, model: { ...model, digest: "b".repeat(64) } };
  assert.ok(firstRecovery(a, [c, b]));
  assert.ok(!firstRecovery(a, [a, b]));
  assert.ok(!firstRecovery(a, [c]));
  assert.ok(!firstRecovery(b, [b]));
});
