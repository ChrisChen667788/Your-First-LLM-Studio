import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { PIN_KEY } from "@/features/benchmark/history-pins";

const base=process.env.BENCHMARK_BROWSER_BASE_URL||"http://localhost:3011";
const engine=process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium;

test("pins survive refresh, preserve priority, expose totals and clear without fetching all rows",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const context=await browser.newContext({locale:"en-US",viewport:{width:320,height:822},colorScheme:"light"});
  const page=await context.newPage();
  page.setDefaultTimeout(12500);
  const rows=Array.from({length:3},(_,i)=>({
    id:"dbbd7777-1234-4211-9342-98765432100"+i, label:"Schedule "+i, project:"Calendar",
    lineage:"2026 Q4", state:"reuse", baseline:"small", candidate:"local-4b", planned:16,
    createdAt:"2026-09-23T23:30:00.000Z",
  }));
  const reads:URLSearchParams[]=[],writes:string[]=[],errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/api/**",route=>{
    const {pathname,searchParams:p}=new URL(route.request().url());
    if(route.request().method()!=="GET") writes.push(pathname);
    if(!pathname.endsWith("/upgrade")) return route.fulfill({json:{targets:[],variants:{},destinations:{},promptSets:[],regressions:[]}});
    reads.push(p);
    const matches=p.has("pins")?p.get("pins")!.split(",").map(id=>rows.find(row=>row.id===id)):rows;
    return route.fulfill({json:{sessions:matches,nextCursor:null,...(p.has("stats")&&{
      stats:{matches:matches.length,projects:1,reusable:matches.length,planned:matches.length*16,pending:0,drafts:0}})}});
  });
  await page.goto(base+"/benchmarks/upgrade");
  const drawer=page.locator("details.up-history");
  const open=()=>drawer.locator(":scope > summary").press("Enter");
  const records=drawer.locator("a.up-saved-run");
  await open();
  await drawer.getByRole("button",{name:/^Pin displayed/}).press("Enter");
  await drawer.getByRole("button",{name:/^Show pinned/}).waitFor();
  const readPins=()=>page.evaluate(key=>localStorage.getItem(key),PIN_KEY);
  assert.equal(await readPins(),JSON.stringify(rows.map(row=>row.id)));
  await page.reload();
  await open();
  await drawer.getByRole("button",{name:/^Show pinned/}).press("Enter");
  await records.first().waitFor();
  assert.equal(reads.at(-1)?.get("order"),"pinned");
  await drawer.getByRole("button",{name:/Move to top.*Schedule 2/}).press("Enter");
  await records.first().filter({hasText:"Schedule 2"}).waitFor();
  const other=await context.newPage();
  await other.route("**/test-window.html",route=>route.fulfill({contentType:"text/html",body:"<title>Private test tab</title>"}));
  await other.goto(base+"/test-window.html");
  const share=async(ids:string[])=>other.evaluate(({key,ids})=>localStorage.setItem(key,JSON.stringify(ids)),{key:PIN_KEY,ids});
  await share([rows[1].id]);
  await records.first().filter({hasText:"Schedule 1"}).waitFor();
  assert.equal(await records.count(),1);
  assert.equal(await drawer.getByRole("button",{name:"Undo pin edit"}).count(),0);
  await share([rows[2].id,rows[0].id,rows[1].id]);
  await records.first().filter({hasText:"Schedule 2"}).waitFor();
  await other.close();
  await page.bringToFront();
  await drawer.getByRole("button",{name:"Summarize matches"}).press("Enter");
  await drawer.getByText("Total planned calls").waitFor();
  await drawer.locator("summary").filter({hasText:"Sort, dates"}).press("Enter");
  if(process.env.ANALYSIS_UI_SCREENSHOTS) await page.setViewportSize({width:320,height:2800});
  await checkAnalysisPanel(drawer,"history-priority");
  await drawer.getByLabel("Min planned calls").fill("20");
  await drawer.getByLabel("Max planned calls").fill("15");
  const readsBefore=reads.length;
  await drawer.getByRole("button",{name:"Search",exact:true}).press("Enter");
  await drawer.getByRole("alert").filter({hasText:/ranges/}).waitFor();
  assert.equal(reads.length,readsBefore);
  await drawer.getByRole("button",{name:"Unpin all"}).press("Enter");
  await drawer.getByText("No matching comparisons.").waitFor();
  assert.equal(await readPins(),null);
  assert.equal(reads.length,readsBefore);
  await drawer.getByRole("button",{name:"Undo pin edit"}).press("Enter");
  await records.first().filter({hasText:"Schedule 2"}).waitFor();
  assert.equal(reads.at(-1)?.get("pins")?.split(",")[0],rows[2].id);
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
});

