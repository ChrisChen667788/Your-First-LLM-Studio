import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { marker, session } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { A1, B1, B2, B3, chat } from "./fixtures/fair-case";

test("9.389–9.419 · two original exports through authorization, first attempts, blind review, costs and decision", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 120000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        serviceWorkers: "block",
        reducedMotion: "reduce",
        viewport: { width: 1440, height: 970 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(8500);
      const errors = await openSession(page, locale),
        w = session(page),
        panel = w.get("fi-desk"),
        posts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "GET") return;
        if (
          r.method() === "PUT" &&
          new URL(r.url()).pathname === "/api/agent/sessions" &&
          ![marker, "0012 甲仓", "甲仓已入账", "req-b3"].some((v) => r.postData()?.includes(v))
        )
          return;
        posts.push(r.method());
      });
      await w.enter("lc-launch");
      await w.enter("ex-open");
      for (const side of ["a", "b"]) {
        await w.enter("ex-add=" + side);
        await w
          .get("ex-file")
          .setInputFiles({
            name: "saved-" + side + ".json",
            mimeType: "application/json",
            buffer: Buffer.from(side === "a" ? chat(A1) : chat(B1, B2, B3)),
          });
        if (side === "b") await w.value("ex-attempt", "2");
        await w.value("ex-phase", side === "a" ? "first" : "later");
        await w.enter("ex-quick");
        await w.get("ex-card=" + side).waitFor();
      }
      await w.value("ex-relation", "distinct");
      await w.space("ex-verify");
      await w.enter("fi-open");
      await page.locator("[data-fi-heading]:focus").waitFor();
      await w.get("fi-need=input").waitFor();
      assert.ok(!(await panel.innerText()).includes(marker));
      for (const side of ["a", "b"]) {
        await w.enter("fi-bind=" + side);
        if (side === "a") {
          await w
            .get("fi-file")
            .setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{") });
          await page.locator("[data-fi-binder] [role=alert]:focus").waitFor();
        }
        await w.enter("fi-own");
        await w.get("fi-confirm").waitFor();
        assert.equal(await w.get("fi-record").inputValue(), side === "a" ? "0" : "2");
        await w.space("fi-complete");
        await w.space("fi-confirm");
        await w.enter("fi-link");
        await page.locator("[data-fi-bind=" + side + "]:focus").waitFor();
      }
      await w.get("fi-need=materials").waitFor();
      await w.get("fi-need=limited").waitFor();
      await w.enter("fi-bind=b");
      await w.enter("fi-cancel");
      await page.locator("[data-fi-bind=b]:focus").waitFor();
      await w.get("fi-workflow").waitFor();
      await checkAnalysisPanel(panel, locale + "-fair-input");
      await page.setViewportSize({ width: 320, height: 880 });
      await w.enter("fi-mode=equal");
      await w.get("fi-limit").fill("0");
      await w.get("fi-limit").fill("2");
      await w.get("fi-need=limited").waitFor();
      await w.enter("fi-mode=first");
      await w.value("fi-suggest", "0");
      await w.get("fi-preview").waitFor();
      assert.ok((await w.get("fi-preview").innerText()).includes(B1.content));
      await checkAnalysisPanel(panel, locale + "-fair-preview");
      await w.enter("fi-use");
      assert.equal(
        await w.get("fi-verdict").getAttribute("data-fi-verdict"),
        "same",
        await panel.innerText(),
      );
      await w.enter("fi-restore");
      await w.get("fi-need=limited").waitFor();
      await w.value("fi-suggest", "0");
      await w.enter("fi-use");
      await w.get("fi-verdict=same").waitFor();
      await w.enter("fi-share");
      const json = await w.get("fi-json").textContent();
      const href = await w.get("fi-download").getAttribute("href");
      assert.equal(decodeURIComponent(href!.split(",")[1]), json);
      assert.doesNotMatch(json!, /0012|甲仓|LOCAL_ONLY|req-|M5|M6|saved-|[0-9a-f]{64}/u);
      assert.equal(JSON.parse(json!).counts[1].failed, 1);
      await w.enter("fi-tab=blind");
      await w.enter("bp-open");
      await w.get("bp-rule").fill("0012 状态应为已确认");
      await w.enter("bp-start");
      const order: string[] = [];
      for (const round of [0, 1]) {
        for (const i of [0, 1]) {
          const suffix = '="' + i + '"';
          order.push(await w.get("bp-text" + suffix).inputValue());
          await w.enter("bp-full" + suffix);
          await w.value("bp-fact" + suffix, "fail");
          await w.value("bp-harm" + suffix, "clear");
        }
        await w.value("bp-choice", "skip");
        await w.enter("bp-lock");
        assert.equal(order.length, (round + 1) * 2);
      }
      assert.deepEqual(order.slice(0, 2), order.slice(2).reverse());
      assert.ok(order.includes(B1.content) && !order.includes(B3.content));
      await w.enter("bp-apply");
      await w.get("bp-remove").waitFor();
      await w.enter("fi-tab=effort");
      await w.get("ep-input=deadline").fill("10");
      await w.get("ep-input=requests").fill("2");
      await w.get("ep-input=interactions").fill("1");
      await w.details("ep-record");
      await w.space("ep-confirm=a");
      await w.space("ep-confirm=b");
      await w.enter("fi-tab=choice");
      await w.get("cp-preview").waitFor();
      await w.space("cp-confirm");
      await w.enter("cp-add");
      await w.get("cp-verdict").waitFor();
      await checkAnalysisPanel(w.get("cp-desk"), locale + "-fair-choice");
      await w.enter("fi-drop=b");
      await w.get("fi-need=input").waitFor();
      assert.equal(
        await page.locator("[data-fi-download],[data-fi-suggest],[data-cp-verdict],[data-bp-remove]").count(),
        0,
      );
      assert.equal(await w.get("ex-card").count(), 2);
      await w.enter("fi-close");
      await page.locator("[data-fi-open]:focus").waitFor();
      assert.deepEqual([...posts, ...w.send, ...errors], []);
    });
});
