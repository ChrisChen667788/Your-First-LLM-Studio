import test from "node:test";
import assert from "node:assert/strict";
import { chromium,webkit } from "playwright";
import { receiptExamples } from "./fixtures/receipt-pairs";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown,name="synthetic-private-label.json")=>({
  name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value)),
});

test("7.30–34 · compare two synthetic receipt runs in five locales with keyboard, recovery and wait-time sensitivity",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const p=await browser.newPage({locale,viewport:{width,height:1450},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    p.setDefaultTimeout(15000);
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=p.locator('[data-load="local-capacity"]');
    await panel.locator(':scope > summary').press("Enter");
    const probe=panel.locator("[data-extraction-probe]");
    await probe.locator(":scope > summary").press("Enter");
    const {A,B}=receiptExamples();
    const root=probe.locator("[data-receipt-workspace]");
    const left=root.locator('[data-receipt-slot="A"]'), right=root.locator('[data-receipt-slot="B"]');
    const compare=root.locator("[data-receipt-comparison]");
    await right.setInputFiles(file(B));
    await root.locator("[data-extraction-report]").waitFor();
    assert.equal(await compare.count(),0);
    await left.setInputFiles(file(B));
    await root.locator('[data-receipt-conflict="duplicate"]').waitFor();
    await left.setInputFiles(file({...A,budgetMs:5000}));
    await root.locator('[data-receipt-conflict="budget"]').waitFor();
    await left.setInputFiles(file(A));
    await compare.waitFor();
    await right.setInputFiles(file({...B,privateText:"discarded-input"}));
    await root.getByRole("alert").waitFor();
    assert.equal(await compare.count(),0);
    await root.locator('[data-receipt-undo="B"]').press("Enter");
    await compare.waitFor();
    assert.ok(await right.evaluate(n=>n===document.activeElement));
    if(locale==="en") {
      await p.evaluate(`(() => {
        const original = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function(){
          const data=await original.call(this);
          if(this.name.startsWith("defer-")) await new Promise(resolve=>{
            document.addEventListener("finish-read",resolve,{once:true});
            document.documentElement.setAttribute("data-"+this.name.split(".")[0],"yes");
          });
          return data;
        };
      })()`);
      await right.setInputFiles(file(A,"defer-a.json"));
      await p.locator("[data-defer-a]").waitFor({state:"attached"});
      await right.setInputFiles(file({},"defer-b.json"));
      await p.locator("[data-defer-b]").waitFor({state:"attached"});
      await right.setInputFiles(file(B));
      await compare.waitFor();
      await p.evaluate(`new Promise(done=>{document.dispatchEvent(new Event("finish-read"));requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)));})`);
      assert.equal(await root.getByRole("alert").count(),0);
      assert.equal(await root.locator("[data-receipt-conflict]").count(),0);
    }
    assert.match(await compare.locator("[data-object-pairs]").innerText(),/7 \/ 8/);
    assert.doesNotMatch(await root.innerText(),/synthetic-private|defer-|discarded-input|MINT|BLUE/);
    await checkAnalysisPanel(compare,"receipt-overview-"+locale);
    await compare.locator('[data-receipt-policy="strict"]').press("Enter");
    await compare.locator('[data-receipt-cell="1-new"]').press("Enter");
    await compare.locator('[data-receipt-request="2"][open] summary:focus').waitFor();
    assert.equal(await compare.locator("[data-receipt-request]").count(),1);
    assert.equal(await compare.locator('[data-field-transition="new"]').count(),1);
    const filter=compare.locator("[data-receipt-view]");
    await filter.selectOption("invalid");
    await compare.locator("[data-receipt-jump]").press("Enter");
    await compare.locator('[data-receipt-request="8"][open]').waitFor();
    assert.equal(await compare.locator("[data-field-transition]").count(),0);
    await filter.selectOption("reversed");
    assert.equal(await compare.locator("[data-receipt-request]").count(),4);
    await compare.locator('[data-receipt-policy="relaxed"]').press("Enter");
    await filter.selectOption("reversed");
    assert.equal(await compare.locator("[data-receipt-request]").count(),2);
    await compare.locator('[data-receipt-arm]').selectOption("prompt");
    assert.equal(await compare.locator("[data-receipt-request]").count(),1);
    await compare.locator("[data-receipt-unfilter]").press("Enter");
    await filter.selectOption("policyChange");
    await compare.locator("[data-receipt-jump]").press("Enter");
    await compare.locator('[data-receipt-request="5"][open]').waitFor();
    const timing=compare.locator("[data-receipt-timing]");
    await timing.locator("summary").press("Enter");
    const beginning=timing.locator('[data-receipt-time="prompt1"]');
    assert.match(await beginning.innerText(),/1 \/ 2/);
    await timing.locator("input").press("Space");
    assert.match(await beginning.innerText(),/1 \/ 1/);
    await checkAnalysisPanel(compare,"receipt-drill-"+locale);
    await root.locator("[data-receipt-swap]").press("Enter");
    assert.equal(await compare.locator("[data-receipt-request]").count(),0);
    await compare.locator('[data-receipt-policy="strict"]').press("Enter");
    await compare.locator('[data-receipt-cell="1-new"]').press("Enter");
    await compare.locator('[data-receipt-request="1"][open]').waitFor();
    await root.locator('[data-receipt-clear="B"]').press("Enter");
    await root.locator("[data-extraction-report]").waitFor();
    await root.locator("[data-receipt-reset]").press("Enter");
    assert.equal(await root.locator("[data-receipt-ready],[data-receipt-undo]").count(),0);
    assert.ok(await left.evaluate(n=>n===document.activeElement));
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
