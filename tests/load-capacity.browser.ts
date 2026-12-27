import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { loadFixture, oldLoad } from "./fixtures/local-load";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { readGoalFile } from "../features/benchmark/load-capacity-file";

const base=process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload=(value:unknown)=>({
  name:"private-report-name.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value)),
});

test("7.5–7.9 / 7.14–7.15 choose a level, trace misses and reuse verified goals in five languages",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1200],["zh-TW",320],["ja",410],["ko",710],["en",920]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:960},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(new URL("/benchmarks/device-check",base).href);
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const host=page.locator('[data-load="local-capacity"]');
    await host.locator(":scope > summary").press("Enter");
    const panel=host.locator("[data-load-capacity]");
    const open=()=>panel.locator(":scope > summary").press("Enter");
    const goal=(key:string)=>panel.locator('[data-goal="'+key+'"]');
    const pick=(value:string)=>panel.locator('[data-capacity-pick="'+value+'"]').waitFor();
    const setTargets=async()=>{
      await goal("answer").fill("400");
      await goal("accuracy").fill("75");
      await goal("joint").fill("75");
    };
    await host.locator('[data-slot="0"]').setInputFiles(upload(loadFixture()));
    await open();
    await pick("none");
    await setTargets();
    await pick("2");
    assert.match(await panel.locator("[data-capacity-passing]").innerText(),/2 \/ 2/);
    await panel.locator("[data-capacity-policy]").selectOption("least");
    await pick("1");
    const second=panel.locator('[data-capacity-level="2"]');
    await second.press("Space");
    assert.equal(await second.getAttribute("aria-pressed"),"true");
    await panel.locator("[data-capacity-trace] summary").press("Enter");
    await panel.locator("[data-capacity-order]").selectOption("slow");
    assert.match(await panel.locator("li").first().innerText(),/^#3/);
    await panel.locator("[data-capacity-filter]").selectOption("wrong");
    assert.equal(await panel.locator("li").count(),1);
    assert.match(await panel.locator("li").first().innerText(),/^#4/);
    await checkAnalysisPanel(panel,"capacity-choice-"+locale);
    const [download]=await Promise.all([
      page.waitForEvent("download"),panel.locator("[data-goals-save]").press("Enter"),
    ]);
    const raw=await readFile(await download.path(),"utf8");
    assert.equal(download.suggestedFilename(),"capacity-goals.json");
    assert.doesNotMatch(raw,/private-report|modelKey|darwin|arm64|lm-studio|measuredAt|artifact/);
    assert.equal((await readGoalFile(raw)).preference,"least");
    await goal("visible").fill("401");
    await panel.getByRole("alert").waitFor();
    assert.ok(await panel.locator("[data-goals-save]").isDisabled());
    assert.equal(await goal("visible").getAttribute("aria-invalid"),"true");
    assert.equal(await panel.locator("[data-capacity-pick]").count(),0);
    await panel.locator("[data-capacity-reset]").press("Enter");
    await pick("none");
    assert.equal(await goal("answer").inputValue(),"350");
    const reader=panel.locator("[data-goals-file]");
    const current=(key:string)=>panel.locator('[data-goals-state="'+key+'"]').waitFor();
    const original=upload(JSON.parse(raw));
    await reader.setInputFiles(upload({...JSON.parse(raw),answerMs:401}));
    await current("invalid");
    await pick("none");
    assert.equal(await panel.locator("[data-goals-apply]").count(),0);
    await reader.setInputFiles(original);
    await current("preview");
    assert.equal(await panel.locator("[data-goals-change]").count(),4);
    await pick("none");
    assert.equal(await goal("answer").inputValue(),"350");
    await checkAnalysisPanel(panel.locator("[data-capacity-files]"),"capacity-goals-"+locale);
    await panel.locator("[data-goals-apply]").press("Enter");
    await pick("1");
    assert.equal(await goal("answer").inputValue(),"400");
    assert.ok(await panel.locator("[data-goals-open]").evaluate(el=>document.activeElement===el));
    await reader.setInputFiles(original);
    await current("same");
    await panel.locator("[data-goals-undo]").press("Enter");
    await pick("none");
    assert.equal(await goal("answer").inputValue(),"350");
    assert.ok(await panel.locator("[data-goals-open]").evaluate(el=>document.activeElement===el));
    await reader.setInputFiles(original);
    await current("preview");
    await panel.locator("[data-goals-cancel]").press("Enter");
    await current("cancelled");
    if(locale==="en") {
      // Simulate a delayed disk read in the fixture tab only.
      await page.evaluate(()=>{
        const read=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          if(this.name==="delayed.json") {
            await new Promise<void>(resolve=>document.addEventListener("release-goals",()=>resolve(),{once:true}));
            document.documentElement.dataset.resumedGoals="1";
          }
          return read.call(this);
        };
      });
      await reader.setInputFiles({...original,name:"delayed.json"});
      await current("reading");
      await goal("answer").fill("500");
      await current("cancelled");
      await page.evaluate(()=>document.dispatchEvent(new Event("release-goals")));
      await page.waitForFunction(()=>document.documentElement.dataset.resumedGoals==="1");
      await reader.setInputFiles(upload({malformed:true}));
      await current("invalid");
      assert.equal(await goal("answer").inputValue(),"500");
      assert.equal(await panel.locator("[data-goals-apply]").count(),0);
    }
    const right=host.locator('[data-slot="1"]');
    await right.setInputFiles(upload(loadFixture(10)));
    await host.locator('[data-report="1"]').waitFor();
    await open();
    await setTargets();
    await pick("2");
    assert.equal(await panel.locator("[data-capacity-sample]").count(),2);
    await panel.locator("[data-capacity-source]").selectOption("B");
    await pick("none");
    assert.equal(await panel.locator("[data-capacity-sample]").getAttribute("data-capacity-sample"),"B");
    await right.setInputFiles(upload(oldLoad()));
    await panel.locator("[data-capacity-source]").waitFor({state:"detached"});
    await open();
    await panel.locator("[data-capacity-legacy]").waitFor();
    assert.equal(await panel.locator("[data-capacity-pick]").count(),0);
    await panel.locator("[data-capacity-source]").selectOption("A");
    await pick("none");
    assert.doesNotMatch(await panel.innerText(),/private-|[a-f0-9]{64}/);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
