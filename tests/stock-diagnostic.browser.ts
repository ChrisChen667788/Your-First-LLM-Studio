import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"private-repro.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
const {second:report}=stockRuns();
report.B.rows[2]={slot:3,ms:8,status:"format"};
const pass={status:"complete",state:"pass",fields:{},reply:{finish:"stop",body:"text",format:"json"}};
const fail={...pass,state:"fail",fields:{sku:"missing",units:"missing",extra:true}};

test("a failure opens an offline single-pair preview, changes revoke consent and no experiment changes the original",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const titles=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1120},reducedMotion:"reduce",
      colorScheme:locale==="ko"||locale==="en"?"dark":"light"});
    page.setDefaultTimeout(12000);
    const errors:string[]=[],actions:string[]=[];
    const a=randomUUID(),b=randomUUID();
    let release=()=>{};
    const hold=new Promise<void>(resolve=>{release=resolve;});
    let wait=false,wrong=false,pressure=false;
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",req=>{
      const data=req.url()+JSON.stringify(req.headers())+(req.postData()??"");
      if(/private-repro|private-model|sensitive-answer|chat\/completions|api\/generate/.test(data))errors.push("upload");
    });
    await page.route("**/api/benchmarks/device-check",async route=>{
      const req=route.request(),h=req.headers(),action=h["x-device-action"];
      if(action==="available")return route.fulfill({status:403,json:{enabled:false}});
      actions.push(action);
      if(req.postData()||req.method()!=="POST")errors.push("not empty");
      const ok=(data:unknown)=>route.fulfill({json:data}).catch(()=>undefined);
      if(action==="diagnose-catalog"){
        if(h["x-diagnose-a"]!=="ollama"||h["x-diagnose-b"]!=="lm-studio")errors.push("service");
        return ok({A:[{id:a,label:"private-model:small"}],B:[{id:b,label:"private-model-2"}],ttlMs:120000});
      }
      if(action==="stop")return ok({requested:true});
      if(action!=="diagnose-start"||h["x-device-confirm"]!=="local-diagnostic"||h["x-diagnose-slot"]!=="3"||
          h["x-diagnose-order"]!=="BA"||h["x-diagnose-a"]!==a||h["x-diagnose-b"]!==b||
          h["x-diagnose-template"]!=="compact"||h["x-diagnose-mode"]!=="schema")errors.push("wrong request");
      if(pressure)return route.fulfill({status:412,json:{reason:"pressure"}});
      if(wait)await hold;
      return ok({result:{slot:wrong?4:3,order:"BA",mode:"schema",A:pass,B:fail,stop:null}});
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await root.locator("[data-stock-file]").setInputFiles(file(report));
    const review=root.locator("[data-stock-correction]");
    await review.locator(":scope > summary").press("Enter");
    const original=await review.innerText();
    assert.equal(await review.locator('[data-diagnose-task="B-1"]').count(),0);
    const opener=review.locator('[data-diagnose-task="B-3"]');
    await opener.press("Enter");
    const dialog=root.locator('[data-stock-diagnostic="3"]');
    await dialog.waitFor();
    titles.add(await dialog.locator("h3").innerText());
    assert.deepEqual(await dialog.locator("[data-diagnostic-step]").evaluateAll(steps=>steps.map(s=>s.getAttribute("data-diagnostic-step"))),["B","A"]);
    await dialog.locator("[data-diagnostic-cli] > summary").press("Enter");
    const command=dialog.locator("[data-diagnostic-command]");
    assert.match(await command.innerText(),/--order BA --mode prompt.*--diagnose 3 --template standard/);
    assert.doesNotMatch(await command.innerText(),/--run|--retry|--source|private|sensitive|[a-f0-9]{64}/);
    await checkAnalysisPanel(dialog,"diagnose-preview-"+locale);
    assert.deepEqual(actions,[]);
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"detached"});
    assert.ok(await opener.evaluate(el=>el===document.activeElement));
    await opener.press("Enter");
    const confirm=dialog.locator("[data-diagnostic-confirm]");
    const start=dialog.locator("[data-diagnostic-start]");
    const choose=async()=>{
      await dialog.locator("[data-diagnostic-catalog]").press("Enter");
      await dialog.locator("[data-diagnostic-select=A]").selectOption(a);
      await dialog.locator("[data-diagnostic-select=B]").selectOption(b);
      await confirm.press("Space");
      assert.ok(await start.isEnabled());
    };
    await choose();
    await dialog.locator("[data-diagnostic-template]").selectOption("compact");
    assert.ok(await start.isDisabled());
    await confirm.press("Space");
    await dialog.locator("[data-diagnostic-mode]").selectOption("schema");
    assert.ok(await start.isDisabled());
    await confirm.press("Space");
    assert.doesNotMatch((await command.textContent())??"",/private|--source/);
    await checkAnalysisPanel(dialog,"diagnose-ready-"+locale);
    assert.deepEqual(actions,["diagnose-catalog"]);
    await start.press("Enter");
    await dialog.locator("[data-diagnostic-result=done]").waitFor();
    await dialog.locator("[data-diagnostic-side=B][data-diagnostic-state=fail]").waitFor();
    assert.equal(await start.count(),0);
    assert.deepEqual(actions,["diagnose-catalog","diagnose-start"]);
    await checkAnalysisPanel(dialog,"diagnose-done-"+locale);
    if(locale==="en"){
      const [download]=await Promise.all([
        page.waitForEvent("download"),dialog.locator("[data-handoff-export]").press("Enter"),
      ]);
      const text=await readFile(await download.path(),"utf8");
      const counts=JSON.parse(text);
      assert.equal(counts.planned,2);
      assert.equal(counts.responses.complete,2);
      assert.doesNotMatch(text,/slot|sku|units|output|service|private-|sensitive|pass|fail/);
      assert.deepEqual(actions,["diagnose-catalog","diagnose-start"]);
      await dialog.locator("[data-diagnostic-reset]").press("Enter");
      pressure=true;
      await choose();
      await start.press("Enter");
      await dialog.locator("[data-diagnostic-error=pressure]").waitFor();
      assert.equal(await start.count(),0);
      assert.equal(await dialog.locator("[data-diagnostic-confirm]").count(),0);
      pressure=false;wrong=true;
      await choose();
      await start.press("Enter");
      await dialog.locator("[data-diagnostic-error=uncertain]").waitFor();
      assert.equal(await dialog.locator("[data-diagnostic-result]").count(),0);
      wrong=false;wait=true;
      await choose();
      const sent=page.waitForRequest(req=>req.headers()["x-device-action"]==="diagnose-start");
      await start.press("Enter");
      const ticket=(await sent).headers()["x-device-ticket"];
      const stopped=page.waitForRequest(r=>r.headers()["x-device-action"]==="stop"&&r.headers()["x-device-ticket"]===ticket);
      await dialog.locator("[data-diagnostic-stop]").press("Enter");
      await stopped;
      release();
      await dialog.locator("[data-diagnostic-error=cancelled]").waitFor();
      assert.equal(await dialog.locator("[data-diagnostic-result]").count(),0);
    }
    await dialog.locator("[data-diagnostic-close]").press("Enter");
    await dialog.waitFor({state:"detached"});
    assert.equal(await review.innerText(),original);
    assert.equal(await root.locator("[data-attempt-active],[data-error-history],[data-retry-command]").count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(titles.size,5);
});
