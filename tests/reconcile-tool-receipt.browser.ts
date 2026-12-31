import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { build } from "esbuild";
import { chromium, webkit } from "playwright";
import { APP_LOCALES } from "@/lib/i18n";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

// As in agent-session-hydration.browser.ts, run the real conversation controls
// in memory without a model, a running server or access to user sessions.
test("9.221 · review one approval in place and return to it at 320 px", async t => {
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const app = await build({
    bundle: true, write: false, format: "iife", jsx: "automatic", platform: "browser",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: `
      import { createRoot } from "react-dom/client";
      import { AgentToolRunReviewCard } from "@/features/agent/agent-tool-run-review-card";
      import { getAgentWorkbenchCopy } from "@/features/agent/workbench-copy";
      const locale = document.documentElement.lang;
      const invalid = () => { throw new Error("Unexpected approval, query or resume"); };
      createRoot(document.getElementById("root")).render(
        <> {${JSON.stringify(ids)}.map((operationId, index) => {
          const output = JSON.stringify(index === 2
            ? { operationId, status: "confirmation_required", confirmationToken: "fixture-private", expiresAt: Date.now() + 120000 }
            : { operationId, status: "written", stdout: "fixture-private", path: "fixture-private" });
          return <div key={index} id={"step-" + index}>
            <AgentToolRunReviewCard locale={locale} uiText={getAgentWorkbenchCopy(locale)} turnId="fixture-private"
              turnIndex={2} turnTargetId="fixture-private" toolRunIndex={index} pending={false}
              toolRun={{ name: "write_file", input: { path: "fixture-private" }, output }}
              toolDecisionBusyKey="" toolDecisionStatusByToken={{}} onToolDecision={invalid} onResumeAgent={invalid} />
          </div>;
        })} </>
      );
    ` },
  });
  const css = ["studio", "conversations"].map(name => readFileSync("app/" + name + ".css", "utf8")).join("\n");
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const titles = new Set<string>();
  for (const locale of APP_LOCALES) await t.test(locale, { timeout: 20000 }, async run => {
    const page = await browser.newPage({
      locale, viewport: { width: 320, height: 760 }, colorScheme: locale === "ko" ? "dark" : "light", serviceWorkers: "block",
    });
    run.after(() => page.close());
    page.setDefaultTimeout(3500);
    const base = "http://fixture.test", errors: string[] = [];
    let reads = 0;
    page.on("pageerror", () => errors.push("pageerror"));
    await page.route("**/*", async route => {
      const req = route.request();
      if (req.url() === base + "/agent" && req.method() === "GET") return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="${locale}"><head><style>
          * { box-sizing: border-box; margin: 0; } pre { white-space: pre-wrap; } ${css}
          </style></head><body class="workbench"><main id="root" class="cc-chat cc-turn"></main>
          <script src="/bundle.js"></script></body></html>`,
      });
      if (req.url() === base + "/bundle.js") return route.fulfill({
        contentType: "application/javascript", body: app.outputFiles[0].text,
      });
      if (req.url() !== base + "/api/agent/tool/reconcile" || req.method() !== "POST" ||
        req.postData() !== JSON.stringify({ operationId: ids[1] })) {
        errors.push("unexpected request");
        return route.abort();
      }
      reads++;
      if (reads === 2) return route.fulfill({ status: 404, body: "fixture-private" });
      return route.fulfill({ json: { host: "rejected", decision: "reject", source: "recovered" } });
    });
    await page.goto(base + "/agent");
    const panel = page.locator("[data-tool-review]");
    const trigger = page.locator("#step-1 [data-tool-review-open]");
    const pending = page.locator("#step-2");
    await trigger.waitFor();
    assert.equal(await page.locator("[data-tool-review-open]").count(), 2);
    const before = await pending.innerText();
    assert.equal(reads, 0);
    await trigger.press("Enter");
    await panel.locator("h3:focus").waitFor();
    await panel.locator("[data-tool-review-host=rejected]").waitFor();
    await panel.locator("[data-tool-review-source=recovered]").waitFor();
    assert.doesNotMatch(await panel.innerHTML(), /fixture-private|operationId|confirmationToken|tokenHash/);
    assert.ok(!(await panel.innerHTML()).includes(ids[1]));
    titles.add(await panel.locator("h3").innerText());
    await checkAnalysisPanel(panel, "tool-receipt-" + locale);
    await page.keyboard.press("Escape");
    await page.locator("#step-1 [data-tool-review-open]:focus").waitFor();
    assert.equal(reads, 1);
    await trigger.press("Space");
    await panel.locator("[data-tool-review-missing]").waitFor();
    assert.equal(await panel.locator("[data-tool-review-host]").count(), 0);
    assert.doesNotMatch(await panel.innerText(), /fixture-private/);
    await panel.locator("[data-tool-review-back]").press("Enter");
    await page.locator("#step-1 [data-tool-review-open]:focus").waitFor();
    assert.ok(before === await pending.innerText());
    assert.equal(reads, 2);
    assert.deepEqual(errors, []);
  });
  assert.equal(titles.size, APP_LOCALES.length);
});
