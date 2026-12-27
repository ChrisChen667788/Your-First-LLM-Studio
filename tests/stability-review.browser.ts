import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { retestFixture } from "./fixtures/retest-history";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openReview, previewAndSave, jumpToAnswer } from "./fixtures/archive-review";

test("4.25–4.29 · repeat stability, explicit retest list, keyboard jump and count-only handoff", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const report = retestFixture(7, false, 2).next;
  const item = report.session.plan.selected.find((row) => row.caseId === "case-4")!;
  const scope = report.session.plan.input.pack.scope;
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1200],
    ["ja", 730],
    ["ko", 390],
    ["zh-TW", 1050],
  ] as const) {
    const { page, pane, close } = await openReview(browser, report, locale, width);
    await pane.locator("[data-show-stability]").press("Enter");
    const view = pane.locator("[data-stability-review]");
    await view.waitFor();
    await view.locator("[data-stability-view]").selectOption("flip");
    assert.equal(await view.locator("[data-stability-task]").count(), 1);
    await checkAnalysisPanel(pane, "repeat-stability-" + locale);
    assert.doesNotMatch(await view.innerText(), /case-|source-|发票|题目[0-9]/);
    if (locale === "en") {
      let active = false,
        exists = false,
        fail = true;
      const commands: string[] = [];
      await page.route("**/api/benchmarks/regressions", (route) => {
        const req = route.request();
        if (fail) {
          fail = false;
          return route.fulfill({ status: 503, json: { error: "private" } });
        }
        if (req.method() === "POST") {
          const data = req.postDataJSON();
          commands.push(data.action);
          if (data.action === "benchmark") {
            active = true;
            exists = true;
            return route.fulfill({ json: { id: "saved", scope, active: true, inferredCalls: 0 } });
          }
          active = data.active;
        }
        return route.fulfill({ json: { regressions: exists ? [{ id: "saved", item, active, scope }] : [] } });
      });
      await view.locator("[data-load-retests]").press("Enter");
      await view.getByRole("alert").waitFor();
      assert.doesNotMatch(await view.innerText(), /private/);
      await view.locator("[data-load-retests]").press("Enter");
      const toggle = view.locator("[data-retest-toggle]");
      await toggle.press("Enter");
      await view.getByRole("button", { name: /Disable retest/ }).waitFor();
      await toggle.press("Enter");
      await view.getByRole("button", { name: /Include in next retest/ }).waitFor();
      assert.equal(active, false);
      assert.deepEqual(commands, ["benchmark", "active"]);
      await view.locator("[data-stability-view]").selectOption("failed");
      const feedback = await previewAndSave(view);
      assert.equal(feedback.flippedTasks, 1);
      assert.equal(feedback.tasks, 7);
      await view.locator("[data-stability-settings]").press("Enter");
      await page.locator("#sampling-review[open]").waitFor();
      assert.equal(new URL(page.url()).hash, "#sampling-review");
      await jumpToAnswer(view);
      const other = await browser.newPage({
        viewport: { width: 390, height: 1100 },
        locale: "en",
        colorScheme: "light",
      });
      await other.route("**/api/**", (route) =>
        route.fulfill({ json: { sessions: [], regressions: [], targets: [], promptSets: [], variants: {}, destinations: {} } }),
      );
      await other.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011") + "/benchmarks/upgrade");
      await other.waitForFunction(() => document.documentElement.lang === "en");
      const section = other.locator("[data-stability-feedback]");
      await section.locator(":scope > summary").press("Enter");
      const picker = section.locator("input[type=file]");
      const upload = (data: object) =>
        picker.setInputFiles({
          name: "counts.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(data)),
        });
      await upload(feedback);
      await section.locator("[data-stability-counts]").waitFor();
      await checkAnalysisPanel(section, "repeat-counts-import");
      await upload({ ...feedback, name: "secret" });
      await section.getByRole("alert").waitFor();
      assert.doesNotMatch(await section.innerText(), /secret/);
      assert.equal(await section.locator("[data-stability-counts]").count(), 1);
      await section.locator(":scope > summary").press("Enter");
      await section.locator("[data-stability-counts]").waitFor({ state: "detached" });
      await other.close();
    }
    await close();
  }
});
