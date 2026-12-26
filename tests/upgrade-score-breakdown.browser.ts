import { retestFixture } from "./fixtures/retest-history";
import { candidateTransitions } from "@/features/benchmark/retest-history";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";

test("jump directly to a required round after filtering, or to anonymous review, without sending answers", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  for (const blind of [false,true]) {
    const page = await browser.newPage({locale: blind ? "zh-CN" : "en-US",viewport:{width:390,height:824}});
    page.setDefaultTimeout(12000);
    const id = randomUUID();
    const {cases,log,baselineId,candidateId} = upgradeReportFixture(6,blind,2);
    const rows = cases.map((c, i) => ({...c,partition:"holdout",source:c.sourceGroupId,
      ...(i === 5 && {regressionId: "saved-failure"})}));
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
    const saved = page.locator("summary").filter({hasText:blind ? /旧错复测/ : /Retested failures/});
    await saved.press("Enter");
    await checkAnalysisPanel(saved.locator(".."), blind ? "blind-review" : "retest");
    await page.keyboard.press("Tab");
    const filter = saved.locator("..").getByRole("combobox");
    assert.equal(await filter.evaluate(el => el === document.activeElement), true);
    await filter.selectOption(blind ? "human" : "unknown");
    assert.match(await saved.locator("..").getByRole("status").innerText(), /1 \/ 1/);
    if(blind) {
      assert.doesNotMatch(await saved.locator("..").innerText(), /候选通过|回答old|回答new/);
      await saved.locator("..").getByRole("button",{name:/查看原答 2/}).press("Enter");
      assert.equal(await page.getByLabel("选择待评题目").inputValue(),"11");
      assert.equal(await page.locator("details[open] > summary").filter({hasText:/#12 /}).count(),0);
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
      await saved.locator("..").getByRole("button",{name:/Inspect 2/}).press("Enter");
      await page.waitForFunction(() => document.activeElement?.tagName === "SUMMARY");
      assert.equal(await focus.evaluate(el=>el===document.activeElement),true);
    }
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});

test("retest navigation keeps focus on appended tasks and resets the page after filtering", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 800 }, colorScheme: "dark" });
  page.setDefaultTimeout(12000);
  const input = upgradeReportFixture(10, false, 2);
  const { cases, log, baselineId, candidateId } = input;
  const prompt = "Extract " + "long_identifier".repeat(25);
  cases[0].prompt = prompt;
  log.personalCaseSnapshot![0].prompt = prompt;
  log.results[1].samples[0].passed = false;
  scoreFrozenFixture(input);
  const rows = cases.map(c => ({ ...c, partition: "development", source: c.sourceGroupId, regressionId: c.caseId }));
  const id = randomUUID(), createdAt = new Date().toISOString();
  const detail = {
    session: {
      id, createdAt, settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
      jobs: { evaluation: { status: "completed", runId: id, startedAt: createdAt, pid: 1 } },
      policy: defaultUpgradePolicy(),
      plan: { baselineId, candidateId, seed: "seed", rounds: 2, totalCalls: 40, sourceCount: cases.length,
        mode: "stratified", population: rows, selected: rows, input: { pack: { label: "fixture", cases: rows }, mode: "stratified" } },
      identities: log.results.map(g => g.modelIdentity), revisions: [], votes: [],
    },
    evaluation: log, pilot: null, progress: null,
  };
  const writes: string[] = [];
  await page.route("**/api/**", route => {
    const req = route.request();
    if (req.method() !== "GET") { writes.push(req.method()); return route.abort(); }
    return route.fulfill({ json: req.url().includes("?id=") ? detail : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + id);
  await page.locator("summary").filter({ hasText: /发票/ }).first().click();
  const header = page.locator("summary").filter({ hasText: /Retested failures/ });
  await header.press("Enter");
  const panel = header.locator("..");
  const list = panel.getByRole("listitem");
  const reveal = panel.getByRole("button", { name: "Show full prompt" });
  await reveal.press("Enter");
  const complete = panel.getByText(prompt, { exact: true });
  assert.ok(await complete.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
  await panel.getByRole("button", { name: "Collapse prompt" }).press("Enter");
  assert.equal(await reveal.getAttribute("aria-expanded"), "false");
  await panel.getByRole("button", { name: "Show more" }).press("Enter");
  await list.nth(8).locator("button:focus").waitFor();
  assert.equal(await list.count(), 10);
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  const select = panel.getByRole("combobox");
  await select.selectOption("worse");
  assert.equal(await list.count(), 1);
  assert.ok((await list.innerText()).includes(prompt));
  await select.selectOption("all");
  assert.equal(await list.count(), 8);
  assert.deepEqual(writes, []);
});

test("previous candidate grades are opt-in, cancellable and filterable without sending private task text", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 390, height: 860 }, colorScheme: "dark" });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  page.setDefaultTimeout(12000);
  const { prior, next } = retestFixture(6);
  const { session, log: evaluation } = next;
  const result = candidateTransitions(prior, next)!;
  let unlock!: () => void;
  const delayed = new Promise<void>(resolve => { unlock = resolve; });
  const reads: string[] = [], unexpected: string[] = [];
  page.on("pageerror", error => unexpected.push(error.message));
  await page.route("**/api/**", async route => {
    const req = route.request();
    const query = new URL(req.url()).searchParams;
    if (req.method() !== "GET" || decodeURIComponent(req.url()).includes("题目")) {
      unexpected.push(req.method());
      return route.abort();
    }
    if (query.get("view") === "retest") {
      reads.push(query.toString());
      if (reads.length === 1) {
        await delayed;
        return route.fulfill({ status: 409, json: {} }).catch(() => {});
      }
      if (reads.length === 2) return route.fulfill({ status: 503, json: {} });
      if (reads.length === 3) return route.fulfill({ json: { ...result, logId: "stale" } });
      return route.fulfill({ json: result });
    }
    return route.fulfill({ json: query.get("id") === session.id
      ? { session, evaluation, pilot: null, progress: null } : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
  await page.locator("summary").filter({ hasText: /发票/ }).first().click();
  const header = page.locator("summary").filter({ hasText: /Retested failures/ });
  await header.press("Enter");
  const panel = header.locator("..");
  const list = panel.getByRole("listitem");
  const search = panel.getByRole("searchbox");
  const compare = panel.getByRole("button", { name: "Compare with previous candidate" });
  const retry = panel.getByRole("button", { name: "Retry comparison" });
  assert.equal(reads.length, 0);
  const first = page.waitForRequest(req => req.url().includes("view=retest"));
  await compare.press("Enter");
  await first;
  await panel.getByRole("button", { name: "Cancel loading" }).press("Enter");
  await compare.press("Enter");
  await panel.getByRole("alert").filter({ hasText: /local service/ }).waitFor();
  await retry.press("Enter");
  await panel.getByRole("alert").filter({ hasText: /Reopen/ }).waitFor();
  await retry.press("Enter");
  const change = panel.getByLabel("Change since last comparison");
  await change.waitFor();
  unlock();
  assert.equal(await list.count(), 6);
  await checkAnalysisPanel(panel, "previous-candidate");
  await change.selectOption("recovered");
  assert.equal(await list.count(), 1);
  assert.match(await list.innerText(), /0\/2 → 2\/2/);
  await search.fill("题目1");
  await panel.getByText("No matching retests.").waitFor();
  await panel.getByRole("button", { name: "Clear filters" }).press("Enter");
  assert.equal(await search.evaluate(node => node === document.activeElement), true);
  await search.fill("ＣＡＳＥ-１");
  assert.equal(await list.count(), 1);
  assert.match(await list.innerText(), /2\/2 → 0\/2/);
  await panel.getByRole("button", { name: "Current comparison only" }).press("Enter");
  assert.equal(await change.count(), 0);
  assert.equal(await panel.getByRole("alert").count(), 0);
  assert.deepEqual(reads, Array(4).fill("view=retest&id=" + session.id));
  assert.deepEqual(unexpected, []);
});
