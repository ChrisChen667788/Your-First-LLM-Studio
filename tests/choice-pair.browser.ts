import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import test from "node:test";
import assert from "node:assert/strict";
import { APP_LOCALES } from "@/lib/i18n";
import { localKeys } from "@/features/agent/choice-pair-store";
import type { ChoicePairProps } from "@/features/agent/fair-workflow";
import { key, pair } from "./choice-pair-fixture";
import { readFile } from "node:fs/promises";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.419 · multi-task switch choices in an isolated browser with synthetic IDs", async (t) => {
  const source = await build({
    stdin: {
      contents: `import "./app/studio.css"; import "./app/conversations.css"; import {flushSync} from "react-dom"; import {createRoot} from "react-dom/client";
      import Panel from "./features/agent/ChoicePairDesk";
        const root=createRoot(document.getElementById("app"));
        window.present=(props)=>flushSync(()=>root.render(<Panel {...props}/>));`,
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
      const context = await browser.newContext({
        locale,
        viewport: { width: 320, height: 875 },
        serviceWorkers: "block",
        reducedMotion: "reduce",
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
      });
      const page = await context.newPage();
      child.after(() => context.close());
      const failures: string[] = [];
      page.setDefaultTimeout(9000);
      page.on("pageerror", (e) => failures.push(e.message));
      const target = "http://127.0.0.1:33975/" + locale;
      await page.route("**/*", (r) => {
        if (r.request().url() !== target || r.request().method() !== "GET") {
          failures.push("unexpected request");
          return r.abort();
        }
        return r.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><style>main{max-width:880px;margin:auto}*,*::before,*::after{box-sizing:border-box}button,select,input{font:inherit}</style><main class="workbench" id="app"></main>',
        });
      });
      const reopen = async () => {
        await page.goto(target);
        for (const asset of source.outputFiles) {
          if (asset.path.endsWith(".css")) await page.addStyleTag({ content: asset.text });
          if (asset.path.endsWith(".js")) await page.addScriptTag({ content: asset.text });
        }
      };
      await reopen();
      const get = (k: string) => page.locator("[data-cp-" + k + "]");
      const enter = (k: string) => get(k).press("Enter");
      const space = (k: string) => get(k).press("Space");
      const focus = (k: string) => get(k).evaluate((el) => el === document.activeElement);
      const present = async (p: ChoicePairProps) => {
        await page.evaluate(
          (props) => (window as unknown as { present: (p: ChoicePairProps) => void }).present(props),
          { ...p, locale },
        );
      };
      const add = async (n: number, mode: "first" | "delivery") => {
        await present(pair(n, mode, n === 1));
        await get("confirm").waitFor();
        assert.ok(await get("add").isDisabled());
        if (n > 1 && mode === "first") {
          await space("confirm");
          await get("kind").selectOption("routine");
          assert.ok(await get("add").isDisabled());
        }
        if (mode === "delivery") assert.ok(await get("kind").isDisabled());
        await space("confirm");
        await enter("add");
        await get("state=same").waitFor();
        assert.ok(await focus("title"));
      };
      await add(1, "first");
      await get("verdict=insufficient").waitFor();
      await enter('go="0"');
      assert.ok(await focus('job="0"'));
      await enter('return="0"');
      assert.ok(await focus('go="0"'));
      await add(1, "delivery");
      for (const n of [2, 3]) {
        await add(n, "first");
        await add(n, "delivery");
      }
      await get("verdict=consider").waitFor();
      assert.equal(await get("job").count(), 3);
      await enter('remove="1"');
      await get("verdict=insufficient").waitFor();
      await enter("undo");
      await get("verdict=consider").waitFor();
      await get("share").locator("summary").press("Enter");
      const json = await get("json").innerText();
      assert.doesNotMatch(json, /[0-9a-f]{64}/);
      assert.equal(JSON.parse(json).pivotal, 3);
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 5000 }), enter("download")]);
      assert.equal(await readFile(await file.path(), "utf8"), json);
      const danger = pair(3, "delivery", false);
      danger.context.risk.b = true;
      await present(danger);
      await get("verdict=pause").waitFor();
      assert.equal(await get("download").count(), 0);
      await space("confirm");
      assert.ok(await get("add").isDisabled());
      await space("replace");
      await enter("abort");
      assert.ok(await get("add").isDisabled());
      await space("confirm");
      await space("replace");
      await enter("add");
      await get("state=same").waitFor();
      await get("verdict=pause").waitFor();
      await get("store").locator("summary").press("Enter");
      await get('job="2"').locator("summary").press("Enter");
      await checkAnalysisPanel(get("desk"), locale + "-choice-narrow");
      await page.setViewportSize({ width: 1440, height: 960 });
      await checkAnalysisPanel(get("desk"), locale + "-choice-wide");
      assert.equal(await page.evaluate(() => localStorage.length), 0);
      await get("daily").selectOption("3");
      for (const scope of ["book", "rules"] as const) {
        await enter("save=" + scope);
        await page.waitForFunction((k) => !!localStorage.getItem(k), localKeys[scope]);
      }
      assert.doesNotMatch(
        (await page.evaluate((k) => localStorage.getItem(k), localKeys.rules))!,
        /[0-9a-f]{64}/,
      );
      await reopen();
      await present(danger);
      assert.equal(await get("job").count(), 0);
      await get("store").locator("summary").press("Enter");
      await enter("inspect=book");
      await enter("load=book");
      await enter("apply=book");
      await get("verdict=pause").waitFor();
      assert.equal(await get("job").count(), 3);
      if (locale === "en") {
        const peer = await page.context().newPage();
        await peer.route("**/*", (route) =>
          route.request().url() === target
            ? route.fulfill({ contentType: "text/html", body: "<main>Peer</main>" })
            : route.abort(),
        );
        await peer.goto(target);
        await enter("erase=book");
        await peer.evaluate((k) => {
          const v = JSON.parse(localStorage.getItem(k)!);
          v.rules.daily = 5;
          localStorage.setItem(k, JSON.stringify(v));
        }, localKeys.book);
        await get("apply=book").waitFor({ state: "detached" });
        assert.ok(await get("save=book").isDisabled());
        await enter("inspect=book");
        await enter("load=book");
        await enter("apply=book");
        assert.equal(await get("daily").inputValue(), "5");
        await peer.close();
      }
      await enter("clear");
      const changed = pair();
      changed.context.candidateToken = key(12345);
      await present(changed);
      await enter("inspect=book");
      await get("notice=book").waitFor();
      assert.ok(await get("load=book").isDisabled());
      await enter("inspect=rules");
      await enter("load=rules");
      await enter("apply=rules");
      assert.equal(await get("job").count(), 0);
      assert.equal(await get("daily").inputValue(), "3");
      for (const scope of ["book", "rules"] as const) {
        await enter("erase=" + scope);
        await enter("apply=" + scope);
        await page.waitForFunction((k) => localStorage.getItem(k) === null, localKeys[scope]);
      }
      changed.context.sample = true;
      await present(changed);
      await get("store").waitFor({ state: "detached" });
      await space("confirm");
      await enter("add");
      await get("state=same").waitFor();
      assert.equal(await page.evaluate(() => localStorage.length), 0);
      assert.deepEqual(failures, []);
    });
});
