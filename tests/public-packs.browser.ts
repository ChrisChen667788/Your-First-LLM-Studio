import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { publicShards } from "@/features/benchmark/public-catalog";

const base=process.env.BENCHMARK_BROWSER_BASE_URL||"http://localhost:3011";
const ja=publicShards.find(s=>s.id==="mmmlu-ja")!;
const row={caseId:"mmmlu-ja:mmmlu.marketing.1",prompt:"文書",sourceGroupId:"mmmlu.marketing.1",source:"example",scenario:"MMMLU",critical:false,
  previousRun:{holdout:false},choiceRule:{answer:"A",shardId:ja.id,version:"choice-v1",itemKey:"mmmlu.marketing.1",locale:"ja"}};
const sample={label:"Japanese fixture",cases:[row],sampling:{available:99,incomplete:1,conflicts:0,missing:0}};
test("catalog searches offline, keeps private drafts and will not install a missing second language in local-only mode",async t=>{
 const b=await chromium.launch();
 t.after(()=>b.close());
 const p=await b.newPage({locale:"en-GB",viewport:{width:390,height:844}});
 p.setDefaultTimeout(6500);
 const writes:string[]=[];
 let finish!:()=>void;
 const barrier=new Promise<void>(resolve=>{finish=resolve});
 await p.route("**/api/**",async r=>{
   const req=r.request(),path=new URL(req.url()).pathname;
   if(req.method()!=="GET")writes.push(path);
   if(path.endsWith("/public-packs")&&req.method()==="GET")return r.fulfill({json:{installed:[ja.id],partial:{},damaged:[],busy:[]}});
   if(path.endsWith("/public-packs")){
     assert.equal(req.postDataJSON().action,"sample");
     assert.deepEqual(req.postDataJSON().ids,[ja.id]);
     await barrier;
     return r.fulfill({json:{pack:sample}});
   }
   return r.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[],seen:[]}});
 });
 await p.goto(base+"/benchmarks/upgrade");
 await p.locator('summary').filter({hasText:"Find public tests"}).click();
 const search=p.getByRole('searchbox',{name:"Search public tests"});
 await search.fill("not-in-the-catalog");await p.getByText("No matches.",{exact:false}).waitFor();
 await search.fill("日本語");
 await p.getByLabel("Installed only").check();
 assert.equal(await p.getByRole("combobox",{name:"Same questions in"}).locator("option").count(),1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 assert.deepEqual(writes,[]);
 const waiting=p.waitForRequest(req=>req.url().endsWith("public-packs")&&req.method()==="POST");
 await p.getByRole("button",{name:"Use installed tests"}).click();
 await waiting;
 const pack=p.getByRole("combobox",{name:"Task pack",exact:true});
 await pack.selectOption("parallel-v1-ar");
 finish();
 await p.getByText(/Your selection changed/).waitFor();
 assert.equal(await pack.inputValue(),"parallel-v1-ar");
 assert.deepEqual(writes,["/api/benchmarks/public-packs"]);
});
test("recipe inspection accepts only exact local pins and never auto-downloads",async t=>{
 const b=await chromium.launch();t.after(()=>b.close());
 const p=await b.newPage({locale:"en-US"});
 p.setDefaultTimeout(6000);
 const writes:string[]=[];
 await p.route("**/api/**", r=>{
   if(r.request().method()!=="GET")writes.push(r.request().url());
   return r.fulfill({json:{targets:[],sessions:[],promptSets:[],installed:[],busy:[],partial:{},damaged:[]}});
 });
 await p.goto(base+"/benchmarks/upgrade");
 await p.locator("summary").filter({hasText:"Find public tests"}).click();
 await p.getByText("Restore public question IDs").click();
 const picker=p.locator("[data-public-picker] input[accept='.json']");
 const file=(extra:object)=>({name:"tasks.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({
   format:"first-llm-studio/public-selection/1",protocol:"choice-v1",files:[{id:ja.id,sha256:ja.sha256}],
   items:[[0,row.choiceRule.itemKey]],subject:"marketing",fingerprint:"1".repeat(64),...extra}))});
 await picker.setInputFiles(file({model:"personal"}));
 await p.getByText(/Cannot verify this selection/).waitFor();
 await picker.setInputFiles(file({}));
 await p.getByText(/Install these files above first/).waitFor();
 assert.deepEqual(writes,[]);
});

