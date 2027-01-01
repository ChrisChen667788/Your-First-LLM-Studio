import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { rules } from "./repeat-pair-fixture";
import { slot } from "@/features/agent/repeat-pair";

const entry = [
  'import {createRoot} from "react-dom/client";',
  'import {useState} from "react";',
  'import "./app/studio.css";import "./app/conversations.css";',
  'import Repeat from "./features/agent/RepeatPairDesk";',
  'import {rules,score,side,original,replacement} from "./tests/repeat-pair-fixture";',
  "function App(){const [selected,set]=useState(original);const [criteria,use]=useState(rules);const [result,judge]=useState(score);const [open,show]=useState(true);const [sample,demo]=useState(false);",
  'return <><button id="open" onClick={()=>show(true)}>Open</button><button id="sample" onClick={()=>demo(!sample)}>Practice</button>',
  '<button id="reset" onClick={()=>{set(replacement);judge(undefined);use([])}}>Reset</button>',
  '<button id="different" onClick={()=>set({...replacement,a:side("d")})}>Different</button>',
  '<button id="mark" onClick={()=>judge({...score,failed:{a:0,b:0}})}>Mark</button>',
  '{open&&<Repeat locale={location.pathname.slice(1)} sample={sample} selection={selected} rules={criteria} result={result} close={()=>show(false)} onReplace={()=>{set(replacement);judge(undefined)}} onReuse={r=>{use(r);judge(undefined);document.querySelector("#out").textContent=JSON.stringify(r)}}/>}',
  '<output id="out" hidden></output></>};createRoot(document.getElementById("root")).render(<App/>)',
].join("\n");
test("9.459 · 01–05,11–25,31–45,47–48 · reuse one original and checked criteria only", async (t) => {
  const bundle = await build({
    stdin: { contents: entry, resolveDir: process.cwd(), loader: "tsx" },
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    bundle: true,
    platform: "browser",
    outfile: "repeat.js",
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 70000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        reducedMotion: "reduce",
        serviceWorkers: "block",
        viewport: { width: 1366, height: 900 },
      });
      page.setDefaultTimeout(6000);
      child.after(() => page.close());
      const errors: string[] = [];
      const url = "http://127.0.0.1:33977/" + locale;
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (route) => {
        if (route.request().url() !== url || route.request().method() !== "GET") {
          errors.push("network");
          return route.abort();
        }
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html lang="' +
            locale +
            '"><meta charset="utf-8"><title>Fixture</title><main id="root" class="workbench"></main></html>',
        });
      });
      async function load() {
        await page.goto(url);
        for (const f of bundle.outputFiles) {
          if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
          else await page.addScriptTag({ content: f.text });
        }
      }
      await load();
      const get = (k: string) => page.locator("[data-rp-" + k + "]");
      const enter = (k: string) => get(k).press("Enter"),
        space = (k: string) => get(k).press("Space"),
        action = (id: string) => page.locator("#" + id).press("Enter");
      const stored = () => page.evaluate((k) => localStorage.getItem(k), slot);
      await get("pin").waitFor();
      labels.add(await get("heading").innerText());
      await get("goal").selectOption("routine");
      await enter("pin");
      await page.locator("[data-rp-heading]:focus").waitFor();
      await get("change=previous").waitFor();
      assert.equal(await stored(), null);
      await enter("store");
      await get("storage=empty").waitFor();
      await enter("save");
      await page.locator("[data-rp-cancel]:focus").waitFor();
      await get("exact").locator("summary").press("Enter");
      const preview = await get("preview").innerText();
      assert.doesNotMatch(preview, /NOT_AUTHORIZED|MODEL-PRIVATE|BODY-PRIVATE|ID-PRIVATE/);
      await enter("cancel");
      assert.equal(await stored(), null);
      await enter("save");
      await enter("confirm");
      await get("storage=saved").waitFor();
      assert.equal(await stored(), preview);
      await enter("replace");
      await get("change=new").waitFor();
      assert.equal(await get("reuse").isDisabled(), true);
      await space("agree");
      assert.equal(await get("reuse").isDisabled(), true);
      await space("verify");
      await get("progress=missing").waitFor();
      await checkAnalysisPanel(get("desk"), locale + "-repeat-wide");
      assert.equal(await get("overwrite").count(), 0);
      await enter("reuse");
      assert.deepEqual(JSON.parse((await page.locator("#out").textContent())!), rules);
      await action("mark");
      await get("progress=fewer").waitFor();
      assert.equal(await get("reuse").isDisabled(), true);
      await space("overwrite");
      assert.equal(await get("reuse").isDisabled(), false);
      await space("verify");
      await space("verify");
      assert.equal(await get("reuse").isDisabled(), true);
      await action("different");
      await get("mismatch").waitFor();
      assert.ok(!(await get("desk").innerText()).includes("0012"));
      assert.equal(await get("reuse").count(), 0);
      await load();
      await get("pin").waitFor();
      assert.equal(await get("storage").count(), 0);
      await action("different");
      await enter("store");
      await get("storage=mismatch").waitFor();
      assert.equal(await get("load").count(), 0);
      await action("reset");
      await enter("store");
      await get("storage=found").waitFor();
      await enter("load");
      await enter("confirm");
      await get("change=new").waitFor();
      assert.equal(await get("agree").isChecked(), false);
      await space("agree");
      await space("verify");
      await get("progress=different").waitFor();
      await enter("reuse");
      await get("progress=missing").waitFor();
      assert.deepEqual(JSON.parse((await page.locator("#out").textContent())!), rules);
      await action("mark");
      await get("progress=fewer").waitFor();
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(get("desk"), locale + "-repeat-narrow");
      await enter("clear");
      await enter("keep");
      await page.locator("[data-rp-clear]:focus").waitFor();
      await enter("clear");
      await enter("forget");
      await get("pin").waitFor();
      assert.equal(await stored(), preview);
      await action("sample");
      await get("pin").waitFor();
      assert.equal(await get("store").count(), 0);
      await enter("pin");
      await get("change=previous").waitFor();
      assert.equal(await get("store").count(), 0);
      assert.equal(await stored(), preview);
      await action("sample");
      await get("store").waitFor();
      await enter("store");
      await enter("erase");
      await enter("cancel");
      assert.equal(await stored(), preview);
      if (locale === "zh-CN") {
        await page.evaluate(
          (k) =>
            new Promise<void>((ready) => {
              void navigator.locks.request(
                k,
                () =>
                  new Promise<void>((release) => {
                    document.addEventListener("release-repeat", () => release(), { once: true });
                    ready();
                  }),
              );
            }),
          slot,
        );
        await enter("erase");
        await enter("confirm");
        await page.locator("[data-rp-confirm]:disabled").waitFor();
        await enter("cancel");
        await page.evaluate(async (k) => {
          document.dispatchEvent(new Event("release-repeat"));
          await navigator.locks.request(k, () => {});
        }, slot);
        assert.equal(await stored(), preview);
      }
      await enter("erase");
      await page.evaluate((k) => localStorage.setItem(k, "invalid"), slot);
      await enter("confirm");
      await get("storage=stale").waitFor();
      assert.equal(await stored(), "invalid");
      await enter("store");
      await get("storage=invalid").waitFor();
      await enter("erase");
      await enter("confirm");
      await get("storage=removed").waitFor();
      assert.equal(await stored(), null);
      await enter("close");
      await get("desk").waitFor({ state: "detached" });
      assert.equal(page.url(), url);
      assert.deepEqual(errors, []);
    });
  assert.equal(labels.size, APP_LOCALES.length);
});
