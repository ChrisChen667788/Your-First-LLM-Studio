import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import type {StockObservationsFile} from "../features/benchmark/stock-observations";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown,name="private-run.json")=>({
  name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)+"\n"),
});
const hash=(data:unknown)=>createHash("sha256").update(file(data).buffer).digest("hex");
const {first,second}=stockRuns();
const source=hash(first);

// These counters exercise rendering and status changes only. No model is called.
function lane(side:"A"|"B"):StockObservationsFile["A"]{
  return {
    expectedContext:8192,maxContext:side==="A"?6144:null,loadedContext:side==="A"?4096:12288,
    preflightMs:side==="A"?12:0,
    rows:first[side].rows.map(({slot,ms})=>({
      slot,beforeMs:5,requestMs:ms-5,afterMs:4,promptTokens:side==="A"?36:null,
      cachedTokens:side==="B"||slot===2?null:slot===1?0:8,cacheInvalid:side==="A"&&slot===2,
      inputTruncated:side==="B"?null:slot===6,
    })),
  };
}
const observation:StockObservationsFile={
  schema:"studio.stock-observations.v1",source,condition:"after-warmup",A:lane("A"),B:lane("B"),
};

test("inspect a single inventory run with keyboard, bounded local files and explicit missing measurements",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const titles=new Set<string>(),alerts=new Set<string>();
  const unknowns:Record<string,string>={"zh-CN":"未知",en:"Unknown","zh-TW":"未知",ko:"알 수 없음",ja:"不明"};
  const missingTiming:Record<string,RegExp>={
    "zh-CN":/非流式.*排队.*首字.*未知.*勿.*相加/,
    "zh-TW":/非串流.*排隊.*首字.*未知.*勿.*相加/,
    en:/Queue and first-token times are unknown.*non-streaming.*Do not add/i,
    ko:/비스트리밍.*대기 시간.*첫 토큰.*알 수 없.*더하지/,
    ja:/非ストリーミング.*待ち時間.*最初のトークン.*不明.*加算しない/,
  };
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1080},reducedMotion:"reduce",
      colorScheme:["zh-CN","ja"].includes(locale)?"light":"dark"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",request=>{
      const text=request.url()+(request.postData()??"");
      if([source,"private-run","sensitive-answer","chat/completions","api/generate"].some(v=>text.includes(v)))
        errors.push("unexpected request");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    const original=root.locator("[data-stock-file]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await original.setInputFiles(file(first));
    const panel=root.locator("[data-stock-observations=initial]");
    const opener=panel.locator(":scope > summary");
    const input=panel.locator("[data-observation-file]");
    const clear=panel.locator("[data-observation-clear]");
    const select=panel.locator("[data-observation-slot]");
    const idle=panel.locator("[data-observation-idle]");
    const bad=panel.locator("[data-observation-invalid]");
    const row=(id:string)=>panel.locator('[data-observation-row="'+id+'"]');
    await opener.press("Enter");
    await idle.waitFor();
    titles.add(await opener.innerText());
    assert.equal(await select.count(),0);
    assert.ok(await clear.isDisabled());
    await input.setInputFiles(file(observation));
    await panel.locator("[data-observation-condition=after-warmup]").waitFor();
    assert.equal(await panel.locator("[data-observation-delta=A]").innerText(),"-4096");
    assert.equal(await panel.locator("[data-observation-delta=B]").innerText(),"+4096");
    assert.equal(await panel.locator("[data-observation-limit=A]").count(),1);
    assert.equal(await panel.locator("[data-observation-short=A]").count(),1);
    assert.equal(await panel.locator("[data-observation-short=B]").count(),0);
    await row("A-6").locator("[data-observation-truncation=true]").waitFor();
    assert.equal(await row("A-6").locator("[data-observation-cache=reported]").innerText(),"8");
    await select.selectOption("1");
    assert.equal(await row("A-1").locator("[data-observation-ms]").innerText(),"195 ms");
    // A body-read duration is available, but it cannot establish either timing.
    await panel.locator("p").filter({hasText:missingTiming[locale]}).waitFor({state:"visible"});
    assert.equal(await row("A-1").locator("[data-observation-cache=reported]").innerText(),"0");
    await row("A-1").locator("[data-observation-truncation=false]").waitFor();
    await row("B-1").locator("[data-observation-truncation=unknown]").waitFor();
    assert.equal(await row("B-1").locator("[data-observation-cache=unknown]").innerText(),unknowns[locale]);
    await select.selectOption("2");
    await row("A-2").locator("[data-observation-truncation=false]").waitFor();
    await row("A-2").locator("[data-observation-cache=invalid]").waitFor();
    assert.equal(await row("A-2").locator("[data-observation-ms]").innerText(),"196 ms");
    const text=await panel.innerText();
    for(const privateValue of ["sensitive-answer",source,"private-run"])assert.ok(!text.includes(privateValue));
    await checkAnalysisPanel(panel,"stock-observations-"+locale);
    await input.setInputFiles(file({...observation,source:hash(second)}));
    await bad.waitFor();
    alerts.add(await bad.innerText());
    assert.equal(await select.count(),0);
    await clear.press("Enter");
    await idle.waitFor();
    assert.ok(await input.evaluate(el=>el===document.activeElement));
    if(locale==="en"){
      await input.setInputFiles(file({...observation,padding:" ".repeat(16385)}));
      await bad.waitFor();
      // Finish a previous read after clear or replacement. Neither may restore stale values.
      await page.evaluate(`(() => {
        const previous=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const bytes=await previous.call(this);
          if(this.name==="hold.json")await new Promise(resolve=>{
            document.addEventListener("release-observation",resolve,{once:true});
            document.documentElement.setAttribute("data-observation-waiting","");
          });
          return bytes;
        };
      })()`);
      for(const replacing of [false,true]){
        await input.setInputFiles(file(observation,"hold.json"));
        await page.locator("[data-observation-waiting]").waitFor({state:"attached"});
        if(replacing){
          const replacement={...observation,condition:"unspecified",B:{...observation.B,loadedContext:null}};
          await input.setInputFiles(file(replacement));
          await panel.locator("[data-observation-condition=unspecified]").waitFor();
        }else await clear.press("Enter");
        await page.evaluate(async()=>{
          document.documentElement.removeAttribute("data-observation-waiting");
          document.dispatchEvent(new Event("release-observation"));
          await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
        });
        if(replacing)assert.equal(await panel.locator("[data-observation-delta=B]").innerText(),"Unknown");
        else assert.ok(await idle.isVisible());
      }
    }
    await input.setInputFiles(file(observation));
    await row("A-6").waitFor();
    await original.setInputFiles(file(second));
    await panel.locator("[data-observation-idle]").waitFor({state:"attached"});
    assert.equal(await panel.locator("[data-observation-row]").count(),0);
    await root.locator("[data-stock-clear]").press("Enter");
    assert.equal(await panel.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(titles.size,5);
  assert.equal(alerts.size,5);
});
