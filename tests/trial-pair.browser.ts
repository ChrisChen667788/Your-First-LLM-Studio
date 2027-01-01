import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openLocator } from "./fixtures/open-locator";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.359 · 47–48 · counterbalanced row-position retests, one-sided gap and stop without generation", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const headings = new Set<string>();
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
      await w.enter("lc-trial");
      const heading = page.locator("[data-tp-heading]:focus");
      await heading.waitFor();
      headings.add(await heading.innerText());
      await w.enter("tp-demo");
      await page.locator("[data-tp-locked]:focus").waitFor();
      const input = w.get("tp-data");
      const source = await input.inputValue();
      const rows = source.split("\n");
      assert.equal(rows.length, 13);
      await w.enter("tp-analyze");
      await page.locator("[data-tp-result]:focus").waitFor();
      await w.get("tp-verdict=candidate").waitFor();
      await w.get("tp-reason=leftMiddle").waitFor();
      const panel = w.get("tp-desk");
      if (locale === "zh-CN") await checkAnalysisPanel(panel, locale + "-trial-pair");
      // The sole omitted observation must be the only new request in the plan.
      const partial = rows.filter((l) => !l.startsWith("middle-2-B\t")).join("\n");
      await input.fill(partial);
      await w.get("tp-report").waitFor({ state: "detached" });
      await w.enter("tp-analyze");
      await w.get("tp-verdict=insufficient").waitFor();
      assert.equal(await w.get("tp-allocated").innerText(), "1");
      await w.get("tp-budget").fill("0");
      await w.get("tp-allocated").filter({ hasText: /^0$/ }).waitFor();
      await w.get("tp-budget").fill("1");
      await w.get("tp-allocated").filter({ hasText: /^1$/ }).waitFor();
      await page.setViewportSize({ width: 320, height: 890 });
      await checkAnalysisPanel(panel, locale + "-trial-pair-narrow");
      const stopped = source.replace(/(middle-2-B\t.*)\tok\n/, "$1\tforbidden\n");
      assert.notEqual(stopped, source);
      await input.fill(stopped);
      await w.enter("tp-analyze");
      await w.get("tp-reason=prohibited").waitFor();
      assert.equal(await w.get("tp-allocated").innerText(), "0");
      await w.enter("tp-reset");
      await page.locator("[data-tp-cancel]:focus").waitFor();
      await w.enter("tp-cancel");
      await page.locator("[data-tp-reset]:focus").waitFor();
      assert.equal(await input.inputValue(), stopped);
      await w.enter("tp-reset");
      await w.enter("tp-erase");
      await heading.waitFor();
      assert.equal(await w.get("tp-rows").inputValue(), "");
      assert.equal(await page.locator("[data-tp-report],[data-tp-data]").count(), 0);
      if (locale === "zh-CN") {
        await w.get("tp-rows").fill("甲乙 0012 12");
        await w.value("tp-target", "0012");
        for (const key of ["A", "B", "evidence", "settings"])
          await w.get("tp-field=" + key).fill("local-" + key);
        assert.ok(await w.get("tp-lock").isDisabled());
        await w.space("tp-confirm");
        await w.enter("tp-lock");
        await w.details("tp-add");
        await w.get("tp-request").fill("local-receipt");
        await w.value("tp-source", "prefix");
        await w.value("tp-grade", "ok");
        await w.space("tp-known");
        await w.enter("tp-append");
        const one = await input.inputValue();
        assert.match(one, /local-receipt\tprefix\tok/);
        await input.fill(one.replace("local-evidence", "unmatched"));
        await w.enter("tp-analyze");
        await w.enter("tp-issue=evidence");
        await page.locator("[data-tp-data]:focus").waitFor();
        assert.equal(
          await input.evaluate((n: HTMLTextAreaElement) => n.value.slice(n.selectionStart, n.selectionEnd)),
          (await input.inputValue()).split("\n")[1],
        );
      }
      assert.deepEqual([...w.send, ...posts, ...errors], []);
      console.log(
        JSON.stringify({
          source: "synthetic-row-position",
          locale,
          all: rows.length - 1,
          partial: 1,
          stopped: 0,
          requests: posts.length,
          humanSeconds: null,
        }),
      );
    });
  assert.equal(headings.size, APP_LOCALES.length);
});
