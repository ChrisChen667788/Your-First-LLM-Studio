import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockTasks,type StockRow} from "../features/benchmark/inventory";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown)=>({name:"private-history.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
const hash=(data:unknown)=>createHash("sha256").update(file(data).buffer).digest("hex");
const {first}=stockRuns();
first.B.rows[2]={slot:3,ms:50,status:"format"};
first.B.rows[3]={slot:4,ms:51,status:"filtered"};
const retry={...first,slots:[3],source:hash(first),schema:"studio.stock-retry.v1",
  A:{...first.A,rows:[first.A.rows[2]]},B:{...first.B,rows:[first.B.rows[2]]}};
const {sku,units}=stockTasks[2];
const fixed={...retry,B:{...retry.B,rows:[{slot:3,status:"complete",ms:10,output:JSON.stringify({sku,units})}]}};

function attachment(report:typeof first|typeof retry){
  const lane=(side:"A"|"B")=>({expectedContext:null,loadedContext:null,maxContext:null,preflightMs:1,
    rows:report[side].rows.map(({slot,status}:StockRow)=>({
      slot,beforeMs:1,requestMs:2,afterMs:1,inputTruncated:null,promptTokens:null,cachedTokens:null,cacheInvalid:false,
      reply:status==="format"?{finish:"stop",body:"text",format:"incomplete"}:
        status==="complete"?{finish:"stop",body:"text",format:"json"}:
        {finish:status==="truncated"?"length":"stop",body:status==="filtered"?"missing":"blank",format:"empty"},
    }))});
  return file({schema:"studio.stock-observations.v2",condition:"unspecified",source:hash(report),A:lane("A"),B:lane("B")});
}

test("explanation is optional and tied to original bytes across repeated errors and later passes",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const messages=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1150},reducedMotion:"reduce",
      colorScheme:["en","ko"].includes(locale)?"dark":"light"});
    page.setDefaultTimeout(10000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      if(/private-history|sensitive-answer|cachedTokens|chat\/completions|api\/generate/.test(r.url()+(r.postData()??"")))
        errors.push("unexpected upload");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    for(const sel of ["stock-identity-opt","identity-extended","observe","stock-explain"])
      await root.locator("[data-"+sel+"]").press("Space");
    await root.locator("[data-expected-context=A]").fill("8192");
    await root.locator("[data-stock-prepare]").press("Enter");
    assert.match(await root.locator('[data-stock-command="true"]').innerText(),/--explain/);
    for(const sel of ["context-command","warmup-command"])
      assert.doesNotMatch(await root.locator("[data-"+sel+"]").textContent()??"",/--explain/);
    await root.locator("[data-observe]").press("Space");
    assert.equal(await root.locator("[data-stock-command],[data-stock-explain]").count(),0);
    await root.locator("[data-stock-file]").setInputFiles(file(first));
    const initial=root.locator("[data-stock-observations=initial]");
    await initial.locator(":scope > summary").press("Enter");
    await initial.locator("[data-observation-file]").setInputFiles(attachment(first));
    const message=initial.locator('[data-observation-row="B-3"] [data-reply-format=incomplete]');
    messages.add(await message.innerText());
    await initial.locator("[data-observation-slot]").selectOption("4");
    await initial.locator("[data-observed-status=filtered]").waitFor();
    await initial.locator("[data-reply-body=missing][data-reply-finish=stop]").waitFor();
    await checkAnalysisPanel(initial,"stock-reply-"+locale);

    const attempts=root.locator("[data-stock-attempts]");
    assert.equal(await attempts.count(),1);
    await attempts.locator(":scope > summary").press("Enter");
    const input=attempts.locator("[data-attempt-file]");
    await input.setInputFiles(file(retry));
    const follow=attempts.locator("[data-stock-observations=retry]");
    await follow.locator(":scope > summary").press("Enter");
    const attach=follow.locator("[data-observation-file]");
    const history=root.locator("[data-error-history=retry]");
    await history.locator(":scope > summary").press("Enter");
    const group=history.locator('[data-error-group="B-3"][data-error-format=incomplete][data-error-rounds="2"]');
    await attach.setInputFiles(attachment(first));
    await follow.locator("[data-observation-invalid]").waitFor();
    assert.equal(await group.count(),0);
    await attach.setInputFiles(attachment(retry));
    await group.waitFor();
    await input.setInputFiles(file(retry));
    await attempts.locator("[data-attempt-duplicate]").waitFor();
    await group.waitFor();
    await input.setInputFiles(file(fixed));
    await group.locator('[data-error-passes="B-3"]').waitFor();
    assert.equal(await follow.locator("[data-reply-format]").count(),0);
    assert.doesNotMatch(await history.innerText(),/sensitive-answer|private-history/);
    await checkAnalysisPanel(history,"stock-history-"+locale);
    await attempts.locator("[data-attempt-select]").selectOption("0");
    await follow.locator(":scope > summary").press("Enter");
    await follow.locator("[data-reply-format=incomplete]").waitFor();
    await follow.locator("[data-observation-clear]").press("Enter");
    assert.equal(await group.count(),0);
    await attempts.locator("[data-attempt-clear]").press("Enter");
    assert.equal(await history.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(messages.size,5);
});
