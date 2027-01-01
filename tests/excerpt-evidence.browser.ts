import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import test from "node:test";
import assert from "node:assert/strict";
import { APP_LOCALES } from "@/lib/i18n";
import { localKey, readJournal } from "@/features/agent/return-check-ledger";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.377 · private task supplements in an isolated browser with synthetic IDs", async (t) => {
  const source = await build({
    stdin: {
      contents: `import {createRoot} from "react-dom/client";
      import ReturnCheckDesk from "./features/agent/ReturnCheckDesk";
      const locale=location.pathname.slice(1);
      createRoot(document.getElementById("app")).render(<ReturnCheckDesk
        locale={locale} sample={false} supplement={{token:"a".repeat(64),regions:3,gaps:2,sameAttempt:true,matched:true}}/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "evidence.js",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 320, height: 875 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      child.after(() => page.close());
      const failures: string[] = [];
      page.setDefaultTimeout(15000);
      page.on("pageerror", (e) => failures.push(e.message));
      const target = "http://127.0.0.1:33977/" + locale;
      await page.route("**/*", (r) => {
        if (r.request().url() !== target || r.request().method() !== "GET") {
          failures.push("unexpected request");
          return r.abort();
        }
        return r.fulfill({ contentType: "text/html", body: '<meta charset="utf-8"><main id="app"></main>' });
      });
      await page.goto(target);
      for (const asset of source.outputFiles) {
        if (asset.path.endsWith(".css")) await page.addStyleTag({ content: asset.text });
        if (asset.path.endsWith(".js")) await page.addScriptTag({ content: asset.text });
      }
      const get = (k: string) => page.locator("[data-rc-" + k + "]");
      const enter = (k: string) => get(k).press("Enter");
      await get("option=forecast").selectOption("some");
      await enter("freeze");
      const frozen = await get("frozen").innerText();
      await get("option=use").selectOption("rollback");
      assert.ok(await get("link").isDisabled());
      await get("cost=prepare").fill("-1");
      assert.ok(await get("link-confirm").isDisabled());
      await get("cost=prepare").fill("0");
      await get("link-confirm").press("Space");
      await get("cost=correct").fill("2");
      assert.ok(await get("link").isDisabled());
      await get("link-confirm").press("Space");
      await checkAnalysisPanel(get("evidence"), locale + "-evidence-component-narrow");
      await enter("link");
      await get("linked").waitFor();
      assert.equal(await get("option=use").inputValue(), "rollback");
      assert.equal(await get("frozen").innerText(), frozen);
      assert.equal(await get("recorded=prepare").innerText(), "0");
      assert.equal(await get("recorded=check").innerText(), "—");
      assert.equal(await get("deliveries").innerText(), "1");
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), localKey), null);
      await enter("apply");
      await enter("page=new");
      await enter("freeze");
      await get("duplicate").waitFor();
      assert.equal(await get("link").count(), 0);
      await enter("duplicate");
      assert.equal(await get("task").inputValue(), "1.1.1");
      await enter("edit-link");
      await get("cost=check").fill("4");
      await get("link-confirm").press("Space");
      await enter("link");
      assert.equal(await get("recorded=check").innerText(), "4");
      assert.equal(await get("deliveries").innerText(), "1");
      await enter("page=archive");
      await enter("save");
      await page.waitForFunction((k) => localStorage.getItem(k)?.includes('"evidence"'), localKey);
      await enter("page=review");
      await enter("unlink");
      await enter("unlink-cancel");
      assert.equal(await get("linked").count(), 1);
      await enter("unlink");
      await enter("unlink");
      await get("linked").waitFor({ state: "detached" });
      const raw = await page.evaluate((k) => localStorage.getItem(k), localKey);
      assert.doesNotMatch(raw!, /evidence|aaaaaa/);
      const journal = readJournal(raw!, false);
      const [one, two] = journal.chances[0].tasks;
      assert.equal(one.planned, "some");
      assert.equal(one.actual!.use, "rollback");
      assert.equal(two.number, 2);
      assert.equal(await get("undo").count(), 0);
      assert.deepEqual(failures, []);
    });
});
