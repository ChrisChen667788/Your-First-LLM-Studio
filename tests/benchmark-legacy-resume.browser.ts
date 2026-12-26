import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";

test("official run panel explicitly resumes unverified old answers or starts a fresh 500-item job", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "legacy-resume-browser-"));
  const prior = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = root;
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  const launches: string[][] = [];
  const worker = t.mock.method(childProcess, "spawn", (_command: string, args: string[]) => {
    launches.push(args);
    return { pid: 77, unref() {} };
  });
  syncBuiltinESMExports();
  t.after(async () => {
    worker.mock.restore();
    syncBuiltinESMExports();
    await browser.close();
    if (prior === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = prior;
    rmSync(root, { recursive: true, force: true });
  });
  const { createBenchmarkProgress, failBenchmarkProgress } = await import("@/lib/agent/benchmark-progress-store");
  const { persistBenchmarkSampleCheckpoint } = await import("@/features/benchmark/run-sample-checkpoint");
  const { GET, POST } = await import("@/app/api/benchmarks/official-runs/route");
  const targetId = "local-qwen35-4b-4bit";
  const groupKey = targetId + ":balanced:standard";
  const runId = "math500-full-browser-legacy";
  createBenchmarkProgress({ runId, totalSamples: 500, totalGroups: 1,
    pendingGroups: [{ key: groupKey, targetLabel: "fixture", providerProfile: "balanced", thinkingMode: "standard" }] });
  failBenchmarkProgress(runId, "Interrupted fixture");
  persistBenchmarkSampleCheckpoint({
    runId, groupKey,
    task: { workloadId: "math-500-qualified", workloadLabel: "Math", itemId: "one", sampleRun: 1, contextWindow: 8192, maxTokens: 512, prompt: "1+1" },
    sample: { run: 1, ok: true, evaluation: { evaluatorId: "fixture", evaluatorVersion: "1", configId: "fixture", status: "scored", rationale: "fixture" }, completionTokens: 1, totalTokens: 4, firstTokenLatencyMs: 10, latencyMs: 100, tokenThroughputTps: 10 },
  });
  const page = await browser.newPage();
  await page.route("**/api/benchmarks/official-runs", async (route) => {
    const req = route.request();
    const response = req.method() === "GET" ? await GET() : await POST(new Request(req.url(), {
      method: "POST", headers: { "x-first-llm-operator-key": process.env.FIRST_LLM_OPERATOR_TOKEN || "" }, body: req.postData(),
    }));
    await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
  });
  await page.goto(base + "/benchmarks");
  await page.locator("summary").filter({ hasText: /正式评测、标准与复现|Benchmark standards, official runs/ }).click();
  await page.getByRole("button", { name: /沿用 1 条旧检查点续跑|Resume with 1 legacy checkpoint/ }).click();
  await page.waitForTimeout(850);
  assert.ok(launches[0].includes("--reuse-unverified-legacy"));
  assert.ok(launches[0].includes(runId));
  assert.ok(launches[0].includes(targetId));
  await page.getByRole("button", { name: /运行完整 500 题|Run all 500/ }).click();
  await page.waitForTimeout(850);
  assert.equal(launches.length, 2);
  assert.ok(!launches[1].includes("--reuse-unverified-legacy"));
  assert.ok(!launches[1].includes(runId));
});
