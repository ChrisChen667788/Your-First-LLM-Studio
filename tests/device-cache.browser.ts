import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { chromium, webkit } from "playwright";
import type { DeviceRow } from "../features/benchmark/device-breakdown";
import { deviceReportText } from "../features/benchmark/device-report-copy";
import { check, options } from "../scripts/local-device-check.mjs";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const upload = (value: unknown) => ({
  name: "fixture.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)),
});

test("cache coverage distinguishes missing data from misses, filters equal lengths and exports only aggregates", async t => {
  const model = "cache-fixture-private";
  const marker = "private-answer-canary";
  let call = 0;
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const amount = Number(JSON.parse(body).messages[0].content.match(/实付(\d+)元/)[1]);
    res.setHeader("content-type", "application/x-ndjson");
    // Preserve a deliberately failed answer so the privacy check has something to catch.
    res.end(JSON.stringify({
      model, done: true, prompt_eval_count: call++ % 6 < 4 ? 32 : 64,
      message: { content: JSON.stringify({ amount: amount + 1, private: marker }) },
    }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const cfg = options(["--base", "http://127.0.0.1:" + address.port, "--model", model,
    "--levels", "1", "--requests", "6", "--windows", "2"])!;
  const { summary, details } = await check({ ...cfg, keepAnswers: true }, undefined,
    () => ({ sensor: "darwin-vm", level: "normal" }));
  const stages = details.stages as { rows: DeviceRow[] }[];
  assert.equal(stages.length, 2);
  for (const { rows } of stages) {
    assert.equal(rows.length, 6);
    for (const [length, cached] of [[32, [0,16,32,null]], [64,[0,16]]] as const) {
      const group = rows.filter(row => row.promptTokens === length);
      assert.equal(group.length, cached.length);
      group.forEach((row, index) => {
        assert.ok(row.answer?.includes(marker));
        row.cachedTokens = cached[index];
      });
    }
  }

  const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://localhost:3011";
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, label, width] of [
    ["zh-CN", "导入自测摘要", 1440], ["en", "Import test summary", 1080], ["ja", "テストの概要を読み込む", 768],
    ["ko", "테스트 요약 가져오기", 390], ["zh-TW", "匯入自測摘要", 320],
  ] as const) {
    const page = await browser.newPage({
      locale, reducedMotion: "reduce", colorScheme: width < 400 ? "dark" : "light", viewport: { width, height: 980 },
    });
    const { t: text } = deviceReportText(locale);
    await page.goto(new URL("/benchmarks/device-check", base).href);
    await page.waitForFunction(l => document.documentElement.lang === l, locale);
    await page.getByLabel(label).setInputFiles(upload(summary));
    await page.getByRole("button", { name: text("查看未达标窗口") }).press("Enter");
    const panel = page.locator("details[data-cache-window]");
    assert.equal(await panel.count(), 0);
    const input = page.getByLabel(text("导入本机逐题明细"));
    await input.setInputFiles(upload(details));
    await panel.locator(":scope > summary").press("Enter");
    await panel.locator("[data-cache-known]").filter({ hasText: /5\s*\/\s*6/ }).waitFor();
    if (process.env.ANALYSIS_UI_SCREENSHOTS) {
      const height = await panel.evaluate(node => node.scrollHeight);
      if (height > 980) await page.setViewportSize({ width, height: height + 100 });
    }
    await checkAnalysisPanel(panel, "device-cache-" + locale);
    const colors = await panel.locator("[data-cache-scale] span").evaluateAll(nodes =>
      nodes.map(node => getComputedStyle(node).backgroundColor));
    assert.equal(new Set(colors).size, 4);
    assert.ok(!colors.includes("rgba(0, 0, 0, 0)"));
    const length = panel.locator("[data-cache-length]");
    const slice = panel.locator("[data-cache-slice]");
    // 3.38.1 Pairs must be recomputed, even when the whole-window filter has not changed.
    assert.deepEqual(await length.locator("option").allTextContents(), ["32", "64"]);
    const sampleCounts = () => panel.locator("dd").evaluateAll(items => items
      .map(item => item.textContent?.match(/n=(\d+)/)?.[1])
      .filter(Boolean));
    for (const [value, hit] of [["32", "2"], ["64", "1"], ["32", "2"]] as const) {
      await length.selectOption(value);
      assert.equal(await length.inputValue(), value);
      const counts = await sampleCounts();
      assert.equal(counts.length, 4);
      assert.equal(counts[1], hit, "hit count for total wait");
      assert.equal(counts[3], "1", "miss count for total wait");
    }
    for (const [mode, count] of [
      ["all", 6], ["hit", 3], ["miss", 2], ["full", 1], ["unknown", 1], ["partial", 2],
    ] as const) {
      await slice.selectOption(mode);
      await panel.locator("[data-cache-count]").filter({ hasText: new RegExp(count + "\\s*/\\s*6") }).waitFor();
      assert.equal(await slice.inputValue(), mode);
      assert.equal(await length.inputValue(), "32");
    }
    await panel.locator("[data-cache-preview] summary").press("Enter");
    const [download] = await Promise.all([
      page.waitForEvent("download"), panel.locator("[data-export-cache]").press("Enter"),
    ]);
    const contents = readFileSync(await download.path(), "utf8");
    assert.equal(JSON.parse(contents).known, 5);
    assert.equal(JSON.parse(contents).schema, "first-llm-studio.prompt-cache.v1");
    for (const secret of [marker, model, summary.runId, summary.modelHash, summary.recipeSha256, summary.recipe.tasksSha256]) {
      assert.ok(!contents.includes(secret), "cache export leaked fixture data");
    }
    assert.doesNotMatch(contents, /https?:\/\/|127\.0\.0\.1|"(?:answer|prompt|model|modelHash|runId|recipeSha256|tasksSha256|index|indices|requestIds?|sampleIds?|rowIds?|caseIds?|sampleIndex|itemIds?|url|endpoint)"\s*:/i);
    // 3.39.2 An unrelated replacement cannot clear or relabel the accepted rows.
    await length.selectOption("64");
    const oldCounts = await sampleCounts();
    const oldPreview = await panel.locator("[data-cache-preview] pre").textContent();
    await input.setInputFiles(upload({...details, runId: "other-run"}));
    const retained = page.getByRole("alert").getByText(text("仍显示上次导入的明细。"));
    await retained.waitFor();
    assert.equal(await length.inputValue(), "64");
    assert.equal(await slice.inputValue(), "partial");
    assert.deepEqual(await sampleCounts(), oldCounts);
    assert.equal(await panel.locator("[data-cache-preview] pre").textContent(), oldPreview);
    await input.setInputFiles(upload(details));
    await retained.waitFor({ state:"detached" });
    await length.waitFor({ state: "detached" });
    await panel.locator(":scope > summary").press("Enter");
    await length.waitFor();
    assert.equal(await length.inputValue(),"32");
    assert.equal(await slice.inputValue(),"all");
    await slice.selectOption("full");
    const windowChoice = page.getByLabel(text("查看窗口"));
    const other = (await windowChoice.inputValue()) === "0" ? "1" : "0";
    await windowChoice.selectOption(other);
    await panel.locator(":scope > summary").press("Enter");
    await panel.locator("[data-cache-slice]").waitFor();
    assert.equal(await panel.locator("[data-cache-slice]").inputValue(), "all");
    if (other !== "1") {
      await windowChoice.selectOption("1");
      await panel.locator(":scope > summary").press("Enter");
    }
    const review = panel.locator("[data-cache-review]");
    await review.locator("summary").press("Enter");
    const focus = review.locator("[data-cache-focus]");
    const reference = review.locator("[data-cache-reference]");
    const items = review.locator("li");
    await focus.selectOption("missingCache");
    assert.equal(await items.count(), 1);
    await reference.selectOption("0");
    assert.equal(await focus.inputValue(), "all");
    assert.equal(await items.count(), 6);
    await focus.selectOption("unknown");
    assert.equal(await items.count(), 1);
    assert.ok(!(await review.innerText()).includes(marker));
    await focus.selectOption("fixed");
    assert.equal(await items.count(), 5);
    await checkAnalysisPanel(review, "cache-pair-" + locale);
    await windowChoice.selectOption("0");
    await panel.locator(":scope > summary").press("Enter");
    await review.locator("summary").press("Enter");
    await reference.waitFor();
    assert.equal(await reference.locator("option").count(), 1);
    assert.equal(await focus.inputValue(), "all");
    await page.getByRole("button", { name: text("移除明细") }).press("Enter");
    await panel.waitFor({ state: "detached" });
    assert.equal(await panel.count(), 0);
    assert.ok(await input.evaluate(node => node === document.activeElement));
    await page.close();
  }
});
