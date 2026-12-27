import assert from "node:assert/strict";
import test from "node:test";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { stockRuns } from "./fixtures/stock-repeat";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown,name="inventory-private-filename.json")=>({name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
test("9.17–9.19 · recheck the same sides in two orders, isolate conflicts and inspect elapsed time",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ko",740],["ja",600]] as const){
    const p=await browser.newPage({locale,viewport:{width,height:1410},colorScheme:width<=540?"dark":"light",reducedMotion:"reduce"});
    p.setDefaultTimeout(24000);
    const errors:string[]=[],leaks:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    p.on("request",r=>{
      if(/sensitive-answer|private-filename/.test(r.url()+(r.postData()??"")))leaks.push(r.method());
    });
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const panel=p.locator('[data-load="local-capacity"]');
    const batch=panel.locator("[data-personal-json-batch]");
    for(const root of [panel,panel.locator("[data-personal-json-check]"),batch])
      await root.locator(":scope > summary").press("Enter");
    await batch.locator("[data-dual-toggle]").press("Space");
    const inventory=batch.locator("[data-inventory]");
    await inventory.locator(":scope > summary").press("Enter");
    const {first,second}=stockRuns();
    await inventory.locator("[data-stock-file]").setInputFiles(file(first));
    const repeat=inventory.locator("[data-stock-repeat]");
    await repeat.locator(":scope > summary").press("Enter");
    const input=repeat.locator("[data-repeat-file]"),result=repeat.locator("[data-repeat-result]");
    const filter=repeat.locator("[data-repeat-filter]"),clear=repeat.locator("[data-repeat-clear]");
    const items=repeat.locator("[data-repeat-item]");
    await input.setInputFiles(file(first));
    await repeat.locator('[data-repeat-error="same"]').waitFor();
    await input.setInputFiles(file({...second,timeoutMs:120000,mode:"schema"}));
    await repeat.locator('[data-repeat-error="timeout"]').waitFor();
    assert.equal(await repeat.locator("[data-repeat-error]").count(),2);
    assert.equal(await result.count(),0);
    await input.setInputFiles(file(second));
    await repeat.locator('[data-repeat-order="changed"]').waitFor();
    assert.equal(await items.count(),6);
    await filter.selectOption("reversed");
    assert.equal(await items.count(),1);
    assert.equal(await items.first().getAttribute("data-repeat-item"),"1");
    await repeat.locator("[data-repeat-time] > summary").press("Enter");
    assert.match(await repeat.locator('[data-repeat-lane="A"]').innerText(),/-100/);
    assert.match(await repeat.locator('[data-repeat-lane="B"]').innerText(),/\+100/);
    assert.doesNotMatch(await repeat.innerText(),/private-filename|sensitive-answer|sku|custom_id/);
    await checkAnalysisPanel(repeat,"stock-repeat-"+locale);
    await filter.selectOption("gap");
    assert.equal(await items.count(),2);
    await repeat.locator("[data-repeat-reset]").press("Enter");
    assert.equal(await items.count(),6);
    await clear.press("Enter");
    assert.equal(await result.count(),0);
    assert.ok(await repeat.locator("[data-repeat-open]").evaluate(node=>document.activeElement===node));
    if(locale==="en"){
      await p.evaluate(`(() => {
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const bytes=await original.call(this);
          if(this.name==="held-report.json")await new Promise(resolve=>{
            document.addEventListener("release-report",resolve,{once:true});
            document.documentElement.setAttribute("data-held-report","");
          });
          return bytes;
        };
      })()`);
      for(const replace of [true,false]){
        await input.setInputFiles(file(second,"held-report.json"));
        await p.locator("[data-held-report]").waitFor({state:"attached"});
        if(replace)await input.setInputFiles(file(first));else await clear.press("Enter");
        await p.evaluate(`new Promise(resolve=>{
          document.documentElement.removeAttribute("data-held-report");
          document.dispatchEvent(new Event("release-report"));
          requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
        })`);
        if(replace)await repeat.locator('[data-repeat-error="same"]').waitFor();
        assert.equal(await result.count(),0);
      }
    }
    assert.ok(await p.evaluate(()=>![sessionStorage,localStorage].some(s=>/private-filename|sensitive-answer/.test(JSON.stringify(s)))));
    assert.deepEqual(errors,[]);
    assert.deepEqual(leaks,[]);
    await p.close();
  }
});
