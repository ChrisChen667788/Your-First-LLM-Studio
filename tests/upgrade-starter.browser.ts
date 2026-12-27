import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";

const browserType = process.env.STUDIO_STARTER_WEBKIT ? webkit : chromium;
const url = new URL("/benchmarks/upgrade#starter-pack", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href;

async function setup(page: Page, locale="en") {
  page.setDefaultTimeout(20_000);
  const writes: string[] = [];
  const first = agentTargets.find(t=>t.execution==="local")!;
  const targets = [first,{...first,id:"second-local"}];
  const variants = Object.fromEntries(targets.map(row=>[JSON.stringify([row.id,"standard"]),row.id]));
  await page.addInitScript(l=>localStorage.setItem("agent-ui-locale",l), locale);
  await page.route("**/api/**",route=>{
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.method());
    return route.fulfill({json:{targets, sessions:[], promptSets:[], regressions:[], variants, destinations:variants}});
  });
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForFunction(l=>document.documentElement.lang===l,locale);
  await page.locator("#starter-pack[open]").waitFor();
  return writes;
}

test("deep link previews the answer key and applies a 24-call meeting plan without dispatch", async t => {
  const browser = await browserType.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:1320}});
  const writes = await setup(page);
  const picker = page.locator("#starter-pack");
  await picker.getByText("Inspect a task and try scoring offline").click();
  await picker.getByText("Try an extra field").click();
  await picker.getByText("Check answer",{exact:true}).click();
  await picker.getByText(/Keep only this field/).waitFor();
  await checkAnalysisPanel(picker,"starter-extra-field");
  await picker.getByText("Use answer key").click();
  await picker.getByText("Check answer",{exact:true}).click();
  await picker.getByText(/Passed. Practice/).waitFor();
  await picker.getByLabel("Task type").selectOption("orders");
  await picker.locator("details summary").click();
  await picker.locator("textarea").fill('{"total":9007199254740993}');
  await picker.getByText("Check answer",{exact:true}).click();
  await picker.getByText("Review numeric precision manually.").waitFor();
  await picker.getByLabel("Task type").selectOption("meetings");
  await picker.getByLabel("Task language").selectOption("zh-CN");
  assert.equal(await picker.locator("textarea").inputValue(),"");
  await picker.getByLabel("Repeat each task").check();
  await picker.getByText(/24 planned calls/).waitFor();
  await picker.getByText("Use tasks and budget").click();
  await page.locator('#starter-pack:not([open])').waitFor();
  const plan = page.locator("#upgrade-plan");
  assert.equal(await plan.locator(".up-pack select").inputValue(),"file");
  assert.equal(await plan.getByText(/I confirm that unmarked material/).count(),0);
  await plan.locator("[data-model-choice]").first().selectOption({index:1});
  await plan.locator("[data-model-choice]").last().selectOption({index:2});
  await plan.getByText(/24 calls/).first().waitFor();
  await page.getByRole("link",{name:"Try starter tasks"}).click();
  await page.locator("#starter-pack[open]").waitFor();
  assert.ok(await picker.evaluate(n=>n.querySelector("summary")===document.activeElement));
  assert.deepEqual(writes,[]);
});

test("private CSV preview keeps the source draft through errors, filtering, exclusion and restore", async t=>{
  const browser = await browserType.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:320,height:780},reducedMotion:"reduce"});
  const writes = await setup(page);
  const box = page.locator("[data-task-editor]");
  await box.locator("summary").first().click();
  await box.getByLabel("Input format").selectOption("csv");
  const input = box.getByLabel("Paste tasks");
  await input.fill("prompt,critical\nTest,maybe");
  const preview = box.getByText("Preview and select");
  await preview.click();
  await box.getByText("Go to line").click();
  assert.equal(await input.evaluate(n=> (n as HTMLTextAreaElement).selectionStart),16);
  const raw="prompt,sourceGroupId,critical\nA,G,yes\nB,G,no\nC,,no";
  await input.fill(raw);
  await preview.click();
  const review=box.locator("[data-import-review]");
  await review.getByText(/Selected 3/).waitFor();
  await review.getByLabel("Filter tasks").selectOption("shared");
  await review.getByText(/Exclude all matches/).click();
  await review.getByText(/Selected 1/).waitFor();
  await checkAnalysisPanel(review,"starter-filtered");
  await review.getByText("Restore all").click();
  await review.getByText("Edit draft").click();
  assert.equal(await input.inputValue(),raw);
  await preview.click();
  await review.getByText("Use selected tasks").click();
  await page.waitForFunction(()=>document.querySelector<HTMLSelectElement>(".up-pack select")?.value==="file");
  assert.equal(await input.inputValue(),"");
  assert.deepEqual(writes,[]);
});

