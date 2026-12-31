import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { portableRecipe as browserRecipe } from "../features/benchmark/device-receipt";
import { readDetails } from "../features/benchmark/DeviceTimeline";
import { evalDeviceGoals } from "../features/benchmark/device-goals";
import { check, options, summarize, portableRecipe } from "../scripts/local-device-check.mjs";
import { comparisonBlockers, parseDeviceReceipt } from "../features/benchmark/device-receipt";

type Respond = (res: ServerResponse, amount: number, i: number, path: string) => void;
const endpointModel = "private-identifier";
async function serve(t: TestContext, respond: Respond, inventory?: (path: string) => unknown) {
  let calls = 0;
  const server = createServer(async (req, res) => {
    if (req.method === "GET") {
      res.end(JSON.stringify(inventory?.(req.url!) ?? {}));
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const json = JSON.parse(body);
    const amount = Number(json.messages[0].content.match(/实付(\d+)元/)[1]);
    respond(res, amount, calls++, req.url!);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const config = (...args: string[]) => options(["--base", base, "--model", endpointModel, ...args])!;
  return { config, calls: () => calls };
}

// Loopback scheduling tests must not depend on the CI host’s current memory pressure.
const normalPressure = () => ({ sensor: "darwin-vm", level: "normal" } as const);

function reply(res: ServerResponse, amount: number) {
  res.setHeader("content-type", "application/x-ndjson");
  res.write(JSON.stringify({ model: endpointModel, message: { content: "" }, done: false }) + "\n");
  res.write(JSON.stringify({ model: endpointModel, message: { content: JSON.stringify({ amount }) } }) + "\n");
  res.end(JSON.stringify({ done: true, done_reason: "stop", prompt_eval_count: 27, eval_count: 6 }));
}

test("standalone check refuses non-local, credentialed, unbounded and ambiguous inputs", () => {
  const basic = ["--model", "x"];
  for (const base of ["http://example.org", "http://127.0.0.1.example.org", "http://127.0.0.1@external.example",
    "http://a:b@localhost", "http://localhost:8888?token=private", "http://localhost:8888/custom", "file:///tmp/demo"]) {
    assert.throws(() => options([...basic, "--base", base]));
  }
  for (const args of [["--rate", "Infinity"], ["--requests", "2"], ["--levels", "4,1"], ["--windows", "-4"],
    ["--rate", "0"], ["--queue", "1000"], ["--max-seconds", "100000"]]) {
    assert.throws(() => options([...basic, ...args]));
  }
  assert.equal(options([...basic, "--base", "http://localhost:9999"])!.endpoint.hostname, "127.0.0.1");
});

test("1/2/4 bounded windows preserve counters and explicit local execution without exposing identifiers", async t => {
  const service = await serve(t, (res, amount, i, path) => {
    assert.equal(path, "/api/chat");
    setTimeout(() => reply(res, i === 2 ? amount - 1 : amount), 7);
  });
  const data = await check(service.config("--local-execution", "--min-goodput", "1", "--max-miss-pct", "25"),
    undefined, () => ({ sensor:"darwin-vm", level:"normal" }));
  assert.equal(data.summary.stopped, null);
  assert.equal(service.calls(), 13);
  assert.equal(data.summary.execution.source, "user-declared-local");
  assert.equal(data.summary.stages[0].correct, 3);
  assert.deepEqual(data.summary.stages.map(r => r.maxInFlight), [1, 2, 4]);
  assert.equal(data.summary.stages[0].firstVisibleCount, 4);
  assert.equal(data.summary.stages[0].p95Ms, null);
  assert.equal(data.details.stages[0].rows[0].outputTokens, 6);
  for (const stage of data.summary.stages) {
    assert.equal(stage.dispatched, stage.planned);
    assert.equal(stage.planned, stage.succeeded);
    assert.equal(stage.failed, 0);
  }
  assert.doesNotMatch(JSON.stringify(data), /private-identifier|127\.0\.0\.1|实付|localhost|"amount":/);
});

test("SSE ignores roles, private reasoning and keepalives and distinguishes buffered replay", async t => {
  const service = await serve(t, (res, amount, i, path) => {
    assert.equal(path, "/v1/chat/completions");
    res.setHeader("content-type", "text/event-stream");
    const chunk = (delta: object) => "data: " + JSON.stringify({ model: endpointModel, choices: [{ delta }] }) + "\n\n";
    res.write(": keepalive\n\n" + chunk({ role: "assistant" }) + chunk({ reasoning_content: "private" }));
    setTimeout(() => res.end(chunk({ content: JSON.stringify({ amount: i === 0 ? amount : String(amount) }) })
      + "data: [DONE]\n\n"), 25);
  });
  for (const timing of ["auto", "buffered"]) {
    const { summary, details } = await check(service.config("--api", "openai", "--timing", timing,
      "--requests", "1", "--levels", "1"));
    assert.equal(summary.execution.source, "unknown");
    assert.equal(summary.stages[0].succeeded, 1);
    assert.equal(summary.stages[0].correct, 0);
    assert.equal(summary.stages[0].businessGoodputPerMin, 0);
    const row = details.stages[0].rows[0];
    if (timing === "auto") {
      assert.ok(row.firstVisibleMs! > row.firstDeltaMs!);
    } else {
      assert.equal(row.firstVisibleMs, null);
      assert.equal(summary.stages[0].firstVisibleP50Ms, null);
    }
  }
});

test("fixed arrivals account for full queue, wait, unsent requests and drain", async t => {
  const service = await serve(t, (res, amount, i) => setTimeout(() => reply(res, amount), i > 4 ? 260 : 0));
  const { summary, details } = await check(service.config("--levels", "1", "--rate", "20", "--queue", "1"), undefined, normalPressure);
  const open = summary.stages[1];
  assert.equal(open.mode, "rate");
  assert.equal(open.succeeded, 2);
  assert.equal(open.queueFull, 2);
  assert.equal(open.unsent, 2);
  assert.equal(open.dispatched + open.unsent, open.planned);
  assert.ok(open.durationMs >= 500);
  assert.equal(open.scheduleMs, 200);
  assert.equal(open.queued, 1);
  assert.equal(open.drainMs, Math.round((open.durationMs - 200) * 1000) / 1000);
  assert.deepEqual(details.stages[1].rows.map(r => r.plannedMs), [0, 50, 100, 150]);
  assert.ok(details.stages[1].rows[1].queueMs! > 0);
});

test("a redirect does not trigger a second connection", async t => {
  const service = await serve(t, (res, amount, i) => {
    if (i > 0) return reply(res, amount);
    res.writeHead(307, { Location: "/never-request" }).end();
  });
  const { summary } = await check(service.config());
  assert.equal(summary.warmup.status, "http-error");
  assert.equal(summary.stages.length, 0);
  assert.equal(service.calls(), 1);
});

test("a mismatched response identity stops escalation, buffered output has no first visible time", async t => {
  const service = await serve(t, (res, amount, i) => {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ model: i === 0 ? endpointModel : "wrong", done: true,
      message: { content: JSON.stringify({ amount }) } }));
  });
  const { summary, details } = await check(service.config());
  assert.equal(summary.warmup.firstVisibleMs, null);
  assert.equal(summary.warmup.correct, true);
  assert.equal(summary.stages.length, 1);
  assert.equal(summary.stages[0].succeeded, 0);
  assert.equal(details.stages[0].rows[0].status, "identity-mismatch");
});

