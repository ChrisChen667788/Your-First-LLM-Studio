import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit } from "playwright";
import { build } from "esbuild";
import { APP_LOCALES } from "@/lib/i18n";
import type { FairContext, FairAttempt } from "@/features/agent/fair-workflow";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const first: FairAttempt = {
  ordinal: 1,
  branches: 1,
  visible: 1,
  status: "success",
  selected: true,
  startMs: 0,
  endMs: 10000,
  deliveredMs: 18000,
  edited: false,
  clarifications: 0,
};
const context: FairContext = {
  token: "PRIVATE_PAIR_TOKEN",
  caseToken: "PRIVATE_CASE_TOKEN",
  candidateToken: "PRIVATE_MODEL_ID",
  sample: true,
  mode: "delivery",
  limit: 0,
  comparability: "same",
  complete: { a: true, b: true },
  risk: { a: false, b: false },
  attempts: {
    a: [first],
    b: [
      {
        ...first,
        ordinal: 2,
        startMs: 8000,
        endMs: 14000,
        deliveredMs: undefined,
        clarifications: 1,
        edited: true,
      },
      { ...first, endMs: 12000, status: "failed", selected: false, visible: 0, deliveredMs: undefined },
    ],
  },
};
test("9.409 · 47–48 · replay deadlines and intervention limits with local browser fixtures", async (t) => {
  const code = await build({
    stdin: {
      contents: `import "./app/conversations.css";import {createRoot} from "react-dom/client";
 import {useState} from "react";import Effort from "./features/agent/EffortPairDesk";
 const original=${JSON.stringify(context)};
 function Preview(){
 const [data,set]=useState(); const [context,activate]=useState(original);
 return <><Effort locale={location.pathname.slice(1)} context={context} onResult={set}/>
 <button id="new" onClick={()=>activate({...context,token:'another'})}>Restart</button>
 <pre hidden id="digest">{JSON.stringify(data)}</pre></>
 }
 createRoot(document.getElementById("app")).render(<Preview/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    jsx: "automatic",
    write: false,
    outfile: "effort.js",
    platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const labels = new Set<string>();
  for (const locale of APP_LOCALES)
    await t.test(locale, { timeout: 90000 }, async (child) => {
      const page = await browser.newPage({
        locale,
        viewport: { width: 1280, height: 900 },
        reducedMotion: "reduce",
        serviceWorkers: "block",
      });
      child.after(() => page.close());
      page.setDefaultTimeout(12000);
      const failures: string[] = [];
      const target = "http://127.0.0.1:33409/" + locale;
      page.on("pageerror", (e) => failures.push(e.message));
      page.on("websocket", () => failures.push("socket"));
      await page.route("**/*", (r) => {
        if (r.request().method() !== "GET" || r.request().url() !== target) {
          failures.push("unexpected request");
          return r.abort();
        }
        return r.fulfill({
          contentType: "text/html",
          body: '<meta charset="utf-8"><style>body{font:16px system-ui;color:#273851;--paper:#fff;--body:#273851;--quiet:#394d69;--control:#8795b0;--action:#174cb7;--ink:#273851;--radius-control:6px;--rail:#f5f7fa;--line:#8895a6;--blue:#174cb7}input,button,select{font:inherit}main{max-width:890px;margin:0 auto}button,a{color:#174cb7}</style><main class="workbench" id="app"></main>',
        });
      });
      await page.goto(target);
      for (const f of code.outputFiles) {
        if (f.path.endsWith(".css")) await page.addStyleTag({ content: f.text });
        if (f.path.endsWith(".js")) await page.addScriptTag({ content: f.text });
      }
      const get = (k: string) => page.locator("[data-ep-" + k + "]");
      const enter = (k: string) => get(k).press("Enter");
      const toggle = (k: string) => get(k).press("Space");
      const fill = (k: string, v: string) => get("input=" + k).fill(v);
      const details = (k: string) => get(k).locator("summary").press("Enter");
      labels.add(await get("desk").locator("h4").innerText());
      await fill("deadline", "17");
      await fill("requests", "2");
      await fill("interactions", "2");
      await details("record");
      assert.equal((await get("input=a-0-start").getAttribute("readonly")) !== null, true);
      assert.equal(await get("elapsed=b").textContent(), "—");
      await fill("b-0-delivery", "13");
      await enter("error=b");
      await page.locator("[data-ep-input=b-0-delivery]:focus").waitFor();
      await fill("b-0-delivery", "17");
      for (const [side, index, kind, start, end] of [
        ["a", "0", "check", "10", "18"],
        ["b", "0", "clarify", "6", "8"],
        ["b", "1", "edit", "14", "17"],
      ]) {
        await enter("add=" + side);
        const id = side + "-" + index;
        await page.locator("[data-ep-action=" + id + "]:focus").waitFor();
        await get("action=" + id).selectOption(kind);
        await fill(side + "-work-" + index + "-start", start);
        await fill(side + "-work-" + index + "-end", end);
      }
      await toggle("confirm=a");
      await toggle("confirm=b");
      assert.equal(await get("human=b").textContent(), "5 s");
      assert.equal(await get("summary=a").getAttribute("data-over"), "true");
      assert.equal(await get("summary=b").getAttribute("data-over"), "false");
      await details("scenarios");
      assert.equal(await get("scenarios").locator("tbody tr").count(), 6);
      await checkAnalysisPanel(get("desk"), locale + "-effort");
      await page.setViewportSize({ width: 320, height: 880 });
      await checkAnalysisPanel(get("desk"), locale + "-effort-narrow");
      await details("share");
      await checkAnalysisPanel(get("desk"), locale + "-effort-preview");
      const before = await get("json").innerText();
      assert.doesNotMatch(before, /PRIVATE|startMs|deliveredMs|endMs|17999/);
      assert.equal(decodeURIComponent((await get("download").getAttribute("href"))!.split(",")[1]), before);
      await fill("deadline", "16.999");
      assert.equal(await get("summary=b").getAttribute("data-over"), "true");
      await fill("deadline", "17");
      await fill("requests", "1");
      assert.equal(await get("summary=b").getAttribute("data-over"), "true");
      await fill("requests", "2");
      await fill("interactions", "1");
      assert.equal(await get("summary=b").getAttribute("data-over"), "true");
      await fill("interactions", "2");
      assert.equal(await get("json").innerText(), before);
      await fill("deadline", "1e3");
      assert.equal(await get("download").count(), 0);
      assert.equal(await get("input=deadline").getAttribute("aria-invalid"), "true");
      await enter("clear");
      assert.equal(await get("summary=b").getAttribute("data-over"), "null");
      await enter("remove=b-1");
      await page.locator("[data-ep-add=b]:focus").waitFor();
      assert.equal(await get("confirm=b").isChecked(), false);
      assert.equal(await get("human=b").textContent(), "—");
      assert.equal(await get("human=a").textContent(), "8 s");
      await enter("reset=b");
      assert.equal(await get("input=b-0-delivery").inputValue(), "");
      await page.locator("#new").press("Enter");
      await page.waitForFunction(() => document.querySelector("#digest")?.textContent?.includes('"another"'));
      assert.equal(await get("human=a").textContent(), "—");
      assert.deepEqual(await page.evaluate(() => [localStorage.length, sessionStorage.length]), [0, 0]);
      assert.deepEqual(failures, []);
    });
  assert.equal(labels.size, APP_LOCALES.length);
});
