import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("the reloaded tab follows its own run, stops it, and reselects the exact saved pack", async () => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    const id = "bench-browser-monitor";
    let status = "running";
    const packs = ["first-version", "second-version"].map(id => ({ id, label: "同名题包", description: "", prompts: ["问"] }));
    await page.route("**/api/benchmarks/history", route => route.fulfill({ json: {
      benchmarkHistory: [{ id: "log", runId: id, results: [], generatedAt: new Date().toISOString(),
        promptSetId: packs[1].id, promptSetLabel: "同名题包", prompt: "问", contextWindow: 4096, runs: 1 }],
      benchmarkReleaseEvidenceSummary: null,
    } }));
    await page.route("**/api/benchmarks/prompt-sets", route => route.fulfill({ json: { promptSets: packs } }));
    await page.route("**/api/benchmarks/progress*", async route => {
      if (route.request().method() === "POST") {
        assert.deepEqual(route.request().postDataJSON(), { runId: id, action: "stop" });
        status = "stopped";
      } else {
        assert.equal(new URL(route.request().url()).searchParams.get("runId"), id);
      }
      await route.fulfill({ json: { runId: id, status, completedSamples: 1, totalSamples: 8 } });
    });
    const tabUrl = new URL("/benchmarks", base).href;
    await page.goto(tabUrl);
    await page.evaluate(id => sessionStorage.setItem("benchmarks.activeRun.v1", id), id);
    await page.reload();
    const stop = page.getByRole("button", { name: "停止本次评测" });
    await stop.waitFor();
    assert.ok(await stop.locator("xpath=ancestor::form").locator("button[type=submit]").isDisabled());
    await stop.click();
    await page.getByRole("status").filter({ hasText: "已停止" }).waitFor();
    await page.waitForFunction(() => !sessionStorage.getItem("benchmarks.activeRun.v1"));
    await page.getByRole("button", { name: "选用这版题包" }).click();
    assert.equal(await page.locator("#benchmark-prompt-set").inputValue(), packs[1].id);
  } finally {
    await browser.close();
  }
});

test("startup 404s and an offline reload keep the same uncertain submission locked until completion", async () => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    await page.clock.install();
    let state: "missing" | "offline" | "running" | "completed" = "missing";
    let submits = 0;
    let id = "";
    const queries: string[] = [];
    await page.route("**/api/benchmarks", route => {
      assert.equal(route.request().method(), "POST");
      id = route.request().postDataJSON().runId;
      submits++;
      return route.abort("connectionreset");
    });
    await page.route("**/api/benchmarks/progress?*", route => {
      assert.equal(route.request().method(), "GET");
      queries.push(new URL(route.request().url()).searchParams.get("runId")!);
      if (state === "offline") return route.abort("internetdisconnected");
      if (state === "missing") return route.fulfill({ status: 404, json: { error: "Progress record not found." } });
      return route.fulfill({ json: { runId: id, status: state, completedSamples: 1, totalSamples: 4 } });
    });
    const retry = async () => {
      const request = page.waitForRequest(r => r.url().includes("/api/benchmarks/progress?"));
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await request;
    };
    await page.goto(new URL("/benchmarks", base).href);
    await page.getByLabel("评测问题", { exact: true }).fill("请只回答：收到。");
    const submit = page.getByRole("button", { name: /^(开始评测|运行中)/ });
    await submit.click();
    const registering = page.getByRole("status").filter({ hasText: "等待服务端登记" });
    await registering.waitFor();
    for (let i = 0; i < 5; i++) await retry();
    const bar = page.getByRole("progressbar", { name: "评测完成进度" });
    assert.equal(await bar.getAttribute("aria-valuenow"), null);
    assert.ok(await submit.isDisabled());
    assert.equal(await page.evaluate(() => sessionStorage.getItem("benchmarks.activeRun.v1")), id);
    state = "offline";
    await page.reload();
    const disconnected = page.getByRole("status").filter({ hasText: "进度连接中断" });
    await disconnected.waitFor();
    await page.clock.fastForward(65_000);
    assert.ok(await submit.isDisabled());
    assert.ok(await disconnected.isVisible());
    assert.equal(await page.getByRole("button", { name: "结束本页跟踪" }).count(), 0);
    state = "missing";
    for (let i = 0; i < 5; i++) await retry();
    await registering.waitFor();
    assert.ok(await submit.isDisabled());
    state = "running";
    await retry();
    await page.getByRole("button", { name: "停止本次评测" }).waitFor();
    assert.equal(await bar.getAttribute("aria-valuenow"), "25");
    assert.ok(await submit.isDisabled());
    state = "completed";
    await retry();
    await page.getByRole("status").filter({ hasText: "已完成" }).waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem("benchmarks.activeRun.v1")), null);
    assert.equal(submits, 1);
    assert.ok(queries.length >= 12 && queries.every(q => q === id));
  } finally { await browser.close(); }
});