test("history can cancel an in-flight search, restore its predecessor and undo later searches",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"en-US",viewport:{width:1040,height:820},colorScheme:"dark"});
  page.setDefaultTimeout(12500);
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  const requests:URLSearchParams[]=[];
  let malformed=true;
  await page.route("**/api/**",async route=>{
    const {pathname,searchParams:p}=new URL(route.request().url());
    if(!pathname.endsWith("/upgrade")) return route.fulfill({json:{targets:[],variants:{},destinations:{},promptSets:[],regressions:[]}});
    requests.push(p);
    if (p.get("model")==="blocked") await wait;
    const reject=p.get("model")==="cursor" && malformed;
    if (reject) malformed=false;
    return route.fulfill({json:{sessions:[{id:"bbbd7777-1234-4211-9342-987654321007",label:p.get("model")||"Original title",
      createdAt:"2026-09-23T12:00:00.000Z"}],nextCursor:reject?"not-last-row":null}}).catch(()=>{});
  });
  await page.goto(base+"/benchmarks/upgrade");
  const drawer=page.locator("details.up-history");
  await drawer.locator(":scope > summary").press("Enter");
  await drawer.locator("summary").filter({hasText:"Sort, dates"}).press("Enter");
  await drawer.getByRole("combobox",{name:"Search in",exact:true}).selectOption("candidate");
  await drawer.getByLabel("Sort order").selectOption("fewest");
  await drawer.getByLabel("Rows per page").selectOption("25");
  await drawer.getByLabel("From (UTC)").fill("2026-09-22");
  const go=async(model:string)=>{
    await drawer.getByLabel("Model or series",{exact:true}).fill(model);
    await drawer.getByRole("button",{name:"Search",exact:true}).press("Enter");
  };
  const row=drawer.locator("a.up-saved-run");
  await go("model-A");
  await row.filter({hasText:"model-A"}).waitFor();
  const request=requests.at(-1)!;
  assert.deepEqual(["role","order","limit","startDay"].map(k=>request.get(k)),["candidate","fewest","25","2026-09-22"]);
  await go("blocked");
  await drawer.getByRole("button",{name:"Cancel history request"}).click();
  await drawer.getByRole("alert").filter({hasText:/cancelled/}).waitFor();
  await checkAnalysisPanel(drawer,"history-cancel");
  release();
  await drawer.getByRole("button",{name:"Restore previous filters"}).press("Enter");
  await row.filter({hasText:"model-A"}).waitFor();
  await go("model-B");
  await row.filter({hasText:"model-B"}).waitFor();
  await drawer.getByRole("button",{name:"Back one search"}).press("Enter");
  await row.filter({hasText:"model-A"}).waitFor();
  await go("cursor");
  await drawer.getByRole("alert").filter({hasText:/Could not load/}).waitFor();
  assert.equal(await row.count(),0);
  await drawer.getByRole("button",{name:"Retry",exact:true}).press("Enter");
  await row.filter({hasText:"cursor"}).waitFor();
  assert.equal(requests.at(-2)?.toString(),requests.at(-1)?.toString());
});

test("1.30.0-dev.2 · a timed out history search retries the exact query and ignores late results", async t => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en-US" });
  page.setDefaultTimeout(10000);
  await page.clock.install();
  const reads: string[] = [];
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (!pathname.endsWith("/upgrade"))
      return route.fulfill({ json: { targets: [], variants: {}, destinations: {}, promptSets: [], regressions: [] } });
    const match = searchParams.get("model") === "test-timeout";
    if (match) reads.push(searchParams.toString());
    const late = match && reads.length === 1;
    if (late) await slow;
    await route.fulfill({ json: { sessions: [{
      id: "bbbd7777-1234-4211-9342-987654321007", label: late ? "Stale row" : match ? "Retry succeeded" : "Initial",
      createdAt: "2026-09-23T12:00:00.000Z",
    }], nextCursor: null } }).catch(() => {});
  });
  await page.goto(base + "/benchmarks/upgrade");
  const drawer = page.locator("details.up-history");
  await drawer.locator(":scope > summary").press("Enter");
  await drawer.locator("a.up-saved-run").filter({ hasText: "Initial" }).waitFor();
  await drawer.getByLabel("Model or series", { exact: true }).fill("test-timeout");
  const pending = page.waitForRequest(req => req.url().includes("model=test-timeout"));
  await drawer.getByRole("button", { name: "Search", exact: true }).press("Enter");
  await pending;
  await page.clock.fastForward(16000);
  await drawer.getByRole("alert").filter({ hasText: /Could not load/ }).waitFor();
  await drawer.getByRole("button", { name: "Retry", exact: true }).press("Enter");
  await drawer.locator("a.up-saved-run").filter({ hasText: "Retry succeeded" }).waitFor();
  release();
  await page.clock.fastForward(100);
  assert.equal(reads.length, 2);
  assert.equal(reads[0], reads[1]);
  assert.doesNotMatch(await drawer.innerText(), /Stale row/);
});
