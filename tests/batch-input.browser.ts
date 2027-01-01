import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { whole, sourcePages } from "./fixtures/whole-delivery";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.300–307 · a rejected page changes the decision without hiding the defect", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1500, height: 965 },
    deviceScaleFactor: 1.5,
    serviceWorkers: "block",
    reducedMotion: "reduce",
    colorScheme: "light",
  });
  page.setDefaultTimeout(18000);
  const errors = await openSession(page, "zh-CN");
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.enter('batch-open="0"');
  assert.doesNotMatch(await w.get("batch-desk").innerText(), /0014|乙仓/);
  await w.enter("batch-close");
  await page.locator('[data-batch-open="0"]:focus').waitFor();
  const select = async (second: string) => {
    await w.get("bscope-text=p1").fill(sourcePages[0]);
    await w.enter("bscope-add");
    await w.get("bscope-text=p2").fill(second);
    await w.space("bscope-complete");
    await w.space("bscope-consent");
    await w.enter("bscope-apply");
  };
  await w.enter('batch-open="0"');
  await w.enter("batch-start");
  await select(sourcePages[1]);
  await w.details("batch-required");
  await w.space("batch-critical=p2r1");
  await w.enter("batch-freeze");
  await w.answers();
  const result = w.get("batch-result");
  assert.equal(await result.getAttribute("data-decision"), "block");
  await checkAnalysisPanel(result, "zh-CN-whole");
  await w.enter("batch-problems");
  await w.value("batch-page", "p1");
  assert.equal(await w.get("batch-fix=b-br3").count(), 1);
  assert.equal(await w.get("batch-fix=b-p2r1").count(), 0);
  await w.value("batch-page", "");
  await w.space("batch-critical-only");
  assert.equal(await w.get("batch-fix").count(), 1);
  await w.enter("batch-fix=b-p2r1");
  assert.match(await w.get("batch-local").innerText(), /38 kg/);
  await w.enter("batch-back-row");
  await w.enter("batch-return");
  await w.enter("batch-edit");
  const side = w.get("batch-side=b");
  await side.locator("[data-bt-stages]>summary").press("Enter");
  await side.locator("[data-bt-receipt]").selectOption("rejected");
  await side.locator("[data-bt-refused]").fill("p2");
  await side.locator("[data-bt-stage=actual]").fill("p1r1 p1r2");
  await w.space("batch-equal");
  await w.enter("batch-compare");
  assert.equal(await result.getAttribute("data-decision"), "supply");
  assert.equal(await w.get("batch-missing=b").innerText(), "1");
  assert.match(await w.get("batch-subset").innerText(), /2 \/ 2.*2 \/ 2/);
  await w.value("batch-plan", "rerun");
  assert.match(await w.get("batch-requests").innerText(), /1/);
  await w.enter("batch-revise");
  await w.value("batch-mode", "summary");
  await w.enter("batch-reselect");
  await select(sourcePages[1].replace("0014,", "0016,"));
  await w.details("batch-history");
  const delta = await w.get("batch-history").locator("p").allTextContents();
  assert.match(delta[0], /0014/);
  assert.match(delta[1], /0016/);
  await w.enter("batch-freeze");
  assert.equal(await w.get("batch-answer=b").inputValue(), "");
  assert.ok(await w.get("batch-compare").isDisabled());
  await w.enter("batch-close");
  assert.deepEqual([...errors, ...w.send], []);
});
