import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
import test from "node:test";
import {chromium,webkit,type Locator,type Page} from "playwright";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"private-main.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
async function download(page:Page,button:Locator){
  const [event]=await Promise.all([page.waitForEvent("download"),button.press("Enter")]);
  const bytes=await readFile(await event.path());
  return JSON.parse(bytes.toString());
}
test("9.25–29 · restore critical tasks, isolate retries, verify count-only export and wrong source",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const {first}=stockRuns();
  first.B.rows.splice(4);first.stop="cancelled";
  const original=file(first);
  const source=createHash("sha256").update(original.buffer).digest("hex");
  const retry={...first,schema:"studio.stock-retry.v1",slots:[5,6],source,stop:null,
    A:{service:first.A.service,rows:[5,6].map(slot=>({slot,status:"empty",ms:8}))},
    B:{service:first.B.service,rows:[5,6].map(slot=>({slot,status:"empty",ms:6}))}};
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1550},colorScheme:width<600?"dark":"light",reducedMotion:"reduce"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const s=r.url()+(r.postData()||"");
      if(s.includes(source)||/private-main|sensitive-answer|\/chat\/completions/.test(s))errors.push("private request");
    });
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    const show=(locator:Locator)=>locator.locator(":scope > summary").press("Enter");
    for(const selector of ['[data-load="local-capacity"]','[data-personal-json-check]','[data-personal-json-batch]'])await show(page.locator(selector));
    await page.locator("[data-dual-toggle]").press("Space");
    await show(root);
    await root.locator("[data-stock-record-load]").press("Space");
    await root.locator("[data-stock-prepare]").press("Enter");
    assert.match(await root.locator('[data-stock-command="true"]').innerText(),/--load-timing$/);
    await root.locator("[data-stock-file]").setInputFiles(original);
    const recovery=root.locator("[data-stock-recovery]"),attempts=root.locator("[data-stock-attempts]");
    const review=root.locator("[data-stock-correction]"),checklist=root.locator("[data-checklist]");
    const key=review.locator('[data-correction-critical="3"]');
    await show(review);
    await key.press("Space");
    await show(recovery);await show(checklist);
    const saved=await download(page,checklist.locator("[data-checklist-save]"));
    assert.deepEqual(saved.critical,[3]);assert.deepEqual(saved.slots,[5,6]);
    assert.doesNotMatch(JSON.stringify(saved),/model|sku|units|ms\/|source|sensitive-answer|private-main|ollama/i);
    await key.press("Space");
    await recovery.locator('[data-retry-slot="2"]').press("Space");
    await recovery.locator("[data-retry-confirm]").press("Space");
    const load=checklist.locator("[data-checklist-file]");
    for(const diff of [{tasks:"wrong"},{mode:"schema"}]){
      await load.setInputFiles(file({...saved,...diff}));
      await checklist.getByRole("alert").waitFor();
      assert.equal(await checklist.locator("[data-checklist-apply]").count(),0);
    }
    await load.setInputFiles(file(saved));
    await checklist.locator("[data-checklist-preview]").waitFor();
    assert.ok(!await key.isChecked());
    await checklist.locator("[data-checklist-apply]").press("Enter");
    assert.ok(await key.isChecked());
    assert.ok(!await recovery.locator('[data-retry-slot="2"]').isChecked());
    assert.ok(!await recovery.locator("[data-retry-confirm]").isChecked());
    await show(attempts);
    const input=attempts.locator("[data-attempt-file]"),select=attempts.locator("[data-attempt-select]");
    const after=review.locator('[data-correction-verdict="after"]');
    await input.setInputFiles(file(retry));
    await after.waitFor();
    await review.locator("[data-correction-unchecked]").waitFor();
    await input.setInputFiles(file(retry));
    await attempts.locator("[data-attempt-duplicate]").waitFor();
    assert.equal(await select.locator("option").count(),2);
    await input.setInputFiles(file({...retry,source:"0".repeat(64)}));
    await attempts.locator('[data-attempt-error="source"]').waitFor();
    assert.equal(await after.count(),0);
    await input.setInputFiles(file({...retry,budgetMs:300000}));
    await attempts.locator('[data-attempt-active="1"]').waitFor();
    await select.selectOption("0");
    await attempts.locator('[data-attempt-active="0"]').waitFor();
    await show(review.locator("[data-correction-preview]"));
    const counts=await download(page,review.locator("[data-correction-download]"));
    assert.equal(counts.unchecked,1);
    assert.equal(counts.after.verdict,"insufficient");
    assert.doesNotMatch(JSON.stringify(counts),/slots|output|sku|units|private-main|sensitive-answer|source|ollama/);
    await checkAnalysisPanel(review,"stock-correction-"+locale);
    await attempts.locator("[data-attempt-clear]").press("Enter");
    assert.equal(await after.count(),0);
    assert.ok(await input.evaluate(e=>e===document.activeElement));
    await root.locator("[data-stock-clear]").press("Enter");
    assert.equal(await review.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
