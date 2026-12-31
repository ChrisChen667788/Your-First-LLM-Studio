import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { storageName, readNotes } from "@/features/agent/triage-notes";
import { studyText } from "@/features/agent/continuation-text";
import { ticketWords } from "@/features/agent/triage-intent";
import { openSession } from "./fixtures/triage-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.249 · keyboard decisions, four cells, third model, privacy and source checks", async (t) => {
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
      page.setDefaultTimeout(12000);
      const errors = await openSession(page, locale);
      const c = studyText(locale);
      const get = (k: string) => page.locator("[data-" + k + "]:visible");
      const enter = (k: string) => get(k).press("Enter");
      const focus = (k: string) => page.locator("[data-" + k + "]:focus").waitFor();
      const panel = (k: string) => checkAnalysisPanel(get(k), locale + "-" + k);
      const filled = async (n: number) => {
        if (n)
          await page
            .locator("[data-cell][data-state=filled]:visible")
            .nth(n - 1)
            .waitFor();
        assert.equal(await page.locator("[data-cell][data-state=filled]:visible").count(), n);
      };
      await enter("triage-open");
      await enter("triage-demo");
      await enter("triage-page=study");
      await get("study-begin").waitFor();
      titles.add(await get("study").locator("h3").first().innerText());
      for (const r of ["quantity", "claim", "hold"]) await get("study-rule=" + r).press("Space");
      assert.ok(await get("study-begin").isDisabled());
      for (const r of ["quantity", "claim", "hold"]) await get("study-rule=" + r).press("Space");
      await enter("study-begin");
      await get("cfg-level=model").waitFor();
      await get("grid").waitFor();
      assert.equal(await get("request-max").innerText(), "1–4");
      await panel("ci-inputs");
      await panel("cfg");
      await enter("gap=B0");
      await focus("cell=B0");
      await enter("fill");
      await filled(4);
      await get("effect=restore").first().waitFor();
      await panel("grid");
      await enter("study-remove=A1");
      await filled(3);
      await focus("cell=A1");
      assert.equal(await get("finding=quantity").getAttribute("data-effect"), "limited");
      await enter("study-undo");
      await focus("cell=A0");
      await filled(4);
      await enter("grade-blind");
      assert.ok(!(await get("cell=A0").isVisible()));
      for (const el of await get("grade-mark").all()) await el.selectOption("pass");
      await enter("grade-reveal");
      await get("grade-conflict").waitFor();
      assert.equal(await get("finding=quantity").getAttribute("data-effect"), "limited");
      await enter("grade-undo");
      await get("effect=restore").first().waitFor();
      await enter("study-save");
      await get("study-status").filter({ hasText: c.saved }).waitFor();
      const stored = await page.evaluate((k) => localStorage.getItem(k), storageName);
      assert.ok(stored && !stored.includes(ticketWords(locale).hold));
      assert.equal(readNotes(stored)[0].study?.pick.turn, 7);
      await enter("study-switch");
      await get("cell=B0").filter({ hasText: "C0" }).waitFor();
      await filled(2);
      await focus("study-switch");
      await enter("fill");
      await filled(4);
      await get("risk").waitFor();
      await get("risk-change=hold").first().waitFor();
      await panel("findings");
      const [download] = await Promise.all([page.waitForEvent("download"), enter("study-export")]);
      const raw = await readFile(await download.path(), "utf8");
      assert.ok(!raw.includes(ticketWords(locale).hold));
      assert.doesNotMatch(
        raw,
        /fingerprint|key|payload|text|prompt|modelId|sessionId|approval|answerId|operationId/,
      );
      assert.equal(
        JSON.parse(raw).cells[2].criteria.find((v: { criterion: string }) => v.criterion === "hold").fail,
        1,
      );
      await enter("study-today");
      await get("study-amend").fill("5");
      await get("study-value").fill("5");
      await enter("study-fork");
      await get("grid").waitFor();
      await filled(0);
      await enter("study-history");
      await filled(4);
      await get("risk").waitFor();
      await get("cfg-preset").selectOption("trim");
      await get("cfg-level=blocked").waitFor();
      await page.locator("[data-fill]:visible:disabled").waitFor();
      await get("cfg-preset").selectOption("matched");
      await get("cfg-level=model").waitFor();
      await get("ci-mode").selectOption("quantity");
      await get("ci-quantity").fill("5");
      await page.locator("[data-fill]:visible:enabled").waitFor();
      await enter("fill");
      await get("fixed=A").waitFor();
      await page.keyboard.press("Escape");
      await focus("triage-open");
      await enter("triage-open");
      await enter("triage-restore");
      await get("study-match=true").waitFor();
      await get("grid").waitFor();
      await filled(0);
      assert.equal(await get("ci-mode").inputValue(), "restore");
      assert.deepEqual(errors, []);
    });
  assert.equal(titles.size, 5);
});
