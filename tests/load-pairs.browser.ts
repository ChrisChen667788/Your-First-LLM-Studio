import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { oldLoad, repeatedFixture } from "./fixtures/local-load";
import { loadReportPayload } from "../features/benchmark/local-load";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const file = (data:unknown) => ({
  name:"private-name.json", mimeType:"application/json",
  buffer:Buffer.from(typeof data==="string" ? data : JSON.stringify(data)),
});

test("6.29–31 · match levels, inspect waits and reopen task-only cards in five locales", async t=>{
  const browser = await (process.env.CONTINUITY_WEBKIT==="1" ? webkit : chromium).launch();
  t.after(()=>browser.close());
  const a = repeatedFixture();
  a.batches[0].rows[7].outcome="format";
  const b = structuredClone(a);
  const rows = b.batches[0].rows;
  rows[0].outcome="value";
  rows[4].outcome="correct";
  rows[1].ms=401;
  rows[2].ms=340;
  rows[7].outcome="truncated";
  rows[5].visibleMs=null;
  for(const [locale,width] of [["zh-CN",1220],["zh-TW",320],["en",870],["ja",400],["ko",540]] as const) {
    const page=await browser.newPage({ locale, viewport:{width,height:980}, colorScheme:width<700?"dark":"light", reducedMotion:"reduce" });
    const errors:string[]=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15_000);
    await page.goto(new URL("/benchmarks/device-check",base).href);
    await page.waitForFunction(l=>document.documentElement.lang===l,locale);
    const host=page.locator('[data-load="local-capacity"]');
    await host.locator(":scope > summary").press("Enter");
    const first=host.locator('[data-slot="0"]');
    const second=host.locator('[data-slot="1"]');
    await first.setInputFiles(file(loadReportPayload(a)));
    const panel=host.locator("[data-load-pairs]");
    const summary=panel.locator(":scope > summary");
    await summary.press("Enter");
    const save=panel.locator("[data-review-save]");
    await save.waitFor();
    const downloading=page.waitForEvent("download");
    await save.press("Enter");
    const download=await downloading;
    const json=readFileSync(await download.path(),"utf8");
    await download.delete();
    assert.deepEqual(JSON.parse(json),{schema:"studio.load-review.v1",revision:"studio.local-load.v2/arithmetic/r1",tasks:[4]});
    const upload=panel.locator("[data-review-file]");
    const filter=panel.locator("[data-trace-filter]");
    const traces=panel.locator("[data-pair-traces] li");
    await upload.setInputFiles(file(json.replace("arithmetic","json")));
    await panel.locator('[data-review-error="revision"]').waitFor();
    await upload.setInputFiles(file(json.replace('"tasks"', '"notes":"private", "tasks"')));
    await panel.locator('[data-review-error="invalid"]').waitFor();
    await upload.setInputFiles(file(json));
    await panel.locator("[data-review-active]").waitFor();
    assert.equal(await filter.inputValue(),"watch");
    assert.equal(await traces.count(),2);
    assert.match(await traces.last().innerText(),/A #8/);
    assert.doesNotMatch(await panel.innerText(),/private|a{64}|b{64}/);
    await panel.locator("[data-review-clear]").press("Enter");
    assert.equal(await traces.count(),8);
    assert.ok(await panel.locator("[data-review-open]").evaluate(n=>document.activeElement===n));
    await second.setInputFiles(file(loadReportPayload(b)));
    await host.locator("[data-comparison]").waitFor();
    await summary.press("Enter");
    await panel.locator("[data-change-counts]").waitFor();
    for (const [kind,n] of Object.entries({both:4,same:1,changed:1,fixed:1,lost:1})) {
      assert.equal(await panel.locator('[data-result="'+kind+'"]').innerText(),String(n));
    }
    assert.match(await panel.locator("[data-pair-deadline]").innerText(),/A 2\/4 .* B 2\/4/);
    await filter.selectOption("late");
    assert.equal(await traces.count(),1);
    assert.match(await traces.innerText(),/A #2[\s\S]*B #2/);
    await host.locator("[data-deadline]").fill("401");
    await panel.locator("[data-pair-traces]").waitFor({state:"detached"});
    assert.match(await panel.locator("[data-pair-deadline]").innerText(),/A 4\/4 .* B 4\/4/);
    await filter.selectOption("tail");
    assert.equal(await traces.count(),1);
    await filter.selectOption("truncated");
    assert.match(await traces.innerText(),/A #8[\s\S]*B #8/);
    await checkAnalysisPanel(panel,"load-pairs-"+locale);
    await panel.locator("[data-pair-level]").selectOption("2");
    await panel.locator("[data-level-blocked]").waitFor();
    assert.equal(await save.count(),0);
    if (locale==="en") {
      const narrow=structuredClone(b);
      narrow.plan.widths=[1];
      narrow.batches.length=1;
      await second.setInputFiles(file(loadReportPayload(narrow)));
      await panel.locator("[data-pair-level]").waitFor({state:"detached"});
      await summary.press("Enter");
      await panel.locator("[data-pair-level]").selectOption("2");
      const absent=panel.locator('[data-level-unplanned="B"]');
      await absent.waitFor();
      assert.match(await absent.innerText(),/not scheduled/);
      assert.doesNotMatch(await absent.innerText(),/unsent|0 \/ 8/);
      assert.equal(await save.count(),0);
    }
    await first.setInputFiles(file(oldLoad()));
    await host.locator("[data-comparison]").waitFor({state:"detached"});
    await summary.press("Enter");
    await panel.locator("p").first().waitFor();
    assert.match(await panel.innerText(),/v1/);
    assert.equal(await save.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