test("timeout and cancellation each stop admission immediately and suppress capacity claims", async t => {
  for (const cancel of [false, true]) {
    const stop = new AbortController();
    const service = await serve(t, (res, amount, i) => {
      if (!i) return reply(res, amount);
      if (cancel) stop.abort();
    });
    const { summary } = await check(service.config("--timeout-ms", "250"), stop.signal);
    assert.equal(summary.stopped, cancel ? "cancelled" : "stage-failed");
    const stage = (await parseSummary(summary)).stages[0];
    assert.equal(stage.timeouts, Number(!cancel));
    assert.equal(stage.cancelled, Number(cancel));
    assert.equal(stage.unsent, 3);
    assert.equal(stage.serverCancellationUnknown, 1);
    assert.equal(stage.serviceGoodputRps, null);
    assert.equal(stage.businessGoodputPerMin, null);
    assert.equal(service.calls(), 2);
  }
});

test("on HTTP overload no queued work escapes; a clean run can start in a new window", async t => {
  const service = await serve(t, (res, amount, i) => {
    if (i === 9) {
      setTimeout(() => res.writeHead(429).end("private service message"), 190);
      return;
    }
    reply(res, amount);
  });
  const cfg = service.config("--levels", "1", "--rate", "20", "--requests", "8", "--queue", "2");
  const { summary, details } = await check(cfg, undefined, normalPressure);
  const r = await parseSummary(summary);
  const s = r.stages[1];
  assert.equal(service.calls(), 10);
  assert.equal(r.stopped, "stage-failed");
  assert.equal(s.queued, 2);
  assert.equal(s.dispatched, 1);
  assert.equal(s.unsent, 7);
  assert.equal(s.businessGoodputPerMin, null);
  assert.deepEqual(s.failure, { index: 0, status: "http-error", httpStatus: 429 });
  assert.doesNotMatch(JSON.stringify(r), /private service/);
  await readDetails(receiptFile(details), r);
  s.failure!.httpStatus = 503;
  await assert.rejects(readDetails(receiptFile(details), r));
  s.failure!.status = "timeout";
  await assert.rejects(parseSummary(r));
  const repeat = await parseSummary((await check(cfg, undefined, normalPressure)).summary);
  assert.notEqual(repeat.runId, r.runId);
  assert.equal(repeat.stopped, null);
  assert.equal(repeat.stages[1].scheduleMs, 400);
  assert.equal(repeat.stages[1].succeeded, 8);
});

test("a request or terminal mismatch cannot turn a fragmented stream into a pass", async t => {
  const frame = (id: string, content: string, reason: string | boolean | null) =>
    'data: {"id":"' + id + '","model":"' + endpointModel + '",\r\n' +
    'data: "choices":' + JSON.stringify([{ delta: { content }, finish_reason: reason }]) + '}\r\n\r\n';
  const done = "data: [DONE]\n\n";
  const entry = frame("a", '{"amount":110}', null);
  for (const [tail, status] of [
    [frame("b", "", "stop"), "identity-mismatch"],
    ["", "incomplete"],
    [frame("a", "", true), "invalid-payload"],
    [frame("a", "", "stop") + frame("a", "", null), "invalid-payload"],
  ]) {
    const service = await serve(t, (res, amount, i) => {
      res.setHeader("content-type", "text/event-stream");
      res.end((i ? entry + tail : frame("warm", JSON.stringify({amount}), "stop")) + done);
    });
    const result = await check(service.config("--api", "openai"));
    const stage = (await parseSummary(result.summary)).stages[0];
    assert.equal(service.calls(), 2);
    assert.equal(stage.failure?.status, status);
    assert.equal(stage.succeeded, 0);
    assert.equal(stage.unsent, 3);
  }
});

test("one-second result distinguishes on-time HTTP success from on-time correct answers", () => {
  const rows = [
    { status: "success", timely: true, correct: false, elapsedMs: 120, dispatchedMs: 0 },
    { status: "success", timely: false, correct: true, elapsedMs: 950, dispatchedMs: 0 },
    { status: "timeout", dispatchedMs: 50 },
    { status: "queue-full", dispatchedMs: null },
  ];
  const result = summarize(rows, 1000);
  assert.deepEqual([result.planned, result.dispatched, result.succeeded, result.timeouts, result.unsent], [4, 3, 2, 1, 1]);
  assert.equal(result.serviceGoodputRps, 1);
  assert.equal(result.businessGoodputPerMin, 0);
  rows[0].correct = true;
  assert.equal(summarize(rows, 1000).businessGoodputPerMin, 60);
  assert.equal(summarize(Array(20).fill(rows[0]), 1000).p95Ms, 120);
  assert.equal(summarize(Array(99).fill(rows[0]), 1000).p99Ms, null);
  assert.equal(summarize(Array(100).fill(rows[0]), 1000).p99Ms, 120);
});

test("duplicate keys and malformed numbers are wrong answers, not transport failures", async t => {
  const service = await serve(t, (res, amount, i) => {
    const content = i === 1 ? '{"amount":10,"amount":110}' : '{"amount":0' + amount + '}';
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ model: endpointModel, done: true, message: { content } }));
  });
  const { summary } = await check(service.config("--levels", "1", "--requests", "2"));
  assert.equal(summary.stages[0].succeeded, 2);
  assert.equal(summary.stages[0].correct, 0);
});

