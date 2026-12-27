import test from "node:test";
import assert from "node:assert/strict";
import {chromium,webkit} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";
const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

test("8.29 · from two tied scores to a regression, keyboard and double-size layout", async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const locale of ["zh-CN","en","ja","ko","zh-TW"]){
    const p=await browser.newPage({locale,colorScheme:"dark",viewport:{width:1280,height:1650},reducedMotion:"reduce"});
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    // CSS zoom exercises layout at 2x, not an OS magnifier or screen reader.
    await p.addStyleTag({content:"html { zoom: 2 }"});
    for(const selector of ['[data-load="local-capacity"]','[data-personal-json-check]','[data-personal-json-batch]'])
      await p.locator(selector+" > summary").press("Enter");
    await p.locator("[data-dual-toggle]").press("Space");
    await p.locator("[data-jsonl-example]").press("Enter");
    await p.locator("[data-jsonl-inspect]").press("Enter");
    for(const kind of ["regression","recovery"])
      assert.equal(await p.locator('[data-dual-count="'+kind+'"]').innerText(),"1");
    await p.locator("[data-dual-filter]").selectOption("regression");
    await checkAnalysisPanel(p.locator("[data-dual-results]"),"double-"+locale);
    await p.locator("[data-jsonl-clear]").press("Enter");
    assert.equal(await p.locator("[data-dual-results]").count(),0);
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
