import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { startWords } from "@/features/agent/start-pair-copy";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const entry = [
  'import {createRoot} from "react-dom/client";',
  'import {useState} from "react";',
  'import "./app/studio.css"; import "./app/conversations.css";',
  'import Start from "./features/agent/StartPairDesk";',
  'function Test(){const [mode,set]=useState("personal"),[receipts,save]=useState([]);',
  'return <>{mode?<Start locale={location.pathname.slice(1)} sample={mode==="practice"} close={()=>set("")} onUse={(a,b)=>{save(v=>[...v,{a,b,mode}]);set("")}}/>:<><button id="personal" onClick={()=>set("personal")}>P</button><button id="practice" onClick={()=>set("practice")}>S</button></>}<output id="result">{JSON.stringify(receipts)}</output></>}',
  'createRoot(document.getElementById("app")).render(<Test/>);',
].join("\n");

test("9.439 · 01–48 · manual reply intake, consent, revision, isolation and recovery across five locales", async (t) => {
  const bundle = await build({
    stdin: { contents: entry, loader: "tsx", resolveDir: process.cwd() },
    platform: "browser",
    format: "iife",
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "start-pair.js",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 90000 }, async (child) => {
      const dark = locale === "ja" || locale === "ko";
      const page = await browser.newPage({
        locale,
        viewport: { width: 1440, height: 920 },
        colorScheme: dark ? "dark" : "light",
        serviceWorkers: "block",
        reducedMotion: "reduce",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(5000);
      const url = "http://127.0.0.1:33943/" + locale;
      const errors: string[] = [];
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
            '" data-appearance="' +
            (dark ? "dark" : "light") +
            '"><meta charset="utf-8"><title>Start test</title><main id="app" class="workbench"></main></html>',
        });
      });
      await page.goto(url);
      await page.evaluate(() => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            readText() {
              throw Error("clipboard read");
            },
            writeText() {
              throw Error("clipboard write");
            },
          },
        });
      });
      for (const f of bundle.outputFiles) {
        if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
        else await page.addScriptTag({ content: f.text });
      }
      const get = (name: string) => page.locator("[data-sp-" + name + "]"),
        enter = (name: string) => get(name).press("Enter"),
        at = (name: string) => page.locator("[data-sp-" + name + "]:focus").waitFor();
      const receipts = async () => JSON.parse(await page.locator("#result").innerText());
      const w = startWords(locale);
      await at("heading");
      assert.equal(await get("heading").innerText(), w.heading);
      await enter("review");
      await at("text=a");
      await get("text=a").fill("说明：\n14:00");
      await enter("review");
      await at("text=b");
      await get("text=b").fill("15:00");
      await get("model=a").fill("/private/test");
      await enter("review");
      await at("model=a");
      await get("model=a").fill("A");
      await get("text=b").dispatchEvent("compositionstart");
      await enter("review");
      assert.equal(await get("passage").count(), 0);
      await get("text=b").dispatchEvent("compositionend");
      await enter("clear=a");
      await at("text=a");
      assert.equal(await get("text=b").inputValue(), "15:00");
      await enter("undo=a");
      await at("text=a");
      assert.equal(await get("model=a").inputValue(), "A");
      await enter("close");
      await at("cancel");
      await enter("cancel");
      await at("close");
      await enter("close");
      await enter("discard");
      await page.locator("#personal").press("Enter");
      assert.equal(await get("text=a").inputValue(), "");
      const original = "Meeting · 14:00 (Shanghai)",
        candidate = "Meeting · 15:00 (Shanghai) " + "q".repeat(270);
      const raw = "user: LOCAL_ONLY_2099\n" + original;
      const entries = { a: 0, b: 0 };
      for (const side of ["a", "b"] as const) {
        const text = side === "a" ? raw : candidate;
        await get("text=" + side).fill(text);
        assert.equal(await get("text=" + side).inputValue(), text);
        ++entries[side];
      }
      // Exclude native per-line events from the initial fill. No more user input should be needed.
      await page.evaluate(`{
        window.laterInputs=0;
        document.addEventListener("input",e=>{
          if(e.target instanceof HTMLTextAreaElement)window.laterInputs++
        });
      }`);
      await enter("review");
      await at("text=a");
      assert.equal(await get("issue=a").innerText(), w.issue.roles);
      await get("text=a").press("ControlOrMeta+End");
      await get("text=a").press("End");
      await get("text=a").press("Shift+Home");
      if (
        (await get("text=a").evaluate((node: HTMLTextAreaElement) =>
          node.value.slice(node.selectionStart, node.selectionEnd),
        )) !== original
      ) {
        // WebKit may reserve OS-level line shortcuts. Use the same text-control offsets.
        await get("text=a").evaluate((node: HTMLTextAreaElement) =>
          node.setSelectionRange(node.value.indexOf("\n") + 1, node.value.length),
        );
      }
      await enter("keep=a");
      await at("text=a");
      assert.equal(await get("text=a").inputValue(), original);
      await get("model=a").fill("Local-A");
      await get("phase=a").selectOption("first");
      await enter("swap");
      assert.equal(await get("phase=b").inputValue(), "first");
      await enter("swap");
      await at("text=a");
      assert.equal(await get("model=a").inputValue(), "Local-A");
      await enter("example");
      await at("heading");
      assert.equal(await get("use").count(), 0);
      assert.equal(await get("allow").count(), 0);
      await page.keyboard.press("Escape");
      await at("example");
      assert.equal(await get("text=a").inputValue(), original);
      assert.equal(await get("text=b").inputValue(), candidate);
      await checkAnalysisPanel(get("desk"), locale + "-start-wide");
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(get("desk"), locale + "-start-narrow");
      const left = (await get("card=a").boundingBox())!,
        right = (await get("card=b").boundingBox())!;
      assert.ok(left.y + left.height <= right.y, "stack in reading order");
      await enter("review");
      await at("heading");
      assert.doesNotMatch(await get("desk").innerHTML(), /LOCAL_ONLY_2099/u);
      assert.equal(await get("passage=a").textContent(), original);
      await get("allow=a").press("Space");
      assert.ok(await get("use").isDisabled());
      await enter("edit=b");
      await at("text=b");
      await enter("review");
      assert.equal(await get("allow=a").isChecked(), false);
      await get("allow=a").press("Space");
      await get("allow=b").press("Space");
      await get("allow=b").press("Space");
      assert.ok(await get("use").isDisabled());
      await get("allow=b").press("Space");
      await checkAnalysisPanel(get("desk"), locale + "-start-preview");
      assert.deepEqual(await receipts(), []);
      if (locale === "zh-CN") {
        await page.evaluate(`{
          const digest=crypto.subtle.digest.bind(crypto.subtle);
          Object.defineProperty(crypto.subtle, "digest", {configurable:true, value:()=>Promise.reject(new Error("offline"))});
          window.restoreDigest=()=>Object.defineProperty(crypto.subtle, "digest", {configurable:true,value:digest})
        }`);
        await enter("use");
        await at("error");
        assert.ok(await get("use").isDisabled());
        assert.equal(await get("passage=b").textContent(), candidate);
        await page.evaluate(() => (window as unknown as { restoreDigest: () => void }).restoreDigest());
        await get("allow=a").press("Space");
        await get("allow=b").press("Space");
      }
      if (locale === "en") {
        await page.evaluate(`{
          const digest=crypto.subtle.digest.bind(crypto.subtle);
          const jobs=[];
          Object.defineProperty(crypto.subtle,"digest",{configurable:true,value:()=>new Promise(ok=>jobs.push(ok))});
          window.unblock=()=>{Object.defineProperty(crypto.subtle,"digest",{configurable:true,value:digest});jobs.forEach(ok=>ok(new Uint8Array(32).buffer));return jobs.length}
        }`);
        await enter("use");
        assert.equal(await get("use").getAttribute("aria-busy"), "true");
        await enter("back");
        await at("review");
        assert.equal(await page.evaluate("window.unblock()"), 2);
        await enter("review");
        assert.deepEqual(await receipts(), []);
        await get("allow=a").press("Space");
        await get("allow=b").press("Space");
      }
      await get("use").evaluate((e: HTMLButtonElement) => {
        e.click();
        e.click();
      });
      await page.locator("#practice").waitFor();
      const result = await receipts();
      assert.equal(result.length, 1);
      assert.equal(result[0].mode, "personal");
      assert.equal(result[0].a.pieces.answer.text, original);
      assert.equal(result[0].b.pieces.answer.text, candidate);
      assert.doesNotMatch(JSON.stringify(result), /LOCAL_ONLY_2099/u);
      await page.locator("#practice").press("Enter");
      await enter("example");
      await get("allow=a").press("Space");
      await get("allow=b").press("Space");
      await enter("use");
      await page.locator("#personal").waitFor();
      assert.equal((await receipts())[1].mode, "practice");
      assert.equal(await page.evaluate("window.laterInputs"), 0);
      assert.equal(page.url(), url);
      assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
      assert.deepEqual(errors, []);
      child.diagnostic(
        JSON.stringify({
          locale,
          source: "synthetic-start",
          entries,
          personalSubmissions: result.length,
          practiceSubmissions: 1,
          modelRequests: 0,
          humanSeconds: null,
        }),
      );
    });
});
