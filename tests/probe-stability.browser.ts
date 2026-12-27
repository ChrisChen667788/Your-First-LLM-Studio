import { strict as assert } from "node:assert";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { probeFixture } from "./fixtures/json-probe";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base=process.env.BENCHMARK_BROWSER_BASE_URL??"http://127.0.0.1:3011";
const file=(report:unknown,name="sensitive.json")=>({
  name,mimeType:"application/json",buffer:Buffer.from(JSON.stringify(report)),
});
test("7.20–23, 7.29 · compare, navigate, reject conflicts and undo late reads in five locales",async t=>{
  const browser=await (process.env.CONTINUITY_WEBKIT==="1"?webkit:chromium).launch();
  t.after(()=>browser.close());
  for(const [locale,width] of [["zh-CN",1440],["en",320],["zh-TW",500],["ko",720],["ja",620]] as const){
    const p=await browser.newPage({locale,viewport:{width,height:1450},colorScheme:width<=500?"dark":"light",reducedMotion:"reduce"});
    p.setDefaultTimeout(12000);
    const errors:string[]=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.goto(base+"/benchmarks/device-check");
    await p.waitForFunction(l=>document.documentElement.lang===l,locale);
    await p.locator('[data-load="local-capacity"] > summary').press("Enter");
    const root=p.locator("[data-json-probe]");
    await root.locator(":scope > summary").press("Enter");
    const first=root.locator('[data-probe-slot="A"]'),second=root.locator('[data-probe-slot="B"]');
    const a=probeFixture(1),b=probeFixture(1);
    a.rows[0].outcome="value";b.rows[1].outcome="value";
    await second.setInputFiles(file(b));
    await root.locator('[data-probe-summary="B"]').waitFor();
    await first.setInputFiles(file(a));
    const summary=root.locator("[data-probe-stability]");
    await summary.locator("[data-net-reversal]").waitFor();
    const filter=summary.locator("[data-stability-filter]"),method=summary.locator("[data-stability-method]");
    const jump=summary.locator("[data-stability-jump]");
    await filter.selectOption("new");
    await method.selectOption("prompt");
    assert.ok(await jump.isDisabled());
    await method.selectOption("schema");
    await jump.press("Enter");
    await summary.locator('[data-stability-id="2"][open] > summary:focus').waitFor();
    assert.doesNotMatch(await root.innerText(),/sensitive/);
    await checkAnalysisPanel(root.locator("[data-probe-workspace]"),"stability-"+locale);
    await first.setInputFiles(file({...a,timeoutMs:40000,service:"lm-studio"}));
    await root.locator('[data-difference="service"]').waitFor();
    assert.equal(await root.locator("[data-difference]").count(),2);
    assert.equal(await summary.count(),0);
    const undo=root.locator("[data-probe-undo]");
    await undo.press("Enter");
    await summary.waitFor();
    assert.ok(await first.evaluate(n=>n===document.activeElement));
    // Release both earlier reads only after the last choice is visible.
    await p.evaluate(()=>{
      const original=File.prototype.arrayBuffer;
      File.prototype.arrayBuffer=async function(){
        if(this.name.startsWith("late")) await new Promise<void>(resolve=>{
          document.addEventListener("release-reads",()=>resolve(),{once:true});
        });
        return original.call(this);
      };
    });
    await first.setInputFiles(file({},"late-1.json"));
    await first.setInputFiles(file(b,"late-2.json"));
    await first.setInputFiles(file({...a,budgetMs:40000}));
    await root.locator('[data-difference="budget"]').waitFor();
    await p.evaluate(async()=>{
      document.dispatchEvent(new Event("release-reads"));
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    });
    await root.locator('[data-difference="budget"]').waitFor();
    assert.equal(await root.getByRole("alert").count(),0);
    await undo.press("Enter");
    await summary.locator("[data-net-reversal]").waitFor();
    assert.deepEqual(errors,[]);
    await p.close();
  }
});
