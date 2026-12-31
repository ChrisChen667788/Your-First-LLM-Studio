import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { lesson } from "@/features/agent/adoption-copy";
test("9.279 · confirm two different deliveries with the same opening and undo the whole batch", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 100000 }, async (sub) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        serviceWorkers: "block",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
      });
      sub.after(() => page.close());
      page.setDefaultTimeout(6500);
      const errors = await openSession(page, locale);
      const g = (s: string) => page.locator("[data-" + s + "]:visible");
      const enter = (s: string) => g(s).press("Enter");
      const space = (s: string) => g(s).press("Space");
      const panel = (s: string, name: string) => checkAnalysisPanel(g(s), locale + "-" + name);
      for (const key of [
        "cross-open=direct",
        "cross-demo",
        "cross-lock",
        "cross-compare",
        "cross-follow",
        "use-open=example",
        'use-page="4"',
      ])
        await enter(key);
      const example = lesson(locale);
      const desk = g("ad-desk");
      await desk.waitFor();
      titles.add(await desk.locator("h3").first().innerText());
      await panel("ad-target", "target");
      await enter("ad-start");
      await g("ad-src=text").fill(example.intro);
      await enter("ad-src=preview");
      await space('ad-pick="0"');
      await enter("ad-src=add");
      await g('ad-remove="0"').waitFor();
      await panel("ad-desk", "reply");
      await enter("ad-clear");
      await enter("ad-demo");
      await enter('match-part="0"');
      await enter("match-jump");
      assert.equal(
        await page.evaluate(() => {
          const e = document.activeElement as HTMLTextAreaElement;
          return e.value.slice(e.selectionStart, e.selectionEnd);
        }),
        example.intro,
      );
      async function credit(i: number, owner: string, id?: string) {
        await enter('match-part="' + i + '"');
        if (id) await space("match-source=" + id);
        await g("match-owner").selectOption(owner);
        await enter("match-apply");
        await g("match-remove").waitFor();
      }
      await credit(0, "planned", "sample1");
      // Correct the fork. Prior choices must be withdrawn before re-confirmation.
      await enter("match-remove");
      await credit(0, "planned", "sample0");
      await credit(1, "other", "sample2");
      await panel("match-panel", "match");
      await credit(2, "human");
      await enter("ad-next");
      await g("use-field=result").selectOption("planned");
      await g("use-field=attempt").selectOption("mixed");
      assert.ok(await g("ad-approve").isDisabled());
      await space("ad-connect");
      await space("ad-approve");
      await panel("ad-confirm", "confirm");
      await enter("ad-save");
      await g("ad-added").waitFor();
      await enter("ad-second");
      await credit(0, "planned", "sample0");
      await enter("ad-next");
      await g("use-field=result").selectOption("planned");
      await g("use-field=attempt").selectOption("tried");
      await space("ad-approve");
      await enter("ad-save");
      await g("ad-batch").waitFor();
      assert.equal(await g("ad-detach").count(), 2);
      await enter("ad-batch");
      await panel("ad-effects", "remove");
      await enter("ad-purge");
      await g("ad-target").waitFor();
      assert.equal(await g("ad-detach").count(), 0);
      assert.equal(await g("ad-clear").count(), 0);
      await enter('use-page="0"');
      assert.equal(await g("use-row").count(), 12);
      await enter("use-close");
      await page.locator("[data-use-open=example]:focus").waitFor();
      assert.deepEqual(
        await page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith(":journal"))),
        [],
      );
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
