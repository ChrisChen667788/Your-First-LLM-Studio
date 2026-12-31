import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown)=>({name:"local-signal-fixture.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const {first,second}=stockRuns();

function details(report:typeof first,loadedContext=4096){
  const source=hash(file(report).buffer);
  const context={loadedContext,maxContext:65536};
  const lane=(side:"A"|"B")=>({...context,service:report[side].service,modelHash:hash(side),catalog:null,resident:null,reply:null,
    variantHash:null,quantizationHash:null,instanceHash:null,replyModelHash:null,revisionHash:null,serviceVersionHash:null,
    serviceVersion:null,templateHash:hash("fixed"),temperature:0,maxTokens:224,topP:null,stopHash:null});
  const data=(side:"A"|"B")=>({...context,expectedContext:null,preflightMs:9,rows:report[side].rows.map(({slot,ms})=>({
    slot,beforeMs:3,afterMs:2,requestMs:ms-1,promptTokens:10,inputTruncated:null,cacheInvalid:false,
    cachedTokens:side==="B"?null:report===first?0:slot===2?30:5,
  }))});
  return {
    id:file({schema:"studio.stock-identity.v2",tasks:"inventory.zh.1",source,A:lane("A"),B:lane("B")}),
    observed:file({schema:"studio.stock-observations.v1",condition:report===first?"unspecified":"after-warmup",
      source,A:data("A"),B:data("B")}),
  };
}

test("manual windows revoke stale commands and cross-run observations stay paired and separate",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const labels=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1200},reducedMotion:"reduce",
      colorScheme:["en","ko"].includes(locale)?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      if(/local-signal-fixture|completions|api\/generate|cachedTokens/.test(r.url()+(r.postData()??"")))errors.push("private upload");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    for(const sel of ["stock-identity-opt","identity-extended","observe","after-warmup","stock-selector=A"])
      await root.locator("[data-"+sel+"]").press("Space");
    const a=root.locator("[data-expected-context=A]");
    await a.fill("8192");
    await root.locator("[data-expected-context=B]").fill("16384");
    const command=root.locator("[data-context-command]");
    const preview=await command.innerText();
    for(const arg of ["--expect-context-a 8192","--expect-context-b 16384",'--instance-a "INSTANCE_A"',"--check-context"])
      assert.ok(preview.includes(arg));
    assert.doesNotMatch(await command.innerText(),/--run|--out|--after-warmup/);
    assert.doesNotMatch((await root.locator("[data-warmup-command]").textContent())??"",/--observe|--expect-context|--after-warmup/);
    const prepare=root.locator("[data-stock-prepare]");
    await prepare.press("Enter");
    assert.match(await root.locator('[data-stock-command="true"]').innerText(),/--after-warmup/);
    await a.fill("2;private");
    assert.equal(await a.getAttribute("aria-invalid"),"true");
    assert.ok(await prepare.isDisabled());
    assert.equal(await root.locator("[data-stock-command],[data-context-command]").count(),0);
    await a.fill("4096");
    await checkAnalysisPanel(a.locator("../..").locator(".."),"stock-context-options-"+locale);
    await root.locator("[data-stock-file]").setInputFiles(file(first));
    const retry=root.locator("[data-stock-recovery]");
    await retry.locator(":scope > summary").press("Enter");
    for(const sel of ['retry-slot="3"',"retry-identity-opt","identity-extended","observe","retry-confirm"])
      await retry.locator("[data-"+sel+"]").press("Space");
    await retry.locator("[data-retry-prepare]").press("Enter");
    assert.equal(await retry.locator("[data-retry-command]").count(),2);
    await retry.locator("[data-expected-context=B]").fill("4096");
    assert.equal(await retry.locator("[data-retry-command]").count(),0);
    assert.ok(!(await retry.locator("[data-retry-confirm]").isChecked()));
    const cross=root.locator("[data-stock-cross]");
    await cross.locator(":scope > summary").press("Enter");
    await cross.locator("[data-cross-file=report]").setInputFiles(file(second));
    await cross.locator("[data-cross-origin]").selectOption("same");
    await cross.locator("[data-cross-file=left]").setInputFiles(details(first).id);
    await cross.locator("[data-cross-file=right]").setInputFiles(details(second).id);
    await cross.locator("[data-cross-check]:enabled").press("Enter");
    const panel=cross.locator("[data-observation-compare]");
    const heading=panel.locator(":scope > summary");
    await heading.press("Enter");
    labels.add(await heading.innerText());
    const current=panel.locator("[data-delta-file=current]"),other=panel.locator("[data-delta-file=other]");
    await current.setInputFiles(details(first).observed);
    await other.setInputFiles(details(second,2048).observed);
    await panel.locator("[data-delta-state=invalid]").waitFor();
    assert.equal(await panel.locator("[data-delta-results]").count(),0);
    await other.setInputFiles(details(second).observed);
    await panel.locator("[data-prompt-repeat=true]").waitFor();
    const delta=(id:string)=>panel.locator("[data-delta="+id+"] td").last().innerText();
    assert.equal(await delta("A-requestMs"),"-100");
    assert.equal(await delta("B-requestMs"),"+100");
    assert.equal(await delta("A-cachedTokens"),"+5");
    await panel.locator("[data-delta-slot]").selectOption("2");
    assert.equal(await delta("A-cachedTokens"),await delta("B-cachedTokens"));
    await checkAnalysisPanel(panel,"stock-timing-delta-"+locale);
    await panel.locator("[data-delta-clear]").press("Enter");
    assert.equal(await panel.locator("[data-delta-results]").count(),0);
    assert.equal(await panel.locator("[data-delta-file=current]:focus").count(),1);
    await cross.locator("[data-cross-origin]").selectOption("other");
    assert.equal(await panel.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(labels.size,5);
});
