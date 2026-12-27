import test from "node:test";
import assert from "node:assert/strict";
import { chromium,webkit } from "playwright";
import { extractionSchema,extractionLimit,syntheticTrial,type ExtractionReport } from "../features/benchmark/extraction-probe";
import { probeSlot } from "../features/benchmark/json-probe";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
function fixture():ExtractionReport {
  const rows=Array.from({length:8},(_,i)=>{
    const slot=probeSlot(i);
    const grade=syntheticTrial(slot.task,i===1?"extra":i===2?"case":"original").result;
    return {...slot,grade,ms:20,echoed:true};
  });
  return {schema:extractionSchema,rounds:1,outputLimit:extractionLimit,budgetMs:300000,timeoutMs:60000,stopped:null,rows};
}

test("7.26–27 · public extraction rehearsal and anonymous reports in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const p=await browser.newPage({locale,viewport:{width,height:1600},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    p.setDefaultTimeout(15000);
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=p.locator('[data-load="local-capacity"]');
    await panel.locator(':scope > summary').press("Enter");
    const root=panel.locator("[data-extraction-probe]");
    await root.locator(":scope > summary").press("Enter");
    const setup=root.locator("[data-extraction-setup]");
    await setup.locator("summary").press("Enter");
    const command=setup.locator(":scope > code");
    assert.doesNotMatch(await command.innerText(),/--run/);
    await setup.locator("input").first().press("Space");
    const first=await command.innerText();
    assert.match(first,/--run --out extraction-[a-f0-9]{16}\.json/);
    await setup.locator("button").first().press("Enter");
    assert.notEqual(await command.innerText(),first);
    await setup.locator("select").first().selectOption("lm-studio");
    assert.doesNotMatch(await command.innerText(),/--run/);
    await setup.locator("summary").press("Enter");

    const trial=root.locator("[data-extraction-trial]");
    await trial.locator("summary").press("Enter");
    const variant=trial.locator("[data-trial-kind]");
    await variant.selectOption("reorder");
    await trial.locator('[data-trial-strict="true"]').waitFor();
    await variant.selectOption("extra");
    await trial.locator('[data-trial-strict="false"]').waitFor();
    await trial.locator('[data-trial-relaxed="true"]').waitFor();
    await variant.selectOption("duplicate");
    await trial.locator('[data-trial-relaxed="false"]').waitFor();
    await variant.selectOption("precision");
    assert.match(await trial.locator("[data-trial-issue]").innerText(),/#1/);
    await checkAnalysisPanel(root,"extraction-trial-"+locale);
    await trial.locator("summary").press("Enter");

    const input=root.locator('[data-receipt-slot="A"]');
    const upload=(text:string)=>input.setInputFiles({name:"private-name.json",mimeType:"application/json",buffer:Buffer.from(text)});
    await upload(JSON.stringify(fixture()));
    const report=root.locator("[data-extraction-report]");
    await report.waitFor();
    const confirm=report.locator("[data-extraction-confirm]");
    const pairs=report.locator("[data-extraction-pair]");
    assert.equal(await pairs.count(),0);
    await confirm.press("Enter");
    const filter=report.locator("[data-extraction-filter]");
    await filter.selectOption("fail");
    assert.equal(await pairs.count(),2);
    await report.locator("[data-extraction-policy]").selectOption("relaxed");
    assert.equal(await pairs.count(),0);
    await confirm.press("Enter");
    await filter.selectOption("fail");
    assert.equal(await pairs.count(),1);
    await pairs.locator("summary").press("Enter");
    assert.match(await pairs.innerText(),/#3/);
    assert.doesNotMatch(await report.innerText(),/private-name|BLUE|MINT|PAID|DUE|12\.4/);
    await checkAnalysisPanel(root,"extraction-report-"+locale);
    await upload("{}");
    await root.getByRole("alert").waitFor();
    assert.equal(await report.count(),0);
    await root.locator('[data-receipt-clear="A"]').press("Enter");
    assert.ok(await input.evaluate(n=>document.activeElement===n));
    const partial=fixture();partial.rows=[];partial.stopped="identity";
    await upload(JSON.stringify(partial));
    await report.waitFor();
    assert.match(await report.innerText(),/0 \/ 4/);
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
