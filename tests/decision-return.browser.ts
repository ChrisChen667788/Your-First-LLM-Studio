import assert from "node:assert/strict";
import test from "node:test";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openDecisionPage,locales } from "./fixtures/decision-page";

const engine=process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium;
test("8.5–9 · replay two linked local reports without revealing task text or changing decisions",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  for(const [locale,width] of locales) {
    const page=await browser.newPage({locale,viewport:{width,height:1024},
      colorScheme:width<=390?"dark":"light",reducedMotion:"reduce"});
    page.setDefaultTimeout(18000);
    const {scene,panel,load,prior,writes,errors,requests}=await openDecisionPage(page);
    const original=await scene.getAttribute("data-verdict");
    assert.equal(requests.length,0);
    prior.session.policy.minGain=.25;
    await load.press("Enter");
    await panel.locator('[data-return-issue="manifest"]').waitFor();
    assert.equal(await panel.locator("[data-return-cell]").count(),0);
    prior.session.policy.minGain=.1;
    await load.press("Enter");
    await panel.locator('[data-return-pattern="policy"]').waitFor();
    assert.deepEqual(requests,Array(2).fill("?id="+prior.session.id));
    for(const kind of ["original","trial"]) assert.equal(await panel.locator('[data-return-cell="'+kind+'"]').count(),2);
    await panel.locator("[data-return-criteria] > summary").press("Enter");
    assert.match(await panel.locator('[data-return-setting="minGain"]').innerText(),/10\s*%\s*→\s*50\s*%/);
    await panel.locator('[data-return-trial="improvement"]').waitFor();
    await panel.locator("[data-return-review] > summary").press("Enter");
    const filter=panel.locator("[data-return-filter]");
    await filter.selectOption("common");
    assert.match(await panel.locator("[data-return-count]").innerText(),/6\s*\/\s*6/);
    assert.equal(await panel.locator("[data-return-row]").count(),6);
    assert.doesNotMatch(await panel.innerText(),/private-test|case-0|source-0|private-project/);
    await checkAnalysisPanel(panel,"decision-return-"+locale);
    await filter.selectOption("added");
    assert.equal(await panel.locator("[data-return-row]").count(),0);
    await filter.selectOption("common");
    await panel.locator("[data-return-queue]").press("Space");
    await panel.locator("[data-return-inspect]").first().press("Enter");
    await page.waitForFunction(()=>document.activeElement?.tagName==="SUMMARY"&&document.activeElement.textContent?.includes("#1"));
    assert.equal(await scene.getAttribute("data-verdict"),original);
    await panel.locator("[data-return-clear]").press("Enter");
    await page.waitForFunction(()=>document.activeElement?.hasAttribute("data-return-load"));
    assert.equal(await panel.locator("[data-return-cell]").count(),0);
    await panel.locator(":scope > summary").press("Enter");
    await load.waitFor({state:"detached"});
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
