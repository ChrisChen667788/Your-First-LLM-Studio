import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const lines=[1,2,3,4,5];
const task=(n:number)=>"private-canary-"+n;
const expected=lines.map(n=>JSON.stringify({custom_id:task(n),expected:{"private-field":n}})).join("\n");
function outputs(s:string) {
  return lines.filter(n=>s[n-1]!=="-").map(n=>JSON.stringify({
    custom_id:task(n),status:"complete",output:{"private-field":s[n-1]==="1"?n:-1},
  })).reverse().join("\n");
}

test("9.10–13 · required rows, settings, sensitivity and private count preview in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1550},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(25000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    const single=panel.locator("[data-personal-json-check]");
    const batch=single.locator("[data-personal-json-batch]");
    for(const parent of [panel,single,batch]) await parent.locator(":scope > summary").press("Enter");
    const requests:string[]=[];
    page.on("request",r=>{if((r.url()+(r.postData()??"")).includes("private-canary")) requests.push(r.method());});
    await batch.locator("[data-dual-toggle]").press("Space");
    const ref=batch.locator('[data-jsonl-side="expected"]');
    const A=batch.locator('[data-jsonl-side="observed"]');
    const B=batch.locator('[data-jsonl-side="candidate"]');
    const compare=batch.locator("[data-jsonl-inspect]");
    const review=batch.locator("[data-dual-results]");
    const filter=review.locator("[data-dual-filter]");
    const decision=review.locator("[data-dual-decision]");
    const open=decision.locator(":scope > summary");
    const keys=decision.locator("[data-mark-panel] > summary");
    const mark=decision.locator('[data-mark-line="2"]');
    const floor=decision.locator('[data-threshold="floor"]');
    const prior=decision.locator('[data-observation="base"]');
    const trial=decision.locator('[data-observation="trial"]');
    await ref.fill(expected);
    await A.fill(outputs("01011"));
    await B.fill(outputs("10111"));
    await compare.press("Enter");
    await open.press("Enter");
    await prior.locator('[data-verdict-kind="try"]').waitFor();
    await filter.selectOption("regression");
    await keys.press("Enter");
    assert.equal(await decision.locator("[data-mark-line]").count(),5);
    await decision.locator("[data-mark-all]").press("Enter");
    assert.ok(await mark.isChecked());
    await filter.selectOption("recovery");
    assert.ok(await mark.isChecked());
    await decision.locator("[data-mark-clear]").press("Enter");
    assert.equal(await mark.isChecked(),false);
    await decision.locator("[data-mark-undo]").press("Enter");
    assert.ok(await mark.isChecked());
    await prior.locator('[data-decision-reason="veto"]').waitFor();
    const pivots=prior.locator('[data-impact="pivots"]');
    await pivots.locator("summary").press("Enter");
    assert.equal(await pivots.locator("[data-impact-line]").count(),1);
    await checkAnalysisPanel(decision,"dual-decision-"+locale);
    await pivots.locator('[data-impact-line="2"]').press("Enter");
    await review.locator('[data-dual-status="regression"]:focus').waitFor();
    assert.equal(await filter.inputValue(),"all");
    await decision.locator('[data-mark-jump="3"]').press("Enter");
    await review.locator('[data-dual-status="recovery"]:focus').waitFor();
    await floor.fill("101");
    await decision.getByRole("alert").waitFor();
    assert.equal(await prior.count(),0);
    assert.equal(await decision.locator("[data-decision-download]").count(),0);
    await floor.fill("80");
    await decision.locator("[data-decision-preview] summary").press("Enter");
    const [download]=await Promise.all([page.waitForEvent("download"),decision.locator("[data-decision-download]").press("Enter")]);
    const raw=await readFile(await download.path(),"utf8");
    await download.delete();
    assert.doesNotMatch(raw,/private|custom_id|floor|paths|threshold|minimum/);
    assert.equal(JSON.parse(raw).base.verdict,"retain");
    assert.equal(JSON.parse(raw).trial.vetoes,1);
    await decision.locator("[data-decision-reset]").press("Enter");
    assert.equal(await decision.locator("[data-mark-line]:checked").count(),0);
    assert.equal(await decision.locator("[data-decision-download]").isVisible(),false);
    await trial.locator('[data-verdict-kind="try"]').waitFor();

    await B.fill(outputs("1-111"));
    assert.equal(await decision.count(),0);
    await compare.press("Enter");await open.press("Enter");await keys.press("Enter");
    await mark.press("Space");
    await prior.locator('[data-verdict-kind="insufficient"]').waitFor();
    await prior.locator('[data-decision-reason="keyGap"]').waitFor();
    await batch.locator("[data-jsonl-clear]").press("Enter");
    await batch.locator("[data-jsonl-example]").press("Enter");
    await compare.press("Enter");await open.press("Enter");
    await review.locator('[data-dual-rule="arrays"]').press("Space");
    await prior.locator('[data-verdict-kind="retain"]').waitFor();
    await trial.locator('[data-verdict-kind="try"]').waitFor();
    await decision.locator("[data-decision-changed]").waitFor();
    assert.deepEqual(requests,[]);
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(store=>JSON.stringify(store).includes("private-canary"))));
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
