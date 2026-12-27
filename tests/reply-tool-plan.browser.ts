import test from "node:test";
import assert from "node:assert/strict";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

function response(names:string[],finish_reason="tool_calls"){
  const tool_calls=names.map((name,index)=>({type:"function",id:"private-id-"+index,
    function:{name,arguments:'{"amount":2.51}'}}));
  const choices=[{index:0,finish_reason,message:{role:"assistant",content:null,tool_calls}}];
  return {name:"private-response.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({choices}))};
}

test("9.14–16 · order, private argument differences, original positions and correction in five languages",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1550},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(22000);
    const errors:string[]=[],leaks:string[]=[];
    page.on("pageerror",err=>errors.push(err.message));
    page.on("request",r=>{if((r.url()+(r.postData()??"")).includes("private-"))leaks.push(r.method());});
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    for(const selector of ['[data-load="local-capacity"]',"[data-personal-json-check]","[data-reply-inspector]"])
      await page.locator(selector+" > summary").press("Enter");
    const root=page.locator("[data-reply-inspector]"),file=root.locator("[data-reply-file]");
    const inspect=root.locator("[data-reply-inspect]:enabled");
    const panel=root.locator("[data-tool-expectation]"), open=panel.locator(":scope > summary");
    const input=panel.locator("[data-expect-input]"),check=panel.locator("[data-expect-check]");
    const result=panel.locator("[data-expect-result]");
    const clear=panel.locator("[data-expect-clear]");
    const names=["private-stock","private-check","private-stock"];
    const expected='[\n {"name":"private-check","arguments":{"amount":2.51}},\n {"name":"private-stock","arguments":{"amount":2.50}},\n {"name":"private-stock","arguments":{"amount":2.51}}\n]';
    await file.setInputFiles(response(names));
    await inspect.press("Enter");
    await open.press("Enter");
    await panel.locator("[data-expect-example]").press("Enter");
    assert.ok((await input.inputValue()).includes('"optional":true'));
    await input.fill(expected);
    await check.press("Enter");
    await result.locator('[data-expect-pass="false"]').waitFor();
    assert.equal(await result.locator("[data-expect-order]").count(),2);
    const bad=result.locator('[data-expect-row="mismatch"]');
    await bad.locator("summary").press("Enter");
    await bad.locator("[data-expect-value]").press("Enter");
    assert.equal(await input.evaluate(node=>{
      const box=node as HTMLTextAreaElement;
      return document.activeElement===box && box.value.slice(box.selectionStart,box.selectionEnd);
    }),"2.50");
    assert.doesNotMatch(await result.innerText(),/private-|amount|2\.5/);
    await checkAnalysisPanel(panel,"reply-tool-plan-"+locale);
    await input.fill('[{"name":"private-stock","arguments":42}]');
    assert.equal(await result.count(),0);
    await check.press("Enter");
    await panel.locator('[data-expect-error="arguments"]').waitFor();
    assert.equal(await input.evaluate(node=>{
      const box=node as HTMLTextAreaElement;
      return box.value.slice(box.selectionStart,box.selectionEnd);
    }),"42");
    const matching=JSON.stringify(names.map(name=>({name,arguments:{amount:2.51}})));
    await input.fill(matching);
    await check.press("Enter");
    await result.locator('[data-expect-pass="true"]').waitFor();
    await file.setInputFiles(response(names,"stop"));
    await result.waitFor({state:"detached"});
    await inspect.press("Enter");
    await open.press("Enter");
    assert.equal(await input.inputValue(),"");
    await input.fill(matching);
    await check.press("Enter");
    await panel.locator("[data-expect-blocked]").waitFor();
    await panel.locator('[data-expect-pass="false"]').waitFor();
    await clear.press("Enter");
    assert.equal(await input.inputValue(),"");
    assert.ok(await input.evaluate(node=>document.activeElement===node));
    assert.equal(await result.count(),0);
    await input.fill(expected);
    await open.press("Enter");
    await page.waitForFunction(()=>document.querySelector<HTMLTextAreaElement>("[data-expect-input]")?.value==="");
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(storage=>JSON.stringify(storage).includes("private-stock"))));
    assert.deepEqual(leaks,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
