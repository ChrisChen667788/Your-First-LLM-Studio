import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { whole } from "./fixtures/whole-delivery";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

async function reveal(locator: Locator) {
  await locator.waitFor({ state: "attached" });
  const ancestors = locator.locator("xpath=ancestor::details");
  for (let i = 0; i < (await ancestors.count()); i++) {
    const box = ancestors.nth(i);
    if ((await box.getAttribute("open")) === null) await box.locator(":scope > summary").press("Enter");
  }
}
async function offsets(area: Locator) {
  return area.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd]);
}
test("9.339 · 47 · keyboard navigation selects the second occurrence, returns to its decision and releases the answer", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const names = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 180000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1440, height: 960 },
        reducedMotion: "reduce",
        serviceWorkers: "block",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(30000);
      const errors = await openSession(page, locale);
      const w = whole(page);
      await w.demo();
      await w.confirmed();
      await w.source();
      await w.answers();
      await w.enter("mv-open");
      await w.space("mv-authorize");
      await w.enter("st-open");
      await w.enter("st-demo");
      await w.get("st-report").waitFor();
      await w.details("sj-open");
      await w.enter("sj-freeze");
      await w.get("sj-open").locator("h4:focus").waitFor();
      const body = "X: 12 kg\n12 kg";
      const opposite = "UNSELECTED_SIDE";
      await w.get("sj-answer=a").fill(body);
      await w.get("sj-answer=b").fill(opposite);
      await w.enter("fd-open=a");
      await w.space("fd-consent");
      await w.enter("fd-use");
      const panel = w.get("fe-editor");
      await panel.waitFor();
      assert.doesNotMatch(await panel.innerText(), /UNSELECTED_SIDE/);
      await w.value("fe-ending", "truncated");
      await w.get("fe-note=truncated").waitFor();
      await w.value("fe-ending", "complete");
      const raw = w.get("fe-raw");
      assert.equal(await raw.inputValue(), body);
      names.add(await w.get("fe-add").innerText());
      await raw.press("ControlOrMeta+a");
      assert.deepEqual(await offsets(raw), [0, body.length]);
      await w.enter("fe-add");
      const area = w.get("fe-area");
      await page.locator("[data-fe-area]:focus").waitFor();
      await area.press("ControlOrMeta+a");
      await area.press("ArrowRight");
      for (let n = 0; n < 5; n++) await area.press("Shift+ArrowLeft");
      const expected = [body.lastIndexOf("12"), body.length];
      assert.deepEqual(await offsets(area), expected);
      await w.enter("fe-mark");
      const layer = page.locator("[data-fe-layer]:focus");
      await layer.waitFor();
      const id = (await layer.getAttribute("data-fe-layer"))!;
      await w.value("fe-layer", "nested");
      await w.value("fe-use", "quote");
      await w.value("fe-polarity", "affirm");
      await checkAnalysisPanel(panel, locale + "-finding-editor");
      await page.setViewportSize({ width: 320, height: 860 });
      // Measure once after the resize has painted, then again after the tall panel capture.
      const width = await page.evaluate(async () => {
        await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        return [window.innerWidth, document.documentElement.scrollWidth];
      });
      assert.equal(width[0], 320);
      assert.ok(width[1] <= 321, locale + " before capture " + width.join("/"));
      await checkAnalysisPanel(panel, locale + "-finding-editor-narrow");
      const jump = page.locator('[data-fd-jump="' + id + '"]').first();
      await reveal(jump);
      await jump.press("Enter");
      await page.locator("[data-fe-area]:focus").waitFor();
      assert.deepEqual(await offsets(area), expected);
      await w.enter("fe-back");
      await page.locator('[data-fd-jump="' + id + '"]:focus').waitFor();
      await w.enter("fd-purge");
      await page.locator("[data-fd-heading]:focus").waitFor();
      assert.equal(await page.locator("[data-fe-area],[data-fe-entry],[data-fe-context]").count(), 0);
      await w.enter("fd-close");
      await page.locator("[data-fd-open=a]:focus").waitFor();
      assert.equal(await w.get("sj-answer=a").inputValue(), "");
      assert.equal(await w.get("sj-answer=b").inputValue(), opposite);
      assert.deepEqual([...w.send, ...errors], []);
    });
  assert.equal(names.size, APP_LOCALES.length);
});
