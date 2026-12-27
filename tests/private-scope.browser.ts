import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("5.19–5.20 · restricting one task blocks unverified destinations and invalidates approval in five languages", async t=>{
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:375,height:1100},reducedMotion:"reduce"});
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  const models = [0,1,2].map(i=>({...agentTargets.find(t=>t.execution==="local")!,
    id:"user-endpoint-"+String(i).repeat(24),label:"Test "+i,modelDefault:"test-"+i,artifactRevision:"a".repeat(64),
    baseUrlDefault:i===2?"http://127.0.0.1:8070/v1":"http://127.0.0.1:11434/v1",
    catalogService:i===2?"compatible":"ollama", runtimeOwnership:"user-managed"}));
  const variants=Object.fromEntries(models.map(t=>[JSON.stringify([t.id,"standard"]),t.id]));
  const destinations=Object.fromEntries(models.map(t=>[JSON.stringify([t.id,"standard"]),new URL(t.baseUrlDefault).origin+" · "+t.modelDefault]));
  await page.route("**/api/**",async r=>{
    if(r.request().method()!=="GET")errors.push(r.request().method());
    await r.fulfill({json:{targets:models,variants,destinations,regressions:[],sessions:[],promptSets:[]}});
  });
  for (const lang of ["en","zh-CN","zh-TW","ja","ko"]) {
    await page.addInitScript(l=>localStorage.setItem("agent-ui-locale",l),lang);
    await page.goto(new URL("/benchmarks/upgrade",process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011").href);
    await page.locator('html[lang="'+lang+'"]').waitFor();
    await page.emulateMedia({colorScheme:lang==="zh-CN"||lang==="ja"?"dark":"light"});
    const picker=page.locator("[data-model-choice]");
    await picker.first().selectOption(models[0].id);
    await picker.nth(1).selectOption(models[2].id);
    await page.locator("#approve-dispatch:enabled").waitFor();
    const panel=page.locator("[data-private-scope]");
    await panel.locator(":scope > summary").press("Enter");
    await panel.getByRole("checkbox").first().press("Space");
    await page.locator("[data-local-destinations]").waitFor();
    await page.locator("#approve-dispatch:disabled").waitFor();
    assert.equal(await page.locator("[data-length-side] button:enabled").count(),0);
    await checkAnalysisPanel(panel,"private-scope-"+lang);
    await checkAnalysisPanel(page.locator("[data-local-destinations]"),"private-block-"+lang);
    await picker.nth(1).selectOption(models[1].id);
    await page.locator("#approve-dispatch:enabled").press("Space");
    assert.ok(await page.locator("#approve-dispatch").isChecked());
    await panel.getByRole("button").first().press("Enter");
    await page.locator("#approve-dispatch:not(:checked)").waitFor();
    assert.equal(await panel.locator("input:not(:checked)").count(),0);
    await panel.getByRole("button").nth(1).press("Enter");
    await page.locator("[data-local-destinations]").waitFor({state:"detached"});
  }
  const upload=page.getByLabel("로컬 JSON 문제 묶음 가져오기");
  const base={scenario:"review",source:"manual"};
  const cases=[
    {...base,caseId:"t1",prompt:"sensitive-123",sourceGroupId:"g1",localOnly:true},
    {...base,caseId:"t3",prompt:"manual",sourceGroupId:"g3"},
    {...base,caseId:"t2",prompt:"public-456",sourceGroupId:"g2",choiceRule:{
      version:"choice-v1",answer:"B",locale:"en",itemKey:"x",shardId:"fixture"}},
  ];
  await upload.setInputFiles({name:"mixed.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({label:"mixed",cases}))});
  const preview=page.locator("[data-public-preview]");
  await preview.waitFor({timeout:8000});
  assert.match(await preview.textContent() ?? "",/public-456/);
  assert.doesNotMatch(await preview.textContent() ?? "",/sensitive-123/);
  const scope=page.locator("[data-private-scope]");
  if(!(await scope.evaluate(el=>el.hasAttribute("open"))))await scope.locator("summary").press("Enter");
  const pinned=scope.getByRole("checkbox").first();
  assert.ok(await pinned.isDisabled());
  await scope.getByRole("button").first().press("Enter");
  await scope.getByRole("button").nth(1).press("Enter");
  assert.ok(await pinned.isChecked());
  assert.equal(await scope.getByRole("checkbox").last().isChecked(), false);
  await scope.getByRole("button").last().press("Enter");
  await page.locator("[data-judgement-setup]").waitFor({state:"detached",timeout:3000});
  assert.equal(await scope.getByRole("checkbox").count(),0);
  await scope.getByRole("button").press("Enter");
  await page.locator("[data-judgement-setup]").waitFor({timeout:3000});
  assert.ok(await pinned.isChecked());
  assert.deepEqual(errors,[]);
});
