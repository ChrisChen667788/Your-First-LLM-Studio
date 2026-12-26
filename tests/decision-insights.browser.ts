import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("a filtered decision report keeps the original verdict and exports all anonymous counters", async t => {
  const x = upgradeReportFixture(12);
  const id = "17777777-7777-4777-8777-777777777777";
  const cases = x.cases.map(c => ({...c, partition:"holdout", source:c.sourceGroupId}));
  for (const [j, group] of x.log.results.entries()) {
    for (const [i,sample] of group.samples.entries()) {
      const rule = x.log.personalCaseSnapshot![i].jsonRule!;
      const body = i===11 && j===1 ? '{"confidential":42}' : '{"n":42}';
      Object.assign(sample, {outputText:body},evaluatePersonalJson(body,{...rule,exactKeys:true},sample.itemId!));
    }
  }
  const detail = {
    session:{
      id, createdAt: "2026-12-02T00:00:00Z", policy:defaultUpgradePolicy(),
      settings:{thinkingMode:"standard",contextWindow:4096,maxTokens:128,changeKind:"model"},
      jobs:{evaluation:{status:"completed"}},
      plan:{seed:"seed",mode:"stratified",rounds:1,sourceCount:12,population:cases,selected:cases,
        input:{pack:{label:"private-pack",cases},mode:"stratified"},totalCalls:24,
        baselineId:x.baselineId,candidateId:x.candidateId},
      identities:x.log.results.map(r=>r.modelIdentity),votes:[],revisions:[],
    },
    evaluation:x.log,pilot:null,progress:null,
  };
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({locale:"en-US"});
  const errors:string[] = [], writes:string[] = [];
  page.on("pageerror", error=>errors.push(error.message));
  await page.route("**/api/benchmarks/upgrade*",route=>{
    const request = route.request();
    if(request.method()!=="GET") writes.push(request.method());
    return route.fulfill({json: request.url().includes("?id=") ? detail : {sessions:[]}});
  });
  await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078")+"/benchmarks/upgrade?id="+id);
  const scene = page.locator("summary").filter({hasText:/发票.*Keep the current configuration/});
  await scene.click();
  await page.getByLabel("Primary reason",{exact:true}).selectOption("keys");
  await page.getByLabel("Affected side",{exact:true}).selectOption("candidate");
  await page.getByText(/Matching pairs · 1 \/ 12/).waitFor();
  await page.locator("summary").filter({hasText:/#12 .*Regressed/}).click();
  await page.getByText("Hard requirement breached",{exact:true}).waitFor();
  await page.getByLabel("Affected side",{exact:true}).selectOption("baseline");
  await page.getByText(/No matches/).waitFor();
  assert.ok(await scene.isVisible());
  await page.locator("summary").filter({hasText:"reasons and redacted summary"}).click();
  const [download] = await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:/Download diagnostics/}).click()]);
  const data = await readFile(await download.path(),"utf8");
  assert.doesNotMatch(data,/confidential|private-pack|case-|source-|题目|发票/);
  assert.equal(JSON.parse(data).pairs,12);
  assert.equal(JSON.parse(data).candidate.primary.keys,1);
  await page.getByRole("button",{name:"Clear filters"}).click();
  await page.getByText(/Matching pairs · 12 \/ 12/).waitFor();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
});
