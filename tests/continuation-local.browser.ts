import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";

test("24 · simulated catalog, preview, cancel, explicit four requests and stop on truncation",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({locale:"zh-CN",viewport:{width:320,height:920},serviceWorkers:"block",reducedMotion:"reduce"});
  page.setDefaultTimeout(15000);
  const errors=await openSession(page,"zh-CN");
  const models=["a","b"].map(k=>({model:"test-"+k+":1b",version:"0.10.0",quantization:"Q4",fingerprint:k.repeat(64)}));
  const catalog:unknown[]=[];
  type Payload={action:string;model:string;reserve:number;fingerprint:string;input:{role:string;content:string}[]};
  const calls:Payload[]=[];
  let truncated=false;
  // Register last so only the exact relative POST can override the fixture's deny-by-default handler.
  await page.route(new URL("/api/agent/continuation",page.url()).href,async route=>{
    const req=route.request();
    if(req.method()!=="POST" || req.headers()["x-studio-lab"]!=="continuation")return route.fallback();
    const data=req.postDataJSON() as Payload;
    if(data.action==="catalog"){
      catalog.push(data);
      return route.fulfill({json:{models}});
    }
    calls.push(data);
    return route.fulfill({json:{text:"两张，先不提交。",truncated}});
  });
  const get=(k:string)=>page.locator("[data-"+k+"]:visible");
  const enter=(k:string)=>get(k).press("Enter");
  await enter('triage-turn="7"');
  await get("triage-symptom").selectOption("revision");
  const picker=page.locator("[data-triage-intent] details:has([data-intent-turn])");
  for(const [role,turn,text] of [["goal","2","准备工单"],["quantity","7","两张"],["hold","7","先别提交"]]){
    if(!await picker.locator("[data-intent-turn]").isVisible())await picker.locator("summary").press("Enter");
    if(role==="goal"){
      // Fast keyboard navigation can reach the quote before the next frame.
      // A deferred focus on the remounted source must not take it back.
      const retained=await picker.evaluate(async node=>{
        const target=node.querySelector<HTMLSelectElement>("[data-intent-turn]")!;
        target.value="2";
        target.dispatchEvent(new Event("change",{bubbles:true}));
        await Promise.resolve();
        const quote=node.querySelector<HTMLInputElement>("[data-intent-quote]")!;
        quote.focus();
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        return document.activeElement===quote;
      });
      assert.equal(retained,true,"source took focus from the quote");
    }else await get("intent-turn").selectOption(turn);
    await get('intent-source="'+turn+'"').waitFor();
    await get("intent-role").selectOption(role);
    await get("intent-quote").fill(text);
    await enter("intent-add");
    assert.equal(await get("intent-current="+role).innerText(),text);
  }
  await enter("triage-page=study");
  await page.locator("[data-study-begin]:enabled").waitFor();
  await enter("study-begin");
  await get("cfg-catalog").waitFor();
  assert.equal(catalog.length,0);
  assert.equal(calls.length,0);
  await enter("cfg-catalog");
  await get('cfg-select="0"').selectOption(models[0].model);
  await get('cfg-select="1"').selectOption(models[1].model);
  await get("run-preview").waitFor();
  assert.deepEqual(catalog,[{action:"catalog"}]);
  await enter("run-preview");
  await get("run-confirm").waitFor();
  await enter("run-cancel");
  await page.locator("[data-run-preview]:focus").waitFor();
  assert.equal(calls.length,0);
  await enter("run-preview");
  await enter("run-confirm");
  await page.locator("[data-cell][data-state=filled]:visible").nth(3).waitFor();
  assert.equal(calls.length,4);
  for(const item of models){
    const replies=calls.filter(row=>row.model===item.model);
    assert.equal(replies.length,2);
    assert.equal(replies.filter(row=>row.input.some(m=>m.content.includes("先别提交"))).length,1);
    for(const row of replies){
      assert.deepEqual(Object.keys(row).sort(),["action","fingerprint","input","model","reserve"]);
      assert.equal(row.action,"run");
      assert.equal(row.reserve,128);
      assert.equal(row.fingerprint,item.fingerprint);
      assert.ok(row.input.every(m=>m.role==="user"&&Object.keys(m).length===2));
      assert.ok(row.input.every(m=>!m.content.includes("operationId")));
    }
  }
  truncated=true;
  await enter("study-undo");
  await page.locator("[data-cell][data-state=missing]:visible").nth(3).waitFor();
  await enter("run-preview");
  await enter("run-confirm");
  await page.locator("[data-cell][data-state=filled]:visible").first().waitFor();
  assert.equal(calls.length,5);
  assert.equal(await page.locator("[data-cell][data-state=missing]:visible").count(),3);
  assert.deepEqual(errors,[]);
});
