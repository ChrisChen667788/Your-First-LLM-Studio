import test from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { loadFixture, oldLoad } from "./fixtures/local-load";

const base = process.env.BENCHMARK_BROWSER_BASE_URL ?? "http://127.0.0.1:3011";
const upload = (data:unknown) => ({
  name:"do-not-display-me.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(data)),
});

test("6.4 · compare two local load reports, inspect failures and replay a deadline privately in five locales", async t=>{
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(()=>browser.close());
  for (const [locale,width] of [["zh-CN",1290],["zh-TW",320],["en",920],["ja",420],["ko",710]] as const) {
    const page=await browser.newPage({locale,viewport:{width,height:1050},colorScheme:width<600?"dark":"light",reducedMotion:"reduce"});
    const errors:string[]=[];
    page.on("pageerror",err=>errors.push(err.message));
    page.setDefaultTimeout(20_000);
    await page.goto(new URL("/benchmarks/device-check",base).href);
    await page.waitForFunction(value=>document.documentElement.lang===value,locale);
    const panel=page.locator('[data-load="local-capacity"]');
    const summary=panel.locator(":scope > summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    const left=panel.locator("[data-slot='0']");
    await left.waitFor({state:"attached"});
    const plan=panel.locator("details").first();
    await plan.locator("summary").click();
    await plan.locator("select").nth(2).selectOption("1,2,4");
    await plan.locator("select").last().selectOption("5");
    assert.match(await plan.getByRole("status").innerText(),/61/);
    assert.match(await plan.locator("code").first().innerText(),/--dry-run/);
    await plan.locator("summary").click();
    const right=panel.locator("[data-slot='1']");
    const first=panel.locator('[data-report="0"]');
    const outcome=panel.locator("[data-comparison]");
    await left.setInputFiles(upload(loadFixture()));
    await first.waitFor();
    await right.setInputFiles(upload(loadFixture(10)));
    await outcome.getByText(/B − A/).waitFor();
    await first.locator("[data-width]").selectOption("2");
    await first.locator("[data-load-rows] summary").click();
    assert.equal(await first.locator("li").count(),2);
    assert.equal(await first.locator("[data-timely]").innerText(),"2 / 3");
    const deadline=panel.locator("[data-deadline]");
    await deadline.fill("500");
    assert.equal(await first.locator("li").count(),1);
    assert.equal(await first.locator("[data-timely]").innerText(),"3 / 3");
    await deadline.fill("0");
    await panel.getByRole("alert").waitFor();
    await deadline.fill("");
    await first.waitFor();
    await right.setInputFiles(upload({...loadFixture(),rawText:"forbidden payload"}));
    await panel.getByRole("alert").waitFor();
    assert.match(await outcome.innerText(),/B − A/);
    assert.doesNotMatch(await panel.innerText(),/do-not-display|forbidden payload|a{64}|b{64}/);
    await right.setInputFiles(upload(loadFixture()));
    await panel.getByRole("alert").waitFor({state:"hidden"});
    assert.doesNotMatch(await outcome.innerText(),/B − A/);
    await checkAnalysisPanel(panel,"local-capacity-"+locale);
    await left.setInputFiles(upload(oldLoad()));
    await first.getByText(/^v1/).waitFor();
    assert.equal(await outcome.count(),0);
    await panel.locator("[data-clear]").click();
    await first.waitFor({state:"hidden"});
    await left.setInputFiles(upload(loadFixture()));
    await first.waitFor();
    await summary.click();
    await first.waitFor({state:"detached"});
    await summary.click();
    await left.waitFor({state:"attached"});
    assert.equal(await first.count(),0);
    assert.deepEqual(errors,[]);
    await page.close();
  }
});
