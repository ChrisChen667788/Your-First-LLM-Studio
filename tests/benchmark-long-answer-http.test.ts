import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("personal pack → HTTP benchmark → long SSE answer → capped history and uncertain replay", async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), "benchmark-long-answer-"));
  const previous = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (previous === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const endpoints = await import("@/app/api/benchmarks/endpoints/route");
  const sets = await import("@/app/api/benchmarks/prompt-sets/route");
  const benchmark = await import("@/app/api/benchmarks/route");
  const history = await import("@/app/api/benchmarks/history/route");
  const handlers = new Map<string, (request: Request) => Response | Promise<Response>>([
    ["POST /api/benchmarks/endpoints", endpoints.POST],
    ["POST /api/benchmarks/prompt-sets", sets.POST],
    ["PATCH /api/benchmarks/prompt-sets", sets.PATCH],
    ["POST /api/benchmarks", benchmark.POST],
    ["GET /api/benchmarks/history", history.GET],
  ]);
  const model = "fixture-long-output";
  const full = JSON.stringify({ rationale: "字".repeat(12400), total_yuan: 910 });
  const sent: Array<{ max_tokens: number; personal_benchmark?: boolean }> = [];
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url!, "http://" + req.headers.host);
      if (url.pathname === "/v1/models") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: [{ id: model }] }));
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks).toString();
      if (url.pathname === "/v1/chat/completions") {
        sent.push(JSON.parse(body));
        res.setHeader("content-type", "text/event-stream");
        for (const content of [full.slice(0, 11999), full.slice(11999)]) {
          res.write("data: " + JSON.stringify({ model, choices: [{ delta: { content } }] }) + "\n\n");
        }
        res.end('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
        return;
      }
      const handler = handlers.get(req.method + " " + url.pathname);
      if (!handler) { res.writeHead(404).end(); return; }
      const request = new Request(url, {
        method: req.method,
        headers: { "content-type": "application/json", "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "" },
        ...(body && { body }),
      });
      const response = await handler(request);
      res.writeHead(response.status, { "content-type": "application/json" }).end(await response.text());
    } catch (error) {
      res.writeHead(500).end(String(error));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  async function call(route: string, body?: unknown, method = "POST") {
    const response = await fetch(base + route, body ? { method, body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {});
    const value = await response.json();
    assert.equal(response.status, 200, JSON.stringify(value));
    return value;
  }
  const targets = await call("/api/benchmarks/endpoints", { baseUrl: base });
  const row = {
    caseId: "q1", sourceGroupId: "document", scenario: "抽取", source: "长文本传输夹具", prompt: "返回正文后的金额。",
    jsonRule: { version: 1, fields: [{ key: "total_yuan", type: "number", equals: 910 }] },
  };
  const pack = { label: "长文本传输夹具", prompts: [row.prompt], personalCases: [row] };
  const { promptSet } = await call("/api/benchmarks/prompt-sets", pack);
  const run = await call("/api/benchmarks", { promptSetId: promptSet.id, targetIds: [targets.targets[0].id],
    contextWindow: 32768, maxTokens: 16384, runs: 1 });
  assert.deepEqual(sent.map((entry) => entry.max_tokens), [16384]);
  assert.ok(!("personal_benchmark" in sent[0]), "User-owned protocol uses standard fields");
  const original = run.results[0].samples[0];
  assert.equal(original.ok, true, original.warning);
  assert.equal(original.passed, true);
  assert.equal(original.outputBudgetTokens, 16384);
  assert.equal(original.finishReason, "stop");
  assert.equal(original.outputTruncated, true);
  assert.equal(original.outputText.length, 12000);
  assert.ok(!original.outputText.includes("total_yuan"));
  const changed = await call("/api/benchmarks/prompt-sets", { ...pack, id: promptSet.id,
    personalCases: [{ ...row, jsonRule: { version: 1, fields: [{ key: "total_yuan", type: "number", equals: 980 }] } }] }, "PATCH");
  assert.notEqual(changed.promptSet.id, promptSet.id);
  const page = await call("/api/benchmarks/history?" + new URLSearchParams({ runId: run.runId, ruleSetId: changed.promptSet.id }));
  const stored = page.results[0].samples[0];
  assert.equal(stored.outputText, full.slice(0, 12000));
  assert.equal(stored.passed, true);
  assert.equal(stored.rescore.evaluation.status, "unavailable");
  assert.equal(stored.rescore.score, null);
});
