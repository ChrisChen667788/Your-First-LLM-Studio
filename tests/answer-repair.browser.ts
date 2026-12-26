import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("a decision leads to the exact pair, local replay, blind review, runtime evidence and confirmed recovery controls", async t => {
  const {log, cases} = upgradeReportFixture(14);
  const sessionId = randomUUID(), runId = randomUUID();
  log.runId = runId;
  const snapshot = log.personalCaseSnapshot!;
  delete snapshot[3].jsonRule;
  const planRows = cases.map((c, i) => ({...c, ...snapshot[i], partition:"holdout"}));
  for (const [side, group] of log.results.entries()) {
    for (const [n, sample] of group.samples.entries()) {
      if (n === 3) continue;
      const outputText = n === 0 && side ? '{"different":42}' : '{"n":42}';
      Object.assign(sample, {outputText},evaluatePersonalJson(outputText,snapshot[n].jsonRule!,sample.itemId!));
    }
  }
  const answers = log.results[1].samples;
  answers[1].finishReason = "length";
  Object.assign(answers[2], { ok:false, dispatched:true, warning:"timeout", outputText:undefined });
  answers[2].priorAttempts = [{state:"timeout",elapsedMs:1000}];
  Object.assign(answers[4], { ok:false, dispatched:false, outputText:undefined });
  for (const answer of answers.slice(5)) delete answer.runtimeEvidence!.actualModel;
  const detail = {
    session: {
      id:sessionId, createdAt:"2026-12-02T00:00:00Z", policy:defaultUpgradePolicy(),
      settings:{thinkingMode:"standard",contextWindow:4096,maxTokens:128,changeKind:"model"},
      jobs:{evaluation:{runId, status:"completed", retryable:true}},
      plan:{seed:"test",mode:"stratified",rounds:1,sourceCount:cases.length,population:planRows,selected:planRows,
        input:{pack:{label:"Fixture",cases:planRows,scope:{projectId:"test",lineageId:"v1"}},mode:"stratified",
          budget:{kind:"calls",calls:28},subset:"all",seed:"test",holdoutPercent:100,rounds:1,baselineId:"old",candidateId:"new"},
        totalCalls:28, manifestDigest:"d".repeat(64),baselineId:"old",candidateId:"new"},
      identities:log.results.map(g=>g.modelIdentity),votes:[],revisions:[],
      recovery:{fingerprint:"e".repeat(64),requiredBytes:9000,
        targets:log.results.map(g=>({targetId:g.targetId,canReuse:true}))},
    },
    evaluation:log,pilot:null,progress:null,
  };
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({ locale:"en-US", viewport:{width:390,height:840} });
  page.setDefaultTimeout(10000);
  const writes:string[] = [], errors:string[] = [];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/api/**",route=>{
    const request = route.request();
    if(request.method()!=="GET") { writes.push(request.url()); return route.abort(); }
    const url = new URL(request.url());
    if(url.pathname.endsWith("/upgrade")) return route.fulfill({json:url.searchParams.has("id")?detail:{sessions:[]}});
    if(url.pathname.endsWith("/regressions")) return route.fulfill({json:{regressions:[],variants:{},destinations:{}}});
    return route.fulfill({json:{targets:[],promptSets:[]}});
  });
  await page.goto((process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078")+"/benchmarks/upgrade?id="+sessionId);
  await page.locator("summary").filter({hasText:/^发票/}).first().click();
  const button=(name:RegExp)=>page.getByRole("button",{name});
  const required=page.getByLabel("Find a task and round");
  async function inspect(n:number) {
    const option = required.getByRole("option",{name:new RegExp("^case-"+n+" ")});
    const value = await option.getAttribute("value");
    assert.ok(value);
    await required.selectOption(value);
  }
  await page.getByLabel("Primary reason",{exact:true}).selectOption("timeout");
  await button(/View original answers/).click();
  await button(/Rescore this answer/).click();
  await page.getByText(/Failed on replay/).waitFor();
  assert.equal(await page.getByLabel("Primary reason",{exact:true}).inputValue(),"");
  await inspect(2);
  await button(/Review failed requests for this run/).click();
  assert.match(await page.evaluate(()=>document.activeElement?.textContent || ""),/Retry failed requests only.*1/);
  const row = page.locator("summary").filter({hasText:/^#3 /}).locator("..");
  await row.getByText("Item key, revision and attempts").click();
  await row.getByText(/Candidate · Attempt 2/).waitFor();
  await row.getByText(/Project task digest · SHA-256 [a-f0-9]{64}/).waitFor();
  await inspect(4);
  await button(/Review recovery/).click();
  assert.match(await page.evaluate(()=>document.activeElement?.textContent || ""),/Resume evaluation/);
  await inspect(3);
  assert.equal(await page.getByLabel(/^Choose a pair/).evaluate(el=>el===document.activeElement),true);
  await inspect(13);
  const last = page.locator("summary").filter({hasText:/^#14 /});
  await last.waitFor();
  assert.equal(await last.evaluate(el=>el===document.activeElement),true);
  await button(/Check runtime evidence for this task/).click();
  await page.locator("details[open] > summary").filter({hasText:/Check configuration/}).waitFor();
  await last.click();
  await inspect(13);
  await page.locator("details[open] > summary").filter({hasText:/^#14 /}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await inspect(1);
  await button(/Adjust settings in a new draft/).click();
  await page.getByLabel("Output limit per task").waitFor();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
});
