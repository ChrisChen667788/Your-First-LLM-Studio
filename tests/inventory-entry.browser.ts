import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const path = "/benchmarks/device-check";
const destination = path + "#inventory";
const locales = [
  ["zh-CN", 1380, "库存报告与补测"],
  ["zh-TW", 520, "庫存報告與補測"],
  ["en", 320, "Inventory reports & retries"],
  ["ja", 390, "在庫レポートと再テスト"],
  ["ko", 768, "재고 보고서 및 재검사"],
] as const;

async function focusedPicker(page: Page) {
  await page.locator("[data-stock-file]:focus").waitFor({ state: "attached" });
  const picker = page.locator("[data-stock-file]");
  assert.equal(await picker.count(), 1);
  assert.ok(await picker.evaluate(input => {
    const rect = input.closest("label")!.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth;
  }));
}

test("inventory shortcut opens the original reader in five locales without launching a task or choosing a file", async t => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width, label] of locales) {
    const page = await browser.newPage({
      locale, viewport: {width, height: 880}, reducedMotion: "reduce", colorScheme: width < 600 ? "dark" : "light",
    });
    page.setDefaultTimeout(15000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("filechooser", () => errors.push("unexpected file chooser"));
    page.on("request", r => {
      if (/inventory-private|\/v1\/chat\/completions|\/api\/generate|\/api\/chat\b/.test(r.url() + (r.postData() ?? ""))) {
        errors.push("unexpected request");
      }
    });
    await page.goto(base + destination);
    await page.waitForFunction(lang => document.documentElement.lang === lang, locale);
    await focusedPicker(page);
    const jump = page.getByRole("link", {name: label, exact: true});
    assert.equal(await jump.getAttribute("href"), destination);
    assert.ok(await page.locator("[data-dual-toggle]").isChecked());
    assert.equal(await page.locator("[data-stock-command],[data-stock-preview]").count(), 0);
    await checkAnalysisPanel(page.locator(".device-header"), "inventory-entry-" + locale);
    const expected = page.locator('[data-jsonl-side="expected"]');
    await expected.fill("inventory-private");
    await page.locator("[data-stock-file]").setInputFiles({
      name:"inventory-private.json", mimeType:"application/json",
      buffer: await readFile("examples/stock-replay/inventory-stopped.json"),
    });
    const preview = page.locator("[data-stock-preview]");
    await preview.waitFor();
    await page.locator("[data-personal-json-check] > summary").press("Enter");
    await jump.press("Enter");
    await focusedPicker(page);
    assert.ok(await preview.isVisible());
    assert.ok(await page.locator("[data-stock-load]").isDisabled());
    assert.equal(await expected.inputValue(), "inventory-private");
    assert.equal(page.url(), base + destination);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("ignore decorated fragments and preserve a single-sheet review on in-page entry", async t => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  await page.goto(base + destination + "?run=1&file=unsafe.json");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.equal(await page.locator("[data-inventory]").count(), 0);
  for (const ancestor of ['[data-load="local-capacity"]', "[data-personal-json-check]", "[data-personal-json-batch]"]) {
    await page.locator(ancestor + " > summary").press("Enter");
  }
  await page.locator("[data-jsonl-example]").press("Enter");
  await page.locator("[data-jsonl-inspect]").press("Enter");
  const results = page.locator("[data-jsonl-results]");
  await results.waitFor();
  const review = await results.innerText();
  await page.locator("[data-inventory-link]").press("Enter");
  await focusedPicker(page);
  assert.equal(page.url(), base + destination);
  assert.equal(await page.locator("[data-dual-toggle]").isChecked(), false);
  assert.equal(await results.innerText(), review);
  assert.equal(await page.locator("[data-stock-command]").count(), 0);
});
