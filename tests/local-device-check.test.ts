import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import { test, type TestContext } from "node:test";
import { check, options, summarize } from "../scripts/local-device-check.mjs";
import { comparisonBlockers, parseDeviceReceipt } from "../features/benchmark/DeviceCheckPanel";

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
  const data = await check(service.config("--local-execution"));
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
  const { summary, details } = await check(service.config("--levels", "1", "--rate", "20", "--queue", "1"));
  const open = summary.stages[1];
  assert.equal(open.mode, "rate");
  assert.equal(open.succeeded, 2);
  assert.equal(open.queueFull, 2);
  assert.equal(open.unsent, 2);
  assert.equal(open.dispatched + open.unsent, open.planned);
  assert.ok(open.durationMs >= 500);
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

test("timeout and cancellation retain incomplete work and suppress capacity claims", async t => {
  const stop = new AbortController();
  const service = await serve(t, (res, amount, i) => {
    if (!i) return reply(res, amount);
    if (i === 2) stop.abort();
  });
  const { summary } = await check(service.config("--timeout-ms", "150"), stop.signal);
  assert.equal(summary.stopped, "cancelled");
  const stage = summary.stages[0];
  assert.equal(stage.timeouts, 1);
  assert.equal(stage.cancelled, 1);
  assert.equal(stage.unsent, 2);
  assert.equal(stage.serviceGoodputRps, null);
  assert.equal(stage.businessGoodputPerMin, null);
  assert.equal(service.calls(), 3);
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
    "--windows", "3", "--verify-artifact", "--local-execution", "--min-goodput", "1", "--max-miss-pct", "0"));
  assert.equal(summary.stopped, "stage-failed");
  assert.equal(summary.artifact?.status, "catalog-match");
  assert.equal(summary.stages.length, 4);
  assert.equal(summary.stages[3].level, 2);
});
