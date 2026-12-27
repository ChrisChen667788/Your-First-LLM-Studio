import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseDeviceReceipt, portableRecipe, type Receipt } from "../features/benchmark/device-receipt";
import { readDetails } from "../features/benchmark/DeviceTimeline";
import { check, options } from "../scripts/local-device-check.mjs";

const normal = () => ({ sensor: "darwin-vm", level: "normal" }) as const;
const warning = () => ({ sensor: "darwin-vm", level: "warning" }) as const;
const file = (obj: unknown) => new File([JSON.stringify(obj)], "test.json");
const parse = (obj: unknown) => parseDeviceReceipt(file(obj));
const model = "example-private";
const digest = "b".repeat(64);
const second = "c".repeat(64);
const other = { name: "not-to-be-disclosed", digest: second };
const verified = ["--verify-artifact", "--local-execution"];
const config = (flags: string[]) => options(["--model", model, "--levels", "1", "--requests", "2", ...flags])!;

async function fixture(t: TestContext, inventory: unknown[] = [], intercept?: (call: number) => boolean) {
  const history: string[] = [];
  let calls = 0;
  const server = createServer(async (req, res) => {
    history.push(req.url!);
    if (req.url === "/api/ps") {
      const entry = inventory.shift();
      if (!entry) res.statusCode = 404;
      res.end(JSON.stringify(entry ?? {}));
      return;
    }
    if (req.url === "/api/tags") {
      res.end(JSON.stringify({ models: [{ name: model, digest, details: { quantization_level: "Q8_0" } }] }));
      return;
    }
    if (req.url === "/api/version") {
      res.end(JSON.stringify({ version: "0.31.1" }));
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    if (intercept?.(++calls)) return;
    const amount = Number(JSON.parse(body).messages[0].content.match(/实付(\d+)元/)[1]);
    const content = JSON.stringify({ amount });
    if (req.url === "/v1/chat/completions") {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ model, choices: [{ index: 0, message: { content }, finish_reason: "stop" }] }));
      return;
    }
    res.setHeader("content-type", "application/x-ndjson");
    res.end(JSON.stringify({ model, done: true, message: { content } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  return { history, base, args: (...more: string[]) => config(["--base", base, ...more]) };
}

test("3.41 boundaries and first maximum use the window clock, never the global peak", async (t) => {
  const service = await fixture(t);
  let readings = 0;
  const run = await check(service.args("--windows", "2"), undefined, () => (++readings === 3 ? warning() : normal()));
  const saved = await parse(run.summary);
  assert.equal(saved.pressure?.peak, "warning");
  const [a, b] = saved.stages;
  assert.deepEqual(a.pressureWindow!.first, { atMs: 0, level: "normal" });
  assert.equal(a.pressureWindow!.last!.atMs, a.durationMs);
  assert.equal(a.pressureWindow!.peak!.level, "warning");
  assert.deepEqual(b.pressureWindow!.peak, { atMs: 0, level: "normal" });
  assert.equal(b.pressureWindow!.last!.atMs, b.durationMs);
  assert.equal(a.inFlightAtStop, null);
  assert.equal((await readDetails(file(run.details), saved)).length, 2);
});

test("3.41 missing contiguous intervals and failed sensor calls never turn into normal readings", async (t) => {
  const service = await fixture(t);
  const run = await check(service.args(), undefined, () => {
    throw Error("sensor failed");
  });
  const saved = await parse(run.summary);
  assert.equal(saved.pressure!.missing, true);
  assert.deepEqual(saved.stages[0].pressureWindow, {
    readings: 0,
    missingIntervals: 1,
    first: null,
    last: null,
    peak: null,
  });
  const fallback = await check(service.args(), undefined, () => null);
  assert.deepEqual(fallback.summary.stages[0].pressureWindow, saved.stages[0].pressureWindow);
});

test("3.41 first valid poll after a gap retains its own time and marks incomplete coverage", async (t) => {
  const service = await fixture(t);
  let calls = 0;
  const saved = await parse((await check(service.args(), undefined, () => (++calls <= 2 ? null : normal()))).summary);
  const stage = saved.stages[0];
  assert.equal(stage.pressureWindow!.first!.atMs, stage.durationMs);
  assert.equal(stage.pressureWindow!.last!.level, "normal");
  assert.equal(stage.pressureWindow!.missingIntervals, 1);
});

test("3.40 client stop records pending requests synchronously, without claiming server cancellation", async (t) => {
  const stop = new AbortController();
  const service = await fixture(t, [], (call) => {
    if (call !== 2) return false;
    stop.abort();
    return true;
  });
  const saved = await parse((await check(service.args(), stop.signal, normal)).summary);
  assert.equal(saved.stopped, "cancelled");
  const first = saved.stages[0];
  assert.equal(first.inFlightAtStop, 1);
  assert.equal(first.serverCancellationUnknown, 1);
  assert.equal(first.unsent, 1);
  assert.equal(first.pressureWindow!.first!.level, "normal");
});

test("3.41 rejects impossible counts, orphaned points, backward clocks and invented peaks", async (t) => {
  const service = await fixture(t);
  const saved = await parse((await check(service.args(), undefined, normal)).summary);
  const first = saved.stages[0],
    window = first.pressureWindow!;
  const change = (patch: object) => ({ ...saved, stages: [{ ...first, ...patch }] });
  for (const values of [
    { readings: 0 },
    { missingIntervals: 1 },
    { first: null },
    { peak: null },
    { peak: { level: "warning", atMs: 0 } },
    { last: { level: "normal", atMs: first.durationMs + 1 } },
    { first: { level: "normal", atMs: -1 } },
    { peak: { level: "normal", atMs: first.durationMs } },
    { first: { level: "normal", atMs: 0, raw: "private" } },
  ])
    await assert.rejects(parse(change({ pressureWindow: { ...window, ...values } })));
  await assert.rejects(parse(change({ pressureWindow: undefined })));
  await assert.rejects(parse(change({ inFlightAtStop: 1 })));
  await assert.rejects(parse(change({ inFlightAtStop: undefined })));
  await assert.rejects(parse({ ...saved, pressure: undefined }));
});

test("3.43 read-only inventories bracket warmup; a digest match can have a different alias", async (t) => {
  const service = await fixture(t, [
    { models: [other] },
    { models: [{ name: "model-alias", digest: "sha256:" + digest }] },
  ]);
  const run = await check(service.args(...verified), undefined, normal);
  assert.deepEqual(service.history, [
    "/api/tags",
    "/api/version",
    "/api/ps",
    "/api/chat",
    "/api/ps",
    "/api/chat",
    "/api/chat",
    "/api/tags",
    "/api/version",
  ]);
  const saved = await parse(run.summary);
  assert.deepEqual(saved.residency, {
    before: { status: "not-resident", identity: "none", others: 1 },
    after: { status: "resident", identity: "digest", others: 0 },
  });
  assert.equal(saved.residencyBeforeWarmup, "not-resident");
  assert.doesNotMatch(JSON.stringify(run), /example-private|not-to-be-disclosed|model-alias|127\.0\.0\.1|ccccc{50}/);
  assert.ok(!("residency" in portableRecipe(saved)));
});

test("3.43 names are weaker than artifact matches and ambiguous identities cannot establish absence", async (t) => {
  const service = await fixture(t, [
    { models: [{ name: model }] },
    { models: [{ name: model, digest: second }] },
    { models: [{ name: "another" }] },
    { models: [{ name: "another" }, { name: model, digest }] },
  ]);
  const one = await parse((await check(service.args(...verified), undefined, normal)).summary);
  assert.equal(one.residencyBeforeWarmup, "unknown");
  assert.deepEqual(one.residency!.before, { status: "resident", identity: "name", others: 0 });
  assert.equal(one.residency!.after.status, "unavailable");
  const two = await parse((await check(service.args(...verified), undefined, normal)).summary);
  assert.equal(two.residency!.before.status, "unavailable");
  assert.deepEqual(two.residency!.after, { status: "resident", identity: "digest", others: null });
});

test("3.43 missing and malformed inventories stay distinct from an explicitly empty list", async (t) => {
  const service = await fixture(t, [null, { models: [] }, { models: [{ digest: "invalid" }] }, { unexpected: true }]);
  const one = await parse((await check(service.args(...verified), undefined, normal)).summary);
  assert.equal(one.residency!.before.status, "unavailable");
  assert.equal(one.residency!.after.status, "not-resident");
  assert.equal(one.residency!.after.others, 0);
  const two = await parse((await check(service.args(...verified), undefined, normal)).summary);
  assert.equal(two.residency!.before.status, "unavailable");
  assert.equal(two.residency!.after.status, "unavailable");
});

test("3.43 no inventory requests without both opt-ins; OpenAI-compatible transport is unsupported", async (t) => {
  const service = await fixture(t);
  for (const flags of [
    [],
    ["--local-execution"],
    ["--verify-artifact", "--remote-execution"],
    ["--api", "openai", "--local-execution"],
  ]) {
    const saved = await parse((await check(service.args(...flags), undefined, normal)).summary);
    const status = flags.includes("openai") ? "unsupported" : "not-requested";
    assert.equal(saved.residency!.before.status, status);
    assert.equal(saved.residency!.after.status, status);
    assert.equal(saved.residency!.after.others, null);
  }
  assert.ok(!service.history.includes("/api/ps"));
});

test("3.43 no fabricated follow-up reading after the warmup is stopped", async (t) => {
  const stop = new AbortController();
  const service = await fixture(t, [{ models: [] }], () => {
    stop.abort();
    return true;
  });
  const saved = await parse((await check(service.args(...verified), stop.signal, normal)).summary);
  assert.equal(saved.residency!.before.status, "not-resident");
  assert.equal(saved.residency!.after.status, "not-run");
  assert.equal(service.history.filter((url) => url === "/api/ps").length, 1);
});

test("3.43 reject dropped inventory, fabricated IDs and disclosure of unrelated names", async (t) => {
  const service = await fixture(t, [{ models: [] }, { models: [other] }]);
  const saved = await parse((await check(service.args(...verified), undefined, normal)).summary);
  const current = saved.residency!;
  await assert.rejects(parse({ ...saved, residency: undefined }));
  await assert.rejects(parse({ ...saved, residencyBeforeWarmup: "resident" }));
  await assert.rejects(parse({ ...saved, execution: { source: "unknown" } }));
  for (const patch of [
    { others: -1 },
    { others: null },
    { identity: "name" },
    { raw: "private" },
    { status: "not-requested" },
  ])
    await assert.rejects(parse({ ...saved, residency: { ...current, after: { ...current.after, ...patch } } }));
});

test("4.0 old and new receipts replay the same public tasks and preserve private detail binding", async (t) => {
  const service = await fixture(t);
  const dir = mkdtempSync(join(tmpdir(), "studio-observations-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "replay.json");
  const fresh = await parse((await check(service.args(), undefined, normal)).summary);
  assert.equal(fresh.schema, "local-llm-lab.device-check.v2");
  writeFileSync(path, JSON.stringify(portableRecipe(fresh)));
  const old = await check(
    options(["--model", model, "--base", service.base, "--recipe", path, "--receipt-version", "1"])!,
    undefined,
    normal,
  );
  const legacy = await parse(old.summary);
  assert.equal(legacy.schema, "local-llm-lab.device-check.v1");
  assert.equal(legacy.recipeSha256, fresh.recipeSha256);
  assert.equal(legacy.repeat!.originRunId, fresh.runId);
  assert.ok(!("residency" in legacy));
  assert.ok(!("pressureWindow" in legacy.stages[0]));
  assert.ok(!("inFlightAtStop" in legacy.stages[0]));
  assert.equal((await readDetails(file(old.details), legacy))[0].length, 2);
  for (const [receipt, schema] of [
    [fresh, legacy.schema],
    [legacy, fresh.schema],
  ] as [Receipt, string][])
    await assert.rejects(parse({ ...receipt, schema }));
  for (const value of ["3", "1.1", "01", "v1", "0", ""]) assert.throws(() => config(["--receipt-version", value]));
});
