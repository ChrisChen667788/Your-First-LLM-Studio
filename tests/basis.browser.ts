import assert from "node:assert/strict";
import { test } from "node:test";
import { webkit, chromium } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { session, marker } from "./fixtures/basis-session";
import { APP_LOCALES } from "@/lib/i18n";
test("9.299 · use the actual source of a fact, cancel, pause, resume, review and undo at 320px", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const seen = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 100000 }, async (s) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 860 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      s.after(() => page.close());
      page.setDefaultTimeout(10000);
      const errors = await openSession(page, locale);
      const { demo, drafts, get, enter, space, details, fill, value, send } = session(page);
      await demo();
      await drafts();
      seen.add(await get("basis-open").innerText());
      await enter("basis-open");
      await value("basis-field", "3");
      assert.equal(await get("basis-target=unit").inputValue(), "");
      await enter("basis-cancel");
      await page.locator("[data-basis-open]:focus").waitFor();
      assert.equal(await get("rv-counts").innerText(), "1 / 1 / 0");
      await enter("basis-open");
      assert.equal(await get("basis-target=object").inputValue(), "0012");
      assert.equal(await get("basis-target=previous").inputValue(), "21");
      assert.equal(await get("basis-target=expected").inputValue(), "12");
      assert.equal(await get("basis-target=unit").inputValue(), "kg");
      await enter("basis-lock");
      await details("basis-time");
      await enter("bt-start");
      await enter("bt-pause");
      await enter("bt-resume");
      await enter("bt-pause");
      await details("basis-time");
      await fill("a", "old");
      await fill("b");
      await space("basis-equal");
      assert.equal(await get("basis-result").getAttribute("data-basis-result"), "changed");
      assert.equal(await get("basis-requests").getAttribute("data-basis-requests"), "1");
      await value("basis-review", "changed");
      await checkAnalysisPanel(get("basis-desk"), locale + "-basis");
      await enter("basis-commit");
      await get("basis-note").waitFor();
      assert.equal(await get("basis-admitted").innerText(), "0 / 1");
      await enter('basis-resume="0"');
      await enter("basis-remove");
      await get("basis-open").waitFor();
      assert.equal(await get("basis-note").count(), 0);
      assert.equal(await get("rv-counts").innerText(), "1 / 1 / 0");
      assert.equal(
        await page.evaluate(
          (m) => [localStorage, sessionStorage].some((x) => JSON.stringify(x).includes(m)),
          marker,
        ),
        false,
      );
      assert.deepEqual(send, []);
      assert.deepEqual(errors, []);
    });
  assert.equal(seen.size, APP_LOCALES.length);
});

test("9.297 · reuse the reply pair by consent, without carrying the old field’s assumptions", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1380, height: 940 },
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  page.setDefaultTimeout(10000);
  const errors = await openSession(page, "zh-CN");
  const { demo, drafts, enter, get, value, space, fill, send } = session(page);
  await demo();
  await drafts();
  await enter("basis-open");
  await enter("basis-lock");
  await fill("a");
  await fill("b");
  await space("basis-equal");
  await value("basis-review", "answer");
  await checkAnalysisPanel(get("basis-desk"), "zh-CN-matched");
  await enter("basis-more");
  await get("basis-kept").waitFor();
  await value("basis-field", "2");
  await enter("basis-lock");
  await get("basis-inquiry").waitFor();
  assert.equal(await get("bi-request").count(), 0);
  assert.equal(await get("basis-review").inputValue(), "unknown");
  assert.equal(await get("basis-equal").isChecked(), false);
  for (const k of ["a", "b"]) {
    assert.equal(await get("basis-when=" + k).inputValue(), "unknown");
    assert.equal(await get("bs-text=" + k).inputValue(), "");
    await value("basis-when=" + k, "updated");
    await value("basis-reply=" + k, "expected");
    await get("bs-text=" + k).fill("ID,Qty,Unit,Due\n0012,12,kg,2026-01-01");
    await space("bs-scope=" + k);
    await enter("bs-apply=" + k);
  }
  await space("basis-equal");
  await value("basis-review", "other");
  assert.equal(await get("basis-result").getAttribute("data-basis-result"), "same");
  await enter("basis-commit");
  await get("basis-open").waitFor();
  assert.equal(await get("basis-admitted").innerText(), "2 / 2");
  assert.match(await get("basis-week").innerText(), /0 \/ 2/);
  await enter("basis-open");
  await enter("basis-lock");
  await get("bi-request").first().waitFor();
  assert.equal(await get("bi-request").first().inputValue(), "");
  assert.deepEqual([...send, ...errors], []);
});
