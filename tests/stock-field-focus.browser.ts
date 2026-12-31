import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockTasks,type StockRow} from "../features/benchmark/inventory";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown)=>({name:"local-fields.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
const answer=(slot:number,output?:string):StockRow=>{
  const {sku,units}=stockTasks[slot-1];
  return {slot,status:"complete",ms:5,output:output??JSON.stringify({sku,units})};
};

test("jump to first confirmed error per stage without losing original fields after a sparse retry",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const {first}=stockRuns();
  for(const side of [first.A,first.B])side.rows=stockTasks.map((_,i)=>answer(i+1));
  first.A.rows[0]={slot:1,status:"format",ms:1};
  first.B.rows[2]=answer(3,'{"units":"21","sku":"136","private-key":"private-value"}');
  const original=file(first);
  const source=createHash("sha256").update(original.buffer).digest("hex");
  const retry={...first,schema:"studio.stock-retry.v1",source,slots:[3,6],
    A:{service:first.A.service,rows:[answer(3),answer(6,'{"sku":"0099"}')]},
    B:{service:first.B.service,rows:[answer(3),answer(6)]}};
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1120},reducedMotion:"reduce",
      colorScheme:["en","ko"].includes(locale)?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",req=>{
      if(/private-key|private-value|local-fields|chat\/completions/.test(req.url()+(req.postData()??"")))errors.push("upload");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await root.locator("[data-stock-file]").setInputFiles(original);
    const panel=root.locator("[data-stock-correction]");
    await panel.locator(":scope > summary").press("Enter");
    const jump=async(stage:"before"|"after",target:string)=>{
      const opener=panel.locator("[data-correction-jump="+stage+"]");
      await opener.press("Enter");
      const field=panel.locator('[data-correction-field="'+stage+"-"+target+'"]:focus');
      assert.equal(await field.count(),1);
      assert.ok(await field.getAttribute("aria-label"));
      // macOS WebKit uses Option+Tab to include buttons in keyboard navigation.
      const fullTab=process.platform==="darwin"&&browser.browserType()===webkit;
      await page.keyboard.press(fullTab?"Alt+Tab":"Tab");
      await panel.locator("[data-correction-back="+stage+"]:focus").press("Enter");
      assert.ok(await opener.evaluate(node=>node===document.activeElement));
    };
    await jump("before","3-B-sku");
    assert.equal(await panel.locator('[data-correction-slot="1"] [data-correction-field]').count(),0);
    const attempts=root.locator("[data-stock-attempts]");
    await attempts.locator(":scope > summary").press("Enter");
    await attempts.locator("[data-attempt-file]").setInputFiles(file(retry));
    await panel.locator("[data-correction-jump=after]").waitFor();
    await jump("after","6-A-units");
    await jump("before","3-B-sku");
    const slot=panel.locator('[data-correction-slot="3"] [data-correction-side=B]');
    assert.equal(await slot.locator("[data-correction-stage=before] [data-correction-field]").count(),3);
    assert.equal(await slot.locator("[data-correction-stage=after] [data-correction-field]").count(),0);
    assert.doesNotMatch(await panel.innerText(),/private-key|private-value|local-fields/);
    await checkAnalysisPanel(panel,"stock-field-focus-"+locale);
    await attempts.locator("[data-attempt-clear]").press("Enter");
    assert.equal(await panel.locator("[data-correction-jump=after]").count(),0);
    await jump("before","3-B-sku");
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
