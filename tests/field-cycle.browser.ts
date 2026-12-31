import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { makeFollowUp, withFeedback } from "@/features/benchmark/follow-up";
import type { FirstUseReceipt } from "@/features/benchmark/first-use";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
const first = (): FirstUseReceipt => ({
  schema:"studio.first-use.v1", kind:"participant", attempt:"first", participant:randomUUID(),
  seconds:[0,3,10,12], blockedAt:null, problem:"无", helped:false, outcome:"能说明缺口",
});
const file=(data:unknown)=>({name:"hidden-person.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data))});

test("5.25–5.26 correct and undo first-use timing, survive reload, inspect report without sending data",async t => {
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"zh-CN",viewport:{width:390,height:980},reducedMotion:"reduce"});
  page.setDefaultTimeout(25000);
  const writes:string[]=[];
  await page.route("**/*",route=>{
    if (route.request().method()==="GET") return route.continue();
    writes.push(route.request().method());
    return route.abort();
  });
  await page.goto(base+"/benchmarks/upgrade");
  const panel=page.locator("[data-first-trial]");
  await panel.locator("summary").first().press("Enter");
  await panel.getByRole("button",{name:"开始记录",exact:true}).press("Enter");
  const mark=(i:number)=>panel.locator('[data-mark-step="'+i+'"]').press("Enter");
  await mark(1);
  await panel.getByLabel("启动累计秒数").fill("13");
  await mark(2);
  await panel.getByLabel("导入任务累计秒数").fill("12");
  await panel.getByRole("alert").waitFor();
  const download=panel.getByRole("button",{name:"导出本轮记录",exact:true});
  assert.ok(await download.isDisabled());
  await panel.getByLabel("导入任务累计秒数").fill("19");
  await mark(3);
  const check=panel.locator("[data-report-check]");
  await check.getByRole("button").press("Enter");
  await check.getByText("先打开要核对的报告。").waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem("studio.local-return.v1")),null);
  await panel.getByRole("button",{name:"撤销上一步"}).press("Enter");
  assert.equal(await check.count(),0);
  await page.reload();
  await panel.locator("summary").first().press("Enter");
  assert.equal(await panel.getByLabel("导入任务累计秒数").inputValue(),"19");
  await checkAnalysisPanel(panel.locator("[data-trial-progress]"),"trial-progress-zh-CN");
  const event=page.waitForEvent("download");
  await download.click();
  const saved=await event;
  assert.equal(saved.suggestedFilename(),"first-use-first.json");
  const receipt=JSON.parse((await readFile(await saved.path())).toString());
  assert.deepEqual(receipt.seconds,[0,13,19]);
  assert.equal(receipt.started,undefined);
  assert.deepEqual(writes,[]);
});

test("5.27–5.29 identity-safe review, keyboard jumps, missing data bounds and peer reconciliation in five locales",async t=>{
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  for (const [locale,width] of [["zh-CN",390],["zh-TW",460],["en",320],["ja",1100],["ko",820]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:2048},colorScheme:width>740?"light":"dark",reducedMotion:"reduce"});
    page.setDefaultTimeout(25000);
    const writes:string[]=[];
    await page.route("**/*",route=>{
      if (route.request().method()==="GET") return route.continue();
      writes.push(route.request().method());
      return route.abort();
    });
    await page.goto(base+"/benchmarks/upgrade");
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=page.locator("[data-return-notes]");
    await panel.locator("summary").first().press("Enter");
    const original=first();
    const self=withFeedback(makeFollowUp(original,"self"),"changed");
    const rows=[original,self,self,makeFollowUp({...first(),helped:true},"self"),
      withFeedback(makeFollowUp({...first(),blockedAt:2,problem:"其他"},"declined"),"time"),
      makeFollowUp(first(),"assisted"),makeFollowUp(first(),"reminded"),first(),makeFollowUp(first(),"none")];
    const upload=panel.locator("input[type=file][multiple]").first();
    await upload.setInputFiles(rows.map(file));
    const review=panel.locator("[data-field-review]");
    const summaries=review.locator("summary");
    await summaries.first().press("Enter");
    assert.equal(await review.locator("ol li").count(),7);
    assert.ok((await review.innerText()).includes("#1 · #2"));
    assert.doesNotMatch(await review.innerText(),/hidden-person|[a-f\d]{8}-|%/);
    const filter=review.getByRole("combobox");
    await filter.selectOption("impact");
    assert.equal(await review.locator("ol li").count(),1);
    await review.locator("ol button").first().press("Enter");
    assert.ok(await panel.locator('[data-reply-file="2"]').evaluate(node=>document.activeElement===node));
    await page.keyboard.press("Space");
    await filter.selectOption("waiting");
    assert.equal(await review.locator("ol li").count(),4);
    await summaries.nth(1).press("Enter");
    await summaries.nth(2).press("Enter");
    const checks=panel.locator("[data-opportunity-review] input");
    for (const entry of await checks.all()) await entry.check();
    const confirm=panel.getByRole("status").getByRole("checkbox");
    const linked=panel.locator("[data-return-linked]");
    const verified=linked.locator("[data-return-linked-total]");
    assert.equal(await verified.count(),0);
    assert.equal(await review.locator("[data-missing-range]").count(),0);
    await confirm.check();
    await verified.waitFor();
    assert.equal(await verified.getAttribute("data-return-linked-total"),"0","survey answers alone cannot establish a verified second visit");
    assert.doesNotMatch(await linked.innerText(),/hidden-person|[a-f\d]{8}-|%/);
    await checkAnalysisPanel(linked,"verified-returns-"+locale);
    await filter.selectOption("proof");
    const range=review.locator("[data-missing-range]");
    await range.waitFor();
    assert.match(await range.innerText(),/33\.3%–50\.0%/);
    const event=page.waitForEvent("download");
    await panel.locator("[data-return-audit] button").last().click();
    const data=JSON.parse((await readFile(await (await event).path())).toString());
    const compare=review.locator("[data-peer-check]");
    await compare.locator("summary").press("Enter");
    const peer=compare.locator("input[type=file]");
    const verdict=compare.locator("[aria-live]");
    await peer.setInputFiles(file(data));
    await verdict.waitFor();
    await page.waitForFunction(()=>!!document.querySelector("[data-peer-check] [aria-live]")?.textContent);
    const matching=await verdict.innerText();
    if(locale==="zh-CN") assert.equal(matching,"汇总数目一致");
    await checkAnalysisPanel(review,"field-summary-"+locale);
    await peer.setInputFiles(file({...data,voluntaryRate:1}));
    await page.waitForFunction(()=>document.querySelector("[data-peer-check] [aria-live]")?.textContent?.includes("8 KiB"));
    await checks.first().uncheck();
    assert.equal(await verified.count(),0);
    assert.equal(await compare.count(),0);
    assert.equal(await range.count(),0);
    assert.deepEqual(writes,[]);
    await page.close();
  }
});
