import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import { reviewRounds } from "./fixtures/review-rounds";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";

test("two-person review keeps choices out of the handoff, prior votes and downloads", async t => {
  const browser = await chromium.launch();
  t.after(()=>browser.close());
  const page = await browser.newPage({ locale:"en-US", colorScheme:"light", viewport:{width:390,height:844} });
  page.setDefaultTimeout(30000);
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  const detail = reviewRounds(true);
  await page.route("**/api/**", route=>{
    if (route.request().method() !== "GET") {
      failures.push(route.request().method());
      return route.abort();
    }
    return route.fulfill({json:route.request().url().includes("?id=") ? detail : {sessions:[]}});
  });
  await page.goto(base+"/benchmarks/upgrade?id="+detail.session.id);
  const panel = page.locator("[data-peer-review]");
  await panel.locator("summary").press("Enter");
  const start = panel.locator("[data-peer-start]");
  await start.press("Enter");
  const dialog = panel.locator("dialog");
  await dialog.waitFor();
  assert.equal(await dialog.locator(".blind-answer").count(),2);
  assert.doesNotMatch(await dialog.innerText(),/Verify the signed|key-new|key-old|previously chose/);
  await checkAnalysisPanel(dialog,"quality-peer");
  const submit = dialog.locator("[data-peer-submit]");
  assert.ok(await submit.isDisabled());
  await page.keyboard.press("Escape");
  await dialog.getByRole("button",{name:"Continue review"}).click();
  async function submitAll(choices: string[]) {
    for (const value of choices) {
      await dialog.locator('input[value="'+value+'"]').check();
      await submit.press("Enter");
    }
  }
  await submitAll(["tie","skip","both-bad","tie"]);
  const next = dialog.locator("[data-peer-next]");
  await next.waitFor();
  assert.ok(await next.isDisabled());
  assert.equal(await dialog.locator("input[type=radio],.blind-answer").count(),0);
  assert.doesNotMatch(await dialog.innerText(),/meeting moved|quote excludes|signed document|terms have not/);
  await dialog.getByRole("checkbox").check();
  await next.press("Enter");
  await submitAll(["tie","tie","both-bad","both-bad"]);
  const download = page.waitForEvent("download");
  await dialog.locator("[data-peer-save]").click();
  const file = await download;
  const contents = readFileSync(await file.path(),"utf8");
  await file.delete();
  const record = JSON.parse(contents);
  assert.deepEqual([record.planned,record.comparable,record.skipped,record.matched,record.disagreements,record.interval],[4,3,1,2,1,null]);
  assert.doesNotMatch(contents,/meeting moved|baseline|candidate|source-\d|signed|zh-Hans|Reviewer|en-US/);
  await dialog.locator("[data-peer-clear]").press("Enter");
  await dialog.waitFor({state:"hidden"});
  await start.press("Enter");
  assert.ok(await submit.isDisabled());
  await page.keyboard.press("Escape");
  await dialog.getByRole("button",{name:"End and clear"}).click();
  await dialog.waitFor({state:"hidden"});
  assert.deepEqual(failures,[]);
});
