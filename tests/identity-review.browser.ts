import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { retestFixture } from "./fixtures/retest-history";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openReview, previewAndSave, jumpToAnswer } from "./fixtures/archive-review";

test("4.17–4.19 · identity drift and independent condition changes without model disclosure", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const report = retestFixture(7, false, 2).prior;
  const [a, b] = report.log.results;
  a.samples[3].runtimeEvidence = undefined;
  for (const [index, sample] of b.samples.entries()) {
    Object.assign(sample.runtimeEvidence!, {
      actualArtifactRevision: index === 13 ? "secret-version" : "private-version",
      actualQuantization: "private-quant",
      effectiveContextWindow: index === 12 ? 2048 : 4096,
    });
  }
  for (const [locale, width, label] of [
    ["zh-CN", 320, "复查条件"],
    ["en", 1280, "Review filter"],
    ["ko", 760, "검토 필터"],
    ["ja", 390, "確認条件"],
    ["zh-TW", 1050, "複查條件"],
  ] as const) {
    const { pane, close } = await openReview(browser, report, locale, width);
    await pane.locator("[data-show-identity]").press("Enter");
    const view = pane.locator("[data-identity-review]");
    await view.waitFor();
    assert.ok((await view.innerText()).includes(label));
    assert.doesNotMatch(await view.innerText(), /private|secret|case-|发票|题目[0-9]/);
    await checkAnalysisPanel(pane, "history-identity-" + locale);
    if (locale === "zh-CN") {
      await view.locator("[data-identity-target]").selectOption("baseline");
      await view.locator("[data-identity-view]").selectOption("none");
      assert.equal(await view.locator("[data-review-row]").count(), 1);
      await view.locator("[data-identity-target]").selectOption("candidate");
      assert.equal(await view.locator("[data-review-row]").count(), 0);
      await view.locator("[data-identity-view]").selectOption("sameName");
      await view.locator("[data-review-next]").press("Enter");
      await view.locator("[data-review-next]").press("Enter");
      assert.equal(await view.locator("[data-review-row]").count(), 4);
      await view.locator("[data-identity-view]").selectOption("conflict");
      assert.equal(await view.locator("[data-review-row]").count(), 1);
      const counts = await previewAndSave(view);
      assert.equal(counts.candidate.flags.sameName, 14);
      assert.equal(counts.candidate.conflicts.context, 1);
      assert.equal(counts.baseline.complete, 0);
      await jumpToAnswer(view);
    }
    await close();
  }
});
