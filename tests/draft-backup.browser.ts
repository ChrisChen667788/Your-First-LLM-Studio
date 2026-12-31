import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Locator } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { readDraftBackup, serializeDraft } from "@/features/benchmark/draft-backup";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";

test("9.60–64 · back up a private in-progress task, reopen it, resolve differences and undo by keyboard",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  const languages=new Set<string>();
  for(const locale of APP_LOCALES) {
    const page=await browser.newPage({
      locale,viewport:{width:320,height:940},reducedMotion:"reduce",serviceWorkers:"block",
      colorScheme:locale==="en"||locale==="ko"?"dark":"light",
    });
    page.setDefaultTimeout(13000);
    const unexpected:string[]=[];
    page.on("pageerror",e=>unexpected.push(e.message));
    await page.addInitScript(({tag,origin})=>{
      if(location.origin===origin) localStorage.setItem("agent-ui-locale",tag);
    },{tag:locale,origin:new URL(base).origin});
    await page.route("**/*",route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===new URL(base).origin&&req.method()==="GET"&&!req.url().includes("Parcel")){
        if(url.pathname.startsWith("/api/"))
          return route.fulfill({json:{targets:[],sessions:[],promptSets:[],regressions:[],variants:{},destinations:{}}});
        return route.continue();
      }
      unexpected.push(req.method());return route.abort();
    });
    async function visit() {
      await page.goto(base+"/benchmarks/upgrade");
      await page.waitForFunction(tag=>document.documentElement.lang===tag,locale);
      await page.waitForLoadState("networkidle");
      if(!await pane.evaluate(node=>(node as HTMLDetailsElement).open))
        await pane.locator(":scope > summary").press("Enter");
      await editor("scenario").waitFor({state:"visible"});
    }
    const pane=page.locator("[data-extraction]");
    const editor=(name:string)=>pane.locator('[data-extract="'+name+'"]');
    const panel=pane.locator("[data-draft-backup]");
    const control=(name:string)=>panel.locator('[data-backup="'+name+'"]');
    const focused=(node:Locator)=>node.and(page.locator(":focus")).waitFor({state:"attached"});
    async function open(){
      const title=panel.locator("summary");
      if(!await panel.evaluate(el=>(el as HTMLDetailsElement).open)) await title.press("Enter");
      languages.add(await title.innerText());
    }
    async function select(content:string,name="worksheet.json") {
      await open();
      const [picker]=await Promise.all([page.waitForEvent("filechooser"),control("choose").press("Enter")]);
      await picker.setFiles({name,mimeType:"application/json",buffer:Buffer.from(content)});
    }
    async function show(content:string) {
      await select(content);
      try { await focused(control("preview")); }
      catch (cause) {
        const state=await panel.evaluate(el=>({
          open:(el as HTMLDetailsElement).open,
          mounted:!!el.querySelector('[data-backup="preview"]'),
          error:el.querySelector('[role="alert"]')?.textContent,
          focused:document.activeElement?.getAttribute("data-backup")??document.activeElement?.tagName,
        }));
        throw new Error(locale+" "+JSON.stringify(state)+" "+String(cause));
      }
    }

    await visit();
    await open();
    assert.equal(await control("save").count(),0);
    await editor("scenario").fill("Parcel records");
    await editor("prompt").fill("Read the order.\nParcel A");
    await editor("source").fill("Counter");
    await editor("key-0").fill("ticket");
    await editor("value-0").fill("007");
    await editor("critical").press("Space");
    await editor("save").press("Enter");
    await focused(editor("edit-0"));
    await editor("edit-0").press("Enter");
    await focused(editor("prompt"));
    await pane.locator("[data-extraction-preview] > summary").press("Enter");
    await editor("trial").fill('{"ticket":"TRIAL"}');
    await editor("check").press("Enter");
    await pane.locator("[data-extraction-grade=value]").waitFor();
    await open();
    assert.ok(await control("save").isDisabled());
    await control("consent").press("Space");
    await editor("value-0").fill("example@invalid.test");
    await open();
    assert.ok(await control("save").isDisabled());
    await control("consent").press("Space");
    await control("save").press("Enter");
    await panel.locator("[role=alert]").waitFor();
    await focused(control("consent"));
    await editor("value-0").fill("");
    await open();
    await control("consent").press("Space");
    const [result]=await Promise.all([page.waitForEvent("download"),control("save").press("Enter")]);
    assert.equal(result.suggestedFilename(),"extraction-draft.json");
    const text=await readFile(await result.path(),"utf8");
    assert.doesNotMatch(text,/TRIAL|practice|score|invalid.test/);
    assert.ok(await control("save").isDisabled());
    const {state}=readDraftBackup(text,locale);
    assert.equal(state.at,0);
    assert.equal(state.draft?.fields[0].value,"");
    assert.equal(state.tasks[0].fields[0].value,"007");
    const stored=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,location.href]));
    assert.doesNotMatch(stored,/Parcel|TRIAL/);

    // Visit a fresh document in the same context. A same-URL reload can
    // restore the browser's native details state independently of the app.
    await page.goto("about:blank");
    await visit();
    assert.equal(await editor("scenario").inputValue(),"");
    await show(text);
    assert.equal(await editor("scenario").inputValue(),"");
    await control("restore").press("Enter");
    await focused(editor("prompt"));
    assert.equal(await editor("scenario").inputValue(),"Parcel records");
    assert.ok(await editor("apply").isDisabled());
    assert.ok(await editor("critical").isChecked());
    assert.equal(await editor("value-0").inputValue(),"");
    assert.equal(await pane.locator("[data-extraction-grade]").count(),0);
    await editor("cancel").press("Enter");
    await focused(editor("edit-0"));
    assert.equal(await editor("revert").count(),0);
    const saved={...state,draft:null,at:null};
    const changed={...saved.tasks[0],critical:false};
    const other=serializeDraft({...saved,tasks:[changed]},locale);
    await select(other.replace('"critical":false','"critical":true,"critical":false'));
    await panel.locator("[role=alert]").waitFor();
    await focused(control("choose"));
    await show(other);
    await panel.locator("[data-match=conflict]").waitFor();
    assert.ok(await control("restore").isDisabled());
    assert.equal(await control("merge").count(),0);
    await control("cancel").press("Enter");
    await focused(control("choose"));
    assert.equal(await editor("scenario").inputValue(),"Parcel records");

    const additions=serializeDraft({...saved,tasks:[...saved.tasks,{...changed,prompt:"Read the order.\nParcel B"}]},
      locale==="en"?"ja":"en");
    if(locale==="en"){
      // Delay one browser read until a newer selection has completed.
      await page.evaluate(()=>{
        const get=File.prototype.arrayBuffer;
        File.prototype.arrayBuffer=function(){
          if(this.name!=="delay.json") return get.call(this);
          return new Promise(resolve=>{
            window.addEventListener("finish-draft",()=>resolve(get.call(this)),{once:true});
          });
        };
      });
      await select(other,"delay.json");
      await control("cancel").waitFor();
    }
    await show(additions);
    if(locale==="en") {
      await page.evaluate(()=>window.dispatchEvent(new Event("finish-draft")));
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
    }
    await panel.locator("[data-match=same]").waitFor();
    await control("language").waitFor();
    assert.match(await panel.innerText(),/2 × 2 = 4/);
    await checkAnalysisPanel(panel,"draft-backup-"+locale);
    await control("merge").press("Enter");
    await focused(editor("scenario"));
    assert.equal(await pane.locator("[data-extraction-row]").count(),2);
    await open();
    await control("consent").press("Space");
    const editorTitle=pane.locator(":scope > summary");
    await editorTitle.press("Enter");
    await panel.locator("input[data-backup=consent]:checked").waitFor({state:"detached"});
    await editorTitle.press("Enter");
    await open();
    assert.ok(await control("save").isDisabled());
    assert.equal(await pane.locator("[data-extraction-row]").count(),2);
    await editor("revert").press("Enter");
    await focused(editor("scenario"));
    assert.equal(await pane.locator("[data-extraction-row]").count(),1);

    await editor("remove-0").press("Enter");
    await focused(editor("undo"));
    await show(text);
    assert.ok(await control("restore").isDisabled());
    await control("confirm").press("Space");
    await control("restore").press("Enter");
    await focused(editor("prompt"));
    assert.equal(await editor("undo").count(),0);
    await editor("revert").press("Enter");
    await focused(editor("scenario"));
    await editor("undo").press("Enter");
    await focused(editor("edit-0"));
    await show(other);
    await control("confirm").press("Space");
    await editor("scenario").fill("Edited");
    await open();
    assert.equal(await control("restore").count(),0);
    await show(additions);
    await panel.locator("[data-blocked=scenario]").waitFor();
    assert.ok(await control("restore").isDisabled());
    await control("confirm").press("Space");
    await control("restore").press("Enter");
    await focused(editor("scenario"));
    await editor("apply").press("Enter");
    await page.locator("#upgrade-tasks:focus").waitFor({state:"attached"});
    const budget=page.getByLabel(({en:"Call limit","zh-CN":"调用上限","zh-TW":"呼叫上限",ko:"최대 호출 횟수",ja:"呼び出し上限"})[locale],{exact:true});
    assert.equal(await budget.inputValue(),"4");
    assert.deepEqual(unexpected,[]);
    await page.close();
  }
  assert.equal(languages.size,5);
});
