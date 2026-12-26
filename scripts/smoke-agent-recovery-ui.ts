import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

async function main() {
  const base = process.env.BASE_URL || "http://127.0.0.1:3012";
  const output = path.resolve(process.env.AGENT_RECOVERY_SMOKE_OUTPUT || "output/playwright/agent-recovery");
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const width of [1440, 390]) for (const locale of ["en-US", "zh-CN"]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const timestamp = "2026-09-21T00:00:00Z";
      const session = {
        id: "recovery-browser-fixture", title: "Recovery validation", updatedAt: timestamp,
        selectedTargetId: "deepseek-api", enableTools: false, enableRetrieval: false,
        contextWindow: 8192, providerProfile: "balanced", thinkingMode: "standard", input: "", systemPrompt: "",
        turns: [
          { id: "completed", targetId: "deepseek-api", prompt: "COMPLETE_PROMPT", response: "COMPLETE_REPLY", completion: "complete", toolRuns: [], createdAt: timestamp },
          { id: "pending", targetId: "deepseek-api", prompt: "INTERRUPTED_PROMPT", response: "PARTIAL_REPLY", completion: "pending", toolRuns: [], createdAt: timestamp },
        ], connectionChecksByTargetId: {},
      };
      await context.addInitScript(({ locale, session }) => {
        localStorage.setItem("agent-ui-locale", locale);
        if (!localStorage.getItem("agent-workbench:sessions:v1")) localStorage.setItem("agent-workbench:sessions:v1", JSON.stringify([session]));
      }, { locale, session });
      await page.route("**/api/**", async (route) => {
        const request = route.request();
        if (!["GET", "HEAD"].includes(request.method())) await route.fulfill({ status: 403, json: { error: "Browser fixture blocks unmocked writes." } });
        else await route.continue();
      });
      await page.route("**/api/agent/sessions", async (route) => {
        await route.fulfill({ json: route.request().method() === "GET"
          ? { sessions: [], preferences: null, activeSessionId: session.id, updatedAt: timestamp }
          : { ok: true, count: 1, updatedAt: timestamp } });
      });
      const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
      await page.route("**/api/agent/chat/stream", async (route) => {
        requests.push(route.request().postDataJSON());
        if (route.request().postDataJSON().input === "STOP_PROBE") return;
        await route.fulfill({ contentType: "application/x-ndjson", body: JSON.stringify({ type: "done", content: "RECOVERY_REPLY", toolRuns: [] }) + "\n" });
      });
      try {
        await page.goto(`${base}/agent`, { waitUntil: "networkidle", timeout: 90000 });
        await page.waitForFunction(() => {
          const sessions = JSON.parse(localStorage.getItem("agent-workbench:sessions:v1") || "[]");
          return sessions.some((entry: { turns?: Array<{ id: string; completion: string }> }) => entry.turns?.some((turn) => turn.id === "pending" && turn.completion === "interrupted"));
        });
        await page.reload({ waitUntil: "networkidle" });
        const composer = page.locator("textarea[rows='5']");
        await composer.fill("NEXT_PROMPT");
        const response = page.waitForResponse((entry) => entry.url().endsWith("/api/agent/chat/stream"));
        await composer.locator("..").locator("button[type='submit']").click();
        await response;
        await page.getByText("RECOVERY_REPLY", { exact: true }).first().waitFor();
        assert.equal(requests.length, 1);
        assert.ok(requests[0].messages.some((message) => message.content === "COMPLETE_REPLY"));
        assert.ok(!JSON.stringify(requests[0].messages).includes("INTERRUPTED_PROMPT"));
        assert.ok(!JSON.stringify(requests[0].messages).includes("PARTIAL_REPLY"));
        await composer.fill("STOP_PROBE");
        const started = page.waitForRequest(req => req.url().endsWith("/api/agent/chat/stream") && req.postDataJSON().input === "STOP_PROBE");
        await composer.locator("..").locator("button[type='submit']").click();
        await started;
        await page.getByRole("button", { name: locale === "en-US" ? "Stop" : "停止", exact: true }).click();
        await page.waitForFunction(() => {
          const all = JSON.parse(localStorage.getItem("agent-workbench:sessions:v1") || "[]");
          return all.some((entry: { turns: Array<{ prompt: string; completion?: string }> }) =>
            entry.turns.some(turn => turn.prompt === "STOP_PROBE" && turn.completion === "cancelled"));
        });
        await composer.fill("AFTER_STOP");
        const resumed = page.waitForResponse(res => res.url().endsWith("/api/agent/chat/stream"));
        await composer.locator("..").locator("button[type='submit']").click();
        await resumed;
        assert.equal(requests.length, 3);
        assert.ok(!JSON.stringify(requests[2].messages).includes("STOP_PROBE"));
        await page.screenshot({ path: path.join(output, `reload-${locale}-${width}.png`) });
        assert.deepEqual(errors, []);
        results.push({ locale, width, actions: ["hydrate-pending-as-interrupted", "reload", "retain-completed-history", "stop-in-flight", "exclude-cancelled-replay"], errors });
      } catch (error) {
        await page.screenshot({ path: path.join(output, `failed-${locale}-${width}.png`) });
        console.error(await page.evaluate(() => localStorage.getItem("agent-workbench:sessions:v1")).catch(() => "Session storage unavailable."));
        throw error;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
  const report = { generatedAt: new Date().toISOString(), evidenceTier: "production UI; isolated browser session and mocked completion transport; no real inference or session write", results };
  writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
