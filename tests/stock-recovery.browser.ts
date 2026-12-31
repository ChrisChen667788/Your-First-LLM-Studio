import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

// Only a file fixture. B finishes before A is interrupted. A's request #1
// is right at 90% of the limit, and B's second return has no usable JSON.
function fixture(stop:"timeout"|"identity"){
  const rows=(ms:number[])=>ms.map((duration,i)=>({slot:i+1,ms:duration,status:"complete",output:'{"sku":"private-stock-answer","units":9}'}));
  const report={
    schema:"studio.stock-pair.v1",order:"BA",mode:"schema",timeoutMs:1000,budgetMs:10000,stop,
    A:{service:"ollama",rows:rows([900,200,400,300])},
    B:{service:"lm-studio",rows:rows([300,100,200,100,100,100])},
  };
  Object.assign(report.A.rows[0],{loadNs:1500000});
  Object.assign(report.A.rows[1],{loadNs:900000000});
  Object.assign(report.B.rows[1],{status:"format",output:undefined});
  return {name:"private-recovery.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(report)+"\r\n")};
}

test("9.20–24 · diagnose BA, choose pairs and preview a bounded retry with the keyboard in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const file=fixture("timeout");
  const source=createHash("sha256").update(file.buffer).digest("hex");
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1500},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(25000);
    const errors:string[]=[],leaks:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const value=r.url()+(r.postData()??"");
      if(value.includes(source)||/private-recovery|private-stock-answer|\/v1\/chat\/completions|\/api\/generate/.test(value))leaks.push(r.method());
    });
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    const single=panel.locator("[data-personal-json-check]");
    const batch=single.locator("[data-personal-json-batch]");
    for(const parent of [panel,single,batch])await parent.locator(":scope > summary").press("Enter");
    await batch.locator("[data-dual-toggle]").press("Space");
    const setup=batch.locator("[data-inventory]");
    await setup.locator(":scope > summary").press("Enter");
    const input=setup.locator("[data-stock-file]");
    await input.setInputFiles(file);
    const info=setup.locator("[data-stock-diagnosis]");
    await info.locator('[data-diagnosis-action="timeout"]').waitFor();
    await info.locator('[data-first-missing="A-5"]').waitFor();
    assert.match(await info.locator('[data-diagnosis-count="recorded"]').innerText(),/10 \/ 12$/);
    assert.match(await info.locator('[data-diagnosis-count="invalid"]').innerText(),/1$/);
    assert.match(await info.locator('[data-diagnosis-count="missing"]').innerText(),/2$/);
    if(locale==="en"){
      // A settled interruption should not keep announcing the same progress.
      // Count DOM mutations over two timer ticks, including identical text rewrites.
      const changes=await setup.evaluate(async root=>{
        const live='[role="status"],[role="alert"],[aria-live="polite"],[aria-live="assertive"]';
        const messages=root.querySelectorAll(live).length;
        let updates=0;
        const observer=new MutationObserver(records=>{
          for(const record of records){
            const target=record.target instanceof Element?record.target:record.target.parentElement;
            const replaced=[...Array.from(record.addedNodes),...Array.from(record.removedNodes)]
              .some(n=>n instanceof Element&&(n.matches(live)||n.querySelector(live)));
            if(target?.closest(live)||replaced)updates++;
          }
        });
        observer.observe(root,{subtree:true,childList:true,characterData:true,attributeFilter:["aria-live","role"]});
        await new Promise(resolve=>setTimeout(resolve,2100));
        observer.disconnect();
        return {messages,updates};
      });
      assert.ok(changes.messages>=2);
      assert.equal(changes.updates,0);
    }
    assert.equal(await info.locator("[data-near-timeout]").count(),1);
    await info.locator('[data-near-timeout="A-1"]').waitFor();
    await info.locator("[data-stock-timing] > summary").press("Enter");
    await info.locator('[data-stock-lane="A"] [data-first-ms="900"]').waitFor();
    await info.locator('[data-stock-lane="A"] [data-median-ms="300"]').waitFor();
    assert.match(await info.locator('[data-stock-load-ns="A-1"][data-state="reported"]').innerText(),/1500000 ns/);
    await info.locator('[data-stock-load-ns="A-2"][data-state="conflict"]').waitFor();
    await info.locator('[data-stock-load-ns="A-3"][data-state="unknown"]').waitFor();
    await checkAnalysisPanel(info,"stock-timing-"+locale);
    await info.locator("[data-stock-timing] > summary").press("Enter");

    const recovery=setup.locator("[data-stock-recovery]");
    await recovery.locator(":scope > summary").press("Enter");
    const slots=()=>recovery.locator("[data-retry-slot]:checked").evaluateAll(nodes=>nodes.map(n=>n.getAttribute("data-retry-slot")));
    const size=recovery.locator("[data-retry-size]"),covered=recovery.locator("[data-retry-coverage]");
    const estimate=recovery.locator("[data-retry-estimate]"),upper=recovery.locator("[data-retry-upper]");
    const budget=recovery.locator("[data-retry-budget]"),over=recovery.locator("[data-retry-over]");
    const add=recovery.locator("[data-add-format]"),reset=recovery.locator("[data-retry-reset]");
    const confirm=recovery.locator("[data-retry-confirm]"),prepare=recovery.locator("[data-retry-prepare]");
    const commands=recovery.locator("[data-retry-command]");
    assert.deepEqual(await slots(),["5","6"]);
    assert.equal(await size.innerText(),"4");
    assert.equal(await covered.innerText(),"2 / 4");
    assert.equal(await estimate.innerText(),"1.6 s");
    assert.equal(await upper.innerText(),"6 s");
    assert.ok(await prepare.isDisabled());
    await add.press("Enter");
    assert.deepEqual(await slots(),["2","5","6"]);
    assert.ok(await add.isDisabled());
    assert.equal(await size.innerText(),"6");
    assert.equal(await covered.innerText(),"4 / 6");
    assert.equal(await estimate.innerText(),"2 s");
    assert.equal(await upper.innerText(),"8 s");
    await budget.fill("0.5");
    assert.equal(await budget.getAttribute("aria-invalid"),"true");
    assert.ok(await confirm.isDisabled());
    assert.equal(await upper.innerText(),"—");
    await budget.fill("1");
    await over.waitFor();
    assert.equal(await upper.innerText(),"1 s");
    await budget.fill("2.5");
    assert.equal(await over.count(),0);
    assert.equal(await upper.innerText(),"2.5 s");
    assert.match(await recovery.locator("[data-retry-order]").innerText(),/B → A · 2, 5, 6/);
    assert.ok(await prepare.isDisabled());
    assert.equal(await commands.count(),0);
    await confirm.press("Space");
    await prepare.press("Enter");
    assert.equal(await commands.count(),2);
    const preview=await recovery.locator('[data-retry-command="false"]').textContent();
    const run=await recovery.locator('[data-retry-command="true"]').textContent();
    assert.ok(preview&&run);
    assert.doesNotMatch(preview,/--run|--out/);
    assert.match(run,/--run --out inventory-[a-f0-9]{24}\.json/);
    for(const text of [preview,run]){
      assert.match(text,/--order BA --mode schema --timeout-ms 1000 --budget-ms 2500/);
      assert.ok(text.includes("--retry 2,5,6 --source "+source));
      assert.doesNotMatch(text,/private-stock-answer|private-recovery/);
    }
    await checkAnalysisPanel(recovery,"stock-recovery-"+locale);
    await budget.fill("3");
    assert.equal(await commands.count(),0);
    assert.ok(!await confirm.isChecked()&&await prepare.isDisabled());
    await confirm.press("Space");
    await prepare.press("Enter");
    assert.equal(await commands.count(),2);
    await recovery.locator('[data-retry-slot="1"]').press("Space");
    assert.equal(await commands.count(),0);
    assert.ok(!await confirm.isChecked()&&await prepare.isDisabled());
    await reset.press("Enter");
    assert.ok(await recovery.locator('[data-retry-slot="1"]').evaluate(node=>document.activeElement===node));
    assert.deepEqual(await slots(),["5","6"]);
    assert.equal(await budget.inputValue(),"10");
    assert.ok(await prepare.isDisabled());
    await input.setInputFiles(fixture("identity"));
    await info.locator('[data-diagnosis-action="identity"]').waitFor();
    assert.equal(await recovery.count(),0);
    assert.ok(await setup.locator("[data-stock-load]").isDisabled());
    await setup.locator("[data-stock-clear]").press("Enter");
    assert.equal(await info.count(),0);
    assert.deepEqual(leaks,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