test("browser importer accepts the CLI summary and rejects edited recipes and partial denominators", async t => {
  const service = await serve(t, reply);
  const { summary } = await check(service.config("--levels", "1", "--requests", "2"));
  const parse = (value: unknown) => parseDeviceReceipt(new File([JSON.stringify(value)], "summary.json"));
  assert.equal((await parse(summary)).stages[0].correctTimely, 2);
  await assert.rejects(parse({ ...summary, recipe: { ...summary.recipe, deadlineMs: 900 } }));
  await assert.rejects(parse({ ...summary, stages: [] }));
  await assert.rejects(parse({ ...summary, stages: [{ ...summary.stages[0], dispatched: 1 }] }));
  await assert.rejects(parse({ ...summary, stages: [{ ...summary.stages[0], p99Ms: 1 }] }));
});

test("only two different complete local runs with stable matching catalog entries can be contrasted", async t => {
  let digest = "a".repeat(64);
  let drift = false;
  const service = await serve(t, reply, path => {
    if (path === "/api/version") return { version: "0.31.1" };
    if (path === "/api/ps") return { models: [] };
    assert.equal(path, "/api/tags");
    if (drift) digest = digest === "a".repeat(64) ? "b".repeat(64) : "a".repeat(64);
    return { models: [{ name: "other-private-model", digest }, {
      name: endpointModel, digest, details: { quantization_level: "Q4_K_M" },
    }] };
  });
  const parse = (value: unknown) => parseDeviceReceipt(new File([JSON.stringify(value)], "summary.json"));
  const run = async (...args: string[]) => parse((await check(service.config("--levels", "1", "--requests", "2",
    "--local-execution", ...args))).summary);
  const a = await run("--verify-artifact");
  const b = await run("--verify-artifact");
  assert.doesNotMatch(JSON.stringify(a), /private-identifier|other-private-model|127\.0\.0\.1/);
  assert.equal(a.artifact?.status, "catalog-match");
  assert.deepEqual(comparisonBlockers(a,b), []);
  assert.match(comparisonBlockers(a,a).join(), /重复/);
  assert.match(comparisonBlockers(a,await run()).join(), /缺少制品/);
  assert.match(comparisonBlockers(a,{ ...b, execution: {source:"unknown"} }).join(), /执行设备/);
  assert.match(comparisonBlockers(a,await run("--verify-artifact", "--deadline-ms", "1350")).join(), /配方不同/);
  digest = "b".repeat(64);
  assert.match(comparisonBlockers(a,await run("--verify-artifact")).join(), /摘要或量化不同/);
  drift = true;
  assert.match(comparisonBlockers(a,await run("--verify-artifact")).join(), /发生变化/);
  assert.throws(() => service.config("--api", "openai", "--verify-artifact"));
  const altered = { ...a.recipe, tasksSha256: "0".repeat(64) };
  const { createHash } = await import("node:crypto");
  await assert.rejects(parse({ ...a, recipe: altered, recipeSha256: createHash("sha256").update(JSON.stringify(altered)).digest("hex") }));
  await assert.rejects(parse({ ...a, artifact: { ...a.artifact, digest: "invalid" } }));
});

test("a load goal is bound before dispatch and cannot be edited into an existing receipt", async t => {
  const service = await serve(t, reply);
  const args = ["--min-goodput", "80", "--max-miss-pct", "0"];
  const input = service.config(...args, "--first-p50-ms", "250", "--levels", "1");
  assert.deepEqual(input.recipe.goals, { minGoodput: 80, maxMissPct: 0, firstP50Ms: 250 });
  assert.equal(service.config(...args).recipe.goals?.firstP50Ms, null);
  for (const bad of [["--min-goodput","80"], ["--max-miss-pct", "1"], ["--first-p50-ms","1"],
    ["--min-goodput", "5", "--max-miss-pct", ""], [...args, "--first-p50-ms", "0"],
    ["--min-goodput","0","--max-miss-pct","0"], ["--min-goodput","1","--max-miss-pct","100"]])
    assert.throws(() => service.config(...bad));
  const {summary} = await check(input);
  const parse = () => parseDeviceReceipt(new File([JSON.stringify(summary)], "summary.json"));
  assert.equal((await parse()).recipe.goals?.minGoodput, 80);
  summary.recipe.goals!.minGoodput = 200;
  await assert.rejects(parse());
  summary.recipe.goals!.minGoodput = -8;
  const {createHash} = await import("node:crypto");
  summary.recipeSha256 = createHash("sha256").update(JSON.stringify(summary.recipe)).digest("hex");
  await assert.rejects(parse());
});

test("a failed later stage still checks the catalog after completed windows", async t => {
  const service = await serve(t, (res, amount, i) => {
    if (i <= 6) return reply(res, amount);
    res.writeHead(503).end();
  }, path => path === "/api/version" ? { version: "0.31.1" } : {
    models: [{ name: endpointModel, digest: "a".repeat(64), details: { quantization_level: "Q4_K_M" } }],
  });
  const { summary } = await check(service.config("--levels", "1,2", "--requests", "2",
    "--windows", "3", "--verify-artifact", "--local-execution", "--min-goodput", "1", "--max-miss-pct", "0"),
      undefined, () => ({sensor:"darwin-vm",level:"normal"}));
  assert.equal(summary.stopped, "stage-failed");
  assert.equal(summary.artifact?.status, "catalog-match");
  assert.equal(summary.stages.length, 4);
  assert.equal(summary.stages[3].level, 2);
});

const receiptFile = (value: unknown) => new File([JSON.stringify(value)], "summary.json");
const parseSummary = (value: unknown) => parseDeviceReceipt(receiptFile(value));

type CacheAPI = "ollama" | "openai";
const nativeUsage = (total: unknown, cached: unknown) =>
  ({ prompt_eval_count: total, prompt_eval_cached_count: cached });
const chatUsage = (total: unknown, cached: unknown) =>
  ({ usage: { prompt_tokens: total, prompt_tokens_details: { cached_tokens: cached } } });

function fullAnswer(api: CacheAPI, amount: number, fields: object) {
  const message = { content: JSON.stringify({ amount }) };
  const body = api === "ollama" ? { message, done: true, done_reason: "stop" } :
    { choices: [{ message, index: 0, finish_reason: "stop" }] };
  return JSON.stringify({ model: endpointModel, ...body, ...fields });
}