test("a persistently missing restored run is released only by an explicit local action", async () => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    await page.clock.install();
    const id = "bench-old-no-longer-on-disk";
    await page.addInitScript(id => sessionStorage.setItem("benchmarks.activeRun.v1", id), id);
    await page.route("**/api/benchmarks/progress*", route => {
      assert.equal(route.request().method(), "GET");
      return route.fulfill({ status: 404, json: { error: "Progress record not found." } });
    });
    await page.goto(new URL("/benchmarks", base).href);
    await page.getByRole("status").filter({ hasText: "等待服务端登记" }).waitFor();
    await page.clock.fastForward(31_000);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    const detach = page.getByRole("button", { name: "结束本页跟踪" });
    await detach.waitFor();
    const submit = page.getByRole("button", { name: /^(开始评测|运行中)/ });
    assert.ok(await submit.isDisabled());
    assert.equal(await page.evaluate(() => sessionStorage.getItem("benchmarks.activeRun.v1")), id);
    await detach.click();
    await page.waitForFunction(() => !sessionStorage.getItem("benchmarks.activeRun.v1"));
    // A usable form also waits for the independent target catalog and React
    // commit. Check actionability without actually launching a benchmark.
    await submit.click({ trial: true });
    assert.ok(await submit.isEnabled());
  } finally { await browser.close(); }
});

test("stop acknowledgement timeout preserves progress and lets the user retry the same stop", async () => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    await page.clock.install();
    const id = "bench-missing-stop-ack";
    let stops = 0;
    let samples = 1;
    await page.addInitScript(id => sessionStorage.setItem("benchmarks.activeRun.v1", id), id);
    await page.route("**/api/benchmarks/progress*", async route => {
      if (route.request().method() === "POST") {
        assert.deepEqual(route.request().postDataJSON(), { runId: id, action: "stop" });
        stops++;
        if (stops === 1) return; // Server never acknowledges the first request.
      }
      await route.fulfill({ json: { runId: id, status: stops > 1 ? "stopped" : "running", completedSamples: samples, totalSamples: 4 } });
    });
    await page.goto(new URL("/benchmarks", base).href);
    const stop = page.getByRole("button", { name: "停止本次评测" });
    await stop.click();
    await page.getByRole("button", { name: "正在停止…" }).waitFor();
    await page.clock.fastForward(11_000);
    const notice = page.getByRole("status").filter({ hasText: "尚未收到停止确认" });
    await notice.waitFor();
    samples = 2;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForFunction(() => document.querySelector('[aria-label="评测完成进度"]')?.getAttribute("aria-valuenow") === "50");
    assert.ok(await notice.isVisible());
    assert.equal(await page.evaluate(() => sessionStorage.getItem("benchmarks.activeRun.v1")), id);
    assert.ok(await stop.isEnabled());
    assert.ok(await page.getByRole("button", { name: /^运行中/ }).isDisabled());
    await stop.click();
    await page.getByRole("status").filter({ hasText: "已停止" }).waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem("benchmarks.activeRun.v1")), null);
    assert.equal(stops, 2);
  } finally { await browser.close(); }
});
