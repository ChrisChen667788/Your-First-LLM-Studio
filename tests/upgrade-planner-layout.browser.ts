import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("planner keeps an offline draft through discovery, lazily renders large packs and revokes stale approvals", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  let ids: string[] = [];
  const writes: string[] = [];
  await page.route("**/api/**", route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") writes.push(path);
    if (path.endsWith("/targets")) {
      // Distinct targets may serve the same model.
      const targets = ids.map(id => ({ id, label: "Local model", execution: "local", providerLabel: id }));
      return route.fulfill({ json: { ok: true, targets } });
    }
    if (path.endsWith("/regressions")) {
      const variants = Object.fromEntries(ids.map(id => [JSON.stringify([id, "standard"]), id]));
      return route.fulfill({ json: { regressions: [], variants, destinations: variants } });
    }
    return route.fulfill({ json: { sessions: [], promptSets: [] } });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  await page.goto(new URL("/benchmarks/upgrade", base).href);
  const plan = page.locator("#upgrade-plan");
  const baseline = plan.getByLabel("当前模型");
  const candidate = plan.getByLabel("候选模型");
  await plan.getByText(/也可以先导入任务包/).waitFor();
  assert.ok(await baseline.isDisabled());
  const cases = Array.from({ length: 256 }, (_, n) => ({
    caseId: "task-" + n, sourceGroupId: "source-" + n, source: "Fixture", scenario: "Notes",
    stratum: "General", prompt: "Question " + n,
  }));
  await plan.getByLabel("从本机导入 JSON 题包").setInputFiles({
    name: "large.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ label: "Offline", cases })),
  });
  const editor = plan.locator("summary").filter({ hasText: /调整分层与关键题.*256/ });
  await editor.waitFor();
  const strata = plan.locator('input[aria-label^="分层 task-"]');
  assert.equal(await strata.count(), 0);
  await editor.click();
  await strata.last().waitFor({ state: "attached" });
  assert.equal(await strata.count(), 256);
  await strata.first().fill("Revised");
  const critical = plan.getByRole("checkbox", { name: "关键题", exact: true }).first();
  await critical.check();
  await editor.click();
  await strata.first().waitFor({ state: "detached" });

  const refresh = plan.getByRole("button", { name: "重新检查本机" });
  ids = ["A"];
  await refresh.click();
  await plan.getByText(/还需要一份对照配置/).waitFor();
  assert.ok(await candidate.isDisabled());
  await baseline.selectOption("A");
  ids = ["A", "B"];
  await refresh.click();
  await candidate.locator('option[value="B"]').waitFor({ state: "attached" });
  assert.equal(await candidate.locator('option[value="A"]:disabled').count(), 1);
  await candidate.selectOption("B");
  await plan.getByText(/抽样与预算/).first().click();
  await plan.getByLabel("取题方式").selectOption("stratified");
  await plan.getByLabel("调用上限").fill("512");
  await plan.getByText(/256 题 × 2 份配置 × 1 轮 = 512 次调用/).waitFor();
  const order = plan.getByText("查看本次题目与执行顺序");
  const rows = plan.locator("ol > li");
  assert.equal(await rows.count(), 0);
  await order.click();
  await rows.last().waitFor({ state: "attached" });
  assert.equal(await rows.count(), 256);
  assert.match(await rows.first().innerText(), /Revised.*关键题/);
  await order.click();
  await rows.first().waitFor({ state: "detached" });

  const approval = page.locator("#approve-dispatch");
  await approval.check();
  await editor.click();
  await strata.first().waitFor();
  assert.equal(await strata.first().inputValue(), "Revised");
  assert.ok(await critical.isChecked());
  assert.ok(await approval.isChecked());
  await critical.uncheck();
  await page.locator("#approve-dispatch:not(:checked)").waitFor();
  await editor.click();
  await approval.check();
  await plan.getByRole("button", { name: "交换当前与候选" }).click();
  await page.locator("#approve-dispatch:not(:checked)").waitFor();
  assert.equal(await baseline.inputValue(), "B");
  assert.equal(await candidate.inputValue(), "A");
  assert.deepEqual(writes, []);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
