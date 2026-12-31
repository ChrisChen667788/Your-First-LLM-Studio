import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.269 · weekly review with keyboard, time recovery, trial rollback and deletion", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 125000 }, async (sub) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        serviceWorkers: "block",
        colorScheme: ["ja", "ko"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
      });
      sub.after(() => page.close());
      page.setDefaultTimeout(8500);
      const errors = await openSession(page, locale);
      const get = (k: string) => page.locator("[data-" + k + "]:visible");
      const enter = (k: string) => get(k).press("Enter");
      const tab = (n: number) => enter('use-page="' + n + '"');
      const panel = (s: string, name: string) => checkAnalysisPanel(get(s), locale + "-" + name);
      const detail = (k: string) => get(k).locator(":scope > summary").press("Enter");
      await enter("cross-open=direct");
      await enter("cross-demo");
      await enter("cross-lock");
      await enter("cross-compare");
      await enter("cross-follow");
      await enter("use-open=example");
      await get("ledger-reversal").waitFor();
      titles.add((await get("use-dialog").getAttribute("aria-label"))!);
      for (const [key, n] of [
        ["direct", "72"],
        ["net", "-8"],
        ["whole", "-8"],
      ])
        assert.equal(await get("ledger-" + key).getAttribute("data-ledger-" + key), n);
      await panel("ledger-accounts", "account");
      await tab(0);
      await get("use-entry").waitFor();
      await get("use-field=result").selectOption("other");
      await get("use-field=attempt").selectOption("tried");
      await enter("use-save");
      assert.equal(await get("use-row").count(), 13);
      assert.equal(await get("use-field=result").inputValue(), "unknown");
      assert.equal(await get("use-field=attempt").inputValue(), "unknown");
      await enter("use-undo");
      assert.equal(await get("use-row").count(), 12);
      await panel("use-entry", "entry");
      await enter("use-row=job-10");
      await page.locator("[data-use-field=result]:focus").waitFor();
      await detail("gap-editor");
      for (const [key, value] of Object.entries({
        readable: "1",
        opened: "2",
        decided: "22",
        sent: "28",
        away: "3-7,4-6",
        blocks: "26-20",
      }))
        await get("gap-" + key).fill(value);
      assert.ok(await get("use-save").isDisabled());
      await get("gap-blocks").fill("6-10,22-25");
      assert.match(await get("gap-reading").innerText(), /13/);
      assert.match(await get("gap-wait").innerText(), /6/);
      await panel("gap-editor", "timing");
      await enter("gap-clear");
      await detail("gap-editor");
      await get("use-field=result").selectOption("planned");
      await enter("use-save");
      await get("use-preview").waitFor();
      await enter("use-save");
      await enter("use-undo");
      await tab(2);
      await get("trial-start-check").press("Space");
      await enter("trial-start");
      await get("trial-locked").waitFor();
      await panel("work-trial", "trial");
      await get("trial-action").selectOption("revert");
      await get("trial-reason").selectOption("fit");
      await get("trial-confirm").press("Space");
      await enter("trial-save");
      await get("trial-follow=revert").waitFor();
      await enter("trial-undo");
      await get("trial-locked").waitFor();
      await enter("trial-undo");
      await get("trial-start").waitFor();
      await tab(3);
      // Open the displayed example locally. Validate before merging and undo without saving.
      await detail("use-load");
      const file = JSON.parse((await page.locator("[data-use-example]").textContent())!);
      const upload = (value: unknown) =>
        page.locator("[data-use-import]").setInputFiles({
          name: "work.json",
          mimeType: "application/json",
          buffer: Buffer.from(JSON.stringify(value)),
        });
      await upload({ ...file, sample: false });
      await get("use-load").getByRole("alert").waitFor();
      assert.equal(await get("use-merge").count(), 0);
      await upload(file);
      await enter("use-merge");
      await detail("use-load");
      await upload(file);
      await get("use-merge").waitFor();
      assert.ok(await get("use-merge").isDisabled());
      await tab(0);
      assert.equal(await get("use-row").count(), 13);
      await enter("use-undo");
      assert.equal(await get("use-row").count(), 12);
      await tab(3);
      await enter("use-preview-share");
      const data = await get("use-bands").innerText();
      assert.equal(JSON.parse(data).sample, true);
      assert.doesNotMatch(data, /job-|routine|quality|privacy|timing|binding|day|attempt|event/);
      await enter("use-erase");
      await panel("use-privacy", "privacy");
      await enter("use-cancel-clear");
      await tab(1);
      await get("ledger-reversal").waitFor();
      await tab(3);
      await enter("use-erase");
      await enter("use-purge");
      await tab(0);
      assert.equal(await get("use-row").count(), 0);
      assert.deepEqual(
        await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":journal"))),
        [],
      );
      await page.keyboard.press("Escape");
      await page.locator("[data-use-open=example]:focus").waitFor();
      await get("cross-review").waitFor();
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
