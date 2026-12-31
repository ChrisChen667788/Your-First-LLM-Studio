import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";
import {makeStockRecipe} from "../features/benchmark/stock-recovery";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"private-checklist.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
const hash=(value:Buffer|string)=>createHash("sha256").update(value).digest("hex");
const {first}=stockRuns();
const initial=file(first);
const retry=file({...first,schema:"studio.stock-retry.v1",slots:[1],source:hash(initial.buffer),budgetMs:300000,
  A:{...first.A,rows:first.A.rows.slice(0,1)},B:{...first.B,rows:first.B.rows.slice(0,1)}});
const plan=makeStockRecipe(first,[1,2,4,5],[3],60000);
function metadata(source:Buffer,change=false){
  const lane={modelHash:hash("selected"),resident:null,reply:null,catalog:null,variantHash:null,quantizationHash:null,
    loadedContext:4096,maxContext:8192,templateHash:hash("prompt"),instanceHash:null,serviceVersionHash:null,
    serviceVersion:null,temperature:0,topP:null,stopHash:null,maxTokens:100,revisionHash:null,replyModelHash:null};
  return file({schema:"studio.stock-identity.v2",tasks:"inventory.zh.1",source:hash(source),
    A:{...lane,service:first.A.service},
    B:{...lane,service:first.B.service,templateHash:change?hash("new prompt"):lane.templateHash}});
}

test("9.36 + 9.38 · inspect before answers, undo task filtering and isolate a new paired run",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1400},reducedMotion:"reduce",
      colorScheme:locale==="en"||locale==="ko"?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const raw=r.url()+(r.postData()??"");
      if(/private-checklist|sensitive-answer|chat\/completions|api\/generate/.test(raw)||raw.includes(hash(initial.buffer)))
        errors.push("unexpected transmission");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    const preview=root.locator("[data-recipe-standalone]");
    await preview.locator(":scope > summary").press("Enter");
    await preview.locator("[data-recipe-inspect]").setInputFiles(file(plan));
    await preview.locator("[data-recipe-summary]").waitFor();
    assert.match(await preview.innerText(),/60 s/);
    assert.equal(await root.locator("[data-retry-command]").count(),0);
    await checkAnalysisPanel(preview,"stock-recipe-"+locale);

    await root.locator("[data-stock-file]").setInputFiles(initial);
    const panel=root.locator("[data-stock-recovery]");
    await panel.locator("[data-recipe-delta]").waitFor();
    const slots=()=>panel.locator("[data-retry-slot]:checked").evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute("data-retry-slot"))));
    const confirm=panel.locator("[data-retry-confirm]"),commands=panel.locator("[data-retry-command]");
    const prepare=panel.locator("[data-retry-prepare]");
    assert.deepEqual(await slots(),[]);
    assert.ok(await confirm.isDisabled());
    await panel.locator("[data-checklist-apply]").press("Enter");
    assert.deepEqual(await slots(),plan.slots);
    assert.ok(!await confirm.isChecked());
    assert.match(await panel.locator("[data-scope-required]").innerText(),/3/);
    await panel.locator("[data-scope-include]").press("Enter");
    assert.deepEqual(await slots(),[1,2,3,4,5]);
    await panel.locator("[data-scope-narrow]").press("Enter");
    assert.deepEqual(await slots(),[1,2,3,5]);
    await panel.locator("[data-retry-budget]").fill("90");
    assert.deepEqual(await slots(),[1,2,3,5]);
    await confirm.press("Space");await prepare.press("Enter");
    assert.match(await commands.last().innerText(),/--budget-ms 90000.*--retry 1,2,3,5/);
    await panel.locator("[data-scope-undo]").press("Enter");
    assert.equal(await commands.count(),0);
    assert.deepEqual(await slots(),[1,2,3,4,5]);
    assert.ok(!await confirm.isChecked());
    await panel.locator("[data-checklist] > summary").press("Enter");
    const [download]=await Promise.all([page.waitForEvent("download"),panel.locator("[data-checklist-save]").press("Enter")]);
    const saved=JSON.parse(await readFile(await download.path(),"utf8"));
    assert.deepEqual(saved,{...plan,slots:[1,2,3,4,5],budgetMs:90000});
    await checkAnalysisPanel(panel,"stock-scope-"+locale);

    await root.locator("[data-stock-attempts] > summary").press("Enter");
    await root.locator("[data-attempt-file]").setInputFiles(retry);
    await root.locator("[data-attempt-active]").waitFor();
    const identity=root.locator("[data-stock-identity]");
    await identity.locator(":scope > summary").press("Enter");
    await identity.locator('[data-identity-file="initial"]').setInputFiles(metadata(initial.buffer));
    const right=identity.locator('[data-identity-file="retry"]');
    await right.setInputFiles(metadata(retry.buffer,true));
    await identity.locator("[data-identity-compare]:enabled").press("Enter");
    await identity.locator("[data-scope-jump]").press("Enter");
    assert.ok(await panel.locator(":scope > summary").evaluate(n=>document.activeElement===n));
    await panel.locator('[data-scope-change="B"] [data-scope-template]').waitFor();
    assert.deepEqual(await slots(),[1,2,3,4,5,6]);
    assert.equal(await panel.locator("[data-retry-slot]:disabled").count(),6);
    assert.equal(await commands.count(),0);
    await confirm.press("Space");await prepare.press("Enter");
    assert.match(await commands.last().innerText(),/--run --out/);
    assert.doesNotMatch(await commands.last().innerText(),/--source|--retry/);
    await right.setInputFiles(metadata(retry.buffer));
    await identity.locator("[data-identity-compare]:enabled").press("Enter");
    assert.equal(await commands.count(),0);
    assert.deepEqual(await slots(),[]);
    assert.equal(await panel.locator("[data-scope-undo]").count(),0);
    assert.ok(!await confirm.isChecked());
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
