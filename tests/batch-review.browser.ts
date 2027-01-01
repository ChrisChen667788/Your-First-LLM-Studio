import assert from "node:assert/strict";
import { test } from "node:test";
import { webkit, chromium } from "playwright";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { whole } from "./fixtures/whole-delivery";
import { marker } from "./fixtures/basis-session";
import { APP_LOCALES } from "@/lib/i18n";

test("9.309 · 47 · keyboard review of a correct grand total with a lost row and an extra occurrence", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const names = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 100000 }, async (sub) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 860 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      sub.after(() => page.close());
      page.setDefaultTimeout(12000);
      const errors = await openSession(page, locale);
      const w = whole(page);
      await w.demo();
      await w.confirmed();
      names.add(await w.get('batch-open="0"').innerText());
      await w.source(async () => {
        await page.locator("[data-bscope-text=p2]:focus").waitFor();
        await w.space("bscope-exclude=p2r1");
        assert.ok(await w.get("bscope-exclude=p2r1").isChecked());
        assert.match(await w.get("bscope-count").innerText(), /3\D+1/);
        await w.space("bscope-exclude=p2r1");
        assert.equal(await w.get("bscope-exclude=p2r1").isChecked(), false);
        assert.match(await w.get("bscope-count").innerText(), /4\D+0/);
        assert.ok(await w.get("bscope-apply").isDisabled());
      });
      await w.answers();
      assert.equal(await w.get("batch-covered=b").innerText(), "3 / 4");
      assert.equal(await w.get("batch-missing=b").innerText(), "1");
      assert.equal(await w.get("batch-repeated=b").innerText(), "1");
      await w.enter("batch-problems");
      const focus = page.locator("[data-batch-issues]:focus");
      await focus.waitFor();
      const body = await focus.innerText();
      assert.match(body, /0013/);
      assert.match(body, /0014/);
      await w.enter("batch-fix=b-p2r1");
      await page.locator("[data-batch-local]:focus").waitFor();
      assert.match(await w.get("batch-projection").innerText(), /10 kg.*38 kg/);
      await w.enter("batch-back-row");
      await page.locator("[data-batch-fix=b-p2r1]:focus").waitFor();
      await w.enter("batch-return");
      await page.locator("[data-batch-problems]:focus").waitFor();
      await checkAnalysisPanel(w.get("batch-result"), locale + "-batch");
      await w.enter("batch-edit");
      assert.match(await w.get("batch-answer=b").inputValue(), /0013,甲仓,8,kg/);
      await w.enter("batch-close");
      await page.locator('[data-batch-open="0"]:focus').waitFor();
      assert.equal(await w.get("batch-result").count(), 0);
      assert.equal(await w.get("rv-counts").innerText(), "1 / 1 / 0");
      assert.equal(
        await page.evaluate(
          (tag) =>
            [localStorage, sessionStorage].some((x) =>
              [tag, "甲仓", "乙仓", "0013,甲仓,8,kg"].some((v) => JSON.stringify(x).includes(v)),
            ),
          marker,
        ),
        false,
      );
      assert.deepEqual(w.send, []);
      assert.deepEqual(errors, []);
    });
  assert.equal(names.size, APP_LOCALES.length);
});
