import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { probeLimits } from "@/features/benchmark/probe-limits";

test("a model check is opt-in and can be repeated with a larger cap without sending the worksheet", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({ locale: "zh-CN", viewport: { width: 360, height: 820 } });
  p.setDefaultTimeout(12000);
  const baseUrl = "http://127.0.0.1:11434/v1";
  const sent: object[] = [];
  await p.route("**/api/**", async (route) => {
    const req = route.request();
    if (!req.url().endsWith("/endpoints"))
      return route.fulfill({ json: { sessions: [], targets: [], promptSets: [], regressions: [] } });
    if (req.method() === "GET")
      return route.fulfill({
        json: { endpoints: [{ baseUrl, service: "ollama", revision: "r1", models: ["one", "two"] }] },
      });
    sent.push(req.postDataJSON());
    return route.fulfill({
      json: {
        ok: true,
        check: {
          status: sent.length === 1 ? "limit" : "confirmed",
          catalogMs: 5,
          firstVisibleMs: sent.length === 1 ? null : 220,
          generationMs: 490,
        },
      },
    });
  });
  await p.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
  );
  await p.getByRole("button", { name: "连接本机服务" }).click();
  await p.getByText("检查模型响应", { exact: true }).click();
  const send = p.getByRole("button", { name: "发送测试题" });
  await p.getByText(probeLimits.prompt, { exact: false }).waitFor();
  assert.deepEqual(sent, []);
  await send.click();
  await p.getByText(/已达输出上限/).waitFor();
  await p.getByRole("checkbox", { name: /预留 512/ }).check();
  assert.equal(sent.length, 1);
  await send.click();
  await p.getByText(/收到 7/).waitFor();
  await p.getByText("220 ms", { exact: true }).waitFor();
  await checkAnalysisPanel(p.locator(".model-probe"), "model-check");
  assert.deepEqual(
    sent,
    [96, 512].map((maxTokens) => ({ action: "check", model: "one", baseUrl, maxTokens, revision: "r1" })),
  );
  await p.getByLabel("待检模型").selectOption("two");
  assert.equal(await p.getByText(/收到 7/).count(), 0);
  assert.equal(await p.getByRole("checkbox", { name: /预留 512/ }).isChecked(), false);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
});

test("stopping a check, refreshing a model and entering a token cannot resend the prompt", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 320, height: 780 },
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  p.setDefaultTimeout(12000);
  const baseUrl = "http://127.0.0.1:11434/v1";
  const model = "model-" + "x".repeat(94);
  const sent: string[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  t.after(release);
  await p.route("**/api/**", async (route) => {
    const req = route.request();
    if (!req.url().endsWith("/endpoints"))
      return route.fulfill({ json: { sessions: [], targets: [], promptSets: [], regressions: [] } });
    const endpoints = (revision: string) => [{ baseUrl, service: "ollama", revision, models: [model] }];
    if (req.method() === "GET") return route.fulfill({ json: { endpoints: endpoints("r1") } });
    const body = req.postDataJSON();
    sent.push(body.action ?? "discovery");
    if (sent.length === 1) await hold;
    if (sent.length === 2) return route.fulfill({ status: 401, json: {} });
    if (body.action !== "check") return route.fulfill({ json: { endpoints: endpoints("r2") } });
    return route.fulfill({
      json: { ok: true, check: { status: "confirmed", catalogMs: 0, firstVisibleMs: 250, generationMs: 420 } },
    });
  });
  await p.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
  );
  await p.getByRole("button", { name: "连接本机服务" }).click();
  const panel = p.locator("details.model-probe");
  const summary = panel.locator("summary");
  await summary.press("Enter");
  assert.equal(await panel.locator(".probe-identifier").innerText(), model);
  const check = panel.getByRole("button", { name: "发送测试题" });
  const first = p.waitForRequest((req) => req.url().endsWith("/endpoints") && req.method() === "POST");
  await check.press("Enter");
  await first;
  const stop = panel.getByRole("button", { name: "停止等待" });
  assert.equal(await panel.getByLabel("待检模型").isDisabled(), true);
  await stop.press("Space");
  await panel
    .getByRole("status")
    .getByText(/未确认完成/)
    .waitFor();
  release();
  assert.equal(await check.evaluate((e) => document.activeElement === e), true);
  await summary.press("Enter");
  await summary.getByText("未确认", { exact: true }).waitFor();
  await summary.press("Enter");
  await check.press("Enter");
  const field = p.getByLabel("工作区操作令牌");
  await field.waitFor();
  await p.locator("[data-endpoint] input[type=password]:focus").waitFor();
  await field.fill("fixture");
  await field.press("Enter");
  await check.press("Enter");
  await panel.getByText("0 ms", { exact: true }).waitFor();
  assert.equal(await field.count(), 0);
  assert.deepEqual(sent, ["check", "check", "check"]);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await p.locator("[data-endpoint]").getByRole("button", { name: "刷新", exact: true }).press("Enter");
  await panel.locator("summary").waitFor();
  await panel.getByText("0 ms", { exact: true }).waitFor({ state: "detached" });
  assert.equal(await panel.getAttribute("open"), null);
  assert.deepEqual(sent, ["check", "check", "check", "discovery"]);
});
