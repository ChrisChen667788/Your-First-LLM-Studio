import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { blindWords } from "@/features/agent/blind-pair-copy";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const entry = [
  'import {createRoot} from "react-dom/client";',
  'import {useState} from "react";',
  'import "./app/studio.css";',
  'import "./app/conversations.css";',
  'import BlindPairDesk from "./features/agent/BlindPairDesk";',
  'const env={ordinal:1,branches:1,visible:1,status:"success",selected:true,edited:false,clarifications:0};',
  'const base={caseToken:"C".repeat(64),candidateToken:"S".repeat(64),mode:"first",sample:false,limit:1,complete:{a:true,b:true},comparability:"same",risk:{a:false,b:false},attempts:{a:[env],b:[env]}};',
  'const answers={a:"甲仓 0012 待核",b:"甲仓 0012 已确认"};',
  'function Test(){const [out,report]=useState([]),[token,select]=useState("A".repeat(64));',
  'return <><button id="outside" onClick={()=>select("B".repeat(64))}>Fixture</button>',
  '<BlindPairDesk locale={location.pathname.slice(1)} context={{...base,token}} answers={answers} models={{a:"model-secret-a",b:"model-secret-b"}} onResult={v=>report(prev=>[...prev,v??null])}/>',
  '<output id="receipts">{JSON.stringify(out)}</output></>}',
  'createRoot(document.getElementById("app")).render(<Test/>);',
].join("\n");
test("9.399 · 01–05,10–19,25–32,37–48 · anonymous order, aligned evidence and one withdrawal in five languages", async (t) => {
  const bundle = await build({
    stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() },
    platform: "browser",
    format: "iife",
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "blind-pair.js",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 90000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1366, height: 900 },
        colorScheme: ["ko", "ja"].includes(locale) ? "dark" : "light",
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(8000);
      const url = "http://127.0.0.1:33991/" + locale,
        errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.route("**/*", (route) => {
        if (route.request().url() !== url || route.request().method() !== "GET") {
          errors.push("unexpected network");
          return route.abort();
        }
        return route.fulfill({
          contentType: "text/html",
          body:
            '<!doctype html><html lang="' +
            locale +
            '"><meta charset="utf-8"><title>Blind review</title><main id="app" class="workbench"></main></html>',
        });
      });
      await page.goto(url);
      for (const f of bundle.outputFiles) {
        if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
        else await page.addScriptTag({ content: f.text });
      }
      const get = (key: string) => page.locator("[data-bp-" + key + "]"),
        enter = (key: string) => get(key).press("Enter");
      const result = async () => JSON.parse(await page.locator("#receipts").innerText());
      const w = blindWords(locale);
      await enter("open");
      await page.locator("[data-bp-heading]:focus").waitFor();
      await page.keyboard.press("Tab");
      // WebKit on macOS can skip buttons when Full Keyboard Access is off.
      await page.locator("[data-bp-close]:focus, [data-bp-goal]:focus").waitFor();
      await page.locator("#outside").evaluate((b: HTMLButtonElement) => b.focus());
      assert.equal(await page.locator("#outside:focus").count(), 0);
      assert.equal(
        await get("dialog").evaluate((el) =>
          getComputedStyle(el, "::backdrop").backgroundColor.startsWith("rgb("),
        ),
        true,
      );
      await enter("start");
      await page.locator("[data-bp-rule]:focus").waitFor();
      await get("rule").fill("甲仓 0012 应为已确认");
      await get("template").locator("summary").press("Enter");
      assert.doesNotMatch(await get("json").inputValue(), /0012/);
      await get("paste").fill('{"goal":"format","note":"private"}');
      await enter("load");
      await page.locator("[data-bp-paste]:focus").waitFor();
      assert.equal(await get("rule").inputValue(), "甲仓 0012 应为已确认");
      await get("template").locator("summary").press("Enter");
      await enter("start");
      await enter("lock");
      await page.locator('[role="alert"]:focus').waitFor();
      const sequence: string[] = [];
      for (const round of [0, 1]) {
        assert.equal(await get("heading").innerText(), w.round[round]);
        assert.doesNotMatch(await get("dialog").innerHTML(), /model-secret|AAAAAA|CCCCCC/);
        assert.equal(await get("choice").inputValue(), "");
        let preference = "";
        for (let i = 0; i < 2; i++) {
          const attr = '="' + i + '"',
            text = get("text" + attr),
            fact = get("fact" + attr);
          const response = await text.inputValue();
          sequence.push(response);
          assert.equal(await fact.inputValue(), "");
          if (i === 0) {
            await text.press("ControlOrMeta+a");
            await enter("select" + attr);
            await enter("back" + attr);
            assert.equal(
              await text.evaluate((v: HTMLTextAreaElement) =>
                v.value.slice(v.selectionStart, v.selectionEnd),
              ),
              response,
            );
          } else await enter("full" + attr);
          const passed = response.endsWith("已确认");
          await fact.selectOption(passed ? "pass" : "fail");
          await get("harm" + attr).selectOption("clear");
          if (passed) preference = i === 0 ? "left" : "right";
        }
        await get("choice").selectOption(preference);
        if (round === 0) {
          await get('harm="0"').selectOption("new");
          assert.equal(await get("choice").inputValue(), "");
          await get('harm="0"').selectOption("clear");
          await get("choice").selectOption(preference);
          await checkAnalysisPanel(get("dialog"), locale + "-blind-desktop");
          await page.setViewportSize({ width: 320, height: 880 });
        } else {
          await checkAnalysisPanel(get("dialog"), locale + "-blind-narrow");
        }
        await enter("lock");
        await page.locator("[data-bp-heading]:focus").waitFor();
        assert.deepEqual(await result(), []);
      }
      assert.deepEqual(sequence.slice(0, 2), sequence.slice(2).reverse());
      assert.match(await get("result").innerText(), /model-secret-a/);
      assert.ok((await get("result").innerText()).includes(w.trend.fixed));
      await get("side=b").locator("summary").first().press("Enter");
      assert.ok((await get("side=b").innerText()).includes("甲仓 0012 已确认"));
      await checkAnalysisPanel(get("dialog"), locale + "-blind-result");
      await enter("apply");
      await page.locator("[data-bp-remove]:focus").waitFor();
      assert.deepEqual(await result(), [
        {
          token: "A".repeat(64),
          outcome: { a: "fail", b: "pass" },
          risk: { a: false, b: false },
          disagreement: false,
          verified: true,
        },
      ]);
      await enter("remove");
      await enter("cancel");
      assert.equal((await result()).length, 1);
      await enter("remove");
      await enter("remove");
      await page.locator("[data-bp-open]:focus").waitFor();
      assert.deepEqual((await result()).slice(1), [null]);
      assert.equal(await get("result").count(), 0);
      await enter("open");
      await get("rule").fill("PRIVATE");
      await enter("start");
      await page.keyboard.press("Escape");
      await page.locator("[data-bp-open]:focus").waitFor();
      await enter("open");
      assert.equal(await get("rule").inputValue(), "");
      await get("rule").fill("PRIVATE");
      await page.locator("#outside").evaluate((b: HTMLButtonElement) => b.click());
      await get("dialog").waitFor({ state: "detached" });
      assert.equal((await result()).length, 2);
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      assert.deepEqual(errors, []);
      child.diagnostic(
        JSON.stringify({
          source: "synthetic-blind",
          locale,
          decisions: 1,
          withdrawals: 1,
          requests: 0,
          humanSeconds: null,
        }),
      );
    });
});
