import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { loadFixture, oldLoad } from "./fixtures/local-load";
import { serviceProbeSchema, loadEnvironmentSchema } from "../features/benchmark/load-environment";

const base=process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload=(v:unknown)=>({name:"private-name.json",mimeType:"application/json",
  buffer:Buffer.from(typeof v==="string"?v:JSON.stringify(v))});
test("6.28 / 6.33 offline setup, service status and exact report binding in five languages",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1200],["zh-TW",320],["ja",530],["ko",660],["en",980]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:960},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.goto(new URL("/benchmarks/device-check",base).href);
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const probe=panel.locator("[data-service-check]");
    await probe.locator("summary").press("Enter");
    await probe.locator("select").selectOption("lm-studio");
    const port=probe.locator('input[inputmode="numeric"]');
    assert.equal(await port.inputValue(),"1234");
    await port.fill("99999");
    await probe.getByRole("alert").waitFor();
    assert.equal(await probe.locator("[data-probe-command]").count(),0);
    await port.fill("4211");
    assert.match(await probe.locator("[data-probe-command]").innerText(),/lm-studio MODEL_ID 4211 --probe-only$/);
    const check=probe.locator("input[type=file]");
    await check.setInputFiles(upload({error:"private-token"}));
    await probe.getByRole("alert").waitFor();
    await check.evaluate(input=>{if(document.activeElement!==input) throw Error("focus not recovered");});
    assert.equal(await port.inputValue(),"4211");
    const data={schema:serviceProbeSchema,nodeSupported:true,projectRoot:true,service:"lm-studio",port:4211,version:null};
    for(const state of ["refused","absent","loaded"]){
      await check.setInputFiles(upload({...data,state}));
      await probe.locator('[data-probe-state="'+state+'"]').waitFor();
    }
    await checkAnalysisPanel(probe,"service-check-"+locale);
    await probe.locator("button").click();
    assert.equal(await probe.locator("[data-probe-state]").count(),0);
    const raw="\ufeff"+JSON.stringify(loadFixture())+"\n";
    const slot=panel.locator('[data-slot="0"]');
    await slot.setInputFiles(upload(raw));
    const env=panel.locator('[data-report="0"] [data-load-environment]');
    await env.locator("summary").press("Enter");
    const read=env.locator("input[type=file]");
    const loaded={version:null,catalogLimit:8192,resident:"loaded",loadedContext:4096,others:0};
    const meta={schema:loadEnvironmentSchema,service:"lm-studio",
      reportSha256:createHash("sha256").update(raw).digest("hex"),
      readings:[loaded,{...loaded,others:2,loadedContext:2048},loaded]};
    await read.setInputFiles(upload({...meta,reportSha256:createHash("sha256").update(raw.slice(1)).digest("hex")}));
    await env.getByRole("alert").waitFor();
    assert.equal(await env.locator("[data-reading]").count(),0);
    await read.setInputFiles(upload(meta));
    await env.locator('[data-reading="others"][data-trend="changed"]').waitFor();
    await env.locator('[data-reading="version"][data-trend="unknown"]').waitFor();
    await env.locator('[data-reading="loadedContext"][data-trend="changed"]').waitFor();
    assert.doesNotMatch(await panel.innerText(),/private-|[a-f0-9]{64}/);
    await checkAnalysisPanel(env,"load-environment-"+locale);
    await slot.setInputFiles(upload(oldLoad()));
    await env.waitFor({state:"detached"});
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
