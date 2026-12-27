import { strict as assert } from "node:assert";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { POST } from "@/app/api/benchmarks/input-length/route";
import { listUserManagedTargets } from "@/features/runtime/user-managed-endpoints";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "@/features/benchmark/contracts";
import { availableInput, reviewLengths } from "@/features/benchmark/private-length";
import { assertLengths, guardLengths } from "@/features/benchmark/private-length-server";
import { buildUpgradePairs } from "@/features/benchmark/upgrade-report";
import { reportInput, type UpgradeSession, type UpgradeSettings } from "@/features/benchmark/upgrade-session";
import { type UpgradePlan } from "@/features/benchmark/upgrade-planner";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const prompt = "私人材料 🧩 — 私の質問";
const render = "/v1/chat/completions/render";
const recipe: UpgradeSettings = { maxTokens: 128, contextWindow: 4096, changeKind: "model", thinkingMode: "standard" };

test("bound vLLM render sends no prompt until one task and destination are confirmed, then discards IDs", async t => {
  const dir = mkdtempSync(join(tmpdir(), "input-test-"));
  const oldDir = process.env.LOCAL_AGENT_DATA_DIR;
  const original = process.env.FIRST_LLM_OPERATOR_TOKEN;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  const key = randomUUID();
  process.env.FIRST_LLM_OPERATOR_TOKEN = key;
  t.after(() => {
    if (oldDir === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = oldDir;
    if (original === undefined) delete process.env.FIRST_LLM_OPERATOR_TOKEN;
    else process.env.FIRST_LLM_OPERATOR_TOKEN = original;
    rmSync(dir, { recursive: true, force: true });
  });
  const model = "fixture/model";
  let mode = "ok";
  const requests: { path: string; body: string; auth?: string }[] = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    requests.push({ path: req.url!, body, auth: req.headers.authorization });
    res.setHeader("Content-Type", "application/json");
    if (mode === "redirect") {
      res.writeHead(307, { Location: "/refused" });
      return res.end();
    }
    if (req.url === "/openapi.json") return res.end(JSON.stringify({
      paths: mode === "unsupported" ? {} : { [render]: { post: {} } },
    }));
    if (req.url === "/v1/models") {
      const row = { id: model, remote: mode === "remote", max_model_len: mode === "changed" ? 2048 : 1024 };
      return res.end(JSON.stringify({ data: mode === "duplicate" ? [row, row] : [row] }));
    }
    if (req.url === render) {
      if (mode === "duplicate-json") return res.end('{"token_ids":[],"token_ids":[77]}');
      if (mode === "failure") {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: body }));
      }
      return res.end(JSON.stringify({
        token_ids: mode === "bad-id" ? [-1] : Array.from({ length: 896 }, () => 17423),
        model, prompt, truncated: mode === "truncated",
      }));
    }
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const baseUrl = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/v1";
  const targets = [{ baseUrl, models: [model, "qwen:cloud"], service: "compatible" as const }];
  const file = join(dir, "user-managed-evaluation-endpoints.json");
  writeFileSync(file, JSON.stringify(targets));
  const [local, cloud] = listUserManagedTargets(targets);
  const selected = {
    target: local.id, localOnly: false, position: 1, side: 1, maxTokens: 128, thinkingMode: "standard",
  };
  const start = { ...selected, action: "probe", taskHash: createHash("sha256").update(prompt).digest("hex") };
  const send = async (json: object, origin = "http://localhost:3022") => {
    const response = await POST(new Request("http://localhost:3022/api/benchmarks/input-length", {
      method: "POST", headers: { origin, host: "localhost:3022", "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify(json),
    }));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  const attempt = (ticket: string) => ({ ...selected, action: "render", confirmed: true, ticket, prompt });
  for (const req of [
    { ...start, target: cloud.id }, { ...start, target: "untrusted" }, { ...start, localOnly: true },
    { ...start, url: baseUrl }, { ...start, prompt }, { ...attempt(randomUUID()), confirmed: false },
  ]) assert.deepEqual(await send(req), { available: false });
  assert.deepEqual(await send(start, "https://invalid.example"), { available: false });
  assert.equal(requests.length, 0);
  for (mode of ["unsupported", "remote", "duplicate", "redirect"]) {
    assert.deepEqual(await send(start), { available: false });
  }
  assert(!requests.some(r => r.path === "/refused"));
  mode = "ok";
  const probe = await send(start);
  assert.equal(probe.available, true);
  const confirmed = attempt(probe.ticket);
  for (const invalid of [
    { ...confirmed, position: 2 }, { ...confirmed, side: 0 }, { ...confirmed, localOnly: true },
    { ...confirmed, prompt: "a second task" }, { ...confirmed, maxTokens: 129 },
    { ...confirmed, thinkingMode: "thinking" }, { ...confirmed, baseUrl },
  ]) assert.deepEqual(await send(invalid), { available: false });
  mode = "changed";
  assert.deepEqual(await send(confirmed), { available: false });
  assert(!requests.some(r => r.body));
  mode = "ok";
  const output = await send(confirmed);
  assert.deepEqual(output, { available: true, observation: { position: 1, side: 1, rendered: 896, maximum: 1024 } });
  assert.deepEqual(await send(confirmed), { available: false });
  const posts = requests.filter(r => r.body);
  assert.equal(posts.length, 1);
  assert.equal(posts[0].path, render);
  assert.deepEqual(JSON.parse(posts[0].body), {
    model, messages: [{ role: "system", content: BENCHMARK_DEFAULT_SYSTEM_PROMPT }, { role: "user", content: prompt }],
    max_tokens: 128, stream: true, stream_options: { include_usage: true },
  });
  assert(!requests.some(r => r.auth));
  const settings = { ...recipe, lengthChecks: [output.observation] };
  const plan = { baselineId: "other", candidateId: local.id, selected: [{ prompt }] } as UpgradePlan;
  assert.doesNotThrow(() => assertLengths(plan, settings));
  assert.doesNotThrow(() => guardLengths(plan, settings));
  assert.throws(() => assertLengths(plan, { ...settings, thinkingMode: "thinking" }));
  assert.throws(() => assertLengths(plan, { ...settings, maxTokens: 127 }));
  assert.throws(() => assertLengths(plan, { ...settings, contextWindow: 1023 }), /窗口/);
  assert.throws(() => guardLengths(plan, { ...settings, maxTokens: 129 }), /窗口/);
  assert.throws(() => assertLengths(plan, { ...settings, lengthChecks: [{ ...output.observation, rendered: 3 }] }));
  assert.throws(() => assertLengths(plan, { ...settings, lengthChecks: [{ ...output.observation, extra: prompt }] }));
  assert.throws(() => assertLengths(plan, { ...settings, lengthChecks: [output.observation, output.observation] }));
  assert.throws(() => assertLengths({ ...plan, selected: [{ ...plan.selected[0], prompt: "edited" }] }, settings));
  assert.throws(() => guardLengths({ ...plan, selected: [{ ...plan.selected[0], localOnly: true }] }, settings));
  for (mode of ["bad-id", "duplicate-json", "truncated", "failure"]) {
    const { ticket } = await send(start);
    assert.deepEqual(await send(attempt(ticket)), { available: false });
  }
  writeFileSync(file, "[]");
  assert.throws(() => guardLengths(plan, settings));
  assert.doesNotThrow(() => guardLengths(plan, recipe));
  assert.equal(availableInput({ ...output.observation, maximum: null }, { ...recipe, contextWindow: 131072 }), 32768 - 128);
});

