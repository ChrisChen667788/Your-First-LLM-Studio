import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { openDecisionPage,locales } from "./fixtures/decision-page";

const engine=process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium;
const upload=(raw:string)=>({name:"source-a-private.json",mimeType:"application/json",buffer:Buffer.from(raw)});

test("8.16–17 · portable decision counts, bounded readback and keyboard clearing in five languages",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  for(const [locale,width] of locales) {
    const page=await browser.newPage({locale,viewport:{width,height:1000},
      colorScheme:width<=390?"dark":"light",reducedMotion:"reduce"});
    page.setDefaultTimeout(18000);
    const {scene,panel:reader,load,writes,errors,requests}=await openDecisionPage(page);
    const original=await scene.getAttribute("data-verdict");
    await load.press("Enter");
    const panel=reader.locator("[data-decision-summary]");
    const heading=panel.locator(":scope > summary");
    await heading.press("Enter");
    const file=panel.locator("[data-summary-file]");
    const open=panel.locator("[data-summary-open]");
    const save=panel.locator("[data-summary-save]");
    const clear=panel.locator("[data-summary-clear]");
    const changes=panel.locator("[data-summary-changes]");
    const rows=panel.locator("[data-summary-row]");
    await save.waitFor();
    assert.equal(await file.isVisible(),false);
    assert.equal(await rows.count(),15);
    async function download() {
      const [result]=await Promise.all([page.waitForEvent("download"),save.press("Enter")]);
      assert.equal(result.suggestedFilename(),"decision-summary.json");
      return readFile(await result.path(),"utf8");
    }
    const raw=await download();
    const summary=JSON.parse(raw);
    assert.equal(summary.tasks,6);
    assert.doesNotMatch(raw,/private|private-test|case-|source-|\bWork\b|score|prompt|variantKey/i);
    await file.setInputFiles(upload(raw));
    await panel.locator("[data-summary-compare]").waitFor();
    await changes.press("Space");
    assert.equal(await rows.count(),0);
    const comparison={...summary,common:4,priorUnmatched:2,added:2,conditionsChanged:true};
    await file.setInputFiles(upload(JSON.stringify(comparison)));
    await panel.locator("[data-summary-coverage]").waitFor();
    await panel.locator("[data-summary-conditions]").waitFor();
    assert.equal(await changes.isChecked(),false);
    assert.equal(await rows.count(),15);
    await checkAnalysisPanel(panel,"decision-summary-"+locale);
    await changes.press("Space");
    assert.equal(await rows.count(),4);
    assert.equal(await download(),raw,"reading a different summary must not change the exported record");
    for(const [invalid,reason] of [
      [JSON.stringify({...comparison,user:"private-test"}),"format"],
      [JSON.stringify({...comparison,version:55}),"version"],
      [JSON.stringify({...comparison,common:5}),"inconsistent"],
      [" ".repeat(1025),"size"],
    ]) {
      await file.setInputFiles(upload(invalid));
      await panel.locator('[data-summary-issue="'+reason+'"]').waitFor();
      assert.equal(await panel.locator("[data-summary-compare]").count(),0);
      assert.equal(await rows.count(),15);
    }
    assert.doesNotMatch(await panel.innerText(),/source-a-private|private-test|case-0|source-0|private-project/);
    await clear.press("Enter");
    assert.equal(await open.evaluate(e=>e===document.activeElement),true);
    await file.setInputFiles(upload(raw));
    await panel.locator("[data-summary-compare]").waitFor();
    await heading.press("Enter");
    await file.waitFor({state:"detached"});
    await heading.press("Enter");
    await save.waitFor();
    assert.equal(await panel.locator("[data-summary-compare]").count(),0);
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    assert.equal(requests.length,1);
    assert.equal(await scene.getAttribute("data-verdict"),original);
    await page.close();
  }
});
