import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { check, options } from "../scripts/local-device-check.mjs";
import { deviceReportText } from "../features/benchmark/device-report-copy";
import { parseDeviceReceipt } from "../features/benchmark/device-receipt";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
const upload = (value: unknown) => ({
  name: "fixture.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(value)),
});

test("interrupted window review, strict first request, count-only download and a separate repeat", async (t) => {
  const model = "feedback-private-fixture";
  const controller = new AbortController();
  let count = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    if (++count === 6) {
      controller.abort();
      res.end();
      return;
    }
    const amount = Number(JSON.parse(body).messages[0].content.match(/实付(\d+)元/)[1]);
    res.setHeader("content-type", "application/x-ndjson");
    res.end(
      JSON.stringify({
        model,
        done: true,
        prompt_eval_count: 32,
        prompt_eval_cached_count: 0,
        message: { content: JSON.stringify({ amount }) },
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const cfg = options([
    "--base",
    "http://127.0.0.1:" + addr.port,
    "--model",
    model,
    "--levels",
    "1,2",
    "--windows",
    "2",
    "--requests",
    "4",
  ])!;
  const sensor = () => ({ sensor: "darwin-vm", level: "normal" }) as const;
  const a = await check(cfg, controller.signal, sensor);
  const b = await check(cfg, undefined, sensor);
  for (const run of [a, b]) await parseDeviceReceipt(new File([JSON.stringify(run.summary)], "receipt.json"));
  assert.equal(a.summary.stopped, "cancelled");
  assert.equal(b.summary.stopped, null);
  assert.equal(a.summary.stages.length, 2);
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, label, second, width] of [
    ["zh-CN", "导入自测摘要", "导入第二份对照", 1440],
    ["en", "Import test summary", "Import second summary", 1050],
    ["zh-TW", "匯入自測摘要", "匯入第二份對照", 320],
    ["ja", "テストの概要を読み込む", "比較用の概要を読み込む", 730],
    ["ko", "테스트 요약 가져오기", "비교할 요약 가져오기", 390],
  ] as const) {
    const { t: text } = deviceReportText(locale);
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1120 },
      colorScheme: width < 500 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14000);
    await page.goto(new URL("/benchmarks/device-check", base).href);
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    await page.getByLabel(label).setInputFiles(upload(a.summary));
    const panel = page.locator("[data-recovery]");
    await panel.locator(":scope > summary").press("Enter");
    const counts = panel.locator("[data-recovery-count]");
    await counts.first().waitFor();
    assert.deepEqual(await counts.allTextContents(), ["4", "1", "3", "8"]);
    assert.equal(await page.locator(".device-result .device-metrics dd").first().innerText(), "16");
    const unstarted=panel.locator('[data-recovery-slot="2"]');
    assert.ok(await unstarted.isDisabled());
    assert.ok((await unstarted.innerText()).includes(text("目标并发 {0}",2)));
    assert.equal(await panel.locator("[data-window-evidence]").count(), 0);
    await panel.locator('[data-recovery-slot="0"]').press("Enter");
    await panel.locator("[data-window-evidence]").waitFor();
    await page.getByLabel(text("导入本机逐题明细")).setInputFiles(upload(a.details));
    await panel.locator("[data-startup-review] summary").press("Enter");
    await panel.locator("[data-startup-delta]").waitFor();
    if (process.env.ANALYSIS_UI_SCREENSHOTS)
      await page.setViewportSize({ width, height: Math.ceil(await panel.evaluate((el) => el.scrollHeight)) + 430 });
    await checkAnalysisPanel(panel, "recovery-window-" + locale);
    await panel.locator("[data-stop-window]").press("Enter");
    const choice = page.getByLabel(text("查看窗口"));
    assert.equal(await choice.inputValue(), "1");
    assert.ok(await choice.evaluate((n) => n === document.activeElement));
    assert.equal(await page.locator("[data-cache-window]").count(), 0);
    await panel.locator("[data-review-share] summary").press("Enter");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      panel.locator("[data-review-share] button").press("Enter"),
    ]);
    const result = readFileSync(await download.path(), "utf8");
    assert.equal(JSON.parse(result).windows[1].state, "partial");
    for (const secret of [a.summary.runId, a.summary.modelHash, model]) assert.ok(!result.includes(secret));
    await page.getByLabel(second).setInputFiles(upload(b.summary));
    const pair = page.locator("[data-recovery-pair]");
    await pair.locator(":scope > summary").press("Enter");
    await pair.locator("[data-paired-count]").first().waitFor();
    assert.deepEqual(await pair.locator("[data-paired-count]").allTextContents(), ["1", "0", "3"]);
    const side = pair.locator('[data-pair-side="B"]');
    await side.locator("input").setInputFiles(upload(b.details));
    await side.locator("[data-open-requests]").press("Enter");
    assert.ok(await side.locator("ol").evaluate((n) => n === document.activeElement));
    await side.locator("input").setInputFiles(upload(a.details));
    await side.getByRole("alert").waitFor();
    assert.equal(await side.locator("li").count(), 4);
    await pair.locator('[data-paired-slot="2.fixed.2"]').press("Enter");
    if (process.env.ANALYSIS_UI_SCREENSHOTS)
      await page.setViewportSize({ width, height: Math.ceil(await pair.evaluate((el) => el.scrollHeight)) + 430 });
    await checkAnalysisPanel(pair, "recovery-pair-" + locale);
    await pair.locator(":scope > summary").press("Enter");
    await pair.locator("ol").waitFor({ state: "detached" });
    await page.close();
  }
});
