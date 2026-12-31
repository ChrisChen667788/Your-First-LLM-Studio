import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { ticketWords } from "@/features/agent/triage-intent";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("9.236–9.237 · review, fork and retract only untouched paragraphs at 320 px", async t => {
  const app = await build({
    bundle: true, write: false, format: "iife", jsx: "automatic", platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { useState } from "react";
      import { TriageDraft } from "@/features/agent/TriageDraft";
      import { activeIntent, demoNotes } from "@/features/agent/triage-intent";
      const locale = document.documentElement.lang;
      const original = "Submit three tickets now";
      function Fixture() {
        const [branch, change] = useState("main");
        const [result, verify] = useState("unknown");
        return <>
          <textarea id="live" defaultValue={original} />
          <button id="switch" onClick={() => change(branch === "main" ? "alternate" : "main")}>Switch</button>
          <button id="check" onClick={() => verify("confirmed")}>Verify</button>
          <TriageDraft locale={locale} demo branch={branch} step={1} turn={7} symptom="revision" revision="r1"
            intent={{ accepted: activeIntent(demoNotes(locale, branch)).active, uncertain:false, compression:"lost" }}
            evidence={{ result, incomplete:false, missing:[] }} originalInput={original}
            onSource={source => document.title = String(source)} />
        </>;
      }
      createRoot(document.getElementById("root")).render(<Fixture />);
    ` },
  });
  const css = ["studio", "conversations"].map(n => readFileSync("app/" + n + ".css", "utf8")).join("\n");
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const locale of APP_LOCALES) await t.test(locale, { timeout: 25000 }, async run => {
    const page = await browser.newPage({ locale, viewport: { width: 320, height: 760 }, serviceWorkers: "block" });
    run.after(() => page.close());
    page.setDefaultTimeout(4000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.message));
    const base = "https://fixture.test";
    await page.route("**/*", async route => {
      const url = route.request().url();
      if (url === base + "/") return route.fulfill({
        contentType: "text/html; charset=utf-8", body: `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><style>
          * { box-sizing:border-box; margin:0; } ${css}
          </style></head><body class="workbench"><main class="cc-chat" id="root"></main><script src="/app.js"></script></body></html>`,
      });
      if (url === base + "/app.js") return route.fulfill({ contentType: "text/javascript; charset=utf-8", body: app.outputFiles[0].text });
      errors.push("Unexpected request");
      return route.abort();
    });
    await page.goto(base);
    assert.deepEqual(errors, []);
    const panel = page.locator("[data-triage-draft]");
    const find = (id: string) => panel.locator("[data-triage-draft-" + id + "]");
    const focus = (id: string) => panel.locator("[data-triage-draft-" + id + "]:focus").waitFor();
    const editor = find("editor");
    const words = ticketWords(locale);
    const original = page.locator("#live");
    const pick = (node: HTMLTextAreaElement) => node.setSelectionRange(2, 6);
    const range = (node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd];
    await original.focus();
    await original.evaluate(pick);
    await find("preview").press("Enter");
    await focus("confirm");
    assert.ok(await find("diff=conflict").count() >= 2);
    await page.keyboard.press("Escape");
    await focus("preview");
    assert.deepEqual(await original.evaluate(range), [2, 6]);
    assert.equal(await editor.count(), 0);
    await find("preview").press("Space");
    await focus("confirm");
    await page.locator("#switch").press("Enter");
    await find("stale").waitFor();
    assert.equal(await find("confirm").count(), 0);
    await page.locator("#switch").press("Enter");
    assert.equal(await find("confirm").count(), 0);
    await find("preview").press("Enter");
    await focus("confirm");
    await page.keyboard.press("Enter");
    await focus("editor");
    const generated = await editor.inputValue();
    assert.ok(generated.includes(words.two) && generated.includes(words.hold) && !generated.includes(words.three));
    assert.ok(!generated.includes(await original.inputValue()));
    const rewritten = generated.replace(words.two, "manual");
    await editor.fill(rewritten);
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("added");
    const edited = await editor.inputValue();
    assert.equal(edited, rewritten + "\nadded");
    await editor.evaluate(pick);
    await find("preview").press("Enter");
    await focus("confirm");
    await page.keyboard.press("Escape");
    await focus("editor");
    assert.deepEqual(await editor.evaluate(range), [2, 6]);
    assert.equal(await editor.inputValue(), edited);
    await page.locator("#check").press("Enter");
    await find("stale").waitFor();
    assert.ok(!(await find("stale").innerText()).includes(words.hold));
    assert.equal(await editor.inputValue(), edited);
    await find("preview").press("Enter");
    await focus("confirm");
    await page.keyboard.press("Enter");
    await focus("editor");
    await panel.locator("select").selectOption("0");
    await focus("editor");
    assert.equal(await editor.inputValue(), edited);
    await find("undo").press("Enter");
    await focus("undo-confirm");
    await checkAnalysisPanel(panel, "triage-undo-" + locale);
    await page.keyboard.press("Escape");
    await focus("editor");
    assert.deepEqual(await editor.evaluate(range), [2, 6]);
    await find("undo").press("Enter");
    await focus("undo-confirm");
    await page.keyboard.press("Enter");
    await focus("editor");
    assert.equal(await editor.inputValue(), rewritten.split("\n")[1] + "\nadded");
    assert.equal(await original.inputValue(), "Submit three tickets now");
    assert.deepEqual(await original.evaluate(range), [2, 6]);
    assert.deepEqual(errors, []);
  });
});
