import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { openSession } from "./fixtures/triage-session";
import { session } from "./fixtures/basis-session";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const line = "0012 甲仓 10 kg 待核";
const distractor = "0013 乙仓 12 kg";
const ready = (el: HTMLTextAreaElement) => [
  el.selectionStart,
  el.value.slice(el.selectionStart, el.selectionEnd),
];
test("9.349 · 47–48 · jump back to exact occurrences, protect manual changes and alternate selection methods", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 180000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1440, height: 970 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(18000);
      const errors = await openSession(page, locale),
        w = session(page);
      const posts: string[] = [];
      page.on("request", (r) => {
        if (r.method() === "POST") posts.push(r.method());
      });
      await w.enter("lc-launch");
      await w.enter("lc-practice");
      const head = page.locator("[data-lc-title]:focus"),
        area = page.locator("[data-lc-area]:focus"),
        panel = w.get("lc-desk");
      await head.waitFor();
      titles.add((await head.innerText()) + (await w.get("lc-confirm").locator("..").innerText()));
      await w.space("lc-confirm");
      await w.enter("lc-demo");
      await w.space("lc-same");
      await w.details("lc-batch");
      await w.enter("lc-apply");
      await w.enter('lc-jump="0"');
      assert.deepEqual(await area.evaluate(ready), [
        "Status,Qty,ID,Unit,Group\n".length,
        "待核,10,0012,kg,甲仓",
      ]);
      await w.enter("lc-edit");
      await page.locator('[data-lc-jump="0"]:focus').waitFor();
      await w.enter("lc-undo");
      await w.get("lc-review").locator('[role="alert"]').first().waitFor();
      await w.enter("lc-undo");
      assert.equal(await w.get("lc-count=accepted").innerText(), "1");
      await w.details("lc-batch");
      await w.details("lc-effort");
      await w.get("lc-effort-field=misplaced").fill("1");
      await w.get("lc-effort-field=reread").fill("3");
      await w.details("lc-proof");
      await checkAnalysisPanel(panel, locale + "-locate");
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(panel, locale + "-locate-narrow");
      async function clear() {
        await w.enter("lc-revoke");
        await head.waitFor();
        assert.equal(await page.locator("[data-lc-review],[data-lc-area]").count(), 0);
        assert.equal(await w.get("lc-text").inputValue(), "");
      }
      async function add(text: string) {
        await w.value("lc-kind", "body");
        await w.value("lc-role", "final");
        await w.get("lc-text").fill(text);
        await w.space("lc-consent");
        await w.enter("lc-add");
        await w.get("lc-review").waitFor();
      }
      await clear();
      await w.details("lc-clues");
      await w.get("lc-clue=phrase").fill(line);
      await w.details("lc-clues");
      await add([line, line, line, " * " + line].join("\n"));
      await w.space("lc-fold");
      assert.equal(await w.get("lc-item").count(), 3);
      // Internal IDs stay stable across folding and reordering. Select the
      // third exact occurrence in the visible queue, not the third ID.
      const third = w.get("lc-item").nth(2).locator("[data-lc-jump]");
      await third.press("Enter");
      assert.deepEqual(await area.evaluate(ready), [2 * (line.length + 1), line]);
      await area.press("Escape");
      assert.ok(await third.evaluate((b) => document.activeElement === b));
      await w.space("lc-fold");
      assert.equal(await w.get("lc-item").count(), 4);
      await clear();
      if (locale === "zh-CN") {
        await page.setViewportSize({ width: 1440, height: 970 });
        for (const [label, rows, order] of [
          ["A", [line, distractor, "0014 乙仓 10 kg"], ["manual", "assisted"]],
          ["B", [distractor, line, "0014 乙仓 10 kg"], ["assisted", "manual"]],
          ["C", ["0014 乙仓 10 kg", distractor, line], ["manual", "assisted"]],
          ["D", [distractor, line], ["assisted", "manual"]],
        ] as const) {
          const body = rows.join("\n"),
            start = body.indexOf(line);
          for (const method of order) {
            await add(body);
            const t0 = performance.now();
            if (method === "manual") {
              await w.enter('lc-manual="0"');
              await area.press("Home");
              for (let i = 0; i < start; i++) await area.press("ArrowRight");
              for (let i = 0; i < line.length; i++) await area.press("Shift+ArrowRight");
            } else await w.enter('lc-jump="0"');
            assert.deepEqual(await area.evaluate(ready), [start, line]);
            if (method === "manual") await w.enter("lc-edit");
            else {
              await w.enter("lc-back");
              await w.enter('lc-accept="0"');
            }
            assert.equal(await w.get("lc-count=accepted").innerText(), "1");
            console.log(
              JSON.stringify({
                source: "synthetic-locate",
                label,
                method,
                checked: 1,
                available: rows.length,
                missed: 0,
                falseMatches: 0,
                driverMs: Math.round(performance.now() - t0),
                selectionKeys: method === "manual" ? 3 + start + line.length : 3,
                rereadRows: null,
                humanSeconds: null,
                posts: posts.length,
              }),
            );
            await clear();
          }
        }
      }
      await w.enter("lc-exit");
      await page.locator("[data-lc-launch]:focus").waitFor();
      assert.deepEqual([...errors, ...posts, ...w.send], []);
    });
  assert.equal(titles.size, APP_LOCALES.length);
});
