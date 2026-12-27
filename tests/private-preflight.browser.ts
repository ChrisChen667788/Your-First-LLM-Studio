import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://localhost:3011";
const common="[1] Fictitious delivery area ABC.";
const raw = [
  {prompt:"System: sample\nAssistant: OLD_SYNTHETIC\nTool: "+"x".repeat(1080)+"\nUser: check /Users/invented/item.txt",
    sourceGroupId:"one"},
  {prompt:common+"\n[3] Blue.\nExtract the city.",sourceGroupId:"two",critical:true,
    jsonRule:{version:1,exactKeys:true,fields:[{key:"city",type:"string",equals:"HIDDEN_REFERENCE"},
      {key:"price",type:"number",amount:{expected:8043,tolerance:2}}]}},
  {prompt:common+"\n[2] Another document.",sourceGroupId:"three"},
  {prompt:"Make it shorter",sourceGroupId:"four"},
].map(row=>JSON.stringify(row)).join("\n");

test("6.40–44 and 7.12–13 · private preflight, keyboard edits and local rule rehearsal in five locales", async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1" ? webkit : chromium).launch();
  t.after(()=>browser.close());
  for (const [locale,width] of [["zh-CN",1200],["en",880],["zh-TW",320],["ja",400],["ko",510]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:1050},colorScheme:width<700?"dark":"light",reducedMotion:"reduce"});
    page.setDefaultTimeout(17_000);
    const errors:string[]=[],writes:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    const target=agentTargets.find(x=>x.execution==="local")!;
    const targets=[target,{...target,id:"second-local"}];
    const variants=Object.fromEntries(targets.map(row=>[JSON.stringify([row.id,"standard"]),row.id]));
    await page.addInitScript(l=>localStorage.setItem("agent-ui-locale",l),locale);
    await page.route("**/api/**",route=>{
      const req=route.request();
      if(req.method()!=="GET" || /HIDDEN_REFERENCE|OLD_SYNTHETIC|invented/.test(req.url())) writes.push(req.method());
      return route.fulfill({json:{targets, sessions:[],promptSets:[],regressions:[],variants,destinations:variants}});
    });
    await page.goto(new URL("/benchmarks/upgrade#starter-pack",base).href,{waitUntil:"domcontentloaded"});
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    await page.locator("#starter-pack[open]").waitFor();
    const editor=page.locator("[data-task-editor]");
    await editor.locator(":scope > summary").press("Enter");
    await editor.locator("input[type=file]").setInputFiles({name:"training-preview.ndjson",mimeType:"application/json",buffer:Buffer.from(raw)});
    const review=editor.locator("[data-import-review]");
    const panel=review.locator("[data-private-preflight]");
    const summary=panel.locator(":scope > summary");
    await summary.press("Enter");
    const task=panel.locator("[data-preflight-task]");
    const filter=panel.locator("[data-find-hint]");
    const edit=panel.locator("[data-edit-task]");
    const choose=review.locator("[data-use-tasks]");
    const save=review.locator("[data-save-tasks]");
    await task.waitFor();
    assert.doesNotMatch(await panel.innerText(),/OLD_SYNTHETIC|Fictitious|HIDDEN_REFERENCE|invented|training-preview/);
    await panel.locator('[data-show-mark="tool"]').press("Enter");
    await page.waitForFunction(()=>{
      const el=document.querySelector<HTMLTextAreaElement>("[data-edit-task]");
      return el && el.value.slice(el.selectionStart,el.selectionEnd).startsWith("Tool:");
    });
    await edit.fill("Use fake@example.test.");
    await panel.locator("[data-apply-task]").press("Enter");
    await panel.getByRole("alert").waitFor();
    assert(await choose.isDisabled() && await save.isDisabled());
    await panel.locator("[data-cancel-task]").press("Enter");
    await panel.locator("[data-pin-task]").press("Enter");
    await panel.locator("[data-preflight-undo]").press("Enter");
    await panel.locator("[data-pin-task]").waitFor();
    await panel.locator("[data-omit-task]").press("Enter");
    await filter.selectOption("sequence");
    assert.equal(await task.inputValue(),"1");
    await panel.locator("[data-shared-peer]").press("Enter");
    assert.equal(await task.inputValue(),"2");
    await task.selectOption("1");
    const clip=panel.locator("[data-clip-check]");
    await clip.locator("summary").press("Enter");
    await clip.locator("[data-limit=A]").fill("5");
    await clip.locator("[data-limit=B]").fill("900");
    assert.match(await clip.locator("[data-line-kept=A]").innerText(),/5\//);
    await clip.locator("[data-keep]").selectOption("tail");
    assert.match(await clip.locator("[data-line-kept=A]").innerText(),/0\//);
    await panel.locator("[data-rule-check] summary").press("Enter");
    await panel.locator('[data-probe="clipped"][data-pass="null"]').waitFor();
    assert.equal(await panel.locator('[data-probe="extra"]').getAttribute("data-pass"),"false");
    assert.doesNotMatch(await panel.innerText(),/HIDDEN_REFERENCE|Fictitious|OLD_SYNTHETIC/);
    await checkAnalysisPanel(panel,"private-preflight-"+locale);
    const trigger=panel.locator("[data-calibrate]");
    const drill=panel.locator("[data-rule-drill]");
    const row=(id:string)=>drill.locator('[data-drill-row="'+id+'"]');
    const field=drill.locator("[data-drill-field]");
    await trigger.press("Enter");
    await row("reordered").locator('[data-original="true"]').waitFor();
    for (const id of ["duplicate","wrongType","changed","missing","malformed"]) {
      assert.equal(await row(id).locator("[data-original]").getAttribute("data-original"),"false");
    }
    await drill.locator("[data-drill-exact]").press("Space");
    await row("extra").locator('[data-candidate="true"]').waitFor();
    await row("extra").locator('[data-original="false"]').waitFor();
    await drill.locator("[data-drill-exact]").press("Space");
    await field.selectOption("1");
    await drill.locator('[data-drill-count="1"]').waitFor();
    await drill.locator("[data-drill-filter]").selectOption("pass");
    assert.equal(await drill.locator("[data-drill-row]").count(),1);
    await drill.locator("[data-drill-zero]").press("Space");
    await row("changed").locator('[data-candidate="false"]').waitFor();
    await row("changed").locator('[data-original="true"]').waitFor();
    assert.doesNotMatch(await drill.innerText(),/HIDDEN_REFERENCE|8043|city|price/);
    await checkAnalysisPanel(drill,"private-rehearsal-"+locale);
    await row("changed").locator("select").selectOption("true");
    await drill.locator('[data-drill-count="0"]').waitFor();
    await trigger.press("Enter");
    await drill.waitFor({state:"detached"});
    await trigger.press("Enter");
    assert.equal(await field.inputValue(),"0");
    await field.selectOption("1");
    await drill.locator('[data-drill-count="1"]').waitFor();
    assert.equal(await drill.locator("[data-drill-zero]").isChecked(),false);
    await checkAnalysisPanel(drill,"private-rehearsal-all-"+locale);
    await panel.locator("[data-reveal-task]").press("Enter");
    await panel.locator("[data-stage-rule]").press("Enter");
    await drill.waitFor({state:"detached"});
    assert.match(await edit.inputValue(),/"city":"string"/);
    assert.doesNotMatch(await edit.inputValue(),/HIDDEN_REFERENCE/);
    assert(await choose.isDisabled());
    await panel.locator("[data-apply-task]").press("Enter");
    await edit.waitFor({state:"detached"});
    await review.locator(":scope > details").last().locator("summary").press("Enter");
    const downloading=page.waitForEvent("download");
    await save.press("Enter");
    const download=await downloading;
    const pack=JSON.parse(readFileSync(await download.path(),"utf8"));
    await download.delete();
    assert.equal(pack.cases.length,3);
    assert.equal(pack.cases[0].localOnly,true);
    assert.equal(pack.cases[0].previousRun.holdout,false);
    assert.equal(pack.cases[0].critical,true);
    assert.equal(pack.cases[0].jsonRule.fields[0].equals,"HIDDEN_REFERENCE");
    assert.equal(pack.cases[0].jsonRule.fields[1].amount.tolerance,2);
    assert.equal(pack.cases[0].jsonRule.exactKeys,true);
    assert.doesNotMatch(pack.cases[0].prompt,/HIDDEN_REFERENCE/);
    assert.doesNotMatch(JSON.stringify(pack),/OLD_SYNTHETIC|invented/);
    if (locale==="en") {
      await review.getByText("Edit draft",{exact:true}).press("Enter");
      await review.waitFor({state:"detached"});
      assert.equal(await editor.locator("select").first().inputValue(),"json");
      assert.equal(JSON.parse(await editor.getByLabel("Paste tasks").inputValue()).cases[1].prompt,pack.cases[0].prompt);
    } else {
      await choose.press("Enter");
      await review.waitFor({state:"detached"});
      await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>(".up-pack select")?.value==="file");
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(writes,[]);
    await page.close();
  }
});
