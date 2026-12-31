import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { makeFollowUp } from "../features/benchmark/follow-up";
import type { FirstUseReceipt } from "../features/benchmark/first-use";
import { linkedRecord } from "../features/benchmark/return-evidence";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const engine=process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium;
const base=process.env.BENCHMARK_BROWSER_BASE_URL||"http://127.0.0.1:3011";
const file=(value:unknown)=>({name:"local-private-name.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
const focused=async (item:Locator)=>item.evaluate(n=>document.activeElement===n);
const mark=(i:number)=>i.toString(16).padStart(64,"0");
const run=(n:number)=>({report:mark(n),job:mark(n+1),log:mark(n+2),current:mark(n+3),
  candidate:mark(n+4),pack:mark(n+5),scope:mark(0)});

test("9.55–59 · trace conflicting records, repair the batch and verify only the matching reply in five languages",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const tab=process.platform==="darwin"&&engine===webkit?"Alt+Tab":"Tab";
  const titles=new Set<string>();
  for(const locale of ["zh-CN","en","zh-TW","ko","ja"]){
    const page=await browser.newPage({locale,viewport:{width:320,height:940},serviceWorkers:"block",
      reducedMotion:"reduce",colorScheme:["ko","en"].includes(locale)?"dark":"light"});
    page.setDefaultTimeout(15000);
    const requests:string[]=[];
    let reviewing=false;
    await page.route("**/*",route=>{
      const req=route.request();
      if(!reviewing&&req.method()==="GET"&&new URL(req.url()).origin===new URL(base).origin)return route.continue();
      requests.push(req.method());
      return route.abort();
    });
    await page.goto(base+"/benchmarks/upgrade");
    await page.waitForFunction(lang=>document.documentElement.lang===lang,locale);
    const notes=page.locator("[data-return-notes]");
    await notes.locator(":scope > summary").press("Enter");
    await page.waitForLoadState("networkidle");
    reviewing=true;
    const first:FirstUseReceipt={schema:"studio.first-use.v1",participant:randomUUID(),kind:"participant",
      attempt:"first",seconds:[0,1,3,7],blockedAt:null,problem:"无",helped:false,outcome:"还没判断"};
    const response=makeFollowUp(first,"reminded");
    const proof=await linkedRecord({first,pair:{before:run(5),after:run(22),common:2,
      coverage:{privateCommon:2,required:3,covered:1}}},null);
    const load=notes.locator("input[type=file][multiple]").first();
    const audit=notes.locator("[data-return-audit]");
    const pane=audit.locator("[data-return-inspection]");
    const summary=pane.locator(":scope > summary");
    const filter=pane.locator("[data-inspect-filter]");
    const card=pane.locator("[data-inspect-card]");
    const picker=(n:number)=>audit.locator('[data-audit-file="'+n+'"] input');
    await load.setInputFiles([response,makeFollowUp(first,"assisted"),{invalid:true},response].map(file));
    await summary.press("Enter");
    await pane.locator("[data-inspect-reason=reply]").waitFor();
    titles.add(await summary.innerText());
    assert.equal(await notes.locator("[data-opportunity-review]").count(),0);
    assert.ok(await pane.locator("[data-inspect-prev]").isDisabled());
    await pane.locator("[data-inspect-next]").press("Enter");
    await pane.locator("[data-inspect-reason=invalid]").waitFor();
    assert.ok(await pane.locator("[data-inspect-next]").isDisabled());
    await pane.locator("[data-inspect-jump]").selectOption("0");
    await filter.selectOption("copy");
    assert.match(await card.innerText(),/#1 · #4/);
    await filter.selectOption("ready");
    await pane.locator("[data-inspect-empty]").waitFor();
    await filter.selectOption("fix");
    await checkAnalysisPanel(pane,"return-conflict-"+locale);
    await audit.locator("[data-return-file-filter]").selectOption("duplicates");
    const locate=pane.locator('[data-inspect-locate="2"]');
    await locate.press("Enter");
    await audit.locator('[data-audit-file="2"] input:focus').waitFor({state:"attached"});
    await page.keyboard.press(tab);
    assert.ok(await focused(audit.locator("[data-inspect-back]")));
    await page.keyboard.press("Enter");
    assert.ok(await focused(locate));
    await picker(2).setInputFiles(file(first));
    await picker(2).waitFor({state:"detached"});
    await picker(3).setInputFiles(file(proof));
    const reply=notes.locator('[data-reply-file="1"]');
    await reply.waitFor();
    assert.equal(await audit.locator("[data-inspect-back]").count(),0);
    assert.equal(await card.count(),0);
    await summary.press("Enter");
    await filter.selectOption("gap");
    await pane.locator("[data-inspect-advice=missing]").waitFor();
    assert.match(await pane.locator("[data-inspect-coverage]").innerText(),/1 \/ 3/);
    assert.doesNotMatch(await audit.innerText(),/local-private-name|[a-f0-9]{8}-|[a-f0-9]{64}|%/);
    assert.equal(await notes.locator("[data-opportunity-review] input").count(),1);
    await checkAnalysisPanel(pane,"return-gaps-"+locale);
    await pane.locator('[data-inspect-verify="1"]').press("Enter");
    assert.ok(await focused(reply));
    assert.ok(!await reply.isChecked());
    await page.keyboard.press("Space");
    assert.ok(await reply.isChecked());
    await summary.press("Enter");
    await card.waitFor({state:"detached"});
    assert.ok(await reply.isChecked());
    // Leave both views filtered during synchronous undo. Neither old filter
    // can hide the restored issue, and no previous verification may survive.
    await summary.press("Enter");
    await filter.selectOption("gap");
    const files=audit.locator("details").filter({has:page.locator("[data-return-file-filter]")});
    if(!await files.evaluate(node=>(node as HTMLDetailsElement).open))
      await files.locator(":scope > summary").press("Enter");
    const fileFilter=files.locator("[data-return-file-filter]");
    await fileFilter.selectOption("duplicates");
    await audit.locator("[data-return-restore]").press("Enter");
    await audit.getByRole("alert").waitFor();
    assert.equal(await notes.locator("[data-opportunity-review]").count(),0);
    assert.equal(await card.count(),0);
    assert.equal(await fileFilter.inputValue(),"all");
    await summary.press("Enter");
    await pane.locator("[data-inspect-reason=invalid]").waitFor();
    assert.equal(await filter.inputValue(),"fix");
    await pane.locator('[data-inspect-locate="3"]').press("Enter");
    await picker(3).and(page.locator(":focus")).waitFor({state:"attached"});
    await load.setInputFiles([file(response)]);
    await reply.waitFor();
    assert.ok(!await reply.isChecked());
    assert.deepEqual(requests,[]);
    await page.close();
  }
  assert.equal(titles.size,5);
});
