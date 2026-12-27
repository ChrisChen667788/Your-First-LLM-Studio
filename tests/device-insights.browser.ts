import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit, type Locator } from "playwright";
import { readFileSync } from "node:fs";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { fixtureLoad, legacyLoad } from "./fixtures/device-insights";
import { legacyObservation, shareObservation } from "../features/benchmark/device-replication";
import { deviceReportText } from "../features/benchmark/device-report-copy";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || process.env.BASE_URL || "http://127.0.0.1:3011";
const upload = (data: unknown, n = 0) => ({
  name: "private-" + n + ".json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(data)),
});
const matrix = [
  ["zh-CN", 1320],
  ["zh-TW", 320],
  ["en", 720],
  ["ko", 390],
  ["ja", 980],
] as const;
// Keep the original width and test on the usual viewport first. For a
// full-height capture leave room above long panels for the fixed app bar.
async function inspect(panel: Locator, name: string) {
  const page = panel.page();
  const viewport = page.viewportSize()!;
  const height = await panel.evaluate(node => {
    if (node.scrollWidth > node.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1) {
      throw new Error("Device panel width exceeds the viewport");
    }
    return Math.ceil(node.getBoundingClientRect().height);
  });
  const expand = !!process.env.ANALYSIS_UI_SCREENSHOTS && height + 190 > viewport.height;
  if (expand) await page.setViewportSize({width: viewport.width, height: height + 190});
  try {
    await checkAnalysisPanel(panel, name);
  } finally {
    if (expand) await page.setViewportSize(viewport);
  }
}