async function cacheRun(t: TestContext, api: CacheAPI, count: number, respond: Respond) {
  const mock = await serve(t, respond);
  const run = await check(mock.config("--levels", "1", "--api", api, "--requests", String(count)),
    undefined, normalPressure);
  const summary = await parseSummary(run.summary);
  const [rows] = await readDetails(receiptFile(run.details), summary);
  assert.equal(mock.calls(), count + 1);
  assert.equal(summary.warmup.correct, true);
  assert.equal(rows.length, count);
  assert.doesNotMatch(JSON.stringify(run), /private-identifier|prompt_eval_cached_count|cached_tokens/);
  return { warmup: summary.warmup, rows };
}

test("v3.30.0-dev.1 native buffered counters survive the receipt and detail readers", async t => {
  const { warmup, rows } = await cacheRun(t, "ollama", 1, (res, amount, i) => {
    res.setHeader("content-type", "application/json");
    res.end(fullAnswer("ollama", amount, { ...nativeUsage(32, i ? 28 : 4), eval_count: 6 }));
  });
  assert.equal(warmup.cachedTokens, 4);
  assert.equal(rows[0].cachedTokens, 28);
  assert.equal(rows[0].promptTokens, 32);
  assert.equal(rows[0].firstVisibleMs, null);
  assert.equal(rows[0].correct, true);
});

test("v3.30.0-dev.2 native NDJSON counts the terminal frame without making it the first text", async t => {
  const { warmup, rows } = await cacheRun(t, "ollama", 1, (res, amount) => {
    res.setHeader("content-type", "application/x-ndjson");
    res.write(JSON.stringify({ model: endpointModel, message: { content: JSON.stringify({ amount }) }, done: false }) + "\n");
    setTimeout(() => res.end(JSON.stringify({ done: true, ...nativeUsage(50, 17) })), 25);
  });
  assert.equal(warmup.cachedTokens, 17);
  assert.equal(rows[0].cachedTokens, 17);
  assert.equal(rows[0].correct, true);
  assert.ok(rows[0].firstVisibleMs != null && rows[0].firstVisibleMs < rows[0].endedMs!);
});

test("v3.30.0-dev.3 Chat Completions counts cache reads separately from cache writes", async t => {
  const { warmup, rows } = await cacheRun(t, "openai", 2, (res, amount, i) => {
    const details = { cached_tokens: i === 2 ? undefined : 5, cache_write_tokens: 23 };
    res.end(fullAnswer("openai", amount, { usage: { prompt_tokens: 32, prompt_tokens_details: details } }));
  });
  assert.equal(warmup.cachedTokens, 5);
  assert.deepEqual(rows.map(r => r.cachedTokens), [5, null]);
  assert.ok(rows.every(r => r.correct && r.firstVisibleMs === null));
});

test("v3.30.0-dev.4 SSE usage after stop is accepted only on a completed response", async t => {
  const { warmup, rows } = await cacheRun(t, "openai", 2, (res, amount, i) => {
    res.setHeader("content-type", "text/event-stream");
    res.write("data: " + JSON.stringify({ model: endpointModel, usage: null,
      choices: [{ delta: { content: JSON.stringify({ amount }) }, finish_reason: "stop" }] }) + "\n\n");
    res.write("data: " + JSON.stringify({ choices: [], ...chatUsage(64, 12) }) + "\n\n");
    res.end(i === 2 ? "" : "data: [DONE]\n\n");
  });
  assert.equal(warmup.cachedTokens, 12);
  assert.deepEqual(rows.map(r => [r.status, r.cachedTokens]), [["success", 12], ["incomplete", null]]);
  assert.ok(rows[0].correct && rows[0].firstVisibleMs != null);
});

test("v3.30.0-dev.5 neither protocol borrows cache metadata from a different dialect", async t => {
  for (const api of ["ollama", "openai"] as const) {
    const { warmup, rows } = await cacheRun(t, api, 1, (res, amount, i) => {
      const fields = api === "ollama" ? { ...nativeUsage(16, i ? undefined : 8), ...chatUsage(16, 4) } :
        { ...chatUsage(16, i ? undefined : 8), ...nativeUsage(16, 4) };
      res.end(fullAnswer(api, amount, fields));
    });
    assert.equal(warmup.cachedTokens, 8);
    assert.equal(rows[0].cachedTokens, null);
    assert.equal(rows[0].promptTokens, 16);
  }
});

test("v3.31.0-dev.1 missing or null cache differs from an explicit zero, even after warmup", async t => {
  for (const api of ["ollama", "openai"] as const) {
    const fields = api === "ollama" ? nativeUsage : chatUsage;
    const { warmup, rows } = await cacheRun(t, api, 3, (res, amount, i) => {
      res.end(fullAnswer(api, amount, fields(16, [0, undefined, null, 0][i])));
    });
    assert.equal(warmup.cachedTokens, 0);
    assert.deepEqual(rows.map(r => r.cachedTokens), [null, null, 0]);
  }
});

test("v3.31.0-dev.2 malformed counts cannot change the answer or be coerced to hits or misses", async t => {
  const invalid = [-1, 1.5, "0", true, [], {}, Number.MAX_SAFE_INTEGER + 1];
  for (const api of ["ollama", "openai"] as const) {
    const fields = api === "ollama" ? nativeUsage : chatUsage;
    const { warmup, rows } = await cacheRun(t, api, invalid.length * 2, (res, amount, i) => {
      const counters = i <= invalid.length ? fields(32, invalid[Math.max(i - 1, 0)]) :
        fields(invalid[i - invalid.length - 1], 0);
      res.end(fullAnswer(api, amount, counters));
    });
    assert.equal(warmup.cachedTokens, null);
    assert.ok(rows.every(r => r.correct && r.cachedTokens === null));
  }
});

test("v3.31.0-dev.3 a cache observation needs a denominator and cannot exceed it", async t => {
  for (const api of ["ollama", "openai"] as const) {
    const fields = api === "ollama" ? nativeUsage : chatUsage;
    const { warmup, rows } = await cacheRun(t, api, 5, (res, amount, i) => {
      res.end(fullAnswer(api, amount, fields([1, undefined, undefined, 9, 9, 0][i], [2, 0, 5, 10, 9, 0][i])));
    });
    assert.equal(warmup.cachedTokens, null);
    assert.deepEqual(rows.map(r => r.cachedTokens), [null, null, null, 9, 0]);
  }
});

