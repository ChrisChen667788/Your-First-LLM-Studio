import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { reportExample } from "@/features/agent/revision-copy";
import { APP_LOCALES } from "@/lib/i18n";

test("9.289 · keyboard review of three versions and a reordered copy at 320px", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES) {
    await t.test(locale, { timeout: 95000 }, async (sub) => {
      const page = await browser.newPage({
        viewport: { width: 320, height: 860 },
        colorScheme: ["ja", "ko"].includes(locale) ? "dark" : "light",
        serviceWorkers: "block",
        locale,
        reducedMotion: "reduce",
      });
      sub.after(() => page.close());
      page.setDefaultTimeout(11000);
      const errors = await openSession(page, locale);
      const get = (k: string) => page.locator("[data-" + k + "]:visible");
      const enter = (k: string) => get(k).press("Enter");
      const reason = (n: number) => get('rv-reason="' + n + '"');
      for (const key of [
        "cross-open=direct",
        "cross-demo",
        "cross-lock",
        "cross-compare",
        "cross-follow",
        "use-open=example",
        'use-page="0"',
      ])
        await enter(key);
      const button = get("review-open").first();
      await button.press("Enter");
      await get("rv-add").waitFor();
      const fixture = reportExample(locale);
      titles.add(await get("rv-desk").locator("h3").first().innerText());
      await enter("rv-add");
      await page.keyboard.insertText(fixture.opening);
      assert.equal(await get("rv-text").inputValue(), fixture.opening);
      await enter("rv-cancel");
      assert.equal(await page.locator("[data-rv-add]:focus").count(), 1);
      assert.equal(await get("rv-node").count(), 0);
      async function add(value: string, kind: string) {
        await enter("rv-add");
        await get("rv-order").selectOption("known");
        await get("rv-kind").selectOption(kind);
        if (kind === "correction") await get("rv-input").getByRole("checkbox").press("Space");
        await get("rv-file").setInputFiles({
          name: "demo.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(value),
        });
        await page.locator("[data-rv-confirm]:enabled").waitFor();
        await enter("rv-confirm");
        await get("rv-report").waitFor();
      }
      async function map() {
        await get("revision-key").selectOption("0");
        await enter("revision-map");
        await reason(3).waitFor();
      }
      await add(fixture.raw, "draft");
      await reason(0).selectOption("fact");
      await add(fixture.sent, "sent");
      await map();
      await reason(1).selectOption("fact");
      await get('rv-issue="1"').selectOption({ index: 1 });
      await enter("rv-carry");
      assert.equal(await get("rv-counts").innerText(), "1 / 1 / 0");
      await add(fixture.fixed, "correction");
      await map();
      assert.equal(await get("revision-delta").count(), 4);
      assert.equal(await get('safe="true"').count(), 3);
      await get('rv-exclude="0"').press("Space");
      await enter("rv-carry");
      assert.equal(await reason(0).inputValue(), "open");
      assert.equal(await reason(2).inputValue(), "checked");
      await get("rv-filter").press("Space");
      assert.equal(await get("revision-delta").count(), 2);
      assert.equal(await reason(0).count(), 1);
      assert.equal(await reason(3).count(), 1);
      await get("rv-filter").press("Space");
      await enter("rv-undo");
      assert.equal(await reason(2).inputValue(), "open");
      await get('rv-exclude="0"').press("Space");
      await enter("rv-carry");
      await reason(3).selectOption("new");
      assert.equal(await get("rv-totals").innerText(), "1 / 0 / 1");
      await checkAnalysisPanel(get("rv-desk"), locale + "-revision");
      await add(fixture.copy, "review");
      await map();
      await get('rv-exclude="0"').press("Space");
      await enter("rv-carry");
      await get("rv-retest").locator(":scope > summary").press("Enter");
      await get("rv-same").press("Space");
      assert.match(await get("rv-requests").innerText(), /1 \/ 2$/);
      await reason(0).selectOption("checked");
      await get("rv-retest").locator(":scope > summary").press("Enter");
      await get("rv-same").press("Space");
      assert.match(await get("rv-requests").innerText(), /0 \/ 0$/);
      assert.equal(await get("rv-totals").innerText(), "1 / 0 / 1");
      await enter('rv-node="1"');
      await enter("rv-revoke");
      await get("rv-removal").waitFor();
      await checkAnalysisPanel(get("rv-removal"), locale + "-revoke");
      await enter("rv-purge");
      await button.waitFor();
      assert.equal(await page.locator("[data-review-open]:focus").count(), 1);
      await button.press("Enter");
      await get("rv-add").waitFor();
      assert.equal(await get("rv-node").count(), 0);
      await enter("use-close");
      await page.locator("[data-use-open=example]:focus").waitFor();
      assert.deepEqual(errors, []);
    });
  }
  assert.equal(titles.size, APP_LOCALES.length);
});

test("9.289 · a change beyond the first page keeps its field number when filtered", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 320, height: 860 },
    locale: "en",
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(12000);
  const errors = await openSession(page, "en");
  const get = (k: string) => page.locator("[data-" + k + "]:visible");
  const enter = (k: string) => get(k).press("Enter");
  for (const key of [
    "cross-open=direct",
    "cross-demo",
    "cross-lock",
    "cross-compare",
    "cross-follow",
    "use-open=example",
    'use-page="0"',
  ])
    await enter(key);
  await get("review-open").first().press("Enter");
  const body = (quantity: string) =>
    ["Key,Qty", ...Array.from({ length: 17 }, (_, i) => "R" + i + "," + (i === 16 ? quantity : "12"))].join(
      "\n",
    );
  async function next(quantity: string) {
    await enter("rv-add");
    await get("rv-order").selectOption("known");
    await get("rv-text").fill(body(quantity));
    await enter("rv-confirm");
    await get("rv-report").waitFor();
  }
  await next("21");
  await get('rv-reason="0"').selectOption("checked");
  await next("12");
  await get("revision-key").selectOption("0");
  await enter("revision-map");
  await get("rv-next").waitFor();
  assert.equal(await get("revision-delta").count(), 32);
  await enter("rv-next");
  assert.equal(await get("revision-delta").count(), 2);
  await get('rv-exclude="32"').press("Space");
  await enter("rv-carry");
  await get("rv-filter").press("Space");
  assert.equal(await get("revision-delta").count(), 2);
  assert.equal(await get('rv-reason="32"').inputValue(), "open");
  await get('rv-reason="33"').selectOption("fact");
  await get("rv-filter").press("Space");
  await enter("rv-next");
  assert.equal(await get('rv-reason="33"').inputValue(), "fact");
  assert.equal(await get('rv-exclude="32"').isChecked(), true);
  assert.deepEqual(errors, []);
});