test("find interrupted transfers and inspect eligible paired items before choosing a subject or sending any tasks", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({locale:"en-US", viewport:{width:390,height:844}});
  page.setDefaultTimeout(10_000);
  const picker = page.locator("[data-public-picker]");
  const posted: unknown[] = [];
  await page.route("**/api/**", async route => {
    const request = route.request();
    if (request.method() !== "GET") posted.push(request.postDataJSON());
    if (!new URL(request.url()).pathname.endsWith("/public-packs")) {
      return route.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[],seen:[]}});
    }
    if (request.method() === "GET") return route.fulfill({json:{
      installed:[ja.id,"mmmlu-de"],damaged:["belebele-ar"],partial:{"belebele-en":20000},busy:[],
    }});
    const stats = {available:3, sources:3, incomplete:1, conflicts:2, missing:1};
    return route.fulfill({json:{all:stats,subjects:{
      marketing:{...stats,available:2,sources:2}, anatomy:{...stats,available:0,sources:0},
    }}});
  });
  await page.goto(base+"/benchmarks/upgrade");
  await picker.locator("summary").first().click();
  await picker.getByLabel("Interrupted or needs repair").check();
  const results = picker.getByRole("combobox",{name:"Public test results"});
  assert.equal(await results.locator("option").count(),2);
  await picker.getByRole("button",{name:/^Resume .*English/}).waitFor();
  await picker.getByLabel("Installed only").check();
  await results.selectOption(ja.id);
  const parallel = picker.getByLabel("Same questions in");
  await parallel.selectOption("mmmlu-de");
  assert.deepEqual(posted,[]);
  const check = picker.getByRole("button",{name:"Check eligible items"});
  await check.press("Enter");
  const use = picker.getByRole("button",{name:"Use installed tests"});
  const subject = picker.getByRole("combobox",{name:"Subject",exact:true});
  await picker.getByText("Label conflicts",{exact:true}).waitFor();
  await checkAnalysisPanel(picker.locator(".public-alignment"), "alignment");
  assert.ok(await use.isDisabled());
  assert.ok(await check.evaluate(node => document.activeElement === node));
  await subject.selectOption("anatomy");
  await picker.getByRole("button",{name:"Clear subject"}).click();
  assert.ok(await subject.evaluate(node => document.activeElement === node));
  await subject.selectOption("marketing");
  await picker.getByRole("button",{name:"Set items per language to 2"}).click();
  const count = picker.getByRole("spinbutton");
  assert.ok(await count.evaluate(node => document.activeElement === node));
  assert.equal(await count.inputValue(), "2");
  assert.equal(await count.getAttribute("aria-invalid"), "false");
  await picker.getByText(/8 calls for two models/).waitFor();
  assert.ok(await use.isEnabled());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await parallel.selectOption("");
  assert.equal(await picker.getByText("Label conflicts",{exact:true}).count(),0);
  assert.deepEqual(posted,[{action:"coverage",ids:[ja.id,"mmmlu-de"]}]);
});

test("a cancelled alignment never changes the worksheet and a local read error is recoverable in Japanese", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "ja", viewport: { width: 320, height: 810 }, colorScheme: "dark" });
  page.setDefaultTimeout(10_000);
  const sent: unknown[] = [];
  let release!: () => void;
  const deferred = new Promise<void>(resolve => { release = resolve; });
  t.after(release);
  await page.route("**/api/**", async route => {
    const request = route.request();
    if (!request.url().endsWith("/public-packs")) {
      return route.fulfill({ json: { targets: [], sessions: [], promptSets: [], regressions: [], seen: [] } });
    }
    if (request.method() === "GET") {
      return route.fulfill({ json: { installed: [ja.id], damaged: [], partial: {}, busy: [] } });
    }
    sent.push(request.postDataJSON());
    const attempt = sent.length;
    if (attempt === 1) await deferred;
    if (attempt === 2) return route.fulfill({ status: 503, json: { code: "busy" } });
    return route.fulfill({ json: {
      all: { available: attempt === 1 ? 99 : 7, sources: 7, incomplete: 0, conflicts: 0, missing: 0 },
      subjects: {},
    } });
  });
  await page.goto(base + "/benchmarks/upgrade");
  const picker = page.locator("[data-public-picker]");
  await picker.locator("summary").first().press("Enter");
  await picker.getByRole("combobox", { name: "公開問題集の検索結果" }).selectOption(ja.id);
  const check = picker.getByRole("button", { name: "利用可能な問題を確認" });
  const sentFirst = page.waitForRequest(r => r.method() === "POST" && r.url().endsWith("/public-packs"));
  await check.press("Enter");
  await sentFirst;
  await picker.getByRole("button", { name: "待機を停止" }).press("Enter");
  await check.press("Enter");
  await picker.getByRole("alert").filter({ hasText: "ファイルは使用中です" }).waitFor();
  assert.equal(await picker.locator(".public-alignment").count(), 0);
  await check.press("Enter");
  const preview = picker.locator(".public-alignment");
  await preview.waitFor();
  release();
  await checkAnalysisPanel(preview, "alignment-ja-recovery");
  assert.equal(await preview.locator("dd").first().innerText(), "7");
  assert.equal(await picker.getByRole("alert").count(), 0);
  assert.deepEqual(sent, Array.from({ length: 3 }, () => ({ action: "coverage", ids: [ja.id] })));
});