test("compare only matching rounds and require an explicit truncation signal", () => {
  const q = upgradeReportFixture(2, true, 2);
  const log = q.log;
  const session = {
    plan: { selected: q.cases, population: q.cases, rounds: 2, baselineId: q.baselineId, candidateId: q.candidateId,
      input: {}, manifestDigest: "frozen" },
    settings: { ...recipe, lengthChecks: [
      { position: 1, side: 0, rendered: 32, maximum: 4096 },
      { position: 1, side: 1, rendered: 30, maximum: 4096 },
    ] },
    identities: log.results.map(group => group.modelIdentity),
    jobs: { evaluation: { runId: log.id } },
  } as unknown as UpgradeSession;
  const [a, b] = log.results;
  a.samples[1].runtimeEvidence!.inputTokens = 32;
  b.samples[2].runtimeEvidence!.inputTruncated = true;
  b.samples[3].runtimeEvidence!.submittedInputTokens = 39;
  const rows = reviewLengths(session, log);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.map(r => r.different), [true, false, false, false, false, false, false, true]);
  assert.equal(rows[0].reported, undefined);
  assert.equal(rows[5].reported, true);
  assert(!JSON.stringify(rows).includes(q.cases[0].prompt));
  const pairs = buildUpgradePairs(reportInput(session, log));
  assert.equal(pairs[0].baselineVerified, false);
  assert.equal(pairs[0].candidateVerified, true);
  assert(pairs[0].problems.some(s => s.includes("需复查")));
  assert(!pairs[0].problems.some(s => s.includes("截断")));
  assert.equal(pairs[1].baselineVerified, true);
  assert(pairs[2].problems.some(s => s.includes("输入已被截断")));
  a.samples[1].resumedFromCheckpoint = true;
  b.samples.push({ ...b.samples[0] });
  delete a.samples[0].runtimeEvidence!.inputTokens;
  assert.deepEqual(reviewLengths(session, log).slice(0, 3).map(r => r.actual), [null, null, null]);
  assert.deepEqual(reviewLengths(session, { ...log, runId: "other-run" }), []);
  log.personalCaseSnapshot![0].prompt = "different";
  assert.deepEqual(reviewLengths(session, log), []);
});
