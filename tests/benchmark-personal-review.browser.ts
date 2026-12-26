import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import type { BenchmarkAnswerPage, BenchmarkHistoryRun } from "@/features/benchmark/contracts";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";

test("a superseded filter cannot replace the current page, and filtered answers keep their original round numbers", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    const log: BenchmarkHistoryRun = { id: "review-race", generatedAt: "2026-11-28T06:00:00Z",
      personalQuestionCount: 12, contextWindow: 4096, runs: 2, prompt: "回看测试", results: [] };
    await page.route("**/api/benchmarks/history", route => route.fulfill({
      json: { generatedAt: log.generatedAt, benchmarkHistory: [log], benchmarkReleaseEvidenceSummary: null },
    }));
    let releaseSlow!: () => void;
    let slowStarted!: () => void;
    const gate = new Promise<void>(resolve => { releaseSlow = resolve; });
    const arrived = new Promise<void>(resolve => { slowStarted = resolve; });
    let firstFilter = true;
    await page.route("**/api/benchmarks/history?**", async route => {
      const filtered = new URL(route.request().url()).searchParams.has("filter");
      if (filtered && firstFilter) {
        firstFilter = false;
        slowStarted();
        await gate;
      }
      const questionNumbers = filtered ? [12] : [1, 2, 3, 4, 5];
      const body: BenchmarkAnswerPage = {
        offset: 0, total: filtered ? 1 : 12, originalFailureCount: 1, questionNumbers, runs: 2,
        questions: questionNumbers.map(i => ({ itemId: "id-" + i, scenario: "分类", prompt: "审查夹具" + i })),
        results: [{ targetId: "local", targetLabel: "Local", resolvedModel: "local", samples: questionNumbers.flatMap(i =>
          [1, 2].map(round => ({ itemId: "id-" + i, run: (i - 1) * 2 + round, ok: true,
            outputPreview: "", outputText: `第${i}题第${round}轮`, passed: i !== 12 }))) }],
      };
      await route.fulfill({ json: body }).catch(error => {
        if (!route.request().failure()) throw error;
      });
    });
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011") + "/benchmarks");
    const open = page.getByRole("button", { name: "查看逐题回答（12 题）" });
    await open.click();
    await page.getByText("1. 审查夹具1", { exact: true }).waitFor();
    const filter = page.getByRole("checkbox", { name: /只看原始判分/ });
    await filter.check();
    await arrived;
    await filter.uncheck();
    await page.getByText("1. 审查夹具1", { exact: true }).waitFor();
    releaseSlow();
    await filter.check();
    await page.getByText("12. 审查夹具12", { exact: true }).waitFor();
    await page.getByText("第12题第1轮", { exact: true }).waitFor();
    await page.getByText("第12题第2轮", { exact: true }).waitFor();
    assert.equal(await page.getByText("未测", { exact: true }).count(), 0);
  } finally {
    await browser.close();
  }
});

test("older runs survive a page error, a double click and a new completion during pagination", async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "benchmark-browser-archive-"));
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const { GET } = await import("@/app/api/benchmarks/history/route");
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const p = { p50: 1, p95: 1, p99: 1 };
  const record = (i: number): StoredBenchmarkLog => ({
    kind: "benchmark", ok: true, id: "archive-" + i, runId: "shared-run",
    prompt: "历史运行 " + i, generatedAt: "2026-10-01T00:00:00Z", runs: 1, contextWindow: 4096,
    results: [{ targetId: "test", resolvedModel: "test", targetLabel: "test", contextWindow: 4096,
      runs: 1, okRuns: 1, avgFirstTokenLatencyMs: 1, avgLatencyMs: 1, avgTokenThroughputTps: 1,
      firstTokenLatencyPercentiles: p, totalLatencyPercentiles: p, tokenThroughputPercentiles: p, samples: [] }],
  });
  for (let i = 0; i < 45; i++) appendBenchmarkLog(record(i));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    await page.addInitScript(() => sessionStorage.setItem("benchmarks.activeRun.v1", "watch-test-run"));
    let finished = false;
    await page.route("**/api/benchmarks/progress?**", route => route.fulfill({ json: {
      runId: "watch-test-run", status: finished ? "completed" : "running", completedSamples: 0, totalSamples: 1,
    } }));
    let pageRequests = 0;
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/benchmarks/history*", async route => {
      const request = new Request(route.request().url());
      if (new URL(request.url).searchParams.has("beforeId")) {
        pageRequests++;
        if (pageRequests === 1) return route.fulfill({ status: 503, json: {} });
        if (pageRequests === 2) await slow;
      }
      const response = GET(request);
      await route.fulfill({ status: response.status, json: await response.json() });
    });
    await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011") + "/benchmarks");
    const history = page.locator("#benchmark-history");
    const button = history.getByRole("button", { name: "加载更多", exact: true });
    const cards = history.locator("article");
    await history.getByText("历史运行 44", { exact: true }).waitFor();
    assert.equal(await cards.count(), 6);
    await button.click();
    await button.click();
    assert.equal(await cards.count(), 18);
    assert.equal(pageRequests, 0);
    await button.click();
    await history.getByRole("alert").waitFor();
    assert.equal(await cards.count(), 18);
    await button.evaluate(element => {
      (element as HTMLButtonElement).click();
      (element as HTMLButtonElement).click();
    });
    const busy = history.getByRole("button", { name: /正在读取更早/ });
    await busy.waitFor();
    assert.equal(await busy.isDisabled(), true);
    appendBenchmarkLog(record(45));
    finished = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await history.getByText("历史运行 45", { exact: true }).waitFor();
    assert.equal(pageRequests, 2);
    release();
    await history.getByText("历史运行 22", { exact: true }).waitFor();
    for (let i = 0; i < 4; i++) await button.click();
    await history.getByText("历史运行 0", { exact: true }).waitFor();
    assert.equal(await cards.count(), 46);
    assert.equal(await button.count(), 0);
    assert.equal(pageRequests, 3);
    const links = await cards.getByRole("link", { name: "问题摘要" }).evaluateAll(
      anchors => anchors.map(a => new URL((a as HTMLAnchorElement).href).searchParams.get("runId")));
    assert.deepEqual(links, Array.from({ length: 46 }, (_, i) => "archive-" + (45 - i)));
  } finally {
    await browser.close();
  }
});
