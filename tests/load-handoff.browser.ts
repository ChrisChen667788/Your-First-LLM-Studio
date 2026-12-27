import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit, type Locator, type Page } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { interruptedWarmup, loadFixture } from "./fixtures/local-load";
import { parseHandoff } from "../features/benchmark/load-handoff";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload = (data: unknown, name = "hidden-file-name.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(typeof data === "string" ? data : JSON.stringify(data)),
});
async function saved(page: Page, button: Locator) {
  const [download] = await Promise.all([page.waitForEvent("download"), button.press("Enter")]);
  const text = readFileSync(await download.path(), "utf8");
  assert.doesNotMatch(text, /hidden-file-name|modelKey|artifact|darwin|arm64|lm-studio|a{64}|b{64}|MODEL_ID/);
  return parseHandoff(text);
}
test("6.26–27 and 6.32 · keyboard handoff, fresh destination, stale read protection and anonymous counts", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["zh-CN", 1280],
    ["zh-TW", 320],
    ["en", 940],
    ["ja", 420],
    ["ko", 712],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 980 },
      reducedMotion: "reduce",
      colorScheme: width <= 420 ? "dark" : "light",
    });
    page.setDefaultTimeout(14000);
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(new URL("/benchmarks/device-check", base).href, { waitUntil: "domcontentloaded" });
    await page.waitForFunction((value) => document.documentElement.lang === value, locale);
    // Keep clipboard and delayed reads in this fixture page. Never touch the OS clipboard.
    await page.evaluate(`(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (command) => {
            document.documentElement.dataset.copiedCommand = command;
          },
        },
      });
      const original = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if (this.name === "delayed.json")
          await new Promise((resolve) => {
            document.addEventListener("resume-fixture", () => resolve(), { once: true });
            document.documentElement.dataset.pausedRead = "1";
          });
        return original.call(this);
      };
    })()`);
    const panel = page.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const left = panel.locator('[data-slot="0"]');
    await left.setInputFiles(upload(interruptedWarmup()));
    const first = panel.locator('[data-report="0"]');
    const recovery = first.locator("[data-recovery]");
    await recovery.locator("summary").press("Enter");
    const mode = recovery.locator("[data-retry-mode]");
    const save = recovery.locator("[data-retry-save]");
    const full = await saved(page, save);
    assert.ok("mode" in full && full.plan.warmups === 2);
    await mode.selectOption("diagnostic");
    assert.match(await recovery.locator("code").innerText(), /--warmups 0 .*--dry-run$/);
    const minimal = await saved(page, save);
    assert.ok("mode" in minimal && minimal.mode === "diagnostic");
    const reader = panel.locator("[data-load-handoff]");
    await reader.locator("summary").press("Enter");
    const input = reader.locator("[data-handoff-file]");
    await input.setInputFiles(upload(minimal));
    const service = reader.locator("[data-handoff-service]");
    const command = reader.locator("[data-handoff-command]");
    const model = reader.locator("[data-handoff-model]");
    const context = reader.locator("[data-handoff-context]");
    const resources = reader.locator("[data-handoff-resources]");
    const clear = reader.locator("[data-handoff-clear]");
    assert.equal(await service.inputValue(), "");
    await service.selectOption("vllm");
    for (const id of ["/models/Qwen3-4B", "./models/Qwen3-4B"]) {
      await model.fill(id);
      await context.press("Space");
      await resources.press("Space");
      assert.ok((await command.innerText()).includes("vllm " + id + " 8000 --widths 1"));
    }
    await service.selectOption("ollama");
    await model.fill("invalid > old.json");
    await reader.getByRole("alert").waitFor();
    assert.ok(await context.isDisabled());
    await model.fill("test-model:1b");
    await context.press("Space");
    assert.equal(await command.count(), 0);
    await resources.press("Space");
    assert.match(await command.innerText(), /ollama test-model:1b 11434 --widths 1/);
    assert.doesNotMatch(await command.innerText(), /--dry-run|>/);
    await reader.locator("[data-handoff-copy]").press("Enter");
    await reader.locator("[data-handoff-copy-status]").filter({ hasText: /\S/ }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.copiedCommand), await command.innerText());
    // A tall details capture needs room above it for the sticky navigation.
    // Keep the exact narrow width used for interaction and overflow checks.
    if (process.env.ANALYSIS_UI_SCREENSHOTS) {
      const height = await reader.evaluate((node) => node.scrollHeight);
      if (height + 180 > 980) await page.setViewportSize({ width, height: height + 180 });
    }
    await checkAnalysisPanel(reader, "short-handoff-" + locale);
    await service.selectOption("lm-studio");
    assert.equal(await model.inputValue(), "");
    assert.ok(!(await resources.isChecked()));
    assert.equal(await command.count(), 0);
    await model.fill("second");
    await input.setInputFiles(upload({ ...minimal, endpoint: "unexpected" }));
    await reader.getByRole("alert").waitFor();
    assert.equal(await model.inputValue(), "second");
    await clear.press("Enter");
    assert.equal(await service.count(), 0);
    assert.ok(await reader.locator("[data-handoff-open]").evaluate((n) => n === document.activeElement));
    await input.setInputFiles(upload(full, "delayed.json"));
    await page.waitForFunction(() => document.documentElement.dataset.pausedRead === "1");
    await clear.press("Enter");
    await page.evaluate(() => document.dispatchEvent(new Event("resume-fixture")));
    await left.setInputFiles(upload(loadFixture()));
    await recovery.waitFor({ state: "detached" });
    const share = first.locator("[data-count-share]");
    await share.locator("summary").press("Enter");
    const button = share.locator("[data-count-save]");
    const anon = await saved(page, button);
    assert.ok("timing" in anon && !anon.timing);
    await share.locator("[data-count-timing]").press("Space");
    const timed = await saved(page, button);
    assert.ok("timing" in timed && timed.timing);
    assert.equal(await service.count(), 0);
    await input.setInputFiles(upload(timed));
    await reader.locator("[data-count-bands]").waitFor();
    assert.equal(await reader.locator("[data-count-total]").innerText(), "8 / 8 / 0 / 0 / 8");
    assert.equal(await command.count(), 0);
    await checkAnalysisPanel(reader, "short-counts-" + locale);
    await input.setInputFiles(upload({ ...timed, totals: { ...timed.totals, sent: 7 } }));
    await reader.getByRole("alert").waitFor();
    assert.equal(await reader.locator("[data-count-total]").innerText(), "8 / 8 / 0 / 0 / 8");
    await reader.locator("summary").press("Enter");
    await input.waitFor({ state: "detached" });
    await reader.locator("summary").press("Enter");
    await input.waitFor({ state: "attached" });
    assert.equal(await reader.locator("[data-count-readout]").count(), 0);
    assert.doesNotMatch(await reader.innerText(), /hidden-file-name|unexpected|second|a{64}|b{64}/);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
