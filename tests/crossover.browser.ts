import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.259 · decide, revisit, undo and return to the original case using the keyboard", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 135000 }, async (jt) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 920 },
        serviceWorkers: "block",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
      });
      jt.after(() => page.close());
      page.setDefaultTimeout(8500);
      const errors = await openSession(page, locale);
      const get = (k: string) => page.locator("[data-" + k + "]:visible");
      const enter = (k: string) => get(k).press("Enter");
      const focus = (k: string) => page.locator("[data-" + k + "]:focus").waitFor();
      const panel = (k: string) => checkAnalysisPanel(get("cross-" + k), locale + "-" + k);
      const details = (k: string) => get(k).locator(":scope > summary").press("Enter");
      await enter("cross-open=direct");
      await enter("cross-demo");
      await get("work-total=routine").filter({ hasText: "12" }).waitFor();
      titles.add((await get("cross-dialog").getAttribute("aria-label"))!);
      await panel("work");
      await enter("cross-lock");
      await focus('stage="1"');
      await panel("costs");
      await enter("cross-compare");
      await get("decision=keep").waitFor();
      assert.match(await get("cross-balance=some").innerText(), /18[\s\S]*30[\s\S]*12/);
      assert.match(await get("net=some").innerText(), /12/);
      assert.equal(await get("result=all").getAttribute("data-state"), "blocked");
      await get('threshold="21"').waitFor();
      await enter('cross-step="1"');
      await details("cross-time");
      await enter("time-demo");
      await get("time-order").selectOption("batch");
      await get("time-result=batch").waitFor();
      await panel("time");
      await enter("time-undo");
      assert.equal(await get("time-order").inputValue(), "observed");
      await enter("time-apply");
      assert.ok(await get('order="1"').isDisabled());
      await enter("time-undo");
      assert.ok(await get('order="1"').isEnabled());
      await details("cross-time");
      await enter('order="1"');
      await enter("cross-compare");
      await get("decision=some").waitFor();
      assert.match(await get("net=some").innerText(), /8/);
      await get('threshold="7"').waitFor();
      assert.match(await get("cross-balance=some").innerText(), /18[\s\S]*10[\s\S]*8/);
      await details("cross-sensitivity");
      await panel("report");
      const [dl] = await Promise.all([page.waitForEvent("download"), enter("cross-export")]);
      const record = JSON.parse(await readFile(await dl.path(), "utf8"));
      assert.equal(record.plan, "some");
      assert.equal(record.sample, true);
      assert.deepEqual(Object.keys(record).sort(), [
        "blocked",
        "categories",
        "format",
        "limited",
        "net",
        "plan",
        "sample",
        "weekly",
      ]);
      await enter("cross-fork");
      await get("number=setup").fill("81");
      await enter("cross-undo");
      await get("decision=some").waitFor();
      await enter("cross-follow");
      await get("adopt").selectOption("some");
      assert.ok(await get("adopt-save").isDisabled());
      await get("adopt-check").press("Space");
      await enter("adopt-save");
      await get("saved-plan=some").waitFor();
      await details("week-audit");
      await get("actual=use1").fill("6");
      await panel("review");
      assert.deepEqual(
        await page.evaluate(() =>
          Object.keys(localStorage).filter((k) => k.startsWith("first-llm-studio:workload:")),
        ),
        [],
      );
      await enter("third");
      assert.equal(await get("number=switches").inputValue(), "");
      await enter("cross-compare");
      assert.equal(await get("result=all").count(), 0);
      await enter("cross-undo");
      await get("decision=some").waitFor();
      await page.keyboard.press("Escape");
      await focus("cross-open=direct");

      await enter("triage-open");
      await enter("triage-demo");
      await enter("triage-page=study");
      await enter("study-begin");
      await get("grid").waitFor();
      await enter("fill");
      await get("effect=restore").first().waitFor();
      await enter("study-switch");
      await get("cell=B0").filter({ hasText: "C0" }).waitFor();
      await enter("fill");
      await get("risk").waitFor();
      await enter("cross-open=case");
      await get("cross-case").waitFor();
      await enter("cross-lock");
      await enter("cross-compare");
      await get("result=all").locator("[data-issue=risk]").first().waitFor();
      await page.keyboard.press("Escape");
      await focus("cross-open=case");
      await get("risk").waitFor();
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
