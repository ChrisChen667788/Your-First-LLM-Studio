import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { makeFollowUp } from "../features/benchmark/follow-up";
import { interruptedWarmup, loadFixture } from "./fixtures/local-load";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload = (data:unknown) => ({
  name:"private-user-name.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)),
});
const sample = (self:boolean) => makeFollowUp({schema:"studio.first-use.v1",kind:"participant",
  attempt:"first",participant:randomUUID(),seconds:[0,1,2,3],problem:"无",helped:false,
  blockedAt:null,outcome:"能说明缺口"},self?"self":"declined");

test("6.34 · local diagnostic, interrupted preview and independent follow-up checks stay separate",async t=>{
  const browser = await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const single=loadFixture();
  single.plan.widths=[1];
  single.batches.splice(1);
  for(const [locale,width] of [["zh-CN",1340],["en",320],["ko",780],["zh-TW",390],["ja",600]] as const){
    const page=await browser.newPage({locale,viewport:{width,height:1050},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    page.setDefaultTimeout(20000);
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.goto(base+"/benchmarks/device-check");
    await page.waitForFunction(v=>document.documentElement.lang===v,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const field=panel.locator("[data-field-load]");
    const first=panel.locator("[data-slot='0']");
    await first.setInputFiles(upload(single));
    await panel.locator("[data-report='0']").waitFor();
    await panel.locator("[data-slot='1']").setInputFiles(upload(interruptedWarmup()));
    const retry=panel.locator("[data-recovery]");
    await retry.locator("summary").press("Enter");
    await retry.locator("[data-retry-mode]").selectOption("diagnostic");
    await field.locator("summary").press("Enter");
    assert.match(await field.locator("[data-trial-score]").innerText(),/3 \/ 4/);
    await field.locator("[data-trial-choice]").waitFor();
    await field.locator("[data-stop-phase]").selectOption("during");
    assert.equal(await field.locator("[data-stop-help]").count(),0);
    await field.locator("[data-stop-phase]").selectOption("warm");
    await field.locator("[data-stop-help]").selectOption("internal");
    await field.locator("[data-trial-ready]").waitFor();
    const pickup=field.locator('input[type="file"]');
    await pickup.setInputFiles(upload(single));
    await field.getByRole("alert").waitFor();
    const cases=Array.from({length:5},(_,i)=>upload(sample(i<2)));
    const checkboxes=field.locator('input[type="checkbox"]:not([data-distinct])');
    await pickup.setInputFiles([...cases.slice(1),cases[1]]);
    await checkboxes.nth(3).waitFor();
    assert.equal(await checkboxes.count(),4);
    for (const box of await checkboxes.all()) await box.check();
    assert.equal(await field.locator("[data-distinct]").count(),0);
    assert.doesNotMatch(await field.innerText(),/%/);
    await pickup.setInputFiles(cases);
    const all=field.locator("[data-distinct]");
    await all.waitFor();
    assert.ok(await all.isDisabled());
    for (const box of await checkboxes.all()) await box.check();
    await all.check();
    assert.match(await field.locator("[data-return-rate]").innerText(),/40.0%/);
    assert.doesNotMatch(await field.innerText(),/private-user-name|[a-f0-9]{8}-[a-f0-9]{4}/);
    await checkAnalysisPanel(field,"short-trial-"+locale);
    await checkboxes.first().uncheck();
    assert.equal(await field.locator("[data-return-rate]").count(),0);
    await field.locator("summary").press("Enter");
    await field.locator("[data-load-returns]").waitFor({state:"detached"});
    await field.locator("summary").press("Enter");
    await field.locator("[data-load-returns]").waitFor();
    assert.equal(await checkboxes.count(),0);
    await pickup.setInputFiles(cases);
    await all.waitFor();
    await panel.locator("[data-clear]").click();
    await field.locator("[data-load-returns]").waitFor({state:"detached"});
    await field.locator("summary").press("Enter");
    await field.locator("[data-load-returns]").waitFor();
    assert.equal(await checkboxes.count(),0);
    assert.equal(await field.locator("[data-trial-ready]").count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
