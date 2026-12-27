import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("reply check compares delivery in five locales and clears both sides on close", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1300],
    ["zh-TW", 460],
    ["ja", 1100],
    ["ko", 720],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1000 },
      colorScheme: width < 800 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(14500);
    const errors: string[] = [];
    page.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    await page.route("**/api/**", (route) => {
      const req = route.request();
      if (req.method() !== "GET" || /LOCAL_INPUT_42/i.test(req.url())) errors.push("dispatched");
      return route.fulfill({
        json: {
          ok: true,
          sessions: [],
          targets: [],
          promptSets: [],
          regressions: [],
          variants: {},
          destinations: {},
        },
      });
    });
    await page.goto(base + "/benchmarks/upgrade");
    await page.waitForFunction((l) => document.documentElement.lang === l, locale);
    const panel = page.locator("#response-check");
    const summary = panel.locator("summary").first();
    await summary.press("Enter");
    const a = panel.locator("textarea").first();
    const b = panel.locator("textarea").last();
    const action = (name: string) => panel.locator("[data-" + name + "]").press("Enter");
    const expectResult = (key: string) => panel.locator('[data-delivery="' + key + '"]').waitFor();
    await action("sample");
    await expectResult("fixed");
    await page.setViewportSize({ width, height: Math.ceil(await panel.evaluate((n) => n.scrollHeight)) + 420 });
    await checkAnalysisPanel(panel, "response-" + locale);
    const initial = await a.inputValue();
    await a.fill("字".repeat(45000));
    await panel.getByRole("alert").waitFor();
    assert.equal(await a.inputValue(), initial);
    await action("swap");
    await expectResult("lost");
    await b.fill("LOCAL_INPUT_42");
    await expectResult("unknown");
    await action("sample");
    await action("cancel");
    assert.equal(await b.inputValue(), "LOCAL_INPUT_42");
    await action("reset");
    await action("replace");
    await expectResult("empty");
    await a.fill('{"message":{"content":"LOCAL_INPUT_42"},"done":true,"done_reason":"length"}');
    await expectResult("single");
    assert.equal(await panel.locator('[data-body="text"]').count(), 1);
    await summary.press("Enter");
    await a.waitFor({ state: "detached" });
    await summary.press("Enter");
    await expectResult("empty");
    assert.equal(await a.inputValue(), "");
    assert.equal(await b.inputValue(), "");
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes("LOCAL_INPUT_42")), false);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