test("reading a local file previews it and a normalized subset can be reopened offline", async t=>{
  const browser = await browserType.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1180,height:900}});
  const writes = await setup(page);
  const box = page.locator("[data-task-editor]");
  await box.locator("summary").first().click();
  const pick=box.getByLabel("Preview file");
  await pick.setInputFiles({name:"fixture.ndjson",mimeType:"application/json",buffer:Buffer.from('{"prompt":"Read the workshop notice","sourceGroupId":"event"}\n{"prompt":"Read the schedule"}')});
  const review=box.locator("[data-import-review]");
  await review.getByLabel("local-2",{exact:false}).uncheck();
  await review.getByText("Keep a local copy").click();
  const download=page.waitForEvent("download");
  await review.getByText("Download selected JSON").click();
  const file=await download;
  assert.equal(file.suggestedFilename(),"my-local-tasks.json");
  await review.getByText("Edit draft").click();
  await box.getByText("Discard pasted text").click();
  await box.getByText("Clear draft").click();
  await pick.setInputFiles(await file.path());
  await review.getByText(/Selected 1 \/ 1/).waitFor();
  await review.getByLabel("Show prompts and sources").check();
  await review.getByText(/Read the workshop notice/).first().waitFor();
  assert.deepEqual(writes,[]);
});

if (process.env.STUDIO_STARTER_MATRIX) test("starter panels reflow in five languages and two themes", async t => {
  const browser=await browserType.launch();
  t.after(()=>browser.close());
  for(const [index, locale] of ["zh-CN","zh-TW","en","ja","ko"].entries()) for (const theme of ["light","dark"] as const) {
    const width=(theme==="light"?[320,640,1200,390,1360]:[1320,360,320,1090,640])[index];
    const page=await browser.newPage({viewport:{width,height:1420},colorScheme:theme,locale,deviceScaleFactor:width>1100?2:1,reducedMotion:"reduce"});
    const writes=await setup(page,locale);
    const name=[browserType.name(),locale,theme,width].join("-");
    const picker=page.locator("#starter-pack");
    await picker.locator("select").nth(1).selectOption("orders");
    await picker.locator("details summary").click();
    await checkAnalysisPanel(picker,"starter-order-"+name);
    const editor=page.locator("[data-task-editor]");
    await editor.locator("summary").first().click();
    await editor.locator("select").first().selectOption("csv");
    await editor.locator("button.analysis-action").first().click();
    await editor.locator("button.analysis-action").first().click();
    const review=page.locator("[data-import-review]");
    await checkAnalysisPanel(review,"starter-preview-"+name);
    assert.deepEqual(writes,[]);
    await page.close();
  }
});

test("homepage deep link remains visible after late discovery expands offline examples", async t=>{
  const browser = await browserType.launch();
  t.after(()=>browser.close());
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:850},locale:"en-US"});
    let release!:()=>void;
    const gate = new Promise<void>(resolve => {release=resolve;});
    const writes:string[]=[];
    await page.route("**/api/**",async route=>{
      if(route.request().method()!=="GET") writes.push(route.request().method());
      if(new URL(route.request().url()).pathname.endsWith("/targets")) await gate;
      await route.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[]}});
    });
    await page.goto(new URL("/",url).href,{waitUntil:"domcontentloaded"});
    await page.locator('a[href$="#starter-pack"]').first().click();
    const panel=page.locator("#starter-pack[open]");
    try { await panel.waitFor(); }
    finally { release(); }
    await page.locator(".up-example").waitFor();
    await page.waitForFunction(()=>{
      const heading=document.querySelector("#starter-pack > summary");
      const rect=heading?.getBoundingClientRect();
      return !!rect && document.activeElement===heading && rect.top>40 && rect.bottom<innerHeight;
    },undefined,{timeout:5000});
    assert.deepEqual(writes,[]);
    await page.close();
  }
});