test("v3.31.0-dev.4 split or repeated counters agree across frames, conflicting frames stay unknown", async t => {
  for (const api of ["ollama", "openai"] as const) {
    const fields = api === "ollama" ? nativeUsage : chatUsage;
    const { rows } = await cacheRun(t, api, 6, (res, amount, i) => {
      const chat = api === "openai";
      const text = { content: JSON.stringify({ amount }) };
      const first = { model: endpointModel, ...(chat ? { choices: [{ delta: text }] } : { message: text }),
        ...fields(i === 3 ? 33 : i === 5 ? undefined : 32, [4, 4, 5, 4, -1, 4, undefined][i]) };
      const last = { ...(chat ? { choices: [{ delta: {}, finish_reason: "stop" }] } : { done: true }),
        ...fields(i === 6 ? undefined : 32, i === 5 ? undefined : 4) };
      res.setHeader("content-type", chat ? "text/event-stream" : "application/x-ndjson");
      const frame = (value: object) => (chat ? "data: " : "") + JSON.stringify(value) + (chat ? "\n\n" : "\n");
      res.end(frame(first) + frame(last) + (chat ? "data: [DONE]\n\n" : ""));
    });
    assert.ok(rows.every(r => r.correct));
    assert.deepEqual(rows.map(r => r.cachedTokens), [4, null, null, null, 4, 4]);
  }
});

test("v3.31.0-dev.5 repeated escaped keys and rounded numbers cannot manufacture cache evidence", async t => {
  for (const api of ["ollama", "openai"] as const) {
    const fields = api === "ollama" ? nativeUsage : chatUsage;
    const key = api === "ollama" ? "prompt_eval_cached_count" : "cached_tokens";
    const { rows } = await cacheRun(t, api, 4, (res, amount, i) => {
      const base = fullAnswer(api, amount, { ...fields(16, 4), ignored: JSON.stringify({ [key]: 10 }) });
      const pair = JSON.stringify(key) + ":4";
      const escaped = JSON.stringify(key).replace("c", "\\u0063");
      res.end(base.replace(pair, [pair, escaped + ":0," + pair, '"' + key + '":1e-999',
        '"' + key + '":4.0000000000000000001', pair][i]));
    });
    assert.ok(rows.every(r => r.correct));
    assert.deepEqual(rows.map(r => r.cachedTokens), [null, null, null, 4]);
  }
});

function sandbox(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "llm-lab-check-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("a true first delta precedes completion by two seconds, replay and non-streaming have no TTFT, dropped SSE stays incomplete", async t => {
  const service = await serve(t, (res, amount, i) => {
    const obj = (content: string) => ({ model: endpointModel, choices: [{ delta: { content } }] });
    if (i === 3) {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ ...obj(""), choices: [{ message: { content: JSON.stringify({ amount }) }, finish_reason: "stop" }] }));
    }
    res.setHeader("content-type", "text/event-stream");
    res.setHeader("x-studio-stream-source", i === 2 ? "buffered" : "upstream");
    res.write("data: " + JSON.stringify(obj("{")) + "\n\n");
    setTimeout(() => res.end("data: " + JSON.stringify({
      ...obj('"amount":' + amount + "}"), usage: { prompt_tokens: 96, prompt_tokens_details: { cached_tokens: 32 } },
    }) + "\n\n" + (i === 4 ? "" : "data: [DONE]\n\n")), i === 1 ? 2000 : 5);
  });
  const { summary, details } = await check(service.config("--levels", "1", "--api", "openai", "--remote-execution"));
  const [stream, replay, buffered, dropped] = details.stages[0].rows;
  assert.ok(stream.endedMs! - stream.firstVisibleMs! >= 1800);
  assert.equal(stream.cachedTokens, 32);
  assert.equal(summary.execution.source, "user-declared-remote");
  assert.deepEqual([stream.source, replay.source, buffered.source], ["upstream", "replay", "non-stream"]);
  for (const row of [replay, buffered]) {
    assert.equal(row.firstVisibleMs, null);
    assert.equal(row.firstDeltaMs, null);
    assert.equal(row.correct, true);
  }
  assert.equal(dropped.status, "incomplete");
  assert.equal(summary.stopped, "stage-failed");
  const stage = (await parseSummary(summary)).stages[0];
  assert.equal(stage.succeeded, 3);
  assert.equal(stage.firstVisibleCount, 1);
  assert.equal(stage.incomplete, true);
  assert.equal(stage.businessGoodputPerMin, null);
});

test("pressure aborts before inference or while draining, no server-side cancellation is inferred and recovery starts over", async t => {
  const dir = sandbox(t);
  let hang = true;
  const service = await serve(t, (res, amount, i) => {
    if (!hang || i !== 5) reply(res, amount);
  });
  const cfg = service.config("--levels", "1", "--pressure-limit", "warning", "--rate", "20", "--queue", "1");
  const warning = () => ({ sensor: "darwin-vm", level: "warning" });
  const early = await check(cfg, undefined, warning);
  assert.equal(service.calls(), 0);
  assert.equal((await parseSummary(early.summary)).stopped, "memory-pressure");
  const run = await check(cfg, undefined, () => service.calls() >= 6 ? warning() : null);
  const d = await parseSummary(run.summary);
  assert.equal(d.stopped, "memory-pressure");
  const stage = d.stages[1];
  assert.deepEqual([stage.cancelled, stage.serverCancellationUnknown, stage.unsent, stage.queueFull, stage.queued], [1, 1, 3, 2, 1]);
  assert.equal(stage.drainMs, null);
  assert.equal(stage.serviceGoodputRps, null);
  assert.ok(d.pressure?.missing);
  const recipePath = join(dir, "resume.json");
  writeFileSync(recipePath, JSON.stringify(browserRecipe(d)));
  hang = false;
  const replay = await check(service.config("--recipe", recipePath), undefined, () => null);
  const r = await parseSummary(replay.summary);
  assert.notEqual(r.runId, d.runId);
  assert.deepEqual(r.repeat, { originRunId: d.runId, restart: true });
  assert.equal(r.stopped, null);
  assert.deepEqual(r.stages.map(s => [s.window, s.succeeded]), [[1, 4], [1, 4]]);
  assert.equal(r.pressure?.peak, null);
});

