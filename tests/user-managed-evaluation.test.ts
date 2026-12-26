import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("a registered loopback catalog drives benchmark inference through discovery and chat alone", async t => {
  const dir = mkdtempSync(path.join(tmpdir(), "user-endpoint-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });

  const route = await import("@/app/api/benchmarks/endpoints/route");
  const { POST: runCompare } = await import("@/app/api/compare/route");
  const { POST: prewarm } = await import("@/app/api/agent/runtime/prewarm/route");
  const { POST: runBenchmark } = await import("@/app/api/benchmarks/route");
  const { resolveBenchmarkRunTargetSelection } = await import("@/features/benchmark/run-targets");
  const { getServerAgentTarget } = await import("@/lib/agent/server-targets");
  const { prepareLocalBenchmarkRuntime, releasePreparedLocalBenchmarkRuntime } =
    await import("@/features/benchmark/run-local-runtime-lifecycle");
  const { getEvaluationTarget } = await import("@/features/benchmark/evaluation-targets");
  const base = "http://127.0.0.1:15000/v1";
  const requests: string[] = [];
  let ids = ["qwen3:0.6b", "Qwen3-30B-A3B-Q4_K_M.gguf"];
  let streamFailed = false;
  let emptyAnswer = false;
  let mixedModel = false;
  let disconnect: AbortController | undefined;
  let streamAborted = false;
  let completeStream = true;
  let discoverRedirect = false;
  const model = ids[1];
  const fakeFetch = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(`${init.method} ${url}`);
    assert.equal(init.redirect, "error");
    if (url === base + "/models") {
      if (discoverRedirect) return new Response(null, { status: 302, headers: { location: "https://example.org/v1/models" } });
      return Response.json({ data: ids.map(id => ({ id })) });
    }
    assert.equal(url, base + "/chat/completions");
    const body = JSON.parse(String(init.body));
    assert.equal(body.model, model);
    assert.ok(body.messages.at(-1).content.startsWith("只输出中文。"));
    assert.equal(body.stream, true);
    assert.equal(body.keep_alive, undefined);
    assert.equal(body.context_window, undefined);
    if (disconnect) {
      const caller = disconnect;
      const response = new ReadableStream({
        pull() { caller.abort(); },
        cancel() { streamAborted = true; },
      });
      return new Response(response, { headers: { "content-type": "text/event-stream" } });
    }
    if (streamFailed) return Response.json({ error: { message: "GPU out of memory" } }, {status: 503});
    const chunks = [
      { model: "served-model-snapshot", choices: [{ delta: { reasoning_content: "hidden" } }] },
      { model: mixedModel ? "unexpected-model" : "served-model-snapshot", choices: [{ delta: { content: emptyAnswer ? "" : "完整中文答案" }, finish_reason: emptyAnswer ? "length" : "stop" }] },
      { choices: [], usage: { prompt_tokens: 18, completion_tokens: 12, total_tokens: 30 }, timings: { predicted_per_second: 81.4 } },
    ];
    return new Response(chunks.map(chunk => "data: " + JSON.stringify(chunk) + "\r\n\r\n").join("") +
      (completeStream ? "data: [DONE]\r\n\r\n" : ""), { headers: { "content-type": "text/event-stream" } });
  });
  t.after(() => fakeFetch.mock.restore());

  const request = (value: string, method = "POST") => new Request("http://localhost/api/benchmarks/endpoints", {
    method, headers: { "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "" },
    body: JSON.stringify({ baseUrl: value }),
  });
  const unauthorized = await route.POST(new Request("http://remote.example/api/benchmarks/endpoints", {
    method: "POST", body: JSON.stringify({ baseUrl: base }),
  }));
  assert.equal(unauthorized.status, 401);
  for (const denied of ["http://192.168.1.1:15000", "https://example.org", base + "/models", "http://a:b@localhost:15000"]) {
    assert.equal((await route.POST(request(denied))).status, 400);
  }
  assert.deepEqual(requests, []);
  const registered = await route.POST(request("http://localhost:15000"));
  assert.equal(registered.status, 200);
  const { targets } = await registered.json();
  const id = targets.find((target: { modelDefault: string }) => target.modelDefault === model).id;
  assert.equal(targets.length, 2);
  assert.equal(getServerAgentTarget(id), undefined);
  const combined = resolveBenchmarkRunTargetSelection({ targetIds: [id, "local-qwen35-0.8b-4bit"] });
  assert.ok("localTargets" in combined);
  assert.equal(combined.localTargets.length, 2);
  const prepared = await prepareLocalBenchmarkRuntime({ runId: "external-guard", target: getEvaluationTarget(id)! });
  assert.equal(prepared.benchmarkBaseUrl, null);
  await releasePreparedLocalBenchmarkRuntime({ runId: "external-guard", ...prepared });

  async function run() {
    const response = await runBenchmark(new Request("http://localhost/api/benchmarks", {
      method: "POST", body: JSON.stringify({ runs: 1, targetIds: [id], prompt: "只输出中文。" }),
    }));
    const payload = await response.json();
    assert.equal(response.status, 200, payload.error);
    return payload.results[0].samples[0];
  }
  const sample = await run();
  assert.equal(sample.ok, true);
  assert.equal(sample.outputText, "完整中文答案");
  assert.equal(sample.finishReason, "stop");
  assert.equal(sample.runtimeEvidence.actualModel, "served-model-snapshot");
  assert.equal(sample.runtimeEvidence.inputTokens, 18);
  assert.equal(sample.runtimeEvidence.nativeDecodeTokensPerSecond, 81.4);
  assert.equal(sample.runtimeEvidence.mlxPeakBytes, undefined);
  assert.equal(sample.completionTokens, 12);
  assert.equal(sample.totalTokens, 30);
  assert.equal(typeof sample.firstTokenLatencyMs, "number");

  streamFailed = true;
  const oom = await run();
  assert.equal(oom.ok, false);
  assert.match(oom.warning, /out of memory/i);
  assert.deepEqual(requests, ["GET " + base + "/models", "POST " + base + "/chat/completions", "POST " + base + "/chat/completions"]);

  streamFailed = false;
  completeStream = false;
  const incomplete = await run();
  assert.equal(incomplete.ok, false);
  assert.match(incomplete.warning, /completion marker/i);
  completeStream = true;
  const managedPrewarm = await prewarm(new Request("http://localhost/api/agent/runtime/prewarm", {
    method: "POST", body: JSON.stringify({ targetId: id }),
  }));
  assert.equal(managedPrewarm.status, 404);
  const beforeCompare = requests.length;
  const compare = await runCompare(new Request("http://localhost/api/compare", {
    method: "POST", body: JSON.stringify({ targetIds: [id], input: "只输出中文。", messages: [], enableRetrieval: false }),
  }));
  const comparison = await compare.json();
  assert.equal(compare.status, 200, comparison.error);
  assert.equal(comparison.results[0].content, "完整中文答案");
  assert.equal(comparison.results[0].resolvedModel, "served-model-snapshot");
  const collectOriginal = (await import("@/features/benchmark/upgrade-regression-intake")).collectCompareFailure;
  const original = comparison.results[0].sourceInput;
  assert.equal(original.prompt, "只输出中文。");
  const observed = {runId:original.requestId,targetId:id,prompt:original.prompt,output:comparison.results[0].content,
    source:"回归测试的原请求",scenario:"中文回复",stratum:"原答",reason:"需复核原答的表述"};
  assert.equal(collectOriginal(observed).inferredCalls,0);
  assert.throws(()=>collectOriginal({...observed,output:"编辑后的回答"}),/不匹配/);
  assert.deepEqual(requests.slice(beforeCompare), ["POST " + base + "/chat/completions"]);

  emptyAnswer = true;
  const emptySample = await run();
  assert.equal(emptySample.finishReason, "length");
  assert.equal(typeof emptySample.firstTokenLatencyMs, "number");
  assert.equal(emptySample.firstVisibleTokenLatencyMs, null);
  const noAnswerComparison = await (await runCompare(new Request("http://localhost/api/compare", {
    method: "POST", body: JSON.stringify({ targetIds: [id], input: "只输出中文。", messages: [] }),
  }))).json();
  assert.equal(noAnswerComparison.ok, false);
  assert.equal(noAnswerComparison.results[0].ok, false);
  assert.match(noAnswerComparison.results[0].warning, /budget.*visible answer/);

  mixedModel = true;
  const mixedSample = await run();
  assert.equal(mixedSample.ok, false);
  assert.match(mixedSample.warning, /conflicting model identities/);

  disconnect = new AbortController();
  const beforeCancel = requests.length;
  const cancelled = await runCompare(new Request("http://localhost/api/compare", {
    method: "POST", signal: disconnect.signal, body: JSON.stringify({
      targetIds: [id, "local-qwen35-0.8b-4bit"], input: "只输出中文。", messages: [],
    }),
  }));
  assert.equal(cancelled.status, 499);
  assert.ok(streamAborted);
  assert.deepEqual(requests.slice(beforeCancel), ["POST " + base + "/chat/completions"]);

  discoverRedirect = true;
  assert.equal((await route.POST(request(base))).status, 400);
  assert.equal((await (await route.GET()).json()).targets.length, 2);
  discoverRedirect = false;
  ids = [model];
  const refresh = await (await route.POST(request(base))).json();
  assert.deepEqual(refresh.targets.map((entry: { id: string }) => entry.id), [id]);
  const beforeRemoval = requests.length;
  assert.equal((await route.DELETE(request(base, "DELETE"))).status, 200);
  assert.equal(getEvaluationTarget(id), undefined);
  assert.equal(requests.length, beforeRemoval);
});

test("concurrent refresh, disconnection, empty catalogs, and damaged snapshots preserve evaluation target ownership", async t => {
  const directory = mkdtempSync(path.join(tmpdir(), "endpoint-catalog-"));
  const priorDirectory = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  t.after(() => {
    if (priorDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = priorDirectory;
    rmSync(directory, { recursive: true, force: true });
  });
  const { writeFileSync, readdirSync } = await import("node:fs");
  const { GET, POST, DELETE } = await import("@/app/api/benchmarks/endpoints/route");
  const { listEvaluationTargets } = await import("@/features/benchmark/evaluation-targets");
  const { withDurableFileLock } = await import("@/features/persistence/durable-json-store");
  const base = "http://127.0.0.1:15011/v1";
  const secondBase = "http://127.0.0.1:15012/v1";
  const wire = (models: string[]) => Response.json({ data: models.map(id => ({ id })) });
  let currentResponse = () => wire(["old", "old"]);
  let stalled: (() => Promise<Response>) | undefined;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url}`);
    if (stalled && url === base + "/models") {
      const next = stalled;
      stalled = undefined;
      return next();
    }
    return Promise.resolve(currentResponse());
  });
  function request(url: string) {
    return new Request("http://localhost/api/benchmarks/endpoints", { method: "POST",
      headers: { "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "" },
      body: JSON.stringify({ baseUrl: url }),
    });
  }
  async function stalledRefresh() {
    let release!: (response: Response) => void;
    const started = new Promise<void>(start => {
      stalled = () => new Promise<Response>(resolve => { release = resolve; start(); });
    });
    const response = POST(request(base));
    await started;
    return { response, release };
  }
  const added = await Promise.all([POST(request(base)), POST(request(secondBase)), POST(request("http://localhost:15011"))]);
  assert.ok(added.every(response => response.status === 200));
  const first = await GET().json();
  assert.equal(first.endpoints.length, 2);
  assert.equal(first.targets.length, 2);
  const oldTarget = first.targets.find((entry: { baseUrlDefault: string }) => entry.baseUrlDefault === base).id;

  const outdated = await stalledRefresh();
  assert.equal((await GET().json()).targets.length, 2);
  currentResponse = () => wire(["new"]);
  assert.equal((await POST(request(base))).status, 200);
  outdated.release(wire(["stale"]));
  assert.equal((await outdated.response).status, 409);
  const current = await GET().json();
  assert.deepEqual(current.endpoints.find((entry: { baseUrl: string }) => entry.baseUrl === base).models, ["new"]);
  assert.ok(!current.targets.some((entry: { id: string }) => entry.id === oldTarget));

  currentResponse = () => Response.json({ data: [{ id: null }] });
  assert.equal((await POST(request(base))).status, 400);
  assert.deepEqual((await GET().json()).targets, current.targets);
  currentResponse = () => wire([]);
  const empty = await (await POST(request(secondBase))).json();
  assert.deepEqual(empty.discovered.models, []);
  assert.equal(empty.targets.length, 1);

  const unfinished = await stalledRefresh();
  await DELETE(request(base));
  unfinished.release(wire(["stale"]));
  assert.equal((await unfinished.response).status, 409);
  assert.deepEqual((await GET().json()).targets, []);

  const file = path.join(directory, "user-managed-evaluation-endpoints.json");
  await withDurableFileLock(file, async () => {
    assert.equal(GET().status, 200);
    assert.equal((await POST(request(secondBase))).status, 409);
  });
  assert.equal((await POST(request(secondBase))).status, 200);
  // Simulate a malformed but syntactically valid primary. The durable store recovers its checked backup.
  const malformed = JSON.stringify([{ baseUrl: "https://outside.example/v1", models: ["unsafe"] }]);
  writeFileSync(file, malformed);
  const recovered = await GET().json();
  assert.equal(recovered.ok, true);
  assert.ok(recovered.targets.every((entry: { baseUrlDefault: string }) => entry.baseUrlDefault.startsWith("http://127.0.0.1:")));
  assert.ok(readdirSync(directory).some(name => name.includes(".corrupt-")));
  writeFileSync(file, "[null]");
  writeFileSync(file + ".bak", "[null]");
  assert.ok(listEvaluationTargets().some(target => target.id === "local-qwen35-0.8b-4bit"));
  assert.deepEqual((await GET().json()).targets, []);
  assert.ok(calls.every(call => [`GET ${base}/models`, `GET ${secondBase}/models`].includes(call)));
});
