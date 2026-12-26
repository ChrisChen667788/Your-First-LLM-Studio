import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { evaluatePersonalJson, normalizePersonalJsonRule, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import { scoreAndRecordBenchmarkSample } from "@/features/benchmark/score-and-record-sample";
import type { AgentBenchmarkSample, PersonalJsonRule } from "@/lib/agent/types";
import type { PlannedSampleTask } from "@/features/benchmark/run-plan";

const dir = mkdtempSync(path.join(tmpdir(), "personal-json-"));
process.env.LOCAL_AGENT_DATA_DIR = dir;
after(() => rmSync(dir, { recursive: true, force: true }));

const rule: PersonalJsonRule = { version: 1, fields: [
  { key: "amount_yuan", type: "number", amount: { expected: 30000, tolerance: 0 } },
  { key: "owner", type: "null" }, { key: "date", type: "string", equals: "05-18" },
], exactKeys: true };

const valid = '{"amount_yuan":30000,"owner":null,"date":"05-18"}';
const fixtures = [
  { name: "positive", output: valid, passed: true },
  { name: "JSON whitespace", output: " \n" + valid + "\t", passed: true },
  { name: "fenced JSON", output: "```json\n" + valid + "\n```", failed: "parse" },
  { name: "trailing commentary", output: valid + "\n完毕", failed: "parse" },
  { name: "leading non-JSON whitespace", output: "\u00a0" + valid, failed: "parse" },
  { name: "wrong root", output: "[" + valid + "]", failed: "parse" },
  { name: "escaped duplicate", output: valid.replace('"owner"', String.raw`"ow\u006eer":"小刘","owner"`), failed: "parse" },
  { name: "string null", output: valid.replace("null", '"null"'), failed: "type", key: "owner" },
  { name: "missing owner", output: valid.replace('"owner":null,', ""), failed: "type", key: "owner" },
  { name: "amount still in ten-thousands", output: valid.replace("30000", "3"), failed: "amount", key: "amount_yuan" },
  { name: "stale day", output: valid.replace("05-18", "05-08"), failed: "value", key: "date" },
  { name: "unasked key", output: valid.replace("{", '{"memo":0,'), failed: "keys" },
];
for (const row of fixtures) {
  test("frozen personal extraction fixture · " + row.name, () => {
    const r = evaluatePersonalJson(row.output, rule, "v1");
    assert.equal(r.passed, row.passed ?? false);
    assert.equal(r.score, r.passed ? 100 : 0);
    if (!row.passed) {
      assert.ok(r.evaluation?.checks?.some((c) => c.status === "fail" && c.kind === row.failed && c.key === row.key));
    }
    if (row.failed === "parse") assert.ok(r.evaluation?.checks?.slice(1).every((c) => c.status === "unchecked"));
  });
}

test("nested values compare arrays in order and objects by own keys", () => {
  const config = normalizePersonalJsonRule({ version: 1, fields: [
    { key: "items", type: "array", equals: [{ label: null, ready: true }, ["甲", "乙"]] },
  ] });
  const run = (items: unknown) => evaluatePersonalJson(JSON.stringify({ items }), config, "v2").passed;
  assert.equal(run([{ ready: true, label: null }, ["甲", "乙"]]), true);
  assert.equal(run([["甲", "乙"], { label: null, ready: true }]), false);
  assert.equal(run([{ label: "null", ready: true }, ["甲", "乙"]]), false);
  assert.equal(run([{ ready: true, label: null, ignored: 23 }, ["甲", "乙"]]), false);
  const ambiguous = '{"items":[{"ready":false,"ready":true,"label":null},["甲","乙"]]}';
  assert.equal(evaluatePersonalJson(ambiguous, config, "v2").evaluation?.checks?.[0].status, "fail");
});

test("decimal amount tolerance includes the exact decimal boundary", () => {
  const config = normalizePersonalJsonRule({ version: 1, fields: [{ key: "amount", type: "number", amount: { expected: 1.01, tolerance: 0.01 } }] });
  for (const price of [1, 1.01, 1.02]) assert.equal(evaluatePersonalJson(JSON.stringify({ amount: price }), config, "v").passed, true);
  assert.equal(evaluatePersonalJson('{"amount":1.02001}', config, "v").passed, false);
});

test("malformed or unsupported rules are rejected before saving", () => {
  const field = { key: "amount", type: "number" };
  for (const bad of [
    { version: 2, fields: [] }, { version: 1, fields: [field, field] }, { version: 1, fields: [{ ...field, equals: "1" }] },
    { version: 1, fields: [{ ...field, amount: { expected: 0, tolerance: -1 } }] },
    { version: 1, fields: [{ ...field, expect: 15 }] }, { version: 1, fields: [], exactKeys: "yes" },
  ]) assert.throws(() => normalizePersonalJsonRule(bad));
});

test("score the complete answer once before saving the 12,000-character excerpt", async () => {
  const longAnswer = JSON.stringify({ description: "甲".repeat(12500), amount_yuan: 30000, owner: null, date: "05-18" });
  const task: PlannedSampleTask = { sampleRun: 1, itemId: "a", prompt: "核对金额", workloadId: "test",
    workloadLabel: "金额", contextWindow: 20000, maxTokens: 20000,
    evaluator: { kind: "personal-json", configId: "test:a", rule: { ...rule, exactKeys: false } } };
  const sample: AgentBenchmarkSample = { run: 0, ok: true, outputText: longAnswer, finishReason: "stop",
    latencyMs: 2, firstTokenLatencyMs: 1, completionTokens: 100, totalTokens: 115, tokenThroughputTps: 10 };
  const saved = await scoreAndRecordBenchmarkSample(sample, task);
  assert.equal(saved.score, 100);
  assert.equal(saved.finishReason, "stop");
  assert.equal(saved.outputText?.length, 12000);
  assert.equal(saved.outputTruncated, true);
  assert.ok(!saved.outputText.includes("amount_yuan"));
  assert.equal(rescorePersonalAnswer(saved, rule, "other").evaluation?.status, "unavailable");
  const exact = valid.padEnd(12000);
  const complete = await scoreAndRecordBenchmarkSample({ ...sample, outputText: exact, finishReason: undefined }, task);
  assert.equal(complete.outputTruncated, false);
  assert.equal(complete.finishReason, "unknown");
  assert.equal(rescorePersonalAnswer(complete, rule, "other").passed, true);

  for (const historical of [
    { ok: true, outputText: exact }, { ok: true, outputPreview: valid }, { ok: false, outputText: valid },
  ]) {
    const result = rescorePersonalAnswer(historical, rule, "other");
    assert.equal(result.score, null);
    assert.equal(result.evaluation?.status, "unavailable");
  }
});

test("rule-only edits produce new pack versions and the plan scores each version under its own identity", async () => {
  const { createManagedBenchmarkPromptSet, updateManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const { buildPlan, expandPlanTasks } = await import("@/features/benchmark/run-plan");
  const row = { caseId: "q1", sourceGroupId: "s", scenario: "抽取", source: "纪要", prompt: "核对金额", jsonRule: rule };
  const input = { prompts: [row.prompt], label: "纪要", personalCases: [row] };
  const old = createManagedBenchmarkPromptSet(input);
  const changed = updateManagedBenchmarkPromptSet(old.id, { ...input, personalCases: [{ ...row, jsonRule: { ...rule, exactKeys: false } }] });
  assert.ok(changed && changed.id !== old.id);
  for (const pack of [old, changed]) {
    const plan = buildPlan({ promptSetId: pack.id }, 1);
    assert.ok(!("error" in plan));
    const task = expandPlanTasks(plan, 4096, 120)[0];
    assert.equal(plan.workloads?.[0].scorable, true);
    assert.deepEqual(task.evaluator, { kind: "personal-json", configId: pack.id + ":q1", rule: pack.personalCases![0].jsonRule });
  }
});

test("personal output budget reaches both local protocols unchanged and reasoning-only length remains a scored failure", async (t) => {
  const { runLocalBenchmarkSample } = await import("@/features/benchmark/local-sample-runner");
  const { createManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const { createBenchmarkRunRequestContext } = await import("@/features/benchmark/run-request-context");
  const { buildPlan, expandPlanTasks } = await import("@/features/benchmark/run-plan");
  const prompt = "按要求返回一个 JSON 对象。";
  const set = createManagedBenchmarkPromptSet({ label: "预算", prompts: [prompt], personalCases: [{
    caseId: "budget-check", sourceGroupId: "fixture", scenario: "核对", source: "用例", prompt, jsonRule: rule,
  }] });
  const local = {
    id: "local-qwen35-0.8b-4bit", label: "Fixture", providerLabel: "Fixture",
    execution: "local" as const, transport: "openai-compatible" as const,
    description: "", modelEnv: "", modelDefault: "fixture-model", baseUrlEnv: "", baseUrlDefault: "",
    supportsTools: false, recommendedContext: "", memoryProfile: "", notes: [],
    resolvedBaseUrl: "http://localhost:9665/v1", resolvedModel: "fixture-model",
  };
  for (const [budget, expected] of [[undefined,160], [32,32], [768,768], [3000,3000], [32000,16384]] as const) {
    const request = createBenchmarkRunRequestContext({ body: { promptSetId: set.id, targetIds: [local.id], maxTokens: budget }, runId: "budget" });
    assert.ok(!("error" in request));
    assert.equal(request.plannedTasks[0].maxTokens, expected);
  }
  const { listEvaluationTargets } = await import("@/features/benchmark/evaluation-targets");
  const remoteTarget = listEvaluationTargets().find((target) => target.execution === "remote");
  assert.ok(remoteTarget);
  for (const ids of [[remoteTarget.id], [local.id, remoteTarget.id]]) {
    const request = createBenchmarkRunRequestContext({ body: { promptSetId: set.id, targetIds: ids, maxTokens: 16384 }, runId: "mixed" });
    assert.ok(!("error" in request));
    assert.equal(request.plannedTasks[0].maxTokens, 1024);
  }
  const plain = buildPlan({ prompt: "hello" }, 1);
  assert.ok(!("error" in plain));
  assert.equal(expandPlanTasks(plain, 4096, 768)[0].maxTokens, 160);
  const plan = buildPlan({ promptSetId: set.id }, 1);
  assert.ok(!("error" in plan));
  const task = expandPlanTasks(plan, 4096, 768)[0];

  const bodies: { tokens: number; personal?: boolean }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    bodies.push({ tokens: body.max_tokens, personal: body.personal_benchmark });
    if (String(url).endsWith("/stream")) {
      return new Response(JSON.stringify({ type: "done", content: valid, finish_reason: "stop" }) + "\n");
    }
    const event = { model: "fixture-model", choices: [{ delta: { reasoning_content: "思考" }, finish_reason: "length" }] };
    return new Response("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  });
  const options = { personalOutputBudget: task.personalOutputBudget, ensureGateway: false };
  const mlx = await runLocalBenchmarkSample(local, 4096, task.maxTokens, prompt, "speed", options);
  const owned = await runLocalBenchmarkSample({ ...local, runtimeOwnership: "user-managed" }, 4096, task.maxTokens, prompt, "speed", options);
  assert.equal(mlx.ok, true, mlx.warning);
  assert.equal(owned.ok, true, owned.warning);
  const long = await runLocalBenchmarkSample(local, 32768, 16384, prompt, "speed", options);
  assert.equal(long.ok, true, long.warning);
  assert.deepEqual(bodies, [{ tokens: 768, personal: true }, { tokens: 768, personal: undefined }, { tokens: 16384, personal: true }]);
  assert.equal(mlx.outputBudgetTokens, 768);
  assert.equal(owned.outputBudgetTokens, 768);
  assert.equal(owned.finishReason, "length");
  assert.equal(owned.outputText, "");
  assert.equal((await scoreAndRecordBenchmarkSample(owned, task)).passed, false);
});

test("remote SSE requires a finish record followed by DONE before scoring", async (t) => {
  const { runRemoteBenchmarkSample } = await import("@/features/benchmark/remote-sample-runner");
  const target = {
    id: "remote-json-test", label: "Fixture", providerLabel: "Fixture",
    execution: "remote" as const, transport: "openai-compatible" as const,
    description: "", modelEnv: "", modelDefault: "fixture", baseUrlEnv: "", baseUrlDefault: "",
    supportsTools: false, recommendedContext: "", memoryProfile: "", notes: [],
    resolvedBaseUrl: "http://localhost:9665/v1", resolvedModel: "fixture",
  };
  let body = "";
  t.mock.method(globalThis, "fetch", async () => new Response(body));
  for (const [stop, done, ok] of [["stop", true, true], ["stop", false, false], [null, true, false], [null, false, false]] as const) {
    const delta = { choices: [{ delta: { content: valid }, finish_reason: stop }] };
    body = "data: " + JSON.stringify(delta) + "\r\n\r\n" + (done ? "data: [DONE]\r\n\r\n" : "");
    const sample = await runRemoteBenchmarkSample(target, 4096, 160, "核对费用", "balanced");
    assert.equal(sample.ok, ok, sample.warning);
    if (ok) {
      assert.equal(sample.outputText, valid);
      assert.equal(sample.finishReason, stop ?? "unknown");
    } else {
      assert.match(sample.warning!, done ? /finish reason/i : /completion marker/i);
    }
  }
});

test("the history endpoint replays matching case IDs and prompts, retaining original scores and excerpt uncertainty", async () => {
  const { createManagedBenchmarkPromptSet } = await import("@/lib/agent/benchmark-prompt-set-store");
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { GET } = await import("@/app/api/benchmarks/history/route");
  const snapshot = Array.from({ length: 5 }, (_, i) => ({ itemId: "old:" + (i + 1), prompt: "原题" + (i + 1), scenario: "抽取" }));
  const metrics = { p50: 0, p95: 0, p99: 0 };
  const samples: AgentBenchmarkSample[] = snapshot.map(({ itemId }, i) => ({
    itemId, run: i + 1, ok: true, score: 67, firstTokenLatencyMs: 0, latencyMs: 0, completionTokens: 10,
    totalTokens: 12, tokenThroughputTps: null,
    ...(i === 1 ? { outputPreview: valid } : { outputText: valid }),
  }));
  appendBenchmarkLog({
    kind: "benchmark", id: "rule-replay", ok: true, generatedAt: "2026-11-28T00:00:00Z",
    runs: 1, contextWindow: 4096, prompt: "Historical", fiveQuestionSnapshot: snapshot, results: [{
      targetId: "alpha", targetLabel: "Alpha", resolvedModel: "alpha", contextWindow: 4096, runs: 5, okRuns: 5,
      avgLatencyMs: 0, avgFirstTokenLatencyMs: 0, avgTokenThroughputTps: 0, firstTokenLatencyPercentiles: metrics,
      totalLatencyPercentiles: metrics, tokenThroughputPercentiles: metrics, samples,
    }],
  });
  const rows = snapshot.map((q, i) => ({
    prompt: i === 2 ? "题文更新" : q.prompt, caseId: i === 3 ? "duplicate-prompt" : q.itemId,
    source: "旧五题", sourceGroupId: "source", scenario: q.scenario, ...(i === 4 ? {} : { jsonRule: rule }),
  }));
  const set = createManagedBenchmarkPromptSet({ label: "规则修订", prompts: rows.map((q) => q.prompt), personalCases: rows });
  const get = async (setId?: string) => {
    const params = new URLSearchParams({ runId: "rule-replay" });
    if (setId) params.set("ruleSetId", setId);
    return GET(new Request("http://localhost/api/benchmarks/history?" + params));
  };
  const before = await (await get()).json();
  const replay = await (await get(set.id)).json();
  const judged = replay.results[0].samples;
  assert.equal(judged[0].rescore.score, 100);
  assert.equal(judged[0].rescore.evaluation.configId, set.id + ":old:1");
  assert.equal(judged[1].rescore.evaluation.status, "unavailable");
  for (const q of judged.slice(2)) assert.equal(q.rescore, undefined);
  for (const q of judged) assert.equal(q.score, 67);
  assert.deepEqual(await (await get()).json(), before);
  assert.equal((await get("unknown")).status, 404);
});

test("long nested mismatches show the actual differing value and its escaped JSON pointer", () => {
  const common = "相同".repeat(300);
  const config = normalizePersonalJsonRule({version: 1, fields: [{key: "list/a", type: "array", equals: [
    {"x~y": common + "应有的结束标点。"}
  ]}]});
  const check = (output: object) => evaluatePersonalJson(JSON.stringify(output), config, "receipt")
    .evaluation?.checks?.find((c) => c.kind === "value");
  const result = check({"list/a": [{"x~y": common + "错误的结束标点！"}]});
  assert.equal(result?.status, "fail");
  assert.equal(result?.differencePath, "/list~1a/0/x~0y");
  assert.match(result!.actual!, /错误/);
  assert.match(result!.expected, /应有/);
  assert.equal(check({"list/a": [{}]})?.actual, "missing");
  assert.equal(check({"list/a": [{"x~y": common + "应有的结束标点。"}, null]})?.expected, "missing");
});

test("oversized numeric and deeply nested answers give a verdict instead of breaking a run", () => {
  const numberRule = normalizePersonalJsonRule({version: 1, fields: [{key: "amount", type: "number"}]});
  const overflow = evaluatePersonalJson('{"amount":1e1000}', numberRule, "amount");
  assert.equal(overflow.passed, false);
  assert.equal(overflow.evaluation?.checks?.find((c) => c.kind === "type")?.actual, "number out of range");
  const arrayRule = normalizePersonalJsonRule({version: 1, fields: [{key: "items", type: "array", equals: [1]}]});
  const deep = '{"items":' + "[".repeat(11000) + "1" + "]".repeat(11000) + "}";
  const mismatch = evaluatePersonalJson(deep, arrayRule, "nested");
  assert.equal(mismatch.passed, false);
  assert.equal(mismatch.evaluation?.checks?.find((c) => c.kind === "value")?.differencePath, "/items/0");
});

test("unsafe integer IDs are never an exact match after rounding, including saved rules and nested fields", async () => {
  const literal = "999999999999999921";
  const other = "999999999999999922";
  assert.equal(Number(literal), Number(other));
  const unsafe = Number(literal);
  for (const field of [
    {key: "id", type: "number", equals: unsafe},
    {key: "items", type: "array", equals: [{id: unsafe}]},
    {key: "amount", type: "number", amount: {expected: unsafe, tolerance: 0}},
  ]) assert.throws(() => normalizePersonalJsonRule({version: 1, fields: [field]}), /字符串/);

  const old: PersonalJsonRule = { version: 1, fields: [
    {key: "id", type: "number", equals: unsafe}, {key: "items", type: "array", equals: [{id: unsafe}]},
    {key: "amount", type: "number", amount: {expected: unsafe, tolerance: 0}},
  ] };
  const { writeFileSync } = await import("node:fs");
  const { getBenchmarkPromptSetFilePath, getManagedBenchmarkPromptSet, readManagedBenchmarkPromptSets } = await import("@/lib/agent/benchmark-prompt-set-store");
  const file = getBenchmarkPromptSetFilePath();
  const rows = readManagedBenchmarkPromptSets();
  const prompt = "提取编号";
  rows.push({ id: "old-large-integer", label: "旧规则", description: "", prompts: [prompt], personalCases: [
    {caseId: "id-1", sourceGroupId: "g", scenario: "提取", source: "自拟", prompt, jsonRule: old},
  ] });
  writeFileSync(file, JSON.stringify(rows));
  const saved = getManagedBenchmarkPromptSet("old-large-integer")!.personalCases![0].jsonRule!;
  const result = evaluatePersonalJson('{"id":'+other+',"items":[{"id":'+other+'}],"amount":'+other+'}', saved, "legacy");
  assert.equal(result.passed, null);
  assert.equal(result.evaluation?.status, "manual-review");
  const checks = result.evaluation!.checks!.filter((c) => c.reason === "unsafe-integer");
  assert.equal(checks.length, 3);
  assert.equal(checks.find((c) => c.key === "items")?.differencePath, "/items/0/id");

  const textRule = normalizePersonalJsonRule({version: 1, fields: [{key: "id", type: "string", equals: literal}]});
  assert.equal(evaluatePersonalJson(JSON.stringify({id: literal}), textRule, "text").passed, true);
  assert.equal(evaluatePersonalJson(JSON.stringify({id: other}), textRule, "text").passed, false);
});
