import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown)=>({name:"private-qa.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const {first,second}=stockRuns();
const before="12345678.12345678.12345678.12345678-qa."+"a".repeat(40);
const after=before.slice(0,-1)+"b";
function identity(report:typeof first,version:string){
  const lane={catalog:null,resident:null,reply:null,variantHash:null,quantizationHash:hash("q"),
    maxContext:131072,loadedContext:4096,templateHash:hash("system"),replyModelHash:hash("alias"),
    revisionHash:null,serviceVersion:version,serviceVersionHash:hash(version),
    temperature:0,topP:null,stopHash:null,maxTokens:224};
  return file({schema:"studio.stock-identity.v2",tasks:"inventory.zh.1",source:hash(file(report).buffer),
    A:{...lane,service:report.A.service,modelHash:hash("modelA"),instanceHash:null},
    B:{...lane,service:report.B.service,modelHash:hash("modelB"),instanceHash:hash("key"+version)}});
}
test("compare file pairs only on confirmation, keep operator origin separate, navigate long version labels",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const headings=new Set<string>();
  const notices:Record<string,[RegExp,RegExp]>={
    "zh-CN":[/服务名.*上下文.*报告.*模型.*量化.*制品摘要.*请勿公开/,/响应标识.*修订.*系统指令.*停止序列.*温度.*Top P.*输出上限.*服务版本/],
    "zh-TW":[/服務名稱.*上下文.*報告.*模型.*量化.*製品摘要.*請勿公開/,/回應識別碼.*修訂.*系統指令.*停止序列.*溫度.*Top P.*輸出上限.*服務版本/],
    en:[/services.*context.*report.*model.*quantization.*artifact digests.*private/i,/response IDs.*revisions.*system prompts.*stop sequences.*temperature.*Top P.*output cap.*versions/],
    ko:[/서비스.*컨텍스트.*보고서.*모델.*양자화.*해시.*공유하지/,/응답 ID.*리비전.*시스템 지시문.*중지 문자열.*온도.*Top P.*출력 한도.*서버 버전/],
    ja:[/サービス名.*コンテキスト.*レポート.*モデル.*量子化.*ダイジェスト.*非公開/,/応答 ID.*リビジョン.*システム指示.*停止文字列.*温度.*Top P.*出力上限.*バージョン/],
  };
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1200},reducedMotion:"reduce",
      colorScheme:["zh-CN","ja"].includes(locale)?"light":"dark"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const content=r.url()+(r.postData()??"");
      if([before,after,hash("modelA"),"private-qa.json","chat/completions","api/generate"].some(v=>content.includes(v)))
        errors.push("unexpected network activity");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    const [basic,extended]=notices[locale];
    const disclosure=root.locator("p").filter({hasText:"*-identity.json"});
    const additional=root.locator("p").filter({hasText:extended});
    assert.equal(await disclosure.count(),0);
    await root.locator("[data-stock-identity-opt]").press("Space");
    await disclosure.waitFor({state:"visible"});
    assert.match(await disclosure.innerText(),basic);
    assert.equal(await additional.count(),0);
    await root.locator("[data-identity-extended]").press("Space");
    await additional.waitFor({state:"visible"});
    assert.equal(await root.locator("[data-stock-command]").count(),0);
    await root.locator("[data-stock-selector=A]").press("Space");
    await root.locator("[data-stock-prepare]").press("Enter");
    assert.match(await root.locator("[data-stock-command]").first().innerText(),/--identity-v2 --instance-a "INSTANCE_A"/);
    await root.locator("[data-stock-selector=A]").press("Space");
    assert.equal(await root.locator("[data-stock-command]").count(),0);
    await root.locator("[data-stock-file]").setInputFiles(file(first));
    const panel=root.locator("[data-stock-cross]");
    const heading=panel.locator(":scope > summary");
    await heading.press("Enter");
    headings.add(await heading.innerText());
    const upload=(slot:string)=>panel.locator("[data-cross-file="+slot+"]");
    await upload("report").setInputFiles(file(second));
    await panel.locator("[data-cross-origin]").selectOption("independent");
    await upload("left").setInputFiles(identity(first,before));
    await upload("right").setInputFiles(identity(first,after));
    const check=panel.locator("[data-cross-check]:enabled");
    await check.press("Enter");
    await panel.locator("[data-cross-error=binding]").waitFor();
    await upload("right").setInputFiles(identity(second,after));
    await check.waitFor();
    assert.equal(await panel.locator('[role="status"]').count(),0);
    await check.press("Enter");
    const result=panel.locator("[data-identity-result=conflict]");
    await result.waitFor();
    assert.equal(await result.locator('[role="status"]').count(),1);
    assert.equal(await panel.locator("[data-cross-source=independent]").count(),1);
    const content=await result.innerText();
    for(const tag of [before,after,"131072","4096"])assert.ok(content.includes(tag),tag);
    assert.ok(!content.includes(hash("modelA")));
    const jump=result.locator("[data-identity-jump]");
    await jump.press("Enter");
    assert.equal(await result.locator("[data-identity-conflict]:focus").count(),1);
    await result.locator("[data-identity-back]").press("Enter");
    assert.ok(await jump.evaluate(el=>el===document.activeElement));
    await checkAnalysisPanel(panel,"stock-cross-"+locale);
    await panel.locator("[data-cross-origin]").selectOption("same");
    assert.equal(await result.count(),0);
    await panel.locator("[data-cross-clear]").press("Enter");
    assert.equal(await panel.locator("[data-cross-file=report]:focus").count(),1);
    assert.equal(await check.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(headings.size,5);
});
