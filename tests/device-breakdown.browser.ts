import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { chromium } from "playwright";
import { check, options } from "../scripts/local-device-check.mjs";
import { deviceReportText } from "../features/benchmark/device-report-copy";

const upload = (value: unknown) => ({
  name: "fixture.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
});

test("local timing breakdown, keyboard navigation and failed replacement preserve the original window", async t => {
  // The fixture uses a separate, ephemeral loopback server. No model or user archive required.
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const amount = Number(JSON.parse(body).messages[0].content.match(/实付(\d+)元/)[1]);
    res.setHeader("content-type", "application/x-ndjson");
    res.end(JSON.stringify({ model: "fixture", done: true, message: { content: JSON.stringify({ amount: amount + 1 }) } }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const cfg = options(["--base", "http://127.0.0.1:" + address.port, "--model", "fixture", "--levels", "1",
    "--requests", "4", "--windows", "2"])!;
  const { summary, details } = await check(cfg, undefined, () => ({ sensor: "darwin-vm", level: "normal" }));
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const languages = [
    ["zh-CN", "导入自测摘要", 1440], ["en", "Import test summary", 1080], ["ja", "テストの概要を読み込む", 768],
    ["ko", "테스트 요약 가져오기", 390], ["zh-TW", "匯入自測摘要", 320],
  ] as const;
  for (const [locale, label, width] of languages) {
    const page = await browser.newPage({ locale, colorScheme: width < 400 ? "dark" : "light", viewport: { width, height: 830 } });
    const { t: text } = deviceReportText(locale);
    await page.goto(new URL("/benchmarks/device-check", base).href);
    await page.waitForFunction(l => document.documentElement.lang === l, locale);
    await page.getByLabel(label).setInputFiles(upload(summary));
    await page.getByRole("button", { name: text("查看未达标窗口") }).press("Enter");
    assert.equal(await page.getByLabel(text("查看窗口")).inputValue(), "1");
    const input = page.getByLabel(text("导入本机逐题明细"));
    await input.setInputFiles(upload(details));
    const phases = page.getByRole("region", { name: text("分段等待时间") });
    await phases.waitFor();
    await checkAnalysisPanel(phases, "latency-" + locale);
    const replay = page.locator("details.device-budget");
    await replay.locator("summary").press("Enter");
    const deadline = replay.getByLabel(text("试算时限 (ms)"));
    await deadline.fill("0");
    await replay.getByRole("alert").waitFor();
    await replay.getByRole("button", { name: text("恢复初值") }).press("Enter");
    assert.ok(await deadline.evaluate(node => node === document.activeElement));
    assert.equal(await deadline.inputValue(), String(summary.recipe.deadlineMs));
    await replay.getByText(text("无法达到"), { exact: true }).waitFor();
    await checkAnalysisPanel(replay, "deadline-" + locale);
    assert.equal(await phases.locator("tbody tr").count(), 5);
    assert.equal(await phases.getByRole("rowheader").count(), 5);
    assert.equal(await phases.getByRole("columnheader").count(), 5);
    assert.ok(await phases.evaluate(node => node.scrollWidth <= node.clientWidth));
    await page.locator("summary").filter({ hasText: text("逐题时间线与失败原答") }).press("Enter");
    const filter = page.getByLabel(text("逐题筛选"));
    await filter.selectOption("unfinished");
    await page.getByRole("button", { name: text("清除筛选条件") }).press("Enter");
    assert.equal(await filter.inputValue(), "all");
    assert.ok(await filter.evaluate(node => node === document.activeElement));
    await filter.selectOption("wrong");
    await page.getByRole("button", { name: text("定位首个未达标请求") }).press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-index")), "0");
    await page.getByRole("button", { name: text("定位最慢完成项") }).press("Enter");
    assert.ok(await page.locator("tr[data-index]:focus").count());
    await page.keyboard.press("Escape");
    assert.ok(await page.getByRole("button", { name: text("定位最慢完成项") }).evaluate(node => node === document.activeElement));
    await input.setInputFiles(upload({ ...details, modelHash: "0".repeat(64) }));
    await page.getByText(text("请检查明细是否来自同一次运行，计数、时序和配方是否一致。")).waitFor();
    assert.equal(await filter.inputValue(), "wrong");
    assert.equal(await page.getByLabel(text("查看窗口")).inputValue(), "1");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.getByRole("button", { name: text("查看未达标窗口") }).press("Enter");
    await filter.waitFor();
    assert.equal(await filter.inputValue(), "all");
    assert.equal(await page.getByLabel(text("查看窗口")).inputValue(), "0");
    await page.getByRole("button", { name: text("移除明细") }).press("Enter");
    await phases.waitFor({ state: "hidden" });
    assert.equal(await replay.count(), 0);
    assert.ok(await input.evaluate(node => node === document.activeElement));
    if (locale === "zh-CN") {
      // Importing another copy of the same run closes the previous private
      // timeline, even if the receipt ID and recipe digest are unchanged.
      await input.setInputFiles(upload(details));
      await replay.waitFor();
      await page.locator(".device-import.primary input").setInputFiles(upload(summary));
      await replay.waitFor({ state: "detached" });
      assert.equal(await phases.count(), 0);
    }
    await page.close();
  }
});

test("paired windows preserve the measured first text, block unknown source deltas, and omit identifiers when copying", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const url = new URL("/benchmarks/device-check", process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011");
  const fixture = (side: "a" | "b") => JSON.parse(readFileSync("docs/assets/verified-goals-2026-12-13/load-" + side + ".json", "utf8"));
  for (const [locale, width] of [["zh-CN",1440], ["en",1080], ["ja",768], ["ko",390], ["zh-TW",320]] as const) {
    const page = await browser.newPage({ locale, colorScheme: width < 400 ? "light" : "dark", viewport: { width, height: width < 500 ? 1820 : 860 } });
    const { t: text } = deviceReportText(locale);
    // Exercise the manual fallback without touching the user's clipboard.
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {value: undefined}));
    await page.goto(url.href);
    await page.waitForFunction(l => document.documentElement.lang === l, locale);
    const a = fixture("a"), b = fixture("b");
    await page.locator(".device-import.primary input").setInputFiles(upload(a));
    const second = page.locator(".device-import:not(.primary) input");
    await second.setInputFiles(upload(b));
    const panel = page.locator("details.device-paired");
    await panel.locator(":scope > summary").press("Enter");
    await panel.getByRole("button", {name:text("B · 首字最慢")}).press("Enter");
    const select = panel.getByLabel(text("对照窗口"));
    assert.equal(await select.inputValue(), "8");
    const first = panel.locator('[data-metric="first"] td');
    assert.match(await first.nth(1).innerText(), /265\.521/);
    assert.match(await first.last().innerText(), /—/);
    await checkAnalysisPanel(panel, "paired-" + locale);
    await panel.getByRole("button", {name:text("复制本窗数值")}).press("Enter");
    const manual = panel.locator("textarea");
    const copied = await manual.inputValue();
    assert.match(copied, /265\.521/);
    for (const sensitive of [a.runId,b.runId,a.modelHash,b.recipeSha256,a.controller.chip]) assert.ok(!copied.includes(sensitive));
    await select.selectOption("0");
    assert.equal(await manual.count(), 0);
    await page.getByLabel(text("测试来源")).selectOption("protocol");
    await panel.waitFor({state: "hidden"});
    b.recipe.goals.firstP50Ms = 300;
    b.recipeSha256 = createHash("sha256").update(JSON.stringify(b.recipe)).digest("hex");
    await second.setInputFiles(upload(b));
    const diff = page.locator(".device-diff");
    await checkAnalysisPanel(diff, "goal-diff-" + locale);
    assert.deepEqual(await diff.locator("dd").allTextContents(), ["A250 ms", "B300 ms"]);
    assert.equal(await panel.count(), 0);
    await page.close();
  }
});
