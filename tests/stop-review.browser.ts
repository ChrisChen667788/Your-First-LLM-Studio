import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { returnVisit, stopFixture } from "./fixtures/recovery-visit";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3461";
const upload = (data: unknown) => ({
  name: "private-file.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;

test("interruption disclosure separates repeated patterns from independent devices; checklist survives a reopen", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const { a } = stopFixture();
  for (const [locale, label, width] of [
    ["zh-CN", "导入自测摘要", 1280],
    ["en", "Import test summary", 320],
    ["ja", "テストの概要を読み込む", 1060],
    ["ko", "테스트 요약 가져오기", 520],
    ["zh-TW", "匯入自測摘要", 390],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1270 },
      colorScheme: width < 600 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14500);
    await page.goto(base + "/benchmarks/device-check");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    await page.getByLabel(label).setInputFiles(upload(a));
    const block = page.locator('[data-load="insights"]');
    await block.locator("summary").first().press("Enter");
    const menu = block.locator("select").first();
    await menu.selectOption("interruptions");
    const panel = block.locator("[data-stop-review]");
    const raw = JSON.parse(await panel.locator("pre").innerText());
    assert.equal(raw.elapsedSeconds, undefined);
    assert.equal(raw.cause, "pressure");
    await panel.getByRole("checkbox").first().check();
    const down = page.waitForEvent("download");
    await panel.locator("[data-save-stop]").press("Enter");
    const json = await readFile(await (await down).path(), "utf8");
    const timed = JSON.parse(json);
    assert.equal(timed.elapsedSeconds, 45);
    assert.ok(!json.includes(a.runId) && !json.includes("private"));
    const files = panel.locator("[data-stop-files]");
    await files.setInputFiles([upload(raw), upload(timed)]);
    await panel.locator("[data-stop-result]").filter({ hasText: "1 / 2" }).waitFor();
    const list = panel.locator("details").first();
    await list.locator("summary").press("Enter");
    await list.getByRole("checkbox").first().check();
    await list.locator('[data-list-action="save"]').press("Enter");
    await checkAnalysisPanel(block, "stops-" + locale);
    await menu.selectOption("coverage");
    await panel.waitFor({ state: "detached" });
    await menu.selectOption("interruptions");
    await list.locator("summary").press("Enter");
    await list.locator('[data-list-action="read"]').press("Enter");
    assert.ok(await list.getByRole("checkbox").first().isChecked());
    await list.locator('[data-list-action="remove"]').press("Enter");
    assert.equal(await list.getByRole("checkbox").first().isChecked(), false);
    await files.setInputFiles([upload(raw), upload(a)]);
    await panel.getByRole("alert").waitFor();
    assert.equal(await panel.locator("[data-stop-result]").count(), 0);
    await page.close();
  }
});
test("voluntary interruption link, explicit consent and reviewer confirmation gate the retry counterfactual", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 420, height: 1480 } });
  page.setDefaultTimeout(15000);
  await page.goto(base + "/benchmarks/upgrade");
  const form = page.locator("details").filter({ has: page.getByText("记录第二次换模", { exact: true }) });
  await form.locator("summary").first().click();
  await form.getByLabel("导入一份首次或复访记录").setInputFiles(upload(returnVisit()));
  const section = form.locator("[data-return-stop]");
  await section.locator("summary").click();
  await section.locator("input[type=file]").waitFor();
  const { a, b } = stopFixture();
  await section.locator("input[type=file]").setInputFiles([a, b, b].map(upload));
  await section.getByRole("checkbox").press("Space");
  assert.ok(await section.getByRole("checkbox").isChecked());
  const down = page.waitForEvent("download");
  await form.getByRole("button", { name: "导出复访记录" }).click();
  const text = await readFile(await (await down).path(), "utf8");
  assert.ok(!text.includes(a.runId) && !text.includes(b.runId) && !text.includes(a.modelHash));
  const rec = JSON.parse(text);
  assert.deepEqual(rec.interruption, { cause: "pressure", retries: 1 });
  const records = [rec, rec, ...Array.from({ length: 4 }, () => returnVisit("declined"))];
  const uploadBatch = form.getByLabel("汇总首次与复访记录");
  await uploadBatch.setInputFiles(records.slice(0, 5).map(upload));
  const summary = form.locator("[data-interruption-counts]");
  await summary.waitFor();
  const effect = summary.locator("[data-repeat-effect]");
  assert.equal(await effect.count(), 0);
  await uploadBatch.setInputFiles(records.map(upload));
  const reviewed = form.locator("[data-opportunity-review] input");
  await reviewed.first().waitFor();
  assert.ok(await form.getByRole("status").getByRole("checkbox").isDisabled());
  for (const entry of await reviewed.all()) await entry.check();
  await form.getByRole("status").getByRole("checkbox").check();
  await effect.waitFor();
  assert.match(await effect.innerText(), /33.3%.*20.0%/);
  await checkAnalysisPanel(summary, "opportunity-retries");
  await form.getByRole("status").getByRole("checkbox").uncheck();
  assert.equal(await effect.count(), 0);
});
