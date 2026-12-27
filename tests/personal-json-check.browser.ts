import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

test("7.35–39 · local example checks, keyboard selection, privacy and reset in five languages",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for (const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:1650},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(15000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const root=panel.locator("[data-personal-json-check]");
    await root.locator(":scope > summary").press("Enter");
    const expected=root.locator('[data-json-side="expected"]');
    const observed=root.locator('[data-json-side="observed"]');
    const completion=root.locator("[data-json-completion]");
    const inspect=root.locator("[data-json-inspect]");
    const rule=(key:string)=>root.locator('[data-json-rule="'+key+'"]');
    const verdict=(key:string)=>root.locator('[data-json-verdict="'+key+'"]').getAttribute("data-result");
    const issue=(kind:string)=>root.locator('[data-json-issue="'+kind+'"]');
    const view=root.locator("[data-json-view]");
    const next=root.locator("[data-json-next]");
    const save=root.locator("[data-json-export]");
    const clear=root.locator("[data-json-clear]");
    await root.locator("[data-example]").press("Enter");
    await inspect.press("Enter");
    await issue("notation").waitFor();
    assert.equal(await verdict("base"),"fail");
    await rule("extras").press("Space");
    await rule("arrays").press("Space");
    await next.press("Enter");
    await issue("permutation").waitFor();
    await next.press("Enter");
    await issue("missing").waitFor();
    await root.locator("[data-json-optional]").press("Space");
    assert.equal(await verdict("trial"),"pass");
    await view.selectOption("changed");
    await checkAnalysisPanel(root,"personal-json-"+locale);
    await rule("notation").press("Space");
    assert.equal(await verdict("trial"),"fail");
    await root.locator("[data-json-reset]").press("Enter");
    assert.equal(await verdict("trial"),"fail");
    assert.ok(!(await rule("notation").isChecked()));
    assert.equal(await view.inputValue(),"differences");

    const leaked:string[]=[];
    page.on("request",req=>{
      if ((req.url()+(req.postData()??"")).includes("private-canary")) leaked.push(req.method());
    });
    await expected.fill('{"private-canary":[{"price":12.30}]}');
    assert.equal(await root.locator("[data-json-results]").count(),0);
    await observed.fill('{"private-canary":[{"price":12.31}]}');
    assert.equal(await completion.inputValue(),"unknown");
    await inspect.press("Enter");
    assert.equal(await verdict("base"),"pending");
    assert.ok(await save.isDisabled());
    await completion.selectOption("partial");
    await root.locator('[data-json-pending="partial"]').waitFor();
    assert.ok(await save.isDisabled());
    await completion.selectOption("complete");
    assert.equal(await verdict("trial"),"fail");
    const result=root.locator("[data-json-results]");
    assert.doesNotMatch(await result.innerText(),/private-canary|12\.3/);
    await root.locator("[data-json-paths]").press("Space");
    assert.match(await result.innerText(),/private-canary\/0\/price/);
    await root.locator('[data-json-locate="observed"]').press("Enter");
    assert.equal(await observed.evaluate(node=>{
      const field=node as HTMLTextAreaElement;
      return document.activeElement===field && field.value.slice(field.selectionStart,field.selectionEnd);
    }),"12.31");
    const [download]=await Promise.all([page.waitForEvent("download"),save.press("Enter")]);
    const data=await readFile(await download.path(),"utf8");
    assert.deepEqual(JSON.parse(data),{
      schema:"studio.json-example-counts.v1",checks:1,baselineFailures:1,trialFailures:1,waived:0,added:0,
    });
    assert.deepEqual(leaked,[]);
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(store=>JSON.stringify(store).includes("private-canary"))));
    await observed.fill(String.raw`{"bad":0,"\u0062ad":1}`);
    await inspect.press("Enter");
    await root.locator('[data-error="duplicate"]').waitFor();
    assert.equal(await result.count(),0);
    await observed.fill('{"x":2');
    await inspect.press("Enter");
    await root.locator('[data-error="incomplete"]').waitFor();
    await clear.press("Enter");
    assert.equal(await expected.inputValue(),"");
    assert.equal(await observed.inputValue(),"");
    assert.ok(await expected.evaluate(n=>document.activeElement===n));
    assert.equal(await root.locator('[role="alert"]').count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