test("balanced multilingual sampling is previewable, pinned to the actual draw and keyboard recoverable", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({locale:"en-US", viewport:{width:320,height:830}, colorScheme:"dark"});
  page.setDefaultTimeout(12_000);
  const seen: string[] = [];
  await page.route("**/api/**", async route => {
    const r = route.request();
    if (r.method() === "GET") return route.fulfill({json:{
      targets:[], sessions:[], promptSets:[], regressions:[], seen:[],
      installed:[ja.id,"mmmlu-de"], damaged:[], partial:{}, busy:[],
    }});
    assert.ok(r.url().endsWith("/public-packs"));
    const { action, ...body } = r.postDataJSON();
    seen.push(action);
    const choice = { ids:[ja.id, "mmmlu-de"], count:5, seed:"local-lab-1", strategy:"balanced" };
    if (action === "preview") {
      assert.deepEqual(body, choice);
      return route.fulfill({ json: {
        draw:"b".repeat(64), items:5, tasks:10, sources:5, eligibleSubjects:57,
        subjects:["anatomy","electrical_engineering","machine_learning","marketing","virology"].map(id => ({id,count:1})),
      }});
    }
    assert.deepEqual(body, {...choice, expectedDraw:"b".repeat(64)});
    return route.fulfill({status:409, json:{code:"draw_changed"}});
  });
  await page.goto(base + "/benchmarks/upgrade");
  const picker = page.locator("[data-public-picker]");
  await picker.locator("summary").first().press("Enter");
  const search = picker.getByRole("searchbox");
  await search.fill("ja_JP 機械学習");
  const subject = picker.getByRole("combobox", { name:"Subject", exact:true });
  assert.equal(await subject.inputValue(), "machine_learning");
  await search.fill("ja_JP");
  await picker.getByRole("combobox", { name:"Public test results" }).selectOption(ja.id);
  await picker.getByLabel("Same questions in").selectOption("mmmlu-de");
  await picker.getByLabel("Balance the sample across subjects").check();
  const preview = picker.getByRole("button", {name:"Preview sample"});
  await preview.press("Enter");
  const panel = picker.getByRole("group", {name:"Sample preview"});
  await checkAnalysisPanel(panel, "public-balanced-sample");
  assert.ok(await preview.evaluate(node => document.activeElement === node));
  assert.deepEqual(await panel.locator(".distribution-counts dd").allTextContents(), ["5","10","5","5 / 57"]);
  assert.equal(await panel.locator(".distribution-list dd").count(), 5);
  await picker.getByLabel("Sampling seed").fill("new");
  await panel.waitFor({state:"detached"});
  await picker.getByLabel("Sampling seed").fill("local-lab-1");
  const use = picker.getByRole("button", {name:"Use installed tests"});
  await preview.press("Enter");
  await panel.waitFor();
  await use.click();
  await picker.getByRole("alert").filter({hasText:"The draw changed"}).waitFor();
  await panel.waitFor({state:"detached"});
  assert.ok(await use.isDisabled());
  await preview.click();
  await panel.waitFor();
  assert.ok(await use.isEnabled());
  assert.deepEqual(seen, ["preview","preview","sample","preview"]);
});

