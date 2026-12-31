import assert from "node:assert/strict";
import test from "node:test";
import {chromium,webkit,type Locator} from "playwright";
import {stockTasks} from "../features/benchmark/inventory";
import {serializeStockCounts,stockCounts} from "../features/benchmark/stock-handoff";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";
import {stockRuns} from "./fixtures/stock-repeat";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(text:string)=>({name:"journey-local.json",mimeType:"application/json",buffer:Buffer.from(text)});
const focused=(el:Locator)=>el.evaluate(node=>node===document.activeElement);

test("320px keyboard journey keeps the failed field, retest and handoff separate in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const tab=process.platform==="darwin"&&browser.browserType()===webkit?"Alt+Tab":"Tab";
  const {first,second}=stockRuns();
  // In the B-first fixture, make B3 the first field failure. Import counts
  // from a different run later to detect unintended score or selection changes.
  second.A.rows[0]=first.A.rows[0];
  const {sku,units}=stockTasks[2];
  second.A.rows[2]={slot:3,ms:102,status:"complete",output:JSON.stringify({sku,units})};
  const labels=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:900},reducedMotion:"reduce",
      serviceWorkers:"block",colorScheme:["en","ko"].includes(locale)?"dark":"light"});
    page.setDefaultTimeout(15000);
    const unexpected:string[]=[];
    let reviewing=false;
    page.on("pageerror",e=>unexpected.push(e.name));
    page.on("websocket",()=>unexpected.push("websocket"));
    await page.route("**/*",route=>{
      const req=route.request(),url=new URL(req.url()),action=req.headers()["x-device-action"];
      if(!reviewing&&url.origin===new URL(base).origin){
        if(action==="available"&&url.pathname==="/api/benchmarks/device-check"&&!req.postDataBuffer())
          return route.fulfill({status:403,json:{enabled:false}});
        if(req.method()==="GET"&&!action)return route.continue();
      }
      unexpected.push(req.method());
      return route.abort();
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await page.waitForLoadState("networkidle");
    reviewing=true;
    await root.locator("[data-stock-file]").setInputFiles(file(JSON.stringify(second)));
    const review=root.locator("[data-stock-correction]"),tasks=root.locator("[data-stock-recovery]");
    const card=review.locator('[data-correction-slot="3"]');
    await review.locator(":scope > summary").press("Enter");
    await card.locator("[data-correction-critical]").press("Space");
    await tasks.locator(":scope > summary").press("Enter");
    await tasks.locator('[data-retry-slot="3"]').press("Space");
    const grade=await review.locator("[data-correction-verdict=before]").innerText();
    await checkAnalysisPanel(card,"journey-error-"+locale);

    const jump=review.locator("[data-correction-jump=before]");
    const field=card.locator('[data-correction-field="before-3-B-sku"]');
    await jump.press("Enter");
    assert.ok(await focused(field));
    const name=await field.getAttribute("aria-label");
    assert.ok(name?.includes("#3 · B"));
    labels.add(name!);
    // Do not focus the opener programmatically. The focused field must lead
    // directly to the return button, then to the correct side's experiment.
    await page.keyboard.press(tab);
    const back=card.locator("[data-correction-back=before]");
    assert.ok(await focused(back));
    await page.keyboard.press(tab);
    const opener=card.locator('[data-diagnose-task="B-3"]');
    assert.ok(await focused(opener));
    await page.keyboard.press("Enter");
    const dialog=root.locator('[data-stock-diagnostic="3"]');
    await dialog.locator("[data-diagnostic-cli] > summary").press("Enter");
    const command=await dialog.locator("[data-diagnostic-command]").innerText();
    assert.match(command,/--order BA .*--diagnose 3 /);
    assert.doesNotMatch(command,/--run|--out|sensitive-answer|journey-local/);
    await checkAnalysisPanel(dialog,"journey-preview-"+locale);
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"detached"});
    assert.ok(await focused(opener));

    const picker=root.locator("[data-handoff-file]");
    await picker.setInputFiles(file(serializeStockCounts(stockCounts(first))));
    await root.locator('[data-handoff-review="blocked"]').waitFor();
    await root.locator("[data-handoff-undo]").press("Enter");
    assert.ok(await focused(picker));
    assert.equal(await root.locator("[data-handoff-imported],[data-retry-command]").count(),0);
    assert.equal(await review.locator("[data-correction-verdict=before]").innerText(),grade);
    assert.ok(await card.locator("[data-correction-critical]").isChecked());
    assert.equal(await tasks.locator("[data-retry-size]").innerText(),"2");
    assert.ok(await tasks.locator('[data-retry-slot="3"]').isChecked());
    await jump.press("Enter");
    assert.ok(await focused(field));
    await page.keyboard.press(tab);
    assert.ok(await focused(back));
    await page.keyboard.press("Enter");
    assert.ok(await focused(jump));
    assert.deepEqual(unexpected,[]);
    await page.close();
  }
  assert.equal(labels.size,5);
});
