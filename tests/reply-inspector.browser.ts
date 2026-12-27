import test from "node:test";
import assert from "node:assert/strict";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(text:string,name="private-name.json")=>({name,mimeType:"application/json",buffer:Buffer.from(text)});
const choice=(index:number,finish_reason:string,message:object)=>({index,finish_reason,message:{role:"assistant",...message}});
const response=(...choices:unknown[])=>JSON.stringify({id:"private-canary",object:"chat.completion",choices});

test("8.24–27 · read-only response review, finish signals and tool checks in five locales",async t=>{
  const engine=process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium;
  const browser=await engine.launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1450},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(20000);
    const errors:string[]=[],leaks:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if((r.url()+(r.postData()??"")).includes("private-"))leaks.push(r.method());});
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const single=panel.locator("[data-personal-json-check]");
    await single.locator(":scope > summary").press("Enter");
    const root=single.locator("[data-reply-inspector]");
    const toggle=root.locator(":scope > summary");
    await toggle.press("Enter");
    const input=root.locator("[data-reply-file]"), expected=root.locator("[data-reply-expected]");
    const select=root.locator("[data-reply-index]"), run=root.locator("[data-reply-inspect]");
    const result=root.locator("[data-reply-result]"), clear=root.locator("[data-reply-clear]");
    const required=root.locator("[data-reply-required]");
    await root.locator("[data-reply-example]").press("Enter");
    await run.press("Enter");
    await result.locator('[data-reply-strict="fail"]').waitFor();
    const unwrap=root.locator("[data-reply-unwrap]");
    await unwrap.focus();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
    assert.ok(await unwrap.evaluate(node=>document.activeElement===node),"a delayed render must not steal keyboard focus");
    await page.keyboard.press("Space");
    await result.locator('[data-reply-preview="json"]').waitFor();
    await result.locator('[data-reply-field="notation"]').waitFor();
    await result.locator('[data-reply-failed="1"]').waitFor();
    assert.equal(await result.locator('[data-reply-strict="fail"]').count(),1);
    await checkAnalysisPanel(root,"reply-fence-"+locale);
    await clear.press("Enter");
    assert.equal(await result.count(),0);
    assert.ok(await input.evaluate(node=>node===document.activeElement));

    const fn=(id:string,args:string)=>({type:"function",id,function:{name:"private-fn",arguments:args}});
    const data=response(
      choice(5,"stop",{content:'{"private-field":9007199254740992}',reasoning_content:"private-thought"}),
      choice(3,"length",{content:"",refusal:"private-refusal",reasoning:"private-trace"}),
      choice(7,"tool_calls",{content:null,tool_calls:[fn("private-a","{}"),fn("private-b",'{"private-canary":')]}),
    );
    await input.setInputFiles(file(data));
    await select.waitFor();
    assert.equal(await select.inputValue(),"");
    assert.ok(await run.isDisabled());
    await select.selectOption("5");
    await expected.fill('{"private-field":9007199254740993}');
    await run.press("Enter");
    await result.locator('[data-reply-strict="pass"]').waitFor();
    await result.locator('[data-reply-failed="1"]').waitFor();
    await result.locator("[data-reply-reasoning]").waitFor();
    assert.doesNotMatch(await result.innerText(),/private-|900719/);
    await required.press("Space");
    await result.locator('[data-reply-tools="fail"]').waitFor();
    await select.selectOption("3");
    assert.equal(await result.count(),0);
    await run.press("Enter");
    for(const attr of ["empty","reasoning","truncated","filtered"])await result.locator("[data-reply-"+attr+"]").waitFor();
    await expected.fill("");
    await select.selectOption("7");
    await run.press("Enter");
    await result.locator('[data-reply-call="2"]').waitFor();
    assert.equal(await result.locator("[data-reply-call]").count(),2);
    assert.doesNotMatch(await root.innerText(),/private-/);
    await checkAnalysisPanel(root,"reply-tools-"+locale);
    await input.setInputFiles(file('{"messages":[]}'));
    await root.locator('[data-reply-error="envelope"]').waitFor();
    assert.equal(await select.count(),0);
    assert.equal(await result.count(),0);
    await input.setInputFiles(file('{"choices":[],"choices":[]}'));
    await root.locator('[data-reply-error="duplicate"]').waitFor();
    await clear.press("Enter");
    assert.ok(!await required.isChecked());
    if(locale==="zh-CN"){
      await page.evaluate(`(()=>{
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const bytes=await original.call(this);
          if(this.name.startsWith("late-"))await new Promise(resolve=>{
            document.addEventListener("release-reply",resolve,{once:true});
            document.documentElement.dataset.heldReply=this.name;
          });
          return bytes;
        };
      })()`);
      await input.setInputFiles(file(data,"late-1.json"));
      await page.locator('[data-held-reply="late-1.json"]').waitFor({state:"attached"});
      await clear.press("Enter");
      await page.evaluate(`new Promise(resolve=>{
        document.dispatchEvent(new Event("release-reply"));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      })`);
      assert.equal(await select.count(),0);
      assert.ok(await run.isDisabled());
    }
    await root.locator("[data-reply-example]").press("Enter");
    await toggle.press("Enter");
    await page.waitForFunction(()=>document.querySelector<HTMLTextAreaElement>("[data-reply-expected]")?.value==="");
    assert.deepEqual(leaks,[]);
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(store=>JSON.stringify(store).includes("private-"))));
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