test("load planning, fixed and scheduled evidence, redacted sharing, invalid repeats and private state reset", async (testContext) => {
  const engine = process.env.DEVICE_INSIGHTS_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch();
  testContext.after(() => browser.close());
  for (const [locale, width] of matrix) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 850 },
      colorScheme: width < 730 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const { t } = deviceReportText(locale);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(7500);
    await page.goto(new URL("/benchmarks/device-check", base).href);
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const sizing = page.locator('[data-load="sizing"]');
    await sizing.locator("summary").press("Enter");
    const toggles = page.locator(".device-toggles input");
    await toggles.nth(1).check();
    const fields = sizing.locator("select");
    await fields.nth(0).selectOption("100");
    await fields.nth(2).selectOption("0.1");
    await page.locator(".device-terminal [role=alert]").waitFor();
    await fields.nth(2).selectOption("4");
    await fields.nth(3).selectOption("0");
    for (const checkbox of await sizing.locator("input").all()) await checkbox.check();
    const command = page.locator(".device-terminal pre code");
    assert.match(
      await command.innerText(),
      /--levels 1,2 --requests 100 .*--workload control --rate 4 --queue 0 --details timing.json/,
    );
    await inspect(sizing, "device-size-" + locale);
    await sizing.getByRole("button").press("Enter");
    assert.match(await command.innerText(), /--levels 1,2,4 --requests 8 .*--rate 2 --queue 1/);
    const fixture = fixtureLoad();
    const receipt = page.locator(".device-import.primary input");
    await receipt.setInputFiles(upload(fixture));
    const panel = page.locator('[data-load="insights"]');
    await panel.locator("summary").press("Enter");
    const choice = panel.locator("select").first();
    await choice.waitFor();
    await inspect(panel, "load-review-" + locale);
    await choice.selectOption("curve");
    assert.match(await panel.innerText(), /P95/);
    await choice.selectOption("tasks");
    await panel.locator("select").last().selectOption("regressed");
    await panel.getByText("#4 · amount 131", { exact: true }).waitFor();
    await inspect(panel, "load-tasks-" + locale);
    await choice.selectOption("goals");
    const target = panel.locator("input:visible").first();
    await target.fill("0");
    await panel.getByRole("alert").waitFor();
    await panel.getByRole("button", { name: t("恢复初值") }).press("Enter");
    assert.ok(await target.evaluate((el) => el === document.activeElement));
    await target.fill("99");
    await inspect(panel, "load-goals-" + locale);
    await choice.selectOption("arrivals");
    assert.match(await panel.innerText(), /21 \/ 24/);
    await choice.selectOption("repeats");
    const batch = panel.locator("input[type=file]");
    const relabelled = fixtureLoad(2);
    relabelled.runId = fixtureLoad(3).runId;
    relabelled.controller.chip = "Different label";
    await batch.setInputFiles([
      upload(fixtureLoad(2), 2), upload(fixtureLoad(2), 3), upload({}, 4), upload(relabelled, 5),
    ]);
    await panel.getByText("#4", { exact: true }).waitFor();
    await panel.getByRole("status").filter({ hasText: /· 2$/ }).waitFor();
    await inspect(panel, "load-repeats-" + locale);
    await panel.locator("input[type=checkbox]").check();
    await panel.getByRole("status").filter({ hasText: /· 0$/ }).waitFor();
    await choice.selectOption("share");
    const preview = panel.getByRole("textbox");
    assert.deepEqual(JSON.parse(await preview.inputValue()), shareObservation(fixture, false, false));
    const format = panel.locator('select:has(option[value="1"]):has(option[value="2"]):visible');
    const sharing = panel.getByRole("checkbox");
    assert.equal(await format.inputValue(), "2");
    assert.equal(await sharing.count(), 2);
    await format.selectOption("1");
    const legacyText = await preview.inputValue();
    const legacy = JSON.parse(legacyText);
    assert.deepEqual(legacy, legacyObservation(fixture, false, false));
    assert.equal(legacy.schema, "first-llm-studio.device-observation.v1");
    assert.equal(legacy.fixed[0].inFlight, fixture.recipe.levels[0]);
    assert.ok(!("requestedInFlight" in legacy.fixed[0]) && !("windowsComplete" in legacy));
    for (const secret of [
      fixture.runId, fixture.startedAt, fixture.controller.chip!, fixture.modelHash,
      fixture.recipeSha256, fixture.recipe.tasksSha256, fixture.recipe.id, "private-0.json",
    ]) assert.ok(!legacyText.includes(secret));
    assert.doesNotMatch(legacyText, /"(?:publicTask|api|perMinute|slowestMedianMs|digest|prompt|answer)"/);
    await format.selectOption("2");
    const restored = JSON.parse(await preview.inputValue());
    assert.deepEqual(restored, shareObservation(fixture, false, false));
    assert.equal(restored.schema, "first-llm-studio.device-observation.v2");
    assert.equal(restored.fixed[0].reachedWindows, fixture.recipe.windows);
    assert.ok(restored.scheduled && "queueRejections" in restored.scheduled);
    assert.equal(restored.scheduled.queueRejections, 3);
    assert.ok(!(await sharing.first().isChecked()) && !(await sharing.last().isChecked()));
    await sharing.last().check();
    await format.selectOption("1");
    assert.deepEqual(JSON.parse(await preview.inputValue()), legacyObservation(fixture, false, true));
    await format.selectOption("2");
    assert.deepEqual(JSON.parse(await preview.inputValue()), shareObservation(fixture, false, true));
    // Exercise the denied-permission path without touching the system clipboard.
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { async writeText() { throw new DOMException("Denied", "NotAllowedError"); } },
      });
    });
    await panel.getByRole("button").nth(-2).press("Enter");
    await panel.getByText(t("请手动复制"), { exact: true }).waitFor();
    assert.ok(await preview.evaluate(node => {
      const field = node as HTMLTextAreaElement;
      return field.selectionStart === 0 && field.selectionEnd === field.value.length;
    }));
    const download = page.waitForEvent("download");
    await panel.getByRole("button").last().press("Enter");
    const file = await download;
    assert.deepEqual(JSON.parse(readFileSync(await file.path(), "utf8")), shareObservation(fixture, false, true));
    await receipt.setInputFiles(upload(legacyLoad()));
    await preview.waitFor({ state: "detached" });
    await panel.locator("summary").press("Enter");
    await choice.selectOption("tasks");
    await inspect(panel, "load-no-markers-" + locale);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
