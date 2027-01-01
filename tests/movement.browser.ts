import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, webkit, type Browser } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { whole } from "./fixtures/whole-delivery";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
async function exercise(browser: Browser, locale: string, width: number) {
  const page = await browser.newPage({
    locale,
    viewport: { width, height: 860 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
    colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
  });
  page.setDefaultTimeout(18000);
  const errors = await openSession(page, locale);
  const w = whole(page);
  await w.demo();
  await w.confirmed();
  await w.source();
  await w.answers();
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") calls.push(request.method());
  });
  const open = async (count = 5) => {
    await w.enter("mv-open");
    await w.space("mv-authorize");
    await w.enter("mv-begin");
    await w.enter("mn-example");
    if (count !== 5) {
      const source = w.get("mn-text");
      const text = (await source.inputValue()).trim().split("\n");
      assert.equal(text.length, 6);
      await source.fill(text.slice(0, 1 + count).join("\n"));
    }
    if (!(await w.get("mn-complete").isChecked())) await w.space("mn-complete");
    if (!(await w.get("mn-consent").isChecked())) await w.space("mn-consent");
    await w.enter("mn-apply");
    await page.locator("[data-mv-result]:focus").waitFor();
  };
  const close = async () => {
    await w.enter("mv-close");
    await page.locator("[data-mv-open]:focus").waitFor();
    assert.equal(await w.get("mv-result").count(), 0);
    assert.equal(await w.get("batch-covered=b").innerText(), "3 / 4");
    assert.deepEqual([...w.send, ...errors, ...calls], []);
  };
  return { w, page, open, close, calls };
}
test("9.319 · 47 · inspect a zero net change, correct and undo a dependency with the keyboard", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 125000 }, async (child) => {
      const { page, w, open, close } = await exercise(browser, locale, 320);
      child.after(() => page.close());
      labels.add(await w.get("mv-open").innerText());
      await open();
      const net = await w.get("mv-net").innerText();
      assert.match(net, /(^|[^0-9])0\s*kg/);
      assert.match(await w.get("mv-received").innerText(), /30\s*kg/);
      assert.equal(await w.get("mv-filter").inputValue(), "changes");
      assert.equal(await w.get("mv-row").count(), 3);
      await checkAnalysisPanel(w.get("mv-result"), locale + "-movement");
      await w.enter('mv-row="0012"');
      await page.locator("[data-mv-detail]:focus").waitFor();
      await w.enter("mv-back");
      await page.locator('[data-mv-row="0012"]:focus').waitFor();
      await w.enter("mv-step=T5");
      await page.locator("[data-mv-inspect]:focus").waitFor();
      await w.value("mv-parent", "T2");
      await w.enter("mv-correct");
      await w.get("mv-undo").waitFor();
      assert.ok(await w.get("mv-save").isDisabled());
      assert.ok(await w.get("mv-trial").isVisible());
      assert.doesNotMatch(await w.get("mv-net").innerText(), /\d\s*kg/);
      await w.enter("mv-undo");
      assert.equal(await w.get("mv-net").innerText(), net);
      if (locale === "zh-CN") {
        await w.details("mv-revoke");
        await w.space("mv-erase");
        await w.enter("mv-drop");
        await w.get("mv-cleared").waitFor();
        assert.equal(await page.locator("[data-mv-history],[data-mv-result],[data-mv-undo]").count(), 0);
        assert.doesNotMatch((await w.get("mv-desk").textContent())!, /0016|T5,S,withdraw/);
        assert.equal(await w.get("mv-authorize").isChecked(), false);
      }
      await close();
      assert.equal(
        await page.evaluate(() =>
          [localStorage, sessionStorage].some((storage) =>
            /(?:ship,0016|["]0016["])/.test(JSON.stringify(storage)),
          ),
        ),
        false,
      );
    });
  assert.equal(labels.size, APP_LOCALES.length);
});

// Freeze both expected sets before inspecting the UI. The same report is used
// twice per fixture. The results describe navigation, not human performance.
const trials = [
  { steps: 5, truth: ["restored/0012", "removed/0014", "added/0016"], order: ["all", "changes"], items: 5 },
  { steps: 2, truth: ["changed/0012", "removed/0014"], order: ["changes", "all"], items: 4 },
] as const;
test("9.319 · 48 · counterbalanced whole vs affected-only review on frozen notices", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  for (const trial of trials) {
    const { page, w, open, close, calls } = await exercise(browser, "en", 416);
    await open(trial.steps);
    for (const method of trial.order) {
      let actions = 0,
        undecided = 0,
        falseAlarms = 0;
      const before = calls.length;
      const outstanding: string[] = [...trial.truth];
      const start = await page.evaluate(() => performance.now());
      if ((await w.get("mv-filter").inputValue()) !== method) {
        await w.value("mv-filter", method);
        actions++;
      }
      const rows = w.get("mv-row");
      const inspected = await rows.count();
      for (let i = 0; i < inspected; i++) {
        const row = rows.nth(i);
        const key = await row.getAttribute("data-mv-row");
        const kind = await row.getAttribute("data-kind");
        assert.ok(key && kind);
        await row.press("Enter");
        await page.locator("[data-mv-detail]:focus").waitFor();
        await w.enter("mv-back");
        await page.locator("[data-mv-row]:focus").waitFor();
        assert.equal(await page.locator("[data-mv-row]:focus").getAttribute("data-mv-row"), key);
        actions += 2;
        if (kind === "pending") undecided++;
        else if (kind !== "same") {
          const pos = outstanding.indexOf(kind + "/" + key);
          if (pos < 0) falseAlarms++;
          else outstanding.splice(pos, 1);
        }
      }
      const driverMs = Math.round((await page.evaluate(() => performance.now())) - start);
      const metrics = { missed: outstanding.length, falseAlarms, undecided, posts: calls.length - before };
      console.log(
        JSON.stringify({
          source: "synthetic-movement",
          steps: trial.steps,
          method,
          inspected,
          actions,
          driverMs,
          ...metrics,
        }),
      );
      assert.equal(inspected, method === "all" ? trial.items : trial.truth.length);
      assert.deepEqual(metrics, { missed: 0, falseAlarms: 0, undecided: 0, posts: 0 });
    }
    await close();
    await page.close();
  }
});
