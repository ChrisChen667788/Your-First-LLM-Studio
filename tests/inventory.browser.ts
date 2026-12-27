import assert from "node:assert/strict";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"private-inventory.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});

// A deliberately synthetic pair. Slot 1 regresses, slot 2 recovers, slot 3
// is truncated in B and all other slots pass. The report has no reference.
function report(){
  const skus=["0032","0048","0136","0007","0030","0099"];
  const quantities=[9,24,21,0,8,15];
  function rows(side:"A"|"B"){
    return skus.map((sku,i)=>{
      const slot=i+1,ms=slot*10;
      if(side==="B"&&slot===3)return {slot,ms,status:"truncated"};
      const units=slot===(side==="A"?2:1)?-1:quantities[i];
      return {slot,ms,status:"complete",output:JSON.stringify({sku,units})};
    });
  }
  return {schema:"studio.stock-pair.v1",order:"BA",mode:"schema",timeoutMs:120000,budgetMs:360000,stop:null,
    A:{service:"lm-studio",rows:rows("A")},B:{service:"ollama",rows:rows("B")}};
}

test("9.5–9.9 · inventory commands, preview, recovery, busy guard and import in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:1500},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(25000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    const single=panel.locator("[data-personal-json-check]");
    const batch=single.locator("[data-personal-json-batch]");
    for(const parent of [panel,single,batch]) await parent.locator(":scope > summary").press("Enter");
    assert.equal(await batch.locator("[data-inventory]").count(),0);
    await batch.locator("[data-dual-toggle]").press("Space");
    const setup=batch.locator("[data-inventory]");
    const summary=setup.locator(":scope > summary");
    await summary.press("Enter");
    const prepare=setup.locator("[data-stock-prepare]");
    const previewCommand=setup.locator('[data-stock-command="false"]');
    const runCommand=setup.locator('[data-stock-command="true"]');
    const input=setup.locator("[data-stock-file]");
    const preview=setup.locator("[data-stock-preview]");
    const load=setup.locator("[data-stock-load]");
    const empty=setup.locator("[data-stock-clear]");
    const expected=batch.locator('[data-jsonl-side="expected"]');
    const a=batch.locator('[data-jsonl-side="observed"]');
    const b=batch.locator('[data-jsonl-side="candidate"]');
    const sent:string[]=[];
    page.on("request",r=>{
      if(/private-canary|private-inventory|\/v1\/chat\/completions|\/api\/generate/.test(r.url()+(r.postData()??"")))sent.push(r.method());
    });
    assert.equal(await runCommand.count(),0);
    await prepare.press("Enter");
    assert.doesNotMatch(await previewCommand.innerText(),/--run|--out/);
    const first=await runCommand.innerText();
    assert.match(first,/--order AB --mode prompt --timeout-ms 60000 --budget-ms 360000 --run --out inventory-[a-f0-9]{24}\.json/);
    await prepare.press("Enter");
    assert.notEqual(await runCommand.innerText(),first);
    await setup.locator("[data-stock-order]").selectOption("BA");
    assert.equal(await runCommand.count(),0);
    await setup.locator("[data-stock-mode]").selectOption("schema");
    await setup.locator("[data-stock-timeout]").selectOption("120000");
    await prepare.press("Enter");
    assert.match(await runCommand.innerText(),/--order BA --mode schema --timeout-ms 120000/);

    const pair=report();
    await input.setInputFiles(file(pair));
    await preview.waitFor();
    assert.equal(await preview.locator("tbody tr").count(),6);
    assert.match(await preview.innerText(),/B → A/);
    assert.doesNotMatch(await preview.innerText(),/private-inventory|0032|custom_id/);
    assert.equal(await expected.inputValue(),"");
    assert.ok(await load.isEnabled());
    await checkAnalysisPanel(setup,"inventory-"+locale);
    await input.setInputFiles(file({...pair,expected:"forged"}));
    await setup.getByRole("alert").waitFor();
    assert.equal(await preview.count(),0);
    await empty.press("Enter");
    assert.equal(await setup.getByRole("alert").count(),0);
    await input.setInputFiles(file({...pair,stop:"identity",A:{...pair.A,rows:pair.A.rows.slice(0,2)}}));
    await preview.waitFor();
    assert.ok(await load.isDisabled());
    await empty.press("Enter");
    assert.equal(await preview.count(),0);
    await input.setInputFiles(file(pair));
    await preview.waitFor();
    for(const field of [expected,a,b]){
      await field.fill("private-canary");
      assert.ok(await load.isDisabled());
      assert.equal(await field.inputValue(),"private-canary");
      await field.fill("");
      assert.ok(await load.isEnabled());
    }
    await load.press("Enter");
    assert.equal(await preview.count(),0);
    const refs=(await expected.inputValue()).split("\n");
    assert.equal(refs.length,6);
    assert.deepEqual(JSON.parse(refs[0]),{custom_id:"1",expected:{sku:"0032",units:9}});
    assert.equal((await a.inputValue()).split("\n").length,6);
    assert.equal(JSON.parse((await b.inputValue()).split("\n")[2]).status,"partial");
    await batch.locator("[data-jsonl-inspect]").press("Enter");
    const review=batch.locator("[data-dual-results]");
    await review.waitFor();
    assert.equal(await review.locator("[data-dual-comparable]").innerText(),"5 / 6");
    for(const key of ["regression","recovery","gap"])
      assert.equal(await review.locator('[data-dual-count="'+key+'"]').innerText(),"1");
    await input.setInputFiles(file(pair));
    await preview.waitFor();
    assert.ok(await load.isDisabled());
    await batch.locator("[data-jsonl-clear]").press("Enter");
    assert.ok(await load.isEnabled());
    await summary.press("Enter");
    await preview.waitFor({state:"detached"});
    await summary.press("Enter");
    await prepare.waitFor();
    assert.equal(await runCommand.count(),0);
    assert.equal(await preview.count(),0);
    assert.deepEqual(sent,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
