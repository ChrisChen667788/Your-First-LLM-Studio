import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { retestFixture } from "./fixtures/retest-history";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openReview, previewAndSave, jumpToAnswer } from "./fixtures/archive-review";

test("4.7–4.9 · saved answer delivery, anonymous counts, filters and exact keyboard jump", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const report = retestFixture(7, false, 2).prior;
  const [a, b] = report.log.results;
  Object.assign(a.samples[0], { ok: false, warning: "private timed out", dispatched: true });
  b.samples[1].outputTruncated = true;
  b.samples[2].outputText = "secret";
  b.samples[12].finishReason = "max_tokens";
  b.samples[13].outputText = "";
  for (const [locale, width, label] of [
    ["en", 320, "Delivery change"],
    ["zh-CN", 1280, "交付变化"],
    ["ja", 780, "回答の変化"],
    ["ko", 390, "응답 변화"],
    ["zh-TW", 1050, "交付變化"],
  ] as const) {
    const { pane, close } = await openReview(browser, report, locale, width);
    const view = pane.locator("[data-delivery-review]");
    assert.ok((await view.innerText()).includes(label));
    assert.doesNotMatch(await view.innerText(), /private|secret|case-|发票|题目[0-9]/);
    await checkAnalysisPanel(pane, "history-delivery-" + locale);
    if (locale === "en") {
      await view.locator("[data-review-next]").press("Enter");
      await view.locator("[data-review-next]").press("Enter");
      assert.equal(await view.locator("[data-review-row]").count(), 4);
      await view.locator("[data-delivery-view]").selectOption("lost");
      assert.equal(await view.locator("[data-review-row]").count(), 2);
      await view.locator("[data-delivery-reason]").selectOption("length");
      assert.equal(await view.locator("[data-review-row]").count(), 1);
      const summary = await previewAndSave(view);
      assert.deepEqual([summary.total, summary.comparable, summary.lost, summary.recovered], [14, 13, 2, 1]);
      await jumpToAnswer(view);
    }
    await close();
  }
});
