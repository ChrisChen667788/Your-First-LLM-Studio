import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { factWords } from "@/features/agent/fact-pair-copy";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.449 · review original passages, commit a risk, edit and undo in five locales", async (t) => {
  const entry = [
    'import {createRoot} from "react-dom/client";',
    'import {useState} from "react";',
    'import "./app/studio.css";',
    'import "./app/conversations.css";',
    'import FactPairDesk from "./features/agent/FactPairDesk";',
    "function Test(){const [r,save]=useState([]),[out,report]=useState(),[show,toggle]=useState(true),[v,set]=useState(false),[lang,change]=useState(location.pathname.slice(1));",
    'const answers={a:"0012 · 12 kg · 已入账",b:v?"0012":"10012 · 21 kg。旧稿 12 kg。已付款。已付款。<img src=/leak>"};',
    'return <><button id="show" onClick={()=>toggle(true)}>Open</button><button id="replace" onClick={()=>set(true)}>Replace</button><button id="lang" onClick={()=>change(lang==="en"?"ko":"en")}>Language</button>',
    "<div hidden={!show}><FactPairDesk locale={lang} sample={false} answers={answers} rules={r} onRules={save} onResult={report} close={()=>toggle(false)}/></div>",
    '<output id="out">{JSON.stringify(out??null)}</output></>}',
    'createRoot(document.getElementById("app")).render(<Test/>);',
  ].join("\n");
  const bundle = await build({
    stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() },
    platform: "browser",
    format: "iife",
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "fact-pair.js",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 90000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1366, height: 900 },
        colorScheme: ["ja", "ko"].includes(locale) ? "dark" : "light",
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(6500);
      const url = "http://127.0.0.1:34991/" + locale,
        problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      page.on("console", (msg) => {
        if (msg.text().includes("0012") || msg.text().includes("已付款")) problems.push("logged");
      });
      await page.route("**/*", (route) => {
        if (route.request().url() !== url || route.request().method() !== "GET") {
          problems.push("network");
          return route.abort();
        }
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html lang="' +
            locale +
            '"><meta charset="utf-8"><title>Check</title><main id="app" class="workbench"></main></html>',
        });
      });
      await page.goto(url);
      for (const f of bundle.outputFiles)
        if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
        else await page.addScriptTag({ content: f.text });
      const get = (k: string) => page.locator("[data-fp-" + k + "]"),
        enter = (k: string) => get(k).press("Enter"),
        result = async () => JSON.parse(await page.locator("#out").innerText());
      const w = factWords(locale);
      assert.equal(await result(), null);
      await enter("add");
      await page.locator("[data-fp-value]:focus").waitFor();
      await get("value").fill("0012");
      await enter("add");
      await page.locator("[data-fp-heading]:focus").waitFor();
      assert.match(await get("side=b").innerText(), new RegExp(w.labels.inside));
      await enter("mark=a-pass");
      await enter("mark=b-unknown");
      assert.equal((await result()).confirmed, 1);
      assert.equal((await result()).unknown, 1);
      await get("kind").selectOption("quantity");
      await get("value").fill("12.00");
      await enter("add");
      await page.locator("[data-fp-unit]:focus").waitFor();
      await get("unit").fill("kg");
      await enter("add");
      assert.equal(await get("match=b").textContent(), "21 kg");
      await enter("next=b");
      await enter("full=b");
      await page.locator("[data-fp-text=b]:focus").waitFor();
      assert.equal(
        await get("text=b").evaluate((e: HTMLTextAreaElement) =>
          e.value.slice(e.selectionStart, e.selectionEnd),
        ),
        "12 kg",
      );
      await enter("full=b");
      await enter("mark=a-pass");
      await enter("mark=b-fail");
      assert.equal((await result()).failed.b, 1);
      assert.equal((await result()).risk.b, false);
      await enter("prev=b");
      await enter("anchor=b");
      assert.equal(await get("match=b").textContent(), "12 kg");
      await checkAnalysisPanel(get("desk"), locale + "-fact-wide");
      await page.setViewportSize({ width: 320, height: 880 });
      await get("kind").selectOption("forbid");
      assert.equal(await get("unit").count(), 0);
      await get("value").fill("已付款");
      await enter("add");
      await enter("mark=a-pass");
      await enter("mark=b-fail");
      const risk = await result();
      assert.equal(risk.risk.b, true);
      assert.equal(risk.total, 6);
      assert.equal(risk.failed.b, 2);
      assert.doesNotMatch(JSON.stringify(risk), /0012|已付款|kg/);
      await enter("close");
      assert.deepEqual(await result(), risk);
      await page.locator("#show").press("Enter");
      await get("risk=b").waitFor();
      await checkAnalysisPanel(get("desk"), locale + "-fact-narrow");
      const aBox = await get("side=a").boundingBox(),
        bBox = await get("side=b").boundingBox();
      assert.ok(aBox && bBox && bBox.y >= aBox.y + aBox.height, "stack cards at narrow widths");
      await get("value").fill("unfinished");
      await enter("edit");
      await get("value").fill("A".repeat(120));
      await enter("cancel");
      await page.locator("[data-fp-edit]:focus").waitFor();
      assert.equal(await get("value").inputValue(), "unfinished");
      assert.deepEqual(await result(), risk);
      await enter("edit");
      await get("value").fill("A".repeat(120));
      await enter("add");
      assert.equal((await result()).risk.b, false);
      assert.equal((await result()).failed.b, 1);
      await checkAnalysisPanel(get("desk"), locale + "-fact-long");
      await enter("undo");
      assert.deepEqual(await result(), risk);
      await enter("remove");
      await enter("keep");
      assert.deepEqual(await result(), risk);
      await enter("remove");
      await enter("delete");
      assert.equal((await result()).total, 4);
      await enter("undo");
      assert.deepEqual(await result(), risk);
      await page.locator("#lang").press("Enter");
      assert.deepEqual(await result(), risk);
      await page.locator("#replace").press("Enter");
      assert.equal(await result(), null);
      assert.equal(await page.locator("img").count(), 0);
      assert.equal(page.url(), url);
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      assert.deepEqual(problems, []);
    });
});
