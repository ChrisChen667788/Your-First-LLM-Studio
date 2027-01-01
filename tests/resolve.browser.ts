import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { marker, session } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { A1, B1, chat, attempt } from "./fixtures/fair-case";

test("9.429–9.459 · paste, check a must-have, replace only B, re-authorize and return from guidance", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 145000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        serviceWorkers: "block",
        reducedMotion: "reduce",
        viewport: { width: 1320, height: 924 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(9000);
      const errors = await openSession(page, locale),
        w = session(page),
        posts: string[] = [];
      const a = "旧答 " + marker + " · 0012 12 kg",
        b = "新答 " + marker + " · 0012 21 kg";
      page.on("request", (r) => {
        if (
          r.method() !== "GET" &&
          !(r.method() === "PUT" && new URL(r.url()).pathname === "/api/agent/sessions")
        )
          posts.push(r.method());
      });
      await w.enter("lc-launch");
      await w.enter("ex-open");
      await w.enter("sp-open");
      await w.get("sp-text=a").fill(a);
      await w.enter("ex-close");
      await w.enter("sp-open");
      await page.locator("[data-sp-cancel]:focus").waitFor();
      await w.enter("sp-cancel");
      assert.equal(await w.get("sp-text=a").inputValue(), a);
      await w.get("sp-text=b").fill(b);
      for (const k of ["a", "b"]) {
        await w.get("sp-model=" + k).fill(k === "a" ? "Model-A" : "Model-B");
        await w.value("sp-phase=" + k, "first");
      }
      await w.enter("sp-review");
      await w.space("sp-allow=a");
      await w.space("sp-allow=b");
      await w.enter("sp-use");
      await w.get("ex-card=b").waitFor();
      assert.equal(await w.get("ex-delivery=a").textContent(), a);
      assert.equal(await w.get("ex-verify").isChecked(), false);
      await w.enter("pt-open=fact");
      await w.value("fp-kind", "quantity");
      await w.get("fp-value").fill("12");
      await w.get("fp-unit").fill("kg");
      if (!(await w.get("fp-required").isChecked())) await w.space("fp-required");
      await w.enter("fp-add");
      await w.enter("fp-mark=a-pass");
      await w.enter("fp-mark=b-fail");
      await w.get("pt-stop").waitFor();
      await w.enter("fp-close");
      await w.enter("fi-open");
      await w.enter("rs-open");
      await w.get("rs-stop").waitFor();
      assert.equal(await w.get("rs-skip").count(), 0);
      await w.enter("fi-close");
      await w.enter("pt-open=repeat");
      await w.enter("rp-pin");
      await w.enter("rp-replace");
      await w.enter("ex-cancel");
      await page.locator("[data-rp-replace]:focus").waitFor();
      await w.enter("rp-replace");
      await w.get("ex-file").setInputFiles({
        name: "c.json",
        mimeType: "application/json",
        buffer: Buffer.from(chat(attempt("Model-C", 1, { content: "0012 12 kg" }))),
      });
      await w.value("ex-phase", "first");
      await w.enter("ex-quick");
      await w.get("rp-agree").waitFor();
      assert.equal(await w.get("pt-stop").count(), 0);
      assert.equal(await w.get("ex-delivery=a").textContent(), a);
      await w.enter("pt-open=fact");
      await w.get("fp-kind").waitFor();
      assert.equal(await w.get("fp-mark=b-pass").count(), 0);
      await w.enter("pt-open=repeat");
      await w.space("rp-agree");
      await w.space("rp-verify");
      if (await w.get("rp-overwrite").count()) await w.space("rp-overwrite");
      await w.enter("rp-reuse");
      await w.get("fp-mark=b-pass").waitFor();
      assert.equal(await w.get("fp-risk=b").count(), 0);
      await w.enter("fi-open");
      await w.enter("rs-open");
      await w.get("rs-gaps").locator("summary").press("Enter");
      await w.get("rs-gap=fact").waitFor();
      await w.enter("fi-close");
      await w.enter("fp-mark=b-pass");
      await w.enter("fp-mark=a-pass");
      await checkAnalysisPanel(w.get("pt-tools"), locale + "-resolve-reuse");
      await w.enter("ex-clear");
      for (const side of ["a", "b"]) {
        await w.enter("ex-add=" + side);
        await w.get("ex-file").setInputFiles({
          name: side + ".json",
          mimeType: "application/json",
          buffer: Buffer.from(chat(side === "a" ? A1 : B1)),
        });
        await w.value("ex-phase", "first");
        await w.enter("ex-quick");
      }
      await w.value("ex-relation", "distinct");
      await w.space("ex-verify");
      await w.enter("fi-open");
      await w.enter("rs-open");
      await w.get('rs-preview="0"').waitFor();
      const panel = w.get("rs-desk");
      const previews = await w
        .get("rs-preview")
        .evaluateAll((nodes) => nodes.map((n) => n.getAttribute("aria-label")));
      assert.equal(previews.length, 4);
      assert.equal(new Set(previews).size, 4);
      await w.space("rs-local");
      await w.get("rs-blocked").waitFor();
      await w.space("rs-local");
      await w.enter('rs-preview="0"');
      await w.enter("rs-cancel");
      await page.locator("[data-rs-title]:focus").waitFor();
      await w.enter('rs-preview="0"');
      await w.enter("rs-skip");
      await w.enter("rs-undo");
      await w.enter('rs-preview="0"');
      // On macOS, WebKit's full keyboard navigation includes buttons with Option+Tab.
      const tab = process.platform === "darwin" && browser.browserType() === webkit ? "Alt+Tab" : "Tab";
      await page.keyboard.press(tab);
      await page.locator("[data-rs-go]:focus").waitFor();
      await checkAnalysisPanel(panel, locale + "-resolve-plan");
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(panel, locale + "-resolve-narrow");
      await w.enter("rs-go");
      await w.get("fi-binder=a").waitFor();
      await w.enter("fi-cancel");
      assert.equal(await w.get("fi-drop").count(), 0);
      for (const k of ["a", "b"]) {
        await w.enter('rs-preview="0"');
        await w.enter("rs-go");
        await w.get("fi-binder=" + k).waitFor();
        await w.enter("fi-own");
        await w.space("fi-complete");
        await w.space("fi-confirm");
        await w.enter("fi-link");
        await w.get("rs-delta").waitFor();
      }
      await w.get("fi-verdict=same").waitFor();
      await w.enter('rs-preview="0"');
      await w.enter("rs-go");
      await page.locator("[data-bp-open]:focus").waitFor();
      await w.enter("bp-open");
      await w.get("bp-dialog").waitFor();
      assert.equal(await w.get("rs-desk").count(), 0);
      await w.enter("bp-close");
      await w.enter("rs-return");
      await page.locator("[data-rs-title]:focus").waitFor();
      await w.enter("rs-close");
      await page.locator("[data-rs-open]:focus").waitFor();
      assert.equal(await w.get("fi-drop").count(), 2);
      assert.equal(await w.get("fi-verdict=same").count(), 1);
      const traces = await page.evaluate(() =>
        JSON.stringify([location.href, history.state, localStorage, sessionStorage]),
      );
      assert.ok(!traces.includes(marker) && !traces.includes("Model-C") && !traces.includes("21 kg"));
      assert.deepEqual([...errors, ...posts, ...w.send], []);
    });
});