test("CLI round-trips browser recipes in a fresh directory, requires local rebinding and refuses conflicting artifacts before POST", async t => {
  const dir = sandbox(t);
  let digest = "a".repeat(64);
  const service = await serve(t, (res, amount, i) => reply(res, i === 1 ? -1 : amount), path => {
    if (path === "/api/version") return { version: "0.31.1" };
    if (path === "/api/ps") return { models: [] };
    return { models: [{ name: endpointModel, digest, details: { quantization_level: "Q4_K_M" } }] };
  });
  const script = resolve("scripts/local-device-check.mjs");
  const invoke = (...args: string[]) => promisify(execFile)(process.execPath, [script,
    "--base", service.config().endpoint.origin, "--model", endpointModel, "--local-execution", "--verify-artifact", ...args], { cwd: dir });
  const read = (file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));
  await invoke("--levels", "1", "--requests", "2", "--workload", "mixed", "--min-goodput", "80", "--max-miss-pct", "0",
    "--out", "summary.json", "--save-recipe", "recipe.json", "--details", "private.json", "--failure-answers");
  const d = await parseSummary(read("summary.json"));
  const recipe = read("recipe.json");
  assert.equal(d.residencyBeforeWarmup, "not-resident");
  assert.deepEqual(d.stages[0].correctTimelyByLength, { short: 0, long: 1 });
  assert.deepEqual(browserRecipe(d), recipe);
  assert.deepEqual(portableRecipe(d), recipe);
  assert.doesNotMatch(JSON.stringify(recipe), /private-identifier|127\.0\.0\.1|controller|modelHash|answer|local-execution/);
  const privateLog = read("private.json");
  const [short, long] = (await readDetails(receiptFile(privateLog), d))[0];
  assert.ok(long.inputChars! > short.inputChars! * 10);
  assert.match(short.answer!, /-1/);
  assert.equal(long.answer, undefined);
  assert.doesNotMatch(JSON.stringify(d), /private-identifier|127\.0\.0\.1|answer|prompt"|实付/);
  await assert.rejects(readDetails(receiptFile({ ...privateLog, runId: "fake" }), d));
  privateLog.stages[0].rows[0].correct = true;
  await assert.rejects(readDetails(receiptFile(privateLog), d));
  await assert.rejects(invoke("--recipe", "recipe.json", "--out", "summary.json"));
  await assert.rejects(invoke("--recipe", "recipe.json", "--out", "x.json", "--details", "./x.json"));
  await assert.rejects(invoke("--recipe", "recipe.json", "--windows", "5"));
  assert.throws(() => options(["--recipe", join(dir, "recipe.json")]));
  const stale = { ...recipe, recipeSha256: "0".repeat(64) };
  writeFileSync(join(dir, "stale.json"), JSON.stringify(stale));
  await assert.rejects(invoke("--recipe", "stale.json", "--out", "invalid.json"), /checksum mismatch/);
  assert.equal(service.calls(), 3);
  await invoke("--recipe", "recipe.json", "--out", "other.json");
  const other = await parseSummary(read("other.json"));
  assert.deepEqual(comparisonBlockers(d, other), []);
  assert.equal(other.repeat?.originRunId, d.runId);
  digest = "b".repeat(64);
  await assert.rejects(invoke("--recipe", "recipe.json", "--out", "conflict.json"));
  assert.equal((await parseSummary(read("conflict.json"))).stopped, "artifact-mismatch");
  recipe.tasks[1].prompt = "untrusted replacement";
  writeFileSync(join(dir, "edited.json"), JSON.stringify(recipe));
  await assert.rejects(invoke("--recipe", "edited.json", "--out", "invalid.json"));
  assert.equal(service.calls(), 6);
});

test("archived receipts retain their 4/2 common prefix and identify window 3, forged metadata cannot enter portable recipes", async () => {
  const read = (id: string) => parseDeviceReceipt(new File([readFileSync("docs/assets/verified-goals-2026-12-13/load-" + id + ".json")], id));
  const a = await read("a"), b = await read("b");
  assert.deepEqual(comparisonBlockers(a, b), []);
  const first = evalDeviceGoals(a), second = evalDeviceGoals(b);
  assert.deepEqual([first.highestLevel, second.highestLevel], [4, 2]);
  assert.equal(Math.min(first.highestLevel!, second.highestLevel!), 2);
  const event = second.levels[2].windows[2];
  assert.equal(event.firstP50Ms, 265.521);
  assert.deepEqual(event.reasons, ["首字等待超标"]);
  for (const modified of [
    { ...a, warmup: { ...a.warmup, answer: "private" } },
    { ...a, recipe: { ...a.recipe, path: "private" } },
    { ...a, controller: { ...a.controller, hostname: "private" } },
    { ...a, stages: [{...a.stages[0], businessGoodputPerMin: 9999}, ...a.stages.slice(1)] },
  ]) await assert.rejects(parseSummary(modified));
});


test("read-only output directories are rejected before contacting the model", {
  skip: process.platform === "win32" || process.getuid?.() === 0,
}, async t => {
  const dir = sandbox(t);
  const folder = join(dir, "目录 只读");
  mkdirSync(folder, { mode: 0o500 });
  const service = await serve(t, reply);
  try {
    await assert.rejects(promisify(execFile)(process.execPath, [
      resolve("scripts/local-device-check.mjs"), "--model", endpointModel, "--base", service.config().endpoint.origin,
      "--out", join(folder, "summary.json"),
    ]), /EACCES|EPERM/);
    assert.equal(service.calls(), 0);
  } finally { chmodSync(folder, 0o700); }
});

test("paired receipt control balances ordering, preserves denominators and rejects altered groups", async t => {
  const service = await serve(t, (res, amount, i) => reply(res, i === 3 ? 0 : amount));
  assert.throws(() => service.config("--workload", "control", "--requests", "6"));
  const { summary, details } = await check(service.config("--workload","control","--levels","1","--requests","16"));
  const parsed = await parseSummary(summary);
  const portable = browserRecipe(parsed);
  assert.deepEqual(portable, portableRecipe(summary));
  assert.deepEqual(portable.tasks.slice(1,5).map(t => t.amount), [117,117,117,117]);
  assert.deepEqual(portable.tasks.slice(1,5).map(t => t.prompt.match(/商品已打包/g)?.length), [1,1,24,24]);
  assert.deepEqual(parsed.stages[0].conditions?.map(x=>x.correct), [4,4,3,4]);
  await readDetails(receiptFile(details), parsed);
  const groups = summary.stages[0].conditions!;
  [groups[1],groups[2]] = [groups[2],groups[1]];
  await assert.rejects(parseSummary(summary));
  // Legacy control summaries have only aggregate counters. Private records
  // still catch a swapped group even without the new ordered results.
  delete (summary.stages[0] as {outcomes?:string}).outcomes;
  await assert.rejects(readDetails(receiptFile(details), await parseSummary(summary)));
  groups[0].correct = 6;
  await assert.rejects(parseSummary(summary));
});

