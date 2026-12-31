import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";
import {stockRuns} from "./fixtures/stock-repeat";
import {sides,stockTasks,type StockReport} from "../features/benchmark/inventory";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(buffer:Buffer,name="private-round.json")=>({name,mimeType:"application/json",buffer});
function sample(report:StockReport){
  for(const side of sides)report[side].rows=report[side].rows.map(({slot,ms})=>{
    const {sku,units}=stockTasks[slot-1];
    return side==="B"&&slot===3?{slot,ms,status:"format"}:
      {slot,ms,status:"complete",output:JSON.stringify({sku,units})};
  });
  const encoded=JSON.stringify(report);
  const raw=file(Buffer.from("\ufeff"+encoded+"\r\n"));
  const lane=(side:"A"|"B")=>({
    expectedContext:null,maxContext:16384,loadedContext:4096,preflightMs:4,
    rows:report[side].rows.map(({slot,ms,status})=>({
      slot,beforeMs:1,requestMs:ms-1,afterMs:1,promptTokens:null,cachedTokens:null,
      cacheInvalid:false,inputTruncated:null,
      reply:{body:"text",finish:"stop",format:status==="complete"?"json":"incomplete"},
    })),
  });
  const observed=(bytes:Buffer)=>file(Buffer.from(JSON.stringify({schema:"studio.stock-observations.v2",
    source:createHash("sha256").update(bytes).digest("hex"),condition:"unspecified",A:lane("A"),B:lane("B")})));
  return {raw,detail:observed(raw.buffer),wrong:observed(Buffer.from(encoded))};
}

test("stability sources bind to the original bytes and stale observations cannot revive a removed run",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const {first,second}=stockRuns(),a=sample(first),b=sample(second);
  for(const locale of ["zh-CN","zh-TW","en","ja","ko"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1100},reducedMotion:"reduce",
      colorScheme:locale==="en"||locale==="ko"?"dark":"light"});
    page.setDefaultTimeout(16000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      if(/private-round|cachedTokens|chat\/completions|api\/generate/.test(r.url()+(r.postData()??"")))errors.push("upload");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(v=>document.documentElement.lang===v,locale);
    await page.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await page.locator("[data-stock-file]").setInputFiles(a.raw);
    const firstPanel=page.locator("[data-stock-observations=initial]");
    await firstPanel.locator(":scope > summary").press("Enter");
    await firstPanel.locator("[data-observation-file]").setInputFiles(a.detail);
    await firstPanel.locator("[data-observation-condition]").waitFor();
    const panel=page.locator("[data-stock-stability]");
    const extra=panel.locator("[data-stability-observations]");
    const add=panel.locator("[data-stability-file]");
    const confirm=panel.locator("[data-stability-confirm]");
    const picker=extra.locator('[data-stability-observation="2"]');
    const state=(value:string)=>extra.locator('[data-stability-badge="2"][data-state="'+value+'"]');
    await panel.locator(":scope > summary").press("Enter");
    await add.setInputFiles(b.raw);
    await confirm.waitFor();
    assert.equal(await extra.count(),0);
    await confirm.press("Space");
    await extra.locator(":scope > summary").press("Enter");
    const history=panel.locator("[data-error-history]");
    await history.locator(":scope > summary").press("Enter");
    const repeated=history.locator('[data-error-group="B-3"][data-error-category=format][data-error-format=incomplete][data-error-rounds="2"]');
    const baseline=await panel.locator("[data-stability-total]").allInnerTexts();
    assert.equal(baseline.length,2);
    await picker.setInputFiles(b.detail);
    await state("ready").waitFor();
    await repeated.waitFor({state:"attached"});
    await picker.setInputFiles(b.wrong);
    await state("invalid").waitFor();
    assert.equal(await repeated.count(),0);
    await picker.setInputFiles(b.detail);
    await state("ready").waitFor();
    await repeated.waitFor({state:"attached"});
    await checkAnalysisPanel(extra,"stock-stability-detail-"+locale);
    await panel.locator('[data-stability-remove="2"]').press("Enter");
    await state("empty").waitFor({state:"attached"});
    assert.equal(await repeated.count(),0);
    assert.ok(await picker.evaluate(el=>el===document.activeElement));
    assert.deepEqual(await panel.locator("[data-stability-total]").allInnerTexts(),baseline);
    if(locale==="en"){
      await page.evaluate(`(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function() {
          const data = await read.call(this);
          if (this.name === "delayed.json") await new Promise(resolve=>{
            document.addEventListener("release-stability",resolve,{once:true});
            document.documentElement.setAttribute("data-stability-delay","");
          });
          return data;
        };
      })()`);
      await picker.setInputFiles({...b.detail,name:"delayed.json"});
      await page.locator("[data-stability-delay]").waitFor({state:"attached"});
      await panel.locator("[data-stability-undo]").press("Enter");
      await add.setInputFiles(b.raw);
      await confirm.press("Space");
      await extra.locator(":scope > summary").press("Enter");
      await page.evaluate(`new Promise(resolve=>{
        document.dispatchEvent(new Event("release-stability"));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      })`);
      assert.equal(await state("empty").count(),1);
    }
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
