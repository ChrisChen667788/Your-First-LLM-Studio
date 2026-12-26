import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

test("US and UK trace drafts stay separate and an ambiguous date blocks before submission", async t => {
  const bundle = await build({
    stdin: {
      contents: `import { createRoot } from "react-dom/client";
        import { TicketReplayPanel } from "./features/agent/ticket-replay-panel";
        createRoot(document.getElementById("app")).render(<TicketReplayPanel locale="en" />);`,
      loader: "tsx", resolveDir: process.cwd(),
    },
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent('<main id="app"></main>');
  await page.addScriptTag({content: bundle.outputFiles[0].text});
  await page.getByText("Ticket replay · Simulation").click();
  const scenario = page.getByRole("combobox",{name:"Simulation case"});
  await scenario.selectOption("us");
  const calls = page.getByRole("combobox",{name:"Call trace"});
  await calls.selectOption("ambiguous");
  const summary = page.getByRole("status");
  assert.match(await summary.innerText(), /Clarify 03\/04.*\s+Built-in example\s+Simulated writes · 0/);
  await scenario.selectOption("gb");
  await page.getByText("Simulate lookup of GB-041").click();
  assert.match(await summary.innerText(), /One matching ticket.*\s+Structured text · Model origin unverified\s+Simulated writes · 1/);
  await scenario.selectOption("us");
  assert.equal(await calls.inputValue(), "ambiguous");
  await scenario.selectOption("cn");
  await page.getByText("Simulate lookup of T-284").click();
  assert.match(await summary.innerText(), /One matching ticket/);
});