test("receipt controls avoid conflicting prices and distinguish integer amounts from rounded or malformed values", async t => {
  const service = await serve(t, (res, amount, i) => {
    const content = i === 1 ? '{"amount":110.000000000000001}' :
      i === 2 ? '{"amount":\u00a0117}' : '{"amount":' + amount + '.00}';
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ model: endpointModel, done: true, message: { content } }));
  });
  const { summary } = await check(service.config("--levels", "1", "--requests", "3"));
  assert.equal(summary.stages[0].correct, 1);
  const cfg = service.config("--workload", "control", "--requests", "120");
  const recipe = portableRecipe({ recipe:cfg.recipe, runId:summary.runId, stopped:null });
  for (const task of recipe.tasks) assert.ok(task.amount < 210 || task.amount > 233);
});

test("only a passing window with known safe pressure can admit a higher load", async t=>{
 const service=await serve(t,(res,amount)=>reply(res,amount));
 const normal=()=>({sensor:"darwin-vm",level:"normal"});
 const args=["--levels","1,2","--rate","1","--requests","2","--min-goodput","1","--max-miss-pct","0"];
 const fixed=service.config(...args);
 for(const bad of ["2","1,4","4","2,4"])assert.throws(()=>service.config("--levels",bad));
 for(const sample of [()=>null,()=>({sensor:"darwin-vm",level:"warning"})]){
   const {summary}=await check(fixed,undefined,sample);
   const receipt=await parseSummary(summary);
   assert.equal(receipt.stopped,"unsafe-escalation");
   assert.equal(receipt.stages.length,1);
   assert.equal(receipt.stages[0].maxInFlight,1);
   assert.equal(receipt.stages[0].correctTimely,2);
 }
 const noFirst=service.config(...args,"--first-p50-ms","5000","--timing","buffered");
 const receipt=await parseSummary((await check(noFirst,undefined,normal)).summary);
 assert.equal(receipt.stopped,"window-below-target");
 assert.equal(receipt.stages.length,1);
 assert.equal(receipt.stages[0].firstVisibleP50Ms,null);
 assert.equal(service.calls(),9);
 const gate=await import("../scripts/local-device-check.mjs");
 const strict=service.config(...args,"--first-p50-ms","25");
 const base={...receipt.stages[0],firstVisibleCount:2,firstVisibleP50Ms:25,durationMs:120000};
 assert.equal(gate.clearsWindow(base,strict.recipe),true);
 assert.equal(gate.clearsWindow({...base,firstVisibleP50Ms:25.001},strict.recipe),false);
 assert.equal(gate.clearsWindow({...base,durationMs:120000.001},strict.recipe),false);
});

test("mixed failures and price controls match the exact public amount, never another model, language or configuration",async t=>{
 const normal=()=>({sensor:"darwin-vm",level:"normal"});
 const {inspectInterference,diagnosticCommand,unfinishedControl}=await import("../features/benchmark/device-interference");
 const service=await serve(t,(res,amount,index)=>reply(res,[2,9].includes(index)?210:amount),path=>path==="/api/version"?{version:"0.31.1"}:{
   models:[{name:endpointModel,digest:"a".repeat(64), details:{quantization_level:"Q4_K_M"}}],
 });
 const verified=["--local-execution","--verify-artifact"];
 const run=await check(service.config(...verified,"--workload","mixed","--requests","4","--windows","3","--levels","1,2,4"),undefined,normal);
 const mixed=await parseSummary(run.summary);
 assert.equal(mixed.stopped,"window-below-target");
 assert.equal(mixed.stages.length,1);
 assert.equal(mixed.stages[0].outcomes,"PWPP");
 assert.equal(evalDeviceGoals(mixed).highestLevel,null);
 assert.match(diagnosticCommand(mixed.recipe)!,/--workload control --levels 1 --requests 8/);
 const paired=await check(service.config(...verified,"--workload","control","--levels","1","--requests","8"),undefined,normal);
 const control=await parseSummary(paired.summary);
 assert.equal(unfinishedControl(control),null);
 const partial=structuredClone(control);
 partial.stopped="memory-pressure";
 Object.assign(partial.stages[0],{incomplete:true,dispatched:2,succeeded:1,cancelled:1,correctTimely:1,correct:1,unsent:6});
 assert.deepEqual(unfinishedControl(partial),{planned:8,completed:1,unfinished:1,unsent:6,passed:1});
 assert.deepEqual(inspectInterference(mixed,partial)?.matched,[]);
 partial.stages=[];
 assert.deepEqual(unfinishedControl(partial),{planned:8,completed:0,unfinished:0,unsent:8,passed:0});
 const view=inspectInterference(mixed,control)!;
 assert.equal(view.matched.length,1);
 assert.equal(view.matched[0].amount,117);
 const limited=structuredClone(mixed);
 limited.pressure!.peak="warning";
 assert.equal(inspectInterference(limited,control)?.matched.length,1);
 assert.match(evalDeviceGoals(limited).reasons.join(),/压力/);
 assert.deepEqual(view.matched[0].controls,["P","P","P","W"]);
 assert.match(view.matched[0].explanation,/长标价/);
 assert.doesNotMatch(JSON.stringify([mixed,control]),/private-identifier|127\.0\.0\.1|实付/);
 for (const other of [
    {...control,modelHash:"0".repeat(64)}, {...control,recipe:{...control.recipe,inputLanguage:"en" as const}},
    {...control,execution:{source:"unknown"}},{...control,recipe:{...control.recipe,deadlineMs:999}},
    {...control,controller:{...control.controller,memoryGiB:1}}, {...control,pressure:undefined}
 ]) assert.equal(inspectInterference(mixed,other)?.matched.length,0);
 const changed=structuredClone(mixed);
 changed.stages[0].outcomes="WPPP";
 await assert.rejects(parseSummary(changed));
 changed.stages[0].outcomes="PPPW";
 await parseSummary(changed);
 await assert.rejects(readDetails(receiptFile(run.details),changed));
});

test("fixed local launcher refuses to infer with missing pressure, unverified catalog or a cloud variant",async t=>{
 let remote=false;
 const service=await serve(t,()=>assert.fail("inference is forbidden"),path=>path==="/api/version"?{version:"0.31.1"}:{
   models:remote?[{name:endpointModel,remote_host:"remote",digest:"a".repeat(64),details:{quantization_level:"Q4_K_M"}}]:[],
 });
 const cfg={...service.config("--verify-artifact","--local-execution","--levels","1","--pressure-limit","warning"),requireLocalGuard:true};
 const normal=()=>({sensor:"darwin-vm",level:"normal"});
 assert.equal((await parseSummary((await check(cfg,undefined,()=>null)).summary)).stopped,"pressure-unavailable");
 assert.equal((await parseSummary((await check(cfg,undefined,normal)).summary)).stopped,"artifact-mismatch");
 remote=true;
 assert.equal((await parseSummary((await check(cfg,undefined,normal)).summary)).stopped,"artifact-mismatch");
 assert.equal(service.calls(),0);
});

