import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("jump directly to a required round after filtering, or to anonymous review, without sending answers", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078";
  for (const blind of [false,true]) {
    const page = await browser.newPage({locale: blind ? "zh-CN" : "en-US",viewport:{width:390,height:824}});
    page.setDefaultTimeout(12000);
    const id = randomUUID();
    const {cases,log,baselineId,candidateId} = upgradeReportFixture(6,blind,2);
    const rows = cases.map(c => ({...c,partition:"holdout",source:c.sourceGroupId}));
    if (!blind) log.results[1].samples.pop();
    const createdAt = new Date().toISOString();
    const detail = {
      session:{id,createdAt,settings:{changeKind:"model",thinkingMode:"standard",contextWindow:4096,maxTokens:128},
        jobs:{evaluation:{status:"completed",runId:id,startedAt:createdAt,pid:1}},policy:defaultUpgradePolicy(),
        plan:{baselineId,candidateId,seed:"seed",rounds:2,totalCalls:24,sourceCount:6,mode:"stratified",
          population:rows,selected:rows,input:{pack:{label:"fixture",cases:rows},mode:"stratified"}},
        identities:log.results.map(g=>g.modelIdentity),revisions:[],votes:[]},
      evaluation:log,pilot:null,progress:null,
    };
    const errors:string[] = [], writes:string[] = [];
    page.on("pageerror",err=>errors.push(err.message));
    await page.route("**/api/**",route=>{
      const req = route.request();
      if(req.method()!=="GET") { writes.push(req.method());return route.abort(); }
      return route.fulfill({json:req.url().includes("?id=")?detail:{sessions:[]}});
    });
    await page.goto(base+"/benchmarks/upgrade?id="+id);
    await page.locator("summary").filter({hasText:blind ? /给熟人回消息.*证据不足/ : /发票.*Insufficient/}).click();
    const table = page.getByRole("table",{name:blind ? /严格通过/ : /Paired passes/});
    await table.waitFor();
    assert.ok(await table.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    if(blind) {
      await page.getByLabel("定位题目和轮次").selectOption({index:12});
      assert.equal(await page.getByLabel("选择待评题目").inputValue(),"11");
      assert.equal(await page.getByLabel("选择待评题目").evaluate(el=>el===document.activeElement),true);
      assert.equal(await page.locator("details[open] > summary").filter({hasText:/#12 /}).count(),0);
    } else {
      await page.getByLabel("Primary reason",{exact:true}).selectOption("missing");
      await page.getByLabel("Affected side",{exact:true}).selectOption("baseline");
      await page.getByText(/No matches/).waitFor();
      await page.getByRole("button",{name:/View original answers/}).click();
      const focus = page.locator("details[open] > summary").filter({hasText:/#12 .*Round 2/});
      await focus.waitFor();
      assert.equal(await focus.evaluate(el=>el===document.activeElement),true);
      await page.getByText(/Missing or failed requests alone need 1/).waitFor();
    }
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