test("device timeout keeps the draft, retry ignores the stale response and saved timings stay local",async t=>{
  const browser=await browserType.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"en-US",viewport:{width:1240,height:880}});
  // Keep the old Promise alive even after abort. The first response arrives last.
  await page.addInitScript(()=>{
    const fetch=window.fetch.bind(window);
    let attempts=0;
    window.fetch=async (input,init)=>{
      if(typeof input!=="string"||input!=="/api/desktop/readiness") return fetch(input,init);
      const first=++attempts===1;
      if(first){
        document.documentElement.dataset.started=String(performance.now());
        await new Promise<void>(resolve=>window.addEventListener("release-readiness",()=>resolve(),{once:true}));
      }
      return new Response(JSON.stringify({
        host:{platform:first?"stale":"linux",architecture:"arm64",memoryBytes:8*2**30,nodeVersion:"22.13.0"},
        checks:[],gateway:"unchecked",
      }),{headers:{"Content-Type":"application/json"}});
    };
  });
  const writes=await setup(page);
  await page.locator(".up-environment > summary").click();
  const editor=page.locator("[data-task-editor]");
  await editor.locator("summary").first().click();
  await editor.getByLabel("Paste tasks").fill("Retain draft");
  await page.getByText(/Device details unavailable/).waitFor();
  const elapsed=await page.evaluate(()=>performance.now()-Number(document.documentElement.dataset.started));
  assert.ok(elapsed>=5800);
  await page.getByText("Refresh device details").click();
  const latest=page.getByText(/linux · arm64 · 8 GiB/);
  await latest.waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event("release-readiness")));
  await page.getByRole("button",{name:"View offline example"}).click();
  await page.getByText("Try a time limit on the recorded answers").click();
  await page.getByText("Use baseline time").click();
  const limit=page.getByLabel("Time per task");
  assert.equal(await limit.inputValue(),"1130");
  await page.getByText("Baseline on time · Candidate late").waitFor();
  await page.getByRole("button",{name:"Python fix"}).click();
  assert.equal(await limit.inputValue(),"1130");
  await page.getByText("Baseline late · Candidate on time").waitFor();
  assert.ok(await latest.isVisible());
  assert.equal(await editor.getByLabel("Paste tasks").inputValue(),"Retain draft");
  assert.deepEqual(writes,[]);
});

test("canceling a slow read protects the replacement draft and selections persist across all preview pages",async t=>{
  const browser=await browserType.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"en-US",viewport:{width:640,height:900}});
  const writes=await setup(page);
  await page.evaluate(()=>{
    const read=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=async function(){
      if (this.name==="slow.csv") {
        document.documentElement.dataset.readStarted="yes";
        await new Promise<void>(resolve=>window.addEventListener("release-file",()=>resolve(),{once:true}));
        const bytes=await read.call(this);
        document.documentElement.dataset.readEnded="yes";
        return bytes;
      }
      return read.call(this);
    };
  });
  const editor=page.locator("[data-task-editor]");
  await editor.locator("summary").first().click();
  await editor.getByLabel("Preview file").setInputFiles({name:"slow.csv",mimeType:"text/csv",buffer:Buffer.from("prompt\nOld")});
  await page.waitForFunction(()=>document.documentElement.dataset.readStarted==="yes");
  await editor.getByText("Cancel read").click();
  await editor.getByLabel("Input format").selectOption("lines");
  const raw=Array.from({length:13},(_,i)=>"Task "+(i+1)).join("\n");
  await editor.getByLabel("Paste tasks").fill(raw);
  await page.evaluate(()=>window.dispatchEvent(new Event("release-file")));
  await page.waitForFunction(()=>document.documentElement.dataset.readEnded==="yes");
  await editor.getByText("Preview and select").click();
  const review=editor.locator("[data-import-review]");
  const next=review.getByRole("button",{name:"Next",exact:true});
  await review.getByLabel("local-1 ·").uncheck();
  await next.click();
  await review.getByLabel("local-7 ·").uncheck();
  await next.click();
  await review.getByLabel("local-13 ·").waitFor();
  assert.ok(await next.isDisabled());
  await review.getByText("Selected 11 / 13").waitFor();
  await review.getByRole("button",{name:"Previous"}).click();
  assert.ok(!await review.getByLabel("local-7 ·").isChecked());
  await review.getByText("Edit draft").click();
  assert.equal(await editor.getByLabel("Paste tasks").inputValue(),raw);
  assert.deepEqual(writes,[]);
});
