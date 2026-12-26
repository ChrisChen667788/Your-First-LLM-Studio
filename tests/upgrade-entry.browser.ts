import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { rebuildUpgradePlan, type UpgradePlanInput } from "@/features/benchmark/upgrade-planner";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("Models and Compare bring C to a confirmed B/C worksheet without sending the chat or starting inference", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(15000);
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const { log } = upgradeReportFixture(2);
  const runId = randomUUID(), id = randomUUID();
  log.runId = runId;
  const scope = { projectId:"Project A", lineageId:"days" };
  const pack = { label:"Calendar", scope, cases:log.personalCaseSnapshot };
  const plan = rebuildUpgradePlan({input:{
    pack, baselineId:"old",candidateId:"new", rounds:1, seed:"test", mode:"quick", subset:"all",
    holdoutPercent:0, budget:{kind:"calls",calls:4},
  }});
  plan.manifestDigest = "a".repeat(64);
  const createdAt = new Date().toISOString();
  const detail = {
    session: { id, createdAt, plan, policy:defaultUpgradePolicy(), votes:[], revisions:[],
      identities:log.results.map(row => row.modelIdentity),
      settings:{changeKind:"model",maxTokens:128,thinkingMode:"standard",contextWindow:4096},
      jobs:{evaluation:{status:"completed",pid:1,startedAt:createdAt,runId}},
    }, evaluation:log,pilot:null,progress:null,
  };
  const one = agentTargets.find(row=>row.execution==="local")!;
  const targets = ["old","new","third"].map((id,index)=>({...one,id,label:"Model "+"ABC"[index],artifactRevision:"one"}));
  const variants = Object.fromEntries(targets.map(r=>[JSON.stringify([r.id, "standard"]),"key-"+r.id]));
  const writes: Array<{ action:string; plan:{ input:UpgradePlanInput } }> = [];
  await page.route("**/api/**", async route=>{
    const url = new URL(route.request().url());
    if (route.request().method() !== "GET") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({status:409, json:{error:"Intercepted after review"}});
    }
    if(url.pathname.endsWith("/targets")) return route.fulfill({json:{ok:true,targets}});
    if(url.pathname.endsWith("/regressions")) return route.fulfill({json:{regressions:[], variants, destinations:variants}});
    if(url.pathname.endsWith("/upgrade")){
      if(url.searchParams.has("id")) return route.fulfill({json:detail});
      return route.fulfill({json:{sessions:[{id,createdAt,label:pack.label}],nextCursor:null,recent:[
        {id,createdAt,label:pack.label,runId,project:scope.projectId,lineage:scope.lineageId,baseline:"old",candidate:"new"},
      ]}});
    }
    return route.fulfill({json:{promptSets:[],recipes:[],files:[],models:[],ok:true}});
  });
  await page.goto(base+"/robots.txt");
  await page.evaluate(logId=>{
    localStorage.setItem("personal-decision.v1."+logId+":0",JSON.stringify({choice:[1,2],recommendation:"Retain"}));
    localStorage.setItem("compare-studio:v1", JSON.stringify({selectedTargetId:"new",compareTargetIds:["new","third"]}));
  },log.id);
  const baseline = page.getByLabel("Baseline model").first();
  const candidate = page.getByLabel("Candidate model").first();
  const approve = page.locator("#approve-dispatch");
  const save = page.getByRole("button",{name:"Save comparison plan"});
  const go = async (from:string, model:string) => {
    await page.goto(base+"/"+from);
    const link = page.getByRole("link",{name:"Compare with saved tasks · Model "+model,exact:true});
    await link.click();
    const again = page.getByRole("link",{name:"Compare again",exact:true});
    await again.waitFor();
    assert.match(page.url(), new RegExp("/benchmarks/upgrade\\?from="+from+"&pick=[0-9a-f]{64}$"));
    await again.click();
    await page.getByRole("button",{name:"Add a task",exact:true}).waitFor();
    await page.locator('#upgrade-plan option[value="third"]').first().waitFor({state:"attached"});
  };
  await go("models","B");
  await page.getByText(/candidate matches the baseline/).waitFor();
  assert.equal(await baseline.inputValue(),"new");
  assert.equal(await candidate.inputValue(),"");
  await go("models","C");
  await approve.waitFor();
  assert.equal(await baseline.inputValue(),"new");
  assert.equal(await candidate.inputValue(),"third");
  assert.equal(await save.isDisabled(),true);
  await approve.check();
  await candidate.selectOption("old");
  await page.locator("#approve-dispatch:not(:checked)").waitFor();
  assert.equal(await save.isDisabled(),true);
  targets[2].artifactRevision = "two";
  await page.reload();
  await page.getByText(/suggested candidate changed/).waitFor();
  assert.equal(await candidate.inputValue(),"");
  assert.equal(await approve.count(),0);
  await go("compare","C");
  await page.getByText(/Keep Model B as baseline against Model C/).waitFor();
  assert.equal(await approve.isChecked(),false);
  assert.equal(writes.length,0);
  await approve.check();
  await save.click();
  await page.getByText("Intercepted after review").waitFor();
  assert.deepEqual(writes.map(w => w.action),["freeze"]);
  const { input } = writes[0].plan;
  assert.deepEqual(input.reuseOf,{id,runId});
  assert.equal(input.entrySource,"compare");
  assert.equal(input.baselineId,"new");
  assert.equal(input.candidateId,"third");
  assert.equal(plan.baselineId,"old");
});