test("public handoff groups translations, cancels old reads and discards obsolete environment checks", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({locale:"en-US",viewport:{width:390,height:844}});
  page.setDefaultTimeout(12_000);
  const files = [ja,publicShards.find(s => s.id === "mmmlu-de")!].map(({id,sha256}) => ({id,sha256}));
  const recipe = {
    format:"first-llm-studio/public-selection/1",protocol:"choice-v1",files,fingerprint:"a".repeat(64),
    items:[[0,"mmmlu.marketing.1"],[1,"mmmlu.marketing.1"],[1,"mmmlu.marketing.2"]],
  };
  const upload = (value: unknown) => ({ name:"test.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value)) });
  const side = {
    backend:"Ollama",location:"loopback",files:null,adapter:null,actualAdapter:null,runtime:null,templateFiles:null,
    quantization:"4-bit",actualTemplate:null,actualRuntime:null,actualQuantization:null,actualContext:null,
    actualLimit:null,actualMode:null,cache:null,sampling:null,evidence:"planned",
  };
  const environment = {
    format:"first-llm-studio/public-environment/1",selection:recipe.fingerprint,build:null,
    context:4096,limit:256,mode:"standard",rounds:1,secondsPerCall:null,budgetUnit:"calls",budget:6,
    sides:[side, side],
  };
  const targets = ["alpha","beta","gamma"].map(id=>({id, label:id, execution:"local", providerLabel:"Ollama"}));
  const seen: string[] = [];
  let release!: () => void;
  const wait = new Promise<void>(resolve => {release=resolve});
  t.after(release);
  await page.route("**/api/**", async route => {
    const r = route.request();
    if (r.method() === "GET") return route.fulfill({json:{
      ok:true,targets,sessions:[],promptSets:[],regressions:[],seen:[],variants:{},destinations:{},
      installed:files.map(f => f.id),damaged:[],partial:{},busy:[],
    }});
    assert.ok(r.url().endsWith("/public-selection"));
    const body = r.postDataJSON();
    seen.push(body.action);
    if (body.action === "restore") {
      await wait;
      return route.fulfill({json:{pack:sample}});
    }
    return route.fulfill({json:{environment:{...environment, context:8192}}});
  });
  await page.goto(base + "/benchmarks/upgrade");
  await page.getByLabel("Baseline model").first().selectOption("alpha");
  const candidate = page.getByLabel("Candidate model").first();
  await candidate.selectOption("beta");
  const picker = page.locator("[data-public-picker]");
  await picker.locator("summary").first().click();
  await picker.getByText("Restore public question IDs").click();
  const input = picker.locator("input[accept='.json']");
  await input.setInputFiles(upload(recipe));
  const panel = picker.locator("[data-recipe-summary]");
  await panel.getByText(/lacks? a translation/).waitFor();
  assert.deepEqual(await panel.locator("dd").allTextContents(),["1","2","1","2"]);
  await checkAnalysisPanel(panel, "public-handoff");
  await input.setInputFiles(upload({ ...recipe, path:"invalid" }));
  await picker.getByText(/previous selection is still shown/).waitFor();
  await picker.getByRole("button",{name:"Verify and select locally"}).press("Enter");
  const stop = picker.getByRole("button",{name:"Stop waiting"});
  await stop.press("Enter");
  await picker.getByText(/Not applied/).waitFor();
  release();
  await picker.getByLabel("Optional · Compare environment file").setInputFiles(upload(environment));
  await picker.getByRole("button",{name:"Check selected models and budget"}).click();
  const table = picker.locator("[data-environment]");
  await table.getByText(/Differences 1/).waitFor();
  await table.getByText("Inspect settings and gaps").click();
  await table.getByLabel("Comparison status").selectOption("different");
  assert.equal(await table.locator("tbody tr").count(), 1);
  await checkAnalysisPanel(table,"public-environment");
  await candidate.selectOption("gamma");
  await candidate.selectOption("beta");
  await table.getByText(/have not been checked locally/).waitFor();
  assert.equal(await table.getByLabel("Comparison status").count(),0);
  assert.deepEqual(seen,["restore","local-environment"]);
  assert.equal(await picker.getByRole("alert").count(),0);
});
