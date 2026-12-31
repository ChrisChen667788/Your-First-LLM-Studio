import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
import test from "node:test";
import {chromium,webkit} from "playwright";
import type {StockFailure} from "../features/benchmark/stock-failure";
import {stockRuns} from "./fixtures/stock-repeat";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown,name="private-run.json")=>({
  name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)+"\n"),
});
const hash=(value:ReturnType<typeof file>)=>createHash("sha256").update(value.buffer).digest("hex");
const {first}=stockRuns();
const report={...first,stop:"timeout",B:{...first.B,rows:first.B.rows.slice(0,1)}};
const source=hash(file(report));
const interruption:StockFailure={
  schema:"studio.stock-failure.v1",source,side:"B",slot:2,stop:"timeout",phase:"transport",delivery:"unknown",reason:null,
};
const drift={...report,stop:"identity"};
const conflict:StockFailure={...interruption,source:hash(file(drift)),stop:"identity",
  phase:"after-response",delivery:"body",reason:"instance-changed"};

test("locate an interrupted request, clear stale findings and select only a verified retry in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const titles=new Set<string>(),hints=new Set<string>(),guidance=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:1150},reducedMotion:"reduce",
      colorScheme:["zh-CN","ja"].includes(locale)?"light":"dark"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{
      const content=r.url()+(r.postData()??"");
      if([source,conflict.source,"private-run","sensitive-answer","chat/completions","api/generate"].some(v=>content.includes(v)))
        errors.push("unexpected request");
    });
    await page.goto(base+"/benchmarks/device-check#inventory");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const root=page.locator("[data-inventory]");
    const original=root.locator("[data-stock-file]");
    await root.locator("[data-stock-file]:focus").waitFor({state:"attached"});
    await root.locator("[data-stock-identity-opt]").check();
    await root.locator("[data-identity-extended]").check();
    await root.locator("[data-warmup] summary").press("Enter");
    const warm=await root.locator("[data-warmup-command]").innerText();
    assert.match(warm,/--identity-v2 --warmup-only$/);
    assert.doesNotMatch(warm,/--run|--out|--retry/);
    await root.locator('[data-generation-count="12"][data-extra-count="78"]').waitFor();
    await root.locator("[data-stock-identity-opt]").uncheck();
    await original.setInputFiles(file(report));
    const card=root.locator("[data-stock-failure=initial]");
    const input=card.locator("[data-failure-file]");
    const retry=card.locator("[data-failure-retry]");
    const clear=card.locator("[data-failure-clear]");
    const unknown=card.locator("[data-failure-unknown]");
    const generation=card.locator("[data-failure-generation]");
    await unknown.waitFor();
    titles.add(await card.locator("[data-failure-title]").innerText());
    assert.match(await card.locator("[data-failure-recorded]").innerText(),/A 6\/6 · B 1\/6/);
    assert.equal(await card.locator("[data-failure-point]").count(),0);
    assert.equal(await generation.count(),0);
    assert.ok(await clear.isDisabled());
    // The same timeout can occur before dispatch or after an answer arrives.
    // Existing rows and a failed request on one side must not implicate both.
    await input.setInputFiles(file({...interruption,phase:"before-request",delivery:"not-sent"}));
    await card.locator("[data-failure-generation=task-not-sent]").waitFor();
    assert.match(await generation.innerText(),/B/);
    if(locale==="en")assert.match(await generation.innerText(),/No new answer was generated/);
    assert.match(await card.locator("[data-failure-recorded]").innerText(),/A 6\/6 · B 1\/6/);
    await input.setInputFiles(file({...interruption,phase:"after-response",delivery:"body"}));
    await card.locator("[data-failure-generation=post-check]").waitFor();
    assert.match(await generation.innerText(),/B/);
    if(locale==="en"){
      assert.match(await generation.innerText(),/full response from B arrived/);
      const [download]=await Promise.all([
        page.waitForEvent("download"),card.locator("[data-handoff-export]").press("Enter"),
      ]);
      const counts=JSON.parse(await readFile(await download.path(),"utf8"));
      assert.equal(counts.stops["after-response"],1);
      assert.equal(counts.stops.unknown,0);
      assert.equal(counts.planned,12);
      assert.equal(counts.responses.complete,5);
    }
    await input.setInputFiles(file({...interruption,phase:"after-response",delivery:"not-sent"}));
    await card.locator("[data-failure-invalid]").waitFor();
    await card.locator("[data-handoff-missing]").waitFor();
    assert.equal(await generation.count(),0);
    await input.setInputFiles(file(interruption));
    await card.locator('[data-failure-point="B-2"]').waitFor();
    await card.locator("[data-failure-delivery=unknown]").waitFor();
    assert.equal(await generation.getAttribute("data-failure-generation"),"unknown");
    await retry.press("Enter");
    const plan=root.locator("[data-stock-recovery]");
    await plan.locator("[data-retry-size]").waitFor();
    assert.equal(await plan.locator("[data-retry-size]").innerText(),"2");
    assert.equal(await plan.locator("[data-retry-slot]:checked").count(),1);
    assert.ok(await plan.locator('[data-retry-slot="2"]').isChecked());
    assert.equal(await plan.locator('[data-retry-slot="2"]:focus').count(),1);
    assert.ok(await plan.locator("[data-identity-extended]").isChecked());
    await plan.locator('[data-generation-count="2"][data-extra-count="18"]').waitFor();
    assert.ok(!await plan.locator("[data-retry-confirm]").isChecked());
    assert.equal(await plan.locator("[data-retry-command]").count(),0);
    await plan.locator("[data-scope-undo]").press("Enter");
    assert.equal(await plan.locator("[data-retry-slot]:checked").count(),5);
    assert.ok(!await plan.locator("[data-retry-identity-opt]").isChecked());
    await input.setInputFiles(file({...interruption,source:conflict.source}));
    await card.locator("[data-failure-invalid]").waitFor();
    assert.equal(await retry.count(),0);
    await clear.press("Enter");
    await unknown.waitFor();
    assert.equal(await generation.count(),0);
    assert.ok(await input.evaluate(el=>el===document.activeElement));

    if(locale==="en"){
      // Hold a valid read until after clear. A late resolution cannot restore a stale diagnosis.
      await page.evaluate(`(() => {
        const previous=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=async function(){
          const bytes=await previous.call(this);
          if(this.name==="hold.json"){
            await new Promise(resolve=>{
              document.addEventListener("release-file",resolve,{once:true});
              document.documentElement.setAttribute("data-failure-waiting","");
            });
          }
          return bytes;
        };
      })()`);
      await input.setInputFiles(file(interruption,"hold.json"));
      await page.locator("[data-failure-waiting]").waitFor({state:"attached"});
      await clear.press("Enter");
      await page.evaluate(async()=>{
        document.dispatchEvent(new Event("release-file"));
        await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
      });
      assert.ok(await unknown.isVisible());
      assert.equal(await retry.count(),0);

      // Sparse retries use the selected slot, not the number of completed rows plus one.
      const attempts=root.locator("[data-stock-attempts]");
      await attempts.locator(":scope > summary").press("Enter");
      const sparse={...report,schema:"studio.stock-retry.v1",source,slots:[2,5],
        A:{...first.A,rows:[first.A.rows[1],first.A.rows[4]]},B:{...first.B,rows:[first.B.rows[1]]}};
      const pair=file(sparse);
      await attempts.locator("[data-attempt-file]").setInputFiles(pair);
      const detail=root.locator("[data-stock-failure=retry]");
      await detail.locator("[data-failure-file]").setInputFiles(file({...interruption,slot:5,
        source:hash(pair),phase:"response",delivery:"headers"}));
      await detail.locator('[data-failure-point="B-5"]').waitFor();
      await detail.locator("[data-failure-delivery=headers]").waitFor();
      await detail.locator("[data-failure-generation=headers]").waitFor();
      await detail.locator("[data-failure-retry]").press("Enter");
      assert.equal(await plan.locator('[data-retry-slot="5"]:focus').count(),1);
      await plan.locator("[data-retry-confirm]").check();
      await plan.locator("[data-retry-prepare]").press("Enter");
      const next=await plan.locator("[data-retry-command=true]").innerText();
      assert.ok(next.includes(" --identity-v2"));
      assert.ok(next.includes("--retry 5")&&next.includes("--source "+source)&&!next.includes(hash(pair)));
      await detail.locator("[data-failure-clear]").press("Enter");
      assert.equal(await plan.locator("[data-retry-command]").count(),0);
      assert.ok(!await plan.locator("[data-retry-confirm]").isChecked());
      const rejected=file({...sparse,stop:"identity"});
      await attempts.locator("[data-attempt-file]").setInputFiles(rejected);
      await attempts.locator("[data-attempt-error=identity]").waitFor();
      await detail.locator("[data-failure-unknown]").waitFor();
      await detail.locator("[data-failure-file]").setInputFiles(file({...conflict,source:hash(rejected),slot:5}));
      await detail.locator("[data-failure-reason=instance-changed]").waitFor();
      assert.equal(await detail.locator("[data-failure-retry]").count(),0);
      assert.equal(await attempts.locator("[data-attempt-active]").count(),0);
      assert.equal(await attempts.locator("[data-attempt-select] option").count(),2);
      await attempts.locator("[data-attempt-clear]").press("Enter");
      assert.equal(await detail.count(),0);
    }

    await original.setInputFiles(file(drift));
    await root.locator("[data-diagnosis-action=identity]").waitFor();
    await unknown.waitFor();
    await input.setInputFiles(file(conflict));
    const advice=card.locator("[data-failure-reason=instance-changed]");
    await advice.waitFor();
    hints.add(await advice.innerText());
    assert.match(await advice.innerText(),/^B · /);
    await card.locator("[data-failure-delivery=body]").waitFor();
    assert.equal(await generation.getAttribute("data-failure-generation"),"post-check");
    assert.ok(await root.locator("[data-stock-load]").isDisabled());
    assert.equal(await retry.count(),0);
    assert.equal(await plan.count(),0);
    const text=await card.innerText();
    for(const value of ["sensitive-answer",source,conflict.source,"private-run","instance-changed"])assert.ok(!text.includes(value));
    await checkAnalysisPanel(card,"stock-failure-"+locale);

    // The second preflight may fail before either model has generated any answer.
    const empty=file({...report,A:{...first.A,rows:[]},B:{...first.B,rows:[]}});
    await original.setInputFiles(empty);
    await unknown.waitFor();
    assert.equal(await advice.count(),0);
    await input.setInputFiles(file({...interruption,source:hash(empty),slot:null,phase:"catalog",delivery:"not-sent"}));
    await card.locator("[data-failure-point=B-none]").waitFor();
    await card.locator("[data-failure-delivery=not-sent]").waitFor();
    assert.equal(await generation.getAttribute("data-failure-generation"),"run-not-sent");
    assert.match(await generation.innerText(),/A.*B/);
    assert.equal(await retry.count(),0);
    // The service dropped the body on A3, after all of B and A1–2.
    const interrupted=file({...first,order:"BA",stop:"service",A:{...first.A,rows:first.A.rows.slice(0,2)}});
    await original.setInputFiles(interrupted);
    await card.locator("[data-failure-unknown]").waitFor();
    await input.setInputFiles(file({...interruption,stop:"service",side:"A",slot:3,source:hash(interrupted),
      phase:"response",delivery:"headers"}));
    const message=card.locator('[data-failure-recovery="partial-response"]');
    await message.waitFor();
    guidance.add(await message.innerText());
    await checkAnalysisPanel(card,"stock-partial-"+locale);
    await retry.press("Enter");
    assert.equal(await plan.locator('[data-retry-slot="3"]:checked:focus').count(),1);
    assert.equal(await plan.locator("[data-retry-slot]:checked").count(),1);
    assert.equal(await plan.locator("[data-retry-command]").count(),0);
    await root.locator("[data-stock-clear]").press("Enter");
    assert.equal(await card.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  assert.equal(guidance.size,5);
  assert.equal(titles.size,5);
  assert.equal(hints.size,5);
});
