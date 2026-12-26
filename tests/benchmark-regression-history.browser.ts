import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("a saved answer can be collected from personal history without generating", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  const data = upgradeReportFixture(1),
    item = data.log.personalCaseSnapshot![0],
    group = data.log.results[0];
  const summary = {
    id: data.log.id,
    generatedAt: data.log.generatedAt,
    personalQuestionCount: 1,
    contextWindow: 4096,
    runs: 1,
    prompt: "原答收录",
    results: [],
  };
  let captured: Record<string, unknown> | undefined;
  const writes: string[] = [];
  await page.route("**/api/benchmarks/history*", (r) =>
    r.fulfill({
      json: new URL(r.request().url()).searchParams.has("runId")
        ? { offset: 0, total: 1, runs: 1, questions: [item], results: [group] }
        : {
            generatedAt: summary.generatedAt,
            benchmarkHistory: [summary],
            benchmarkReleaseEvidenceSummary: null,
          },
    }),
  );
  await page.route("**/api/**", async (r) => {
    if (r.request().method() !== "POST") return r.fallback();
    const path = new URL(r.request().url()).pathname;
    writes.push(path);
    if (path === "/api/benchmarks/regressions") {
      captured = r.request().postDataJSON();
      return r.fulfill({ json: { active: true, inferredCalls: 0, review: { passed: false } } });
    }
    return r.fulfill({ status: 403, json: { error: "unexpected write" } });
  });
  await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011") + "/benchmarks");
  await page.getByRole("button", { name: "查看逐题回答（1 题）" }).first().click();
  await page.getByText("收录这份原答为回归错例", { exact: true }).first().click();
  await page.getByLabel("错在哪里").first().fill("仅允许顶层对象");
  await page.getByRole("button", { name: "保存原答并加入错例库" }).first().click();
  await page.getByRole("status").filter({ hasText: "新推理 0 次" }).waitFor();
  assert.equal(captured?.logId, data.log.id);
  assert.equal(captured?.itemId, item.itemId);
  assert.equal(captured?.targetId, group.targetId);
  assert.equal(captured?.reason, "仅允许顶层对象");
  assert.deepEqual(writes, ["/api/benchmarks/regressions"]);
});
