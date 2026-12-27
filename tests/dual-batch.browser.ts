import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(text:string,name="private-file.jsonl")=>({name,mimeType:"application/x-ndjson",buffer:Buffer.from(text)});

test("8.20–23, 8.28 · dual JSONL pairing, undo, row selection, late reads and aggregate preview in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for (const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",520],["ja",600],["ko",780]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:1600},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(25000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    const single=panel.locator("[data-personal-json-check]");
    const batch=single.locator("[data-personal-json-batch]");
    for(const parent of [panel,single,batch]) await parent.locator(":scope > summary").press("Enter");
    const expected=batch.locator('[data-jsonl-side="expected"]'),A=batch.locator('[data-jsonl-side="observed"]');
    const B=batch.locator('[data-jsonl-side="candidate"]'),input=batch.locator('[data-jsonl-file="candidate"]');
    const toggle=batch.locator("[data-dual-toggle]");
    const inspect=batch.locator("[data-jsonl-inspect]"),clear=batch.locator("[data-jsonl-clear]");
    const filter=batch.locator("[data-dual-filter]");
    const review=batch.locator("[data-dual-results]");
    assert.equal(await B.count(),0);
    await toggle.press("Space");
    await batch.locator("[data-jsonl-example]").press("Enter");
    const ref=await expected.inputValue(),before=await A.inputValue(),after=await B.inputValue();
    await inspect.press("Enter");
    assert.equal(await review.locator('[data-dual-base="A"]').innerText(),"2 / 3");
    assert.equal(await review.locator('[data-dual-base="B"]').innerText(),"2 / 3");
    assert.equal(await review.locator('[data-dual-count="recovery"]').innerText(),"1");
    assert.equal(await review.locator('[data-dual-count="regression"]').innerText(),"1");
    await review.locator("[data-dual-next]").press("Enter");
    await review.locator('[data-dual-status="regression"]').waitFor();
    const arrays=review.locator('[data-dual-rule="arrays"]');
    await arrays.press("Space");
    assert.equal(await review.locator('[data-dual-trial="B"]').innerText(),"3 / 3");
    await filter.selectOption("changed");
    await review.locator('[data-dual-status="passed"]').waitFor();
    await review.locator("[data-dual-undo]").press("Enter");
    assert.equal(await filter.inputValue(),"all");
    assert.equal(await arrays.isChecked(),false);
    await review.locator('[data-dual-status="regression"]').waitFor();
    await filter.selectOption("regression");
    await checkAnalysisPanel(batch,"dual-batch-"+locale);
    for(const [side,field,line] of [["A",A,before.split("\n")[1]],["B",B,after.split("\n")[2]]] as const) {
      await review.locator('[data-dual-locate="'+side+'"]').press("Enter");
      assert.equal(await field.evaluate(n=>{
        const text=n as HTMLTextAreaElement;
        return document.activeElement===n && text.value.slice(text.selectionStart,text.selectionEnd);
      }),line);
    }
    await batch.locator("[data-dual-clear]").press("Enter");
    assert.equal(await B.inputValue(),"");
    assert.equal(await A.inputValue(),before);
    assert.equal(await expected.inputValue(),ref);
    assert.equal(await review.count(),0);
    await B.fill(after.split("\n").slice(0,-1).join("\n"));
    await inspect.press("Enter");
    assert.equal(await review.locator("[data-dual-comparable]").innerText(),"2 / 3");
    await filter.selectOption("gap");
    await review.locator('[data-dual-status="gap"]').waitFor();
    assert.equal(await review.locator('[data-dual-locate="B"]').count(),0);
    await expected.fill(ref+"\n");
    assert.equal(await review.count(),0);

    const requests:string[]=[];
    page.on("request",r=>{if((r.url()+(r.postData()??"")).includes("private-canary")) requests.push(r.method());});
    const result='{"custom_id":"private-canary","status":"complete","output":{"private-key":9}}';
    await expected.fill('{"custom_id":"private-canary","expected":{"private-key":9}}');
    await A.fill(result);
    const newer=result.replace(":9",":8");
    await input.setInputFiles(file(newer));
    await page.waitForFunction(s=>(document.querySelector('[data-jsonl-side="candidate"]') as HTMLTextAreaElement).value===s,newer);
    await inspect.press("Enter");
    await review.locator('[data-dual-status="regression"]').waitFor();
    assert.doesNotMatch(await review.innerText(),/private-/);
    await review.locator("[data-dual-paths]").press("Space");
    assert.match(await review.innerText(),/private-key/);
    await review.locator("[data-dual-preview] summary").press("Enter");
    const [download]=await Promise.all([page.waitForEvent("download"),review.locator("[data-dual-export]").press("Enter")]);
    const raw=await readFile(await download.path(),"utf8");
    await download.delete();
    assert.doesNotMatch(raw,/private-|custom_id|output|path/);
    assert.equal(JSON.parse(raw).trial.regression,1);
    assert.deepEqual(requests,[]);
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(store=>JSON.stringify(store).includes("private-canary"))));
    await input.setInputFiles({...file(""),buffer:Buffer.from([255])});
    await batch.locator('[data-jsonl-error="encoding"]').waitFor();
    assert.equal(await review.count(),0);
    if(locale==="en"){
      await page.evaluate(`(() => {
        const read=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const bytes=await read.call(this);
          if(this.name==="held.jsonl")await new Promise(resolve=>{
            document.addEventListener("release-dual",resolve,{once:true});
            document.documentElement.setAttribute("data-file-held","true");
          });
          return bytes;
        };
      })()`);
      await input.setInputFiles(file(result,"held.jsonl"));
      await page.locator('[data-file-held="true"]').waitFor({state:"attached"});
      await toggle.press("Space");
      await toggle.press("Space");
      await B.fill(newer);
      await page.evaluate(`new Promise(resolve=>{
        document.dispatchEvent(new Event("release-dual"));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      })`);
      assert.equal(await B.inputValue(),newer);
    }
    await toggle.press("Space");
    assert.equal(await B.count(),0);
    await inspect.press("Enter");
    assert.equal(await batch.locator("[data-jsonl-reviewed]").innerText(),"1 / 1");
    await clear.press("Enter");
    assert.equal(await expected.inputValue(),"");
    assert.equal(await A.inputValue(),"");
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
