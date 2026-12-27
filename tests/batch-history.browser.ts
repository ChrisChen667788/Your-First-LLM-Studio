import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium,webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { historySchema,legacySchema,writeBatchHistory } from "../features/benchmark/batch-history";
import { assessBatch,pairBatch } from "../features/benchmark/personal-json-batch";
import { defaultPolicy } from "../features/benchmark/personal-json-check";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const data=pairBatch('{"custom_id":"sensitive-id","expected":[1,2]}','{"custom_id":"sensitive-id","status":"complete","output":[2,1]}');
const rule={...defaultPolicy,arrays:true};
const source=writeBatchHistory(assessBatch(data,rule),rule);
const file=(text:string,name="private-counts.json")=>({name,mimeType:"application/json",buffer:Buffer.from(text)});

test("9.0–9.4 · inspect totals, reuse only the rules, undo and download both versions in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1380],["en",320],["zh-TW",540],["ja",660],["ko",780]] as const){
    const p=await browser.newPage({locale,viewport:{width,height:1350},colorScheme:width<600?"dark":"light",reducedMotion:"reduce"});
    p.setDefaultTimeout(22000);
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const panel=p.locator('[data-load="local-capacity"]');
    const batch=panel.locator("[data-personal-json-batch]");
    const history=batch.locator("[data-batch-history]");
    for(const box of [panel,panel.locator("[data-personal-json-check]"),batch])
      await box.locator(":scope > summary").press("Enter");
    await batch.locator("[data-jsonl-example]").press("Enter");
    await batch.locator("[data-jsonl-inspect]").press("Enter");
    await batch.locator("[data-jsonl-filter]").selectOption("all");
    await batch.locator("[data-jsonl-jump]").selectOption("2");
    await history.locator(":scope > summary").press("Enter");
    const picker=history.locator("[data-history-file]");
    const preview=history.locator("[data-history-preview]");
    const trial=batch.locator("[data-jsonl-passed]");
    const baseline=batch.locator("[data-jsonl-baseline]");
    const clear=history.locator("[data-history-clear]");
    const apply=history.locator("[data-history-apply]");
    const changes=history.locator("[data-history-differences]");
    await preview.locator("summary").press("Enter");
    for(const legacy of [false,true]){
      if(legacy)await history.locator("[data-history-v1]").press("Space");
      const text=await preview.locator("pre").textContent();
      const [download]=await Promise.all([p.waitForEvent("download"),history.locator("[data-jsonl-export]").press("Enter")]);
      const raw=await readFile(await download.path(),"utf8");
      await download.delete();
      assert.equal(raw,text);
      assert.doesNotMatch(raw,/Kai|cost|custom_id|sensitive-id|private-/);
      assert.equal(JSON.parse(raw).schema,legacy?legacySchema:historySchema);
      assert.equal(JSON.parse(raw).expected,3);
      if(legacy){
        await picker.setInputFiles(file(raw));
        await history.locator("[data-history-legacy]").waitFor();
        assert.equal(await apply.count(),0);
        assert.equal(await history.locator('[data-history-row="arrays"] td').last().innerText(),"—");
        await changes.press("Space");
        assert.equal(await history.locator("[data-history-row]").count(),0);
        await history.locator("[data-history-v1]").press("Space");
      }
    }
    await preview.locator("summary").press("Enter");
    await picker.setInputFiles(file(source));
    await history.locator("[data-history-coverage]").waitFor();
    assert.equal(await trial.innerText(),"1 / 3");
    assert.equal(await changes.isChecked(),false);
    await changes.press("Space");
    assert.equal(await history.locator('[data-history-row="keys"]').count(),0);
    await history.locator('[data-history-row="arrays"][data-changed=true]').waitFor();
    assert.doesNotMatch(await history.innerText(),/private-|sensitive-id/);
    await checkAnalysisPanel(history,"batch-history-"+locale);
    await apply.press("Enter");
    assert.equal(await trial.innerText(),"2 / 3");
    assert.equal(await baseline.innerText(),"1 / 3");
    assert.equal(await batch.locator('[data-jsonl-rule="arrays"]').isChecked(),true);
    await clear.press("Enter");
    assert.equal(await history.locator("[data-history-compare]").count(),0);
    await history.locator("[data-history-undo]").press("Enter");
    assert.equal(await batch.locator("[data-jsonl-jump]").inputValue(),"2");
    assert.equal(await trial.innerText(),"1 / 3");
    assert.equal(await baseline.innerText(),"1 / 3");
    await picker.setInputFiles(file(source.replace(historySchema,"unknown")));
    await history.locator('[data-history-error="version"]').waitFor();
    if(locale==="en"){
      await p.evaluate(`(() => {
        const original=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function() {
          const bytes=await original.call(this);
          if(this.name==='held.json')await new Promise(resolve=>{
            document.addEventListener('release-counts',resolve,{once:true});
            document.documentElement.setAttribute('data-held-counts','');
          });
          return bytes;
        };
      })()`);
      for(const replace of [false,true]){
        await picker.setInputFiles(file(source,"held.json"));
        await p.locator("[data-held-counts]").waitFor({state:"attached"});
        if(replace)await picker.setInputFiles(file("[]"));else await clear.press("Enter");
        await p.evaluate(`new Promise(resolve=>{
          document.documentElement.removeAttribute('data-held-counts');
          document.dispatchEvent(new Event('release-counts'));
          requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
        })`);
        if(replace)await history.locator('[data-history-error="format"]').waitFor();
        assert.equal(await apply.count(),0);
      }
    }
    await batch.locator("[data-jsonl-clear]").press("Enter");
    assert.equal(await history.count(),0);
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