test("OpenAI event boundaries include bare CR and split CRLF, final usage is not answer text", async t => {
  const service = await serve(t, (res, amount) => {
    const frame = (content: string, reason: string | null) => "data: " + JSON.stringify({
      model: endpointModel, choices: [{ delta: { content }, finish_reason: reason }],
    });
    res.setHeader("content-type", "text/event-stream");
    res.write(": ping\r\r" + frame('{"amount":', null) + "\r");
    setTimeout(() => res.end("\n\r\n" + frame(amount + "}", "stop") + "\r\r" +
      'data: {"choices":[],"usage":{"prompt_tokens":42}}\r\rdata: [DONE]\r\r'), 5);
  });
  const result = await check(service.config("--api", "openai", "--levels", "1"), undefined, normalPressure);
  const r = await parseSummary(result.summary);
  assert.equal(r.stages[0].correctTimely, 4);
  assert.equal(r.stages[0].promptTokensMin, 42);
  await readDetails(receiptFile(result.details), r);
});

test("ambiguous events cannot qualify a plausible JSON payload as a successful task", async t => {
  for (const field of [{ role: "user" }, { tool_calls: [{}] }, { refusal: "declined" }, { function_call: {} }]) {
    const service = await serve(t, (res, amount) => {
      res.setHeader("content-type", "text/event-stream");
      res.end("data: " + JSON.stringify({ model: endpointModel,
        choices: [{ delta: { ...field, content: JSON.stringify({ amount }) }, finish_reason: "stop" }] }) +
        "\n\ndata: [DONE]\n\n");
    });
    const { summary } = await check(service.config("--api", "openai"), undefined, normalPressure);
    assert.equal(summary.warmup.status, "invalid-payload");
    assert.equal(service.calls(), 1);
  }
  const relay = await serve(t, (res, amount) => {
    res.setHeader("content-type", "text/event-stream");
    res.end("data: " + JSON.stringify({ model: endpointModel, message: { content: JSON.stringify({ amount }) } }) +
      "\n\ndata: [DONE]\n\n");
  });
  const { summary } = await check(relay.config(), undefined, normalPressure);
  assert.equal(summary.warmup.status, "incomplete");
});

test("fragmented repeated thinking does not start visible timing or leak into private answers", async t => {
  const service = await serve(t, (res, amount, index) => {
    const frame = (content: string, done = false) =>
      JSON.stringify({ model: endpointModel, message: { content }, done }) + "\n";
    res.setHeader("content-type", "application/x-ndjson");
    // Start the pause after the first write has flushed. On a busy loopback
    // server, starting a short timer before the flush can coalesce both reads.
    res.write([" ", "<th", "ink>hidden", "</thi", "nk>", "  <", "think>not public</think> "].map(x => frame(x)).join(""), () => {
      setTimeout(() => res.end(frame(JSON.stringify({ amount: index ? 0 : amount }), true)), index ? 250 : 30);
    });
  });
  const { summary, details } = await check(service.config("--requests", "1", "--levels", "1",
    "--details", "not-written", "--failure-answers"), undefined, normalPressure);
  const [row] = (await readDetails(receiptFile(details), await parseSummary(summary)))[0];
  assert.ok(row.firstVisibleMs! - row.firstDeltaMs! > 10);
  assert.equal(summary.warmup.reasoningObserved, true);
  assert.equal(row.answer, '{"amount":0}');
  assert.doesNotMatch(JSON.stringify(details), /hidden|not public/);
});

test("scheduled load requires a passing last closed window and a fresh pressure check", async t => {
  const wrong = await serve(t, (res, amount, i) => reply(res, i === 3 ? 0 : amount));
  const options = ["--levels", "1,2", "--requests", "2", "--rate", "20"];
  const bad = await check(wrong.config(...options), undefined, normalPressure);
  const missed = await parseSummary(bad.summary);
  assert.equal(missed.stopped, "window-below-target");
  assert.equal(missed.stages.length, 2);
  assert.equal(wrong.calls(), 5);
  const healthy = await serve(t, reply);
  const warn = () => healthy.calls() >= 5 ? { sensor: "darwin-vm", level: "warning" } as const : normalPressure();
  const blocked = await parseSummary((await check(healthy.config(...options), undefined, warn)).summary);
  assert.equal(blocked.stopped, "unsafe-escalation");
  assert.equal(blocked.stages.length, 2);
  assert.equal(healthy.calls(), 5);
  await assert.rejects(parseSummary({ ...blocked, stopped: "window-below-target" }));
  const resumed = await parseSummary((await check(healthy.config(...options), undefined, normalPressure)).summary);
  assert.equal(resumed.stopped, null);
  assert.equal(resumed.stages.at(-1)?.mode, "rate");
});

test("private details reconcile timing, stream observations and origin with the selected summary", async t => {
  const service = await serve(t, reply);
  const { summary, details } = await check(service.config("--levels", "1", "--requests", "1"), undefined, normalPressure);
  const r = await parseSummary(summary);
  const original = JSON.stringify(details);
  await readDetails(receiptFile(details), r);
  const duplicate = original.replace('"firstVisibleMs":', '"firstVisibleMs":null,"firstVisibleMs":');
  await assert.rejects(readDetails(new File([duplicate], "duplicate.json"), r));
  for (const change of [{ source: "replay" }, { firstVisibleMs: null }, { elapsedMs: 8000 },
    { waiting: true }, { queueMs: 3000 }, { promptTokens: 333 }]) {
    const altered = JSON.parse(original);
    Object.assign(altered.stages[0].rows[0], change);
    await assert.rejects(readDetails(receiptFile(altered), r));
  }
  for (const change of [{ p50Ms: 0 }, { firstVisibleP50Ms: 0 }, { queueP50Ms: 234 }]) {
    const edited = structuredClone(r);
    Object.assign(edited.stages[0], change);
    await assert.rejects(readDetails(receiptFile(details), edited));
  }
  assert.equal(JSON.stringify(details), original);
});
