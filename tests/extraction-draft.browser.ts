import assert from "node:assert/strict";
import test from "node:test";
import {chromium,webkit} from "playwright";
import {APP_LOCALES} from "@/lib/i18n";
import {checkAnalysisPanel} from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

test("9.40–44 · build private tasks offline, recover from an import error and hand off the exact budget in five locales",async t=>{
  const browser=await(process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const names=new Set<string>();
  for(const locale of APP_LOCALES){
    const page=await browser.newPage({
      locale, viewport:{width:320,height:940},reducedMotion:"reduce",
      colorScheme:locale==="en"||locale==="ko"?"dark":"light", serviceWorkers:"block",
    });
    page.setDefaultTimeout(13000);
    const unexpected:string[]=[];
    page.on("pageerror",e=>unexpected.push(e.message));
    await page.addInitScript(tag=>localStorage.setItem("agent-ui-locale",tag),locale);
    await page.route("**/*",route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===new URL(base).origin&&req.method()==="GET"){
        if(url.pathname.startsWith("/api/"))
          return route.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[],variants:{},destinations:{}}});
        return route.continue();
      }
      unexpected.push(req.method());return route.abort();
    });
    await page.goto(base+"/benchmarks/upgrade");
    await page.waitForFunction(tag=>document.documentElement.lang===tag,locale);
    await page.waitForLoadState("networkidle");
    const pane=page.locator("[data-extraction]");
    const control=(name:string)=>pane.locator('[data-extract="'+name+'"]');
    const focused=async(name:string)=>control(name).and(page.locator(":focus")).waitFor({state:"attached"});
    const enter=async(name:string)=>control(name).press("Enter");
    const title=pane.locator(":scope > summary");
    names.add(await title.innerText());
    await title.press("Enter");
    await enter("save");
    await focused("scenario");
    await control("scenario").fill("Orders");
    await control("prompt").fill("Read order.\nTicket 0027");
    await control("source").fill("A");
    await control("critical").press("Space");
    await control("key-0").fill("ticket");
    await control("type-0").selectOption("number");
    await control("value-0").fill("0027");
    await enter("save");
    await focused("value-0");
    assert.equal(await control("value-0").getAttribute("aria-invalid"),"true");
    await control("type-0").selectOption("string");
    await enter("append");
    await focused("key-1");
    await control("key-1").fill("ticket");
    await enter("save");
    await focused("key-1");
    await control("key-1").fill("count");
    await control("type-1").selectOption("number");
    await control("value-1").fill("9");
    await pane.locator("[data-extraction-preview] > summary").press("Enter");
    await control("trial").fill('{"ticket":27,"count":9}');
    await enter("check");
    assert.match(await pane.locator("[data-extraction-grade=type]").innerText(),/ticket/);
    await enter("answer");
    await focused("trial");
    await enter("check");
    await pane.locator("[data-extraction-grade=pass]").waitFor();
    await checkAnalysisPanel(pane,"extraction-offline-"+locale);
    await control("exact").press("Space");
    assert.equal(await pane.locator("[data-extraction-grade]").count(),0);
    await enter("save");
    await focused("edit-0");
    await enter("edit-0");
    await focused("prompt");
    assert.ok(await control("critical").isChecked());
    assert.equal(await control("value-0").inputValue(),"0027");
    assert.equal(await control("apply").isEnabled(),false);
    await control("value-1").fill("0");
    await enter("save");
    await focused("edit-0");
    await enter("remove-0");
    await focused("undo");
    await enter("undo");
    await focused("edit-0");
    await enter("edit-0");
    await focused("prompt");
    assert.equal(await control("value-1").inputValue(),"0");
    await enter("cancel");
    await focused("edit-0");
    await enter("discard");
    await focused("clear");
    await enter("keep");
    await focused("discard");
    assert.match(await pane.locator("[data-extraction-budget]").innerText(),/1 × 2 = 2/);
    if(locale==="en"){
      // The planner computes a digest while importing. A browser rejecting
      // that operation must not discard the draft or trigger a model call.
      await page.evaluate(()=>{
        const original=crypto.subtle.digest.bind(crypto.subtle);
        crypto.subtle.digest=()=>{
          crypto.subtle.digest=original;
          return Promise.reject(Error("Storage unavailable"));
        };
      });
      await enter("apply");
      await pane.locator("[role=alert]").waitFor();
      assert.equal(await pane.locator("[data-extraction-row]").count(),1);
    }
    await enter("apply");
    await page.locator("#upgrade-tasks:focus").waitFor({state:"attached"});
    assert.equal(await page.locator("#upgrade-plan .up-pack select").inputValue(),"file");
    const budget=page.getByLabel(({en:"Call limit","zh-CN":"调用上限","zh-TW":"呼叫上限",ko:"최대 호출 횟수",ja:"呼び出し上限"})[locale],{exact:true});
    assert.equal(await budget.inputValue(),"2");
    assert.deepEqual(unexpected,[]);
    await page.close();
  }
  assert.equal(names.size,5);
});
