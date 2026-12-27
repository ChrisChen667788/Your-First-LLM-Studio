import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(text:string,name="private-filename.jsonl")=>({name,mimeType:"application/x-ndjson",buffer:Buffer.from(text)});

test("8.10–12 · local files and pasted lines, native controls, export and late-read protection",async t=>{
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
    const single=panel.locator("[data-personal-json-check]");
    await single.locator(":scope > summary").press("Enter");
    const batch=single.locator("[data-personal-json-batch]");
    await batch.locator(":scope > summary").press("Enter");
    const expected=batch.locator('[data-jsonl-side="expected"]'), observed=batch.locator('[data-jsonl-side="observed"]');
    const input=batch.locator('[data-jsonl-file="observed"]');
    const compare=batch.locator("[data-jsonl-inspect]");
    const clear=batch.locator("[data-jsonl-clear]");
    const filter=batch.locator("[data-jsonl-filter]");
    const review=batch.locator("[data-jsonl-results]");
    const amount=batch.locator("[data-jsonl-passed]");
    await batch.locator("[data-jsonl-example]").press("Enter");
    await compare.press("Enter");
    await batch.locator('[data-jsonl-status="fail"]').waitFor();
    assert.equal(await batch.locator("[data-jsonl-reviewed]").innerText(),"2 / 3");
    await batch.locator('[data-jsonl-rule="arrays"]').press("Space");
    assert.equal(await amount.innerText(),"2 / 3");
    await filter.selectOption("changed");
    await batch.locator('[data-jsonl-status="pass"]').waitFor();
    await checkAnalysisPanel(batch,"personal-json-batch-"+locale);
    await batch.locator("[data-jsonl-reset]").press("Enter");
    assert.equal(await amount.innerText(),"1 / 3");
    await clear.press("Enter");
    assert.equal(await review.count(),0);

    const left='{"custom_id":"private-canary","expected":{"secret-name":12.30}}\n{"custom_id":"x","expected":[]}\n{"custom_id":"missing","expected":[]}';
    const right='{"custom_id":"x","status":"error"}\n{"custom_id":"private-canary","status":"complete","output":{"secret-name":12.31}}';
    const requests:string[]=[];
    page.on("request",r=>{if ((r.url()+(r.postData()??"")).includes("private-canary")) requests.push(r.method());});
    await expected.fill(left);
    await input.setInputFiles(file(right));
    await page.waitForFunction(s=>(document.querySelector('[data-jsonl-side="observed"]') as HTMLTextAreaElement).value===s,right);
    await compare.press("Enter");
    await batch.locator('[data-jsonl-status="fail"]').waitFor();
    assert.equal(await batch.locator("[data-jsonl-reviewed]").innerText(),"1 / 3");
    assert.doesNotMatch(await review.innerText(),/private-canary|private-filename|secret-name|12\.31/);
    await batch.locator("[data-jsonl-paths]").press("Space");
    assert.match(await review.innerText(),/secret-name/);
    await batch.locator('[data-jsonl-locate="observed"]').press("Enter");
    assert.equal(await observed.evaluate(node=>{
      const field=node as HTMLTextAreaElement;
      return document.activeElement===field && field.value.slice(field.selectionStart,field.selectionEnd);
    }),right.split("\n")[1]);
    await batch.locator("[data-jsonl-next]").press("Enter");
    await batch.locator('[data-jsonl-status="error"]').waitFor();
    await batch.locator("[data-jsonl-jump]").selectOption("2");
    await batch.locator('[data-jsonl-status="missing"]').waitFor();
    await batch.locator("[data-batch-history] > summary").press("Enter");
    const [download]=await Promise.all([page.waitForEvent("download"),batch.locator("[data-jsonl-export]").press("Enter")]);
    const raw=await readFile(await download.path(),"utf8");
    assert.doesNotMatch(raw,/private-|secret-name|12\.31/);
    assert.equal(JSON.parse(raw).schema,"studio.json-lines-counts.v2");
    assert.equal(JSON.parse(raw).expected,3);
    assert.equal(JSON.parse(raw).reviewed,1);
    assert.deepEqual(requests,[]);
    assert.ok(await page.evaluate(()=>![sessionStorage,localStorage].some(store=>JSON.stringify(store).includes("private-canary"))));

    await input.setInputFiles({...file(""),buffer:Buffer.from([255])});
    await batch.locator('[data-jsonl-error="encoding"]').waitFor();
    assert.equal(await review.count(),0);
    await compare.press("Enter");
    assert.equal(await review.count(),0);
    await clear.press("Enter");
    if(locale==="en") {
      await page.evaluate(`(() => {
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function() {
          const bytes=await original.call(this);
          if (this.name.startsWith('late-')) await new Promise(resolve=>{
            document.addEventListener('release-lines',resolve,{once:true});
            document.documentElement.setAttribute('data-held-line',this.name);
          });
          return bytes;
        };
      })()`);
      for (const key of ["edit","clear"]) {
        await input.setInputFiles(file(right,"late-"+key+".jsonl"));
        await page.locator('[data-held-line="late-'+key+'.jsonl"]').waitFor({state:"attached"});
        if(key==="edit") await observed.fill("[]");
        else await clear.press("Enter");
        await page.evaluate(`new Promise(resolve=>{
          document.dispatchEvent(new Event('release-lines'));
          requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
        })`);
        assert.equal(await observed.inputValue(),key==="edit"?"[]":"");
      }
    }
    assert.equal(await expected.inputValue(),"");
    assert.equal(await observed.inputValue(),"");
    assert.ok(await expected.evaluate(n=>document.activeElement===n));
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
