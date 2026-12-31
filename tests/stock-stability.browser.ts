import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { stockRuns } from "./fixtures/stock-repeat";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (value:unknown,name="private-stability.json") => ({
  name, mimeType:"application/json", buffer:Buffer.from(JSON.stringify(value)),
});

test("stock stability requires manual confirmation, deduplicates and revokes stale results in five locales", async t => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(()=>browser.close());
  const headings = new Set<string>();
  for (const locale of ["zh-CN","zh-TW","en","ja","ko"]) {
    const page = await browser.newPage({
      locale, viewport:{width:320,height:1210}, reducedMotion:"reduce", colorScheme:locale==="en"||locale==="ja"?"light":"dark",
    });
    page.setDefaultTimeout(18000);
    const errors:string[] = [];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      if (/sensitive-answer|private-stability|\/v1\/chat\/completions|\/api\/(generate|chat)\b/.test(r.url()+(r.postData()??"")))
        errors.push("Unexpected request");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    await page.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    const {first,second} = stockRuns();
    const row = second.A.rows[3];
    assert.equal(row.status,"complete");
    row.output = JSON.stringify(JSON.parse(row.output),null,2);
    const original = page.locator("[data-stock-file]");
    await original.setInputFiles(file(first));
    const panel = page.locator("[data-stock-stability]");
    const summary = panel.locator(":scope > summary");
    await summary.press("Enter");
    headings.add(await summary.innerText());
    const picker = panel.locator("[data-stability-file]");
    const confirm = panel.locator("[data-stability-confirm]");
    const result = panel.locator("[data-stability-result]");
    const undo = panel.locator("[data-stability-undo]");
    await picker.setInputFiles(file(first));
    await panel.locator('[data-stability-error="duplicate"]').waitFor();
    assert.equal(await confirm.count(),0);
    await picker.setInputFiles(file({...second,mode:"schema"}));
    await panel.locator('[data-stability-error="settings"]').waitFor();
    await picker.setInputFiles(file(second));
    await panel.locator('[data-stability-count="2"]').waitFor();
    assert.equal(await result.count(),0);
    await confirm.press("Space");
    await result.locator("[data-stability-order]").waitFor();
    assert.deepEqual(await result.locator("[data-stability-total]").allInnerTexts(),["A · 1 / 4","B · 1 / 4"]);
    assert.equal(await result.locator("[data-stability-task]").count(),6);
    const gaps=await result.locator("[data-stability-gap]").allInnerTexts();
    assert.equal(gaps.length,3);
    assert.match(gaps[0],/1$/);
    assert.match(gaps[2],/2$/);
    if(locale==="en"){assert.match(gaps[0],/Empty/);assert.match(gaps[1],/Truncated/);}
    assert.equal(await result.locator('[data-stability-state="variedPass"]').count(),1);
    assert.doesNotMatch(await panel.innerText(),/sensitive-answer|private-stability|sku|custom_id|units/);
    await checkAnalysisPanel(panel,"stock-stability-"+locale);
    await picker.setInputFiles(file(second));
    await panel.locator('[data-stability-error="duplicate"]').waitFor();
    assert.equal(await result.count(),0);
    const third = structuredClone(second);
    third.B.rows[3] = {slot:4,ms:7,status:"filtered"};
    await picker.setInputFiles(file(third));
    await panel.locator('[data-stability-count="3"]').waitFor();
    assert.equal(await confirm.isChecked(),false);
    await confirm.press("Space");
    assert.deepEqual(await result.locator("[data-stability-total]").allInnerTexts(),["A · 0 / 3","B · 1 / 3"]);
    await undo.press("Enter");
    await panel.locator('[data-stability-count="2"]').waitFor();
    assert.equal(await result.count(),0);
    assert.ok(await picker.evaluate(el=>el===document.activeElement));
    await undo.press("Enter");
    assert.equal(await confirm.count(),0);
    if (locale==="en") {
      await page.evaluate(`(() => {
        const read = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function() {
          const data = await read.call(this);
          if (this.name === "delayed.json") await new Promise(resolve=>{
            document.addEventListener("resume-read",resolve,{once:true});
            document.documentElement.setAttribute("data-stability-wait","");
          });
          return data;
        };
      })()`);
      await picker.setInputFiles(file(second,"delayed.json"));
      await page.locator("[data-stability-wait]").waitFor({state:"attached"});
      await panel.locator("[data-stability-cancel]").press("Enter");
      await page.evaluate(`new Promise(resolve=>{
        document.dispatchEvent(new Event("resume-read"));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      })`);
      assert.equal(await confirm.count(),0);
      await picker.setInputFiles(file(second));
      await confirm.press("Space");
      await result.waitFor();
      await original.setInputFiles(file(first));
      await page.locator('[data-stock-stability] [data-stability-count="1"]').waitFor({state:"attached"});
      assert.equal(await result.count(),0);
    }
    assert.ok(await page.evaluate(()=>![localStorage,sessionStorage].some(s=>/sensitive-answer|private-stability/.test(JSON.stringify(s)))));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(headings.size,5);
});
