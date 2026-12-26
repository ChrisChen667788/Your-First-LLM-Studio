import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("return from a recent project, update a scoped worksheet and recheck a missing baseline without dispatch", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 870 } });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078";
  page.setDefaultTimeout(10000);
  const {log} = upgradeReportFixture(2);
  const runId = randomUUID(), id = randomUUID();
  log.runId = runId;
  const scope = { projectId: "Project A", lineageId: "Calendar / verified" };
  const pack = { label: "Same name", scope, cases: log.personalCaseSnapshot!.map(r=>({...r,critical:false})) };
  const plan = rebuildUpgradePlan({input:{
    pack, baselineId:"old",candidateId:"new", rounds:1, seed:"test", mode:"quick", subset:"all",
    holdoutPercent:0, budget:{kind:"calls",calls:4},
  }});
  plan.manifestDigest="b".repeat(64);
  const createdAt = new Date().toISOString();
  const detail = {
    session: { id, createdAt, plan, policy: defaultUpgradePolicy(), votes:[], revisions:[],
      identities:log.results.map(row => row.modelIdentity),
      settings:{changeKind:"model",maxTokens:128,thinkingMode:"standard",contextWindow:4096},
      jobs:{evaluation:{status:"completed",pid:1,startedAt:createdAt,runId}},
    }, evaluation:log,pilot:null,progress:null,
  };
  const one = agentTargets.find(row=>row.execution==="local")!;
  const targets = ["old","new","third"].map(id=>({...one,id,label:id}));
  const keys = targets.map(r => JSON.stringify([r.id, "standard"]));
  const writes: string[] = [];
  let missing=false;
  await page.route("**/api/**", async route=>{
    const url=new URL(route.request().url());
    if (route.request().method()!=="GET") { writes.push(url.pathname);return route.abort(); }
    if(url.pathname.endsWith("/targets")) return route.fulfill({json:{targets:targets.filter(r=>!missing||r.id!=="new")}});
    if(url.pathname.endsWith("/regressions"))return route.fulfill({json:{
      regressions:plan.selected.map((item,i)=>({id:"failure-"+i,active:true,scope,item})),
      variants:Object.fromEntries(keys.map((k,i)=>[k,"key-"+targets[i].id])),
      destinations:Object.fromEntries(keys.map(k=>[k,"127.0.0.1"])),
    }});
    if(url.pathname.endsWith("/upgrade")){
      if(url.searchParams.has("id"))return route.fulfill({json:detail});
      return route.fulfill({json:{sessions:[{id,createdAt,label:pack.label}],nextCursor:null,recent:[
        {id,createdAt,label:pack.label,runId,project:scope.projectId,lineage:scope.lineageId,baseline:"old",candidate:"new"},
      ]}});
    }
    return route.fulfill({json:{promptSets:[]}});
  });
  await page.goto(base+"/benchmarks/upgrade");
  const again=page.getByRole("link",{name:"Compare again",exact:true});
  await again.waitFor();
  await page.evaluate(({runId,logId})=>{
    localStorage.setItem("studio.decision-log."+runId,JSON.stringify({log:logId,sceneCount:1}));
    localStorage.setItem("personal-decision.v1."+logId+":0",JSON.stringify({choice:[1,2],recommendation:"Insufficient evidence"}));
  },{runId,logId:log.id});
  await page.reload();
  await page.getByText("Switched to new",{exact:true}).waitFor();
  await again.click();
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await button("Add a task").waitFor();
  const baseline=page.getByLabel("Baseline model").first();
  const candidate=page.getByLabel("Candidate model").first();
  const approve=page.locator("#approve-dispatch");
  await page.locator('#upgrade-plan select option[value="third"]').first().waitFor({state:"attached"});
  assert.equal(await baseline.inputValue(),"new");
  assert.equal(await candidate.inputValue(),"");
  await candidate.selectOption("third");
  await approve.check();
  await button("Add a task").click();
  await approve.waitFor({state:"detached"});
  await page.getByRole("textbox",{name:"Task prompt"}).fill("Which date is final?");
  await page.getByLabel("Source group",{exact:true}).fill("new-source");
  await page.getByLabel("This material has not been tested before").check();
  await button("Add to this comparison").click();
  await page.getByText(/All tasks 6 calls/).waitFor();
  await page.getByText(/Some changes are outside this sample/).waitFor();
  assert.equal(await approve.count(),0);
  await button("Retest failures only · 4 calls").click();
  await page.getByText(/Only failures will run/).waitFor();
  await approve.waitFor();
  assert.equal(await approve.isChecked(),false);
  await button("Budget for all tasks · 6 calls").click();
  await page.getByText(/Current sample 6 calls/).waitFor();
  await button("Move up").last().click();
  await button("Edit").first().click();
  await page.getByRole("textbox",{name:"Task prompt"}).fill("Rewrite this task");
  await button("Apply edit").click();
  await page.getByText(/Added 1 .*Edited 1/).waitFor();
  await button("Restore original tasks").click();
  await page.getByText(/Added 0 .*Edited 0/).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  missing=true;
  await page.reload();
  await page.getByText(/previous model is unavailable/).waitFor();
  assert.equal(await approve.count(),0);
  await page.evaluate(()=>localStorage.clear());
  missing=false;
  await page.reload();
  await page.getByText("Select your baseline for this comparison.").waitFor();
  assert.equal(await baseline.inputValue(),"");
  assert.deepEqual(writes,[]);
});
