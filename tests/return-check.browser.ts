import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { localKey, readJournal } from "@/features/agent/return-check-ledger";
import { openLocator } from "./fixtures/open-locator";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.369 · 47–48 · freeze a prediction, distinguish rollback and recover an anonymous practice book locally", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 210000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1440, height: 970 },
        reducedMotion: "reduce",
        serviceWorkers: "block",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(35000);
      const { w, errors } = await openLocator(page, locale);
      const posts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posts.push("POST");
      });
      // A personal record must remain untouched by a practice session.
      await page.evaluate((k) => localStorage.setItem(k, "PERSONAL_ONLY"), localKey);
      if (locale === "zh-CN") {
        await w.enter("lc-trial");
        await w.enter("tp-demo");
        await page.locator("[data-tp-locked]:focus").waitFor();
        await w.enter("tp-analyze");
        await w.get("tp-verdict=candidate").waitFor();
      }
      await w.enter("lc-return");
      const panel = w.get("rc-root");
      await panel.waitFor();
      titles.add(await w.get("rc-heading").innerText());
      if (locale === "zh-CN") {
        assert.equal(await w.get("rc-count=paired").innerText(), "6");
        await w.space("rc-use");
      } else await w.get("rc-manual").waitFor();
      await w.space("rc-independent");
      await w.value("rc-option=forecast", "all");
      await w.get("rc-field=budget").fill("0");
      await w.enter("rc-freeze");
      const focused = page.locator("[data-rc-heading]:focus");
      await focused.waitFor();
      assert.equal(await w.get("rc-task").inputValue(), "1.1.1");
      assert.equal(await w.get("rc-n=later").innerText(), "1");
      await w.value("rc-option=use", "rollback");
      await w.value("rc-option=environment", "changed");
      await w.value("rc-option=harm", "no");
      await w.get("rc-field=seconds").fill("12");
      await w.enter("rc-apply");
      await focused.waitFor();
      await w.get("rc-outcome=rollback").waitFor();
      await w.get("rc-signal=rollback").waitFor();
      if (locale === "zh-CN") await checkAnalysisPanel(panel, locale + "-return-check");
      await page.setViewportSize({ width: 320, height: 890 });
      await page.evaluate(
        () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
      );
      await checkAnalysisPanel(panel, locale + "-return-check-narrow");
      await w.enter("rc-undo");
      await focused.waitFor();
      await w.get("rc-outcome").waitFor({ state: "detached" });
      assert.equal(await w.get("rc-option=use").inputValue(), "");
      await w.enter("rc-page=returns");
      await w.value("rc-option=visit", "self");
      assert.equal(await w.get("rc-confirm").count(), 0);
      await w.enter("rc-visit");
      assert.equal(await w.get("rc-visits=unconfirmed").innerText(), "1");
      assert.equal(await w.get("rc-rate").count(), 0);
      await w.enter("rc-page=archive");
      assert.equal(await w.get("rc-save").count(), 0);
      if (locale === "zh-CN") {
        const [download] = await Promise.all([page.waitForEvent("download"), w.enter("rc-download")]);
        const bytes = await readFile(await download.path());
        const raw = bytes.toString("utf8");
        assert.doesNotMatch(raw, /甲仓|0012|PERSONAL_ONLY|\.csv|PRIVATE|\.tsv/);
        const saved = readJournal(raw, true);
        assert.equal(saved.chances[0].tasks[0].summary?.paired, 6);
        await w.enter("rc-erase");
        await w.enter("rc-clear");
        await focused.waitFor();
        assert.equal(await w.get("rc-n=later").innerText(), "0");
        assert.equal(await w.get("rc-undo").count(), 0);
        await w.enter("rc-page=archive");
        const upload = () =>
          w
            .get("rc-file")
            .setInputFiles({ name: "practice.json", mimeType: "application/json", buffer: bytes });
        await upload();
        await w.enter("rc-cancel");
        assert.equal(await w.get("rc-n=later").innerText(), "0");
        await upload();
        await w.enter("rc-merge");
        await w.get("rc-task").waitFor();
        assert.equal(await w.get("rc-task").inputValue(), "1.1.1");
        await w.enter("rc-undo");
        await w.get("rc-task").waitFor({ state: "detached" });
      }
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), localKey), "PERSONAL_ONLY");
      assert.deepEqual([...w.send, ...posts, ...errors], []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
