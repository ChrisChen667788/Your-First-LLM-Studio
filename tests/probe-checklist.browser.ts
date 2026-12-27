import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium, webkit } from "playwright";
import { checklistFile } from "../features/benchmark/probe-checklist";
import { probeFixture } from "./fixtures/json-probe";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(data:unknown,name="private-canary.json")=>({
  name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)),
});

test("7.28–7.29 · opt in, check old failures on passing reports, preview and undo in five languages",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1280],["en",320],["zh-TW",520],["ja",620],["ko",760]] as const) {
    const p=await browser.newPage({locale,viewport:{width,height:1620},reducedMotion:"reduce",colorScheme:width<600?"dark":"light"});
    p.setDefaultTimeout(15000);
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(l=>document.documentElement.lang===l,locale);
    const panel=p.locator('[data-load="local-capacity"]');
    await panel.locator(":scope > summary").press("Enter");
    const root=panel.locator("[data-json-probe]");
    await root.locator(":scope > summary").press("Enter");
    const first=root.locator('[data-probe-slot="A"]'), second=root.locator('[data-probe-slot="B"]');
    const a=probeFixture(), b=probeFixture();
    b.rows[0].ms+=13;
    await first.setInputFiles(file(a));
    await root.locator('[data-probe-summary="A"]').waitFor();
    const list=root.locator("[data-probe-checklist]");
    assert.equal(await list.count(),0);
    await second.setInputFiles(file(a));
    await root.locator('[data-difference="duplicate"]').waitFor();
    assert.equal(await list.count(),0);
    await second.setInputFiles(file(b));
    const summary=list.locator(":scope > summary");
    await summary.press("Enter");
    const input=list.locator('input[type="file"]');
    const save=list.locator("[data-check-save]");
    const progress=list.locator("[data-check-status]");
    const add=(id:number)=>list.locator('[data-check-id="'+id+'"] [data-check-add]');
    const reviewed=(id:number)=>list.locator('[data-check-id="'+id+'"] [data-check-review]');
    assert.equal(await list.locator("[data-check-id]").count(),8);
    assert.ok(await save.isDisabled());
    await add(4).press("Space");
    await reviewed(4).press("Space");
    await add(7).press("Space");
    assert.match(await progress.innerText(),/1 \/ 2/);
    const [download]=await Promise.all([p.waitForEvent("download"),save.press("Enter")]);
    const restored=JSON.parse(await readFile(await download.path(),"utf8"));
    assert.deepEqual(restored,checklistFile(2,[4,7]));
    await input.setInputFiles(file(checklistFile(1,[1])));
    await list.getByRole("alert").waitFor();
    assert.match(await progress.innerText(),/1 \/ 2/);
    if(locale==="en") {
      // Hold a late success and an invalid file while a third, valid preview opens.
      await p.evaluate(`(() => {
        const original = File.prototype.arrayBuffer;
        File.prototype.arrayBuffer = async function() {
          const bytes = await original.call(this);
          if (this.name.startsWith('late-')) await new Promise(resolve => {
            document.addEventListener('release-list', resolve, {once:true});
            document.documentElement.setAttribute(this.name.startsWith('late-a')?'data-hold-a':'data-hold-b','yes');
          });
          return bytes;
        };
      })()`);
      await input.setInputFiles(file(checklistFile(2,[2]),"late-a.json"));
      await p.locator("[data-hold-a]").waitFor({state:"attached"});
      await input.setInputFiles(file({},"late-b.json"));
      await p.locator("[data-hold-b]").waitFor({state:"attached"});
    }
    await input.setInputFiles(file(checklistFile(2,[1,4])));
    const merge=list.locator("[data-check-merge]");
    await merge.waitFor();
    if(locale==="en") {
      await p.evaluate(`new Promise(resolve=>{
        document.dispatchEvent(new Event('release-list'));
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)));
      })`);
      assert.equal(await list.getByRole("alert").count(),0);
    }
    assert.equal(await list.locator("[data-check-new]").innerText(),"#1");
    assert.equal(await list.locator("[data-check-same]").innerText(),"#4");
    assert.equal(await list.locator("[data-check-kept]").innerText(),"#7");
    assert.equal(await add(1).count(),0);
    assert.doesNotMatch(await list.innerText(),/private-canary|late-a|late-b/);
    await checkAnalysisPanel(list,"probe-checklist-"+locale);
    await merge.press("Enter");
    assert.ok(await add(1).isChecked());
    assert.ok(!(await reviewed(1).isChecked()));
    assert.ok(await reviewed(4).isChecked());
    assert.match(await progress.innerText(),/1 \/ 3/);
    await list.locator("[data-check-undo]").press("Enter");
    assert.equal(await add(1).count(),0);
    assert.match(await progress.innerText(),/1 \/ 2/);
    assert.ok(await input.evaluate(n=>n===document.activeElement));
    const present=probeFixture();
    for(const row of present.rows) {
      row.outcome="correct";
      Object.assign(row.detail!,{shape:"object",unfenced:null});
    }
    await first.setInputFiles(file(present));
    await root.locator('[data-probe-summary="A"]').waitFor();
    present.rows[1].ms++;
    await second.setInputFiles(file(present));
    await root.locator('[data-probe-summary="B"]').waitFor();
    await summary.press("Enter");
    await list.locator("[data-check-id]").first().waitFor({state:"detached"});
    assert.ok(await save.isDisabled());
    await input.setInputFiles(file(restored));
    await merge.press("Enter");
    assert.equal(await list.locator("[data-check-id]").count(),2);
    assert.ok(!(await reviewed(4).isChecked()));
    assert.match(await progress.innerText(),/0 \/ 2/);
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
