import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";

test("offline first use connects an existing runtime without sending a question or discarding the draft",async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"zh-CN",viewport:{width:390,height:844}});
  page.setDefaultTimeout(10000);
  let names:string[]=[];
  const writes:string[]=[];
  const observed: string[] = [];
  await page.route("**/api/**",route=>{
    const req=route.request();
    const path=new URL(req.url()).pathname;
    if(req.method()!=="GET") writes.push(path);
    if(path.endsWith("/endpoints")){
      if(req.method()==="POST"){
        assert.deepEqual(req.postDataJSON(),{baseUrl:"http://127.0.0.1:1234/v1"});
        names=["A","B"];
      }
      return route.fulfill({json:{ok:true,endpoints:[],discovered:{models:names}}});
    }
    if(path.endsWith("/targets")) observed.push(new URL(req.url()).searchParams.get("observed") ?? "");
    if(path.endsWith("/targets"))return route.fulfill({json:{ok:true, targets:names.map(id=>({
      id,label:id,execution:"local",runtimeOwnership:"user-managed",providerLabel:"local"
    }))}});
    return route.fulfill({json:{ok:true,promptSets:[],sessions:[],regressions:[]}});
  });
  await page.goto(new URL("/benchmarks/upgrade",process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href);
  await page.getByRole("button",{name:"连接本机服务"}).click();
  await page.getByRole("button",{name:/LM Studio · 1234/}).click();
  assert.equal(await page.getByLabel("OpenAI 兼容服务地址").inputValue(),"http://127.0.0.1:1234/v1");
  assert.deepEqual(writes,[]);
  await page.getByRole("button",{name:"发现模型"}).click();
  await page.locator('#upgrade-plan select').first().locator('option[value="B"]').waitFor({state:'attached'});
  assert.deepEqual(writes,["/api/benchmarks/endpoints"]);
  assert.ok(observed.length >= 2 && observed.every(value => value === "1"));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test("English setup keeps pasted RTL tasks when switching interface languages and never sends them", async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-GB", viewport: {width: 390, height: 844} });
  await page.addInitScript(() => localStorage.setItem("agent-ui-locale", "en-US"));
  const mutations: string[] = [];
  await page.route("**/api/**", route => {
    const req = route.request();
    if (req.method() !== "GET" || decodeURIComponent(req.url()).includes("متى")) mutations.push(req.url());
    return route.fulfill({ json: { targets: [{ id: "a", execution: "local", label: "A" }], promptSets: [], sessions: [], regressions: [] } });
  });
  await page.goto(new URL("/benchmarks/upgrade",process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href);
  await page.getByRole("button",{name:"Add a second model"}).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  await page.getByRole("button", {name:"View offline example"}).click();
  await page.getByText("周四上午十点", {exact:true}).waitFor();
  const taskPack = page.getByRole("combobox", { name: "Task pack", exact: true });
  await taskPack.selectOption("parallel-v1-ar");
  await page.getByText("Preview tasks", {exact:true}).click();
  const preview = page.locator('p[dir="auto"]').filter({hasText:/تغير موعد الاجتماع/});
  const summary = page.locator('[data-private-scope] bdi[dir="auto"]').filter({hasText:/تغير موعد الاجتماع/});
  const original = await preview.innerText();
  const originalSummary = await summary.innerText();
  assert.ok(original.startsWith(originalSummary));
  await page.getByText("Paste one task or a list").click();
  await page.getByLabel("Paste tasks").fill("متى؟");
  await page.locator('select:has(option[value="zh-TW"])').first().selectOption("zh-CN");
  assert.equal(await page.getByLabel("粘贴任务").inputValue(),"متى؟");
  assert.equal(await preview.innerText(), original);
  // While a new draft is open, the old pack remains available to preview
  // but its destination controls must not apply to the unconfirmed draft.
  assert.equal(await page.locator("[data-private-scope]").count(), 0);
  assert.equal(await page.getByRole("combobox", { name: "任务包", exact: true }).inputValue(), "parallel-v1-ar");
  await page.locator('select:has(option[value="zh-TW"])').first().selectOption("en");
  assert.equal(await page.getByLabel("Paste tasks").inputValue(),"متى؟");
  assert.equal(await preview.innerText(), original);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(mutations, []);
});
