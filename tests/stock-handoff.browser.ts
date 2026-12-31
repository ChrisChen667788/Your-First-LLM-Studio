import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";
import {stockRuns} from "./fixtures/stock-repeat";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"private-handoff.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
const {first}=stockRuns();
const legacy={...first,schema:"studio.stock-diagnostic.v1",slots:[3],stop:"timeout",
  A:{service:first.A.service,rows:[{slot:3,status:"format",ms:80}]},B:{service:first.B.service,rows:[]}};
const expected={
  schema:"studio.stock-handoff.v1",planned:12,
  responses:{complete:10,empty:1,truncated:1,filtered:0,format:0,incomplete:0,tool:0},
  stops:{"budget-check":0,catalog:0,"before-request":0,transport:0,response:0,"after-response":0,unknown:0},
};

test("diagnostic counts stay local, operator checks reset on replacement and undo preserves the original selection",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const messages=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1120},reducedMotion:"reduce",
      colorScheme:locale==="ko"||locale==="en"?"dark":"light"});
    page.setDefaultTimeout(15000);
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>{
      const req=route.request();
      const url=new URL(req.url());
      const action=req.headers()["x-device-action"];
      if(action==="available"&&url.pathname==="/api/benchmarks/device-check")
        return route.fulfill({status:403,json:{enabled:false}});
      if(url.origin!==new URL(base).origin||req.method()!=="GET"||action||
         /private-handoff|sensitive-answer|stock-handoff\.v1|chat\/completions|api\/generate/.test(req.url()+JSON.stringify(req.headers()))){
        errors.push("unexpected request");
        return route.abort();
      }
      return route.continue();
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await root.locator("[data-stock-file]").setInputFiles(file(first));
    const preview=root.locator("[data-stock-preview]");
    const tasks=preview.locator("[data-stock-recovery]");
    const review=preview.locator("[data-stock-correction]");
    const required=review.locator('[data-correction-critical="3"]');
    const budget=tasks.locator("[data-retry-budget]");
    await review.locator(":scope > summary").press("Enter");
    await required.press("Space");
    await tasks.locator(":scope > summary").press("Enter");
    for(const n of [3,5])await tasks.locator('[data-retry-slot="'+n+'"]').press("Space");
    await budget.fill("17.5");
    const table=preview.locator(":scope > table");
    const original=await table.innerText();
    async function verifyOriginal(){
      assert.equal(await table.innerText(),original);
      assert.ok(await required.isChecked());
      assert.equal(await budget.inputValue(),"17.5");
      assert.deepEqual(await tasks.locator("[data-retry-slot]:checked").evaluateAll(nodes=>
        nodes.map(n=>n.getAttribute("data-retry-slot"))),["3","5"]);
      assert.equal(await tasks.locator("[data-retry-command]").count(),0);
    }

    const [download]=await Promise.all([
      page.waitForEvent("download"),preview.locator("[data-handoff-export]").press("Enter"),
    ]);
    const bytes=await readFile(await download.path());
    assert.doesNotMatch(download.suggestedFilename()+bytes.toString(),/private-handoff|sensitive-answer|sku|units|ollama|lm-studio|[a-f0-9]{64}/i);
    assert.deepEqual(JSON.parse(bytes.toString()),expected);
    const input=root.locator("[data-handoff-file]");
    const imported=root.locator("[data-handoff-imported]");
    const blocked=root.locator('[data-handoff-review="blocked"]');
    const manual=root.locator('[data-handoff-review="manual"]');
    const other=root.locator("[data-handoff-other]");
    const recipe=root.locator("[data-handoff-recipe]");
    await input.setInputFiles({name:download.suggestedFilename(),mimeType:"application/json",buffer:bytes});
    await blocked.waitFor();
    messages.add(await blocked.innerText());
    await checkAnalysisPanel(imported,"stock-handoff-"+locale);
    await other.press("Space");
    await blocked.waitFor();
    await recipe.press("Space");
    await manual.waitFor();
    await other.press("Space");
    await blocked.waitFor();
    await verifyOriginal();

    // Reject unknown keys even if the structural counts are still valid.
    await input.setInputFiles(file({...expected,stops:{...expected.stops,path:"/Users/private-handoff/log.json"}}));
    await root.locator("[data-handoff-invalid]").waitFor();
    assert.ok(await imported.isVisible());
    assert.doesNotMatch(await root.innerText(),/private-handoff|log\.json/);
    await input.setInputFiles(file(legacy));
    await root.locator("[data-handoff-legacy]").waitFor();
    assert.equal(await root.locator("[data-handoff-invalid]").count(),0);
    await blocked.waitFor();
    assert.ok(!await recipe.isChecked());
    await imported.locator("[data-handoff-missing]").waitFor();
    await verifyOriginal();
    if(locale==="en"){
      const [saved]=await Promise.all([
        page.waitForEvent("download"),imported.locator("[data-handoff-export]").press("Enter"),
      ]);
      const converted=JSON.parse(await readFile(await saved.path(),"utf8"));
      assert.equal(converted.stops.unknown,1);
      assert.equal(converted.responses.format,1);
      assert.deepEqual(Object.keys(converted),["schema","planned","responses","stops"]);
      // Undo must also invalidate a replacement file still being read.
      await page.evaluate(()=>{
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const data=await original.call(this);
          await new Promise<void>(resolve=>{
            document.addEventListener("handoff-resume",()=>resolve(),{once:true});
            document.documentElement.setAttribute("data-handoff-reading","");
          });
          return data;
        };
      });
      await input.setInputFiles(file(expected));
      await page.locator("[data-handoff-reading]").waitFor({state:"attached"});
    }
    await root.locator("[data-handoff-undo]").press("Enter");
    await imported.waitFor({state:"detached"});
    if(locale==="en")await page.evaluate(async()=>{
      document.dispatchEvent(new Event("handoff-resume"));
      await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    });
    assert.equal(await imported.count(),0);
    assert.ok(await input.evaluate(el=>document.activeElement===el));
    await verifyOriginal();
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(messages.size,5);
});
