import assert from "node:assert/strict";
import path from "node:path";
import test, { after, before } from "node:test";
import { build } from "esbuild";
import { chromium, type Browser, type Page } from "playwright";
import type { AgentTurn } from "@/features/agent/session-model";
import type {} from "./fixtures/agent-session-hydration";

// Explicit browser suite: tsx --test tests/agent-session-hydration.browser.ts
let browser: Browser;
let bundle: string;
before(async () => {
  const result = await build({
    entryPoints: [path.resolve("tests/fixtures/agent-session-hydration.tsx")],
    bundle: true, write: false, platform: "browser", format: "iife", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  bundle = result.outputFiles[0].text;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); });

async function openFixture(strict = false) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await context.route("**/*", async (route) => {
    if (route.request().url() === "http://hydration.test/bundle.js") {
      await route.fulfill({ contentType: "application/javascript", body: bundle });
    } else if (route.request().isNavigationRequest()) {
      await route.fulfill({ contentType: "text/html", body: '<div id="root"></div><script src="/bundle.js"></script>' });
    } else {
      throw new Error(`Unmocked network request: ${route.request().url()}`);
    }
  });
  await context.addInitScript(() => {
    const key = "agent-workbench:sessions:v1";
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, JSON.stringify([{
      id: "hydration-fixture", title: "Hydration regression", updatedAt: "2026-09-21T00:00:00Z",
      selectedTargetId: "deepseek-api", contextWindow: 8192, providerProfile: "balanced", thinkingMode: "standard",
      turns: [
        { id: "completed", prompt: "COMPLETE_PROMPT", response: "COMPLETE_REPLY", completion: "complete", toolRuns: [] },
        { id: "pending", prompt: "INTERRUPTED_PROMPT", response: "PARTIAL_REPLY", completion: "pending", toolRuns: [] },
      ],
    }]));
  });
  await page.goto(`http://hydration.test/${strict ? "?strict" : ""}`);
  await page.waitForFunction(() => JSON.parse(document.querySelector("#state")!.textContent!).revision > 0);
  return { page, context, errors };
}

async function readState(page: Page) {
  return JSON.parse((await page.locator("#state").textContent())!) as {
    ready: boolean; sync: string; revision: number; restoredRevision: number;
    targetId: string; turns: AgentTurn[]; replay: Array<{ content: string }>;
  };
}

test("nonempty local hydration survives callback churn and an actual page reload", async () => {
  const { page, context, errors } = await openFixture();
  try {
    for (let load = 0; load < 2; load++) {
      if (load) {
        await page.reload();
        await page.waitForFunction(() => JSON.parse(document.querySelector("#state")!.textContent!).revision > 0);
      }
      assert.equal(await page.evaluate(() => window.hydrationFixture.requests.length), 1);
      const revision = (await readState(page)).revision;
      await page.evaluate(() => window.hydrationFixture.finish(0));
      await page.waitForFunction(() => JSON.parse(document.querySelector("#state")!.textContent!).ready);
      const state = await readState(page);
      assert.equal(state.targetId, "deepseek-api");
      assert.equal(state.restoredRevision, revision);
      assert.equal(state.sync, "synced");
      assert.equal(state.turns[1].completion, "interrupted");
      assert.equal(state.turns[1].response, "PARTIAL_REPLY");
      assert.deepEqual(state.replay.map((message) => message.content), ["COMPLETE_PROMPT", "COMPLETE_REPLY"]);
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("agent-workbench:sessions:v1")!));
      assert.equal(stored[0].turns[1].completion, "interrupted");
      await page.getByRole("button", { name: "Rerender" }).click();
      assert.equal(await page.evaluate(() => window.hydrationFixture.requests.length), 1);
      assert.deepEqual(await page.evaluate(() => window.hydrationFixture.events.filter((event) => event === "restore")), ["restore"]);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("Strict Mode retries hydration and ignores its cancelled first response", async () => {
  const { page, context, errors } = await openFixture(true);
  try {
    assert.equal(await page.evaluate(() => window.hydrationFixture.requests.length), 2);
    await page.evaluate(() => window.hydrationFixture.finish(1));
    await page.waitForFunction(() => JSON.parse(document.querySelector("#state")!.textContent!).ready);
    const before = await page.evaluate(() => ({ events: [...window.hydrationFixture.events], stored: localStorage.getItem("agent-workbench:sessions:v1") }));
    await page.evaluate(async () => {
      window.hydrationFixture.finish(0, true, { schemaVersion: "0.2.1", sessions: [], preferences: null, activeSessionId: null, updatedAt: "2099-01-01T00:00:00Z" });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(await page.evaluate(() => ({ events: [...window.hydrationFixture.events], stored: localStorage.getItem("agent-workbench:sessions:v1") })), before);
    assert.equal((await readState(page)).targetId, "deepseek-api");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("failed server snapshot still restores local interrupted turns and releases readiness", async () => {
  const { page, context, errors } = await openFixture();
  try {
    await page.evaluate(() => window.hydrationFixture.finish(0, false));
    await page.waitForFunction(() => JSON.parse(document.querySelector("#state")!.textContent!).ready);
    const state = await readState(page);
    assert.equal(state.sync, "error");
    assert.equal(state.targetId, "deepseek-api");
    assert.equal(state.turns[1].completion, "interrupted");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("unmounted hydration cannot restore state or write a late server snapshot", async () => {
  const { page, context, errors } = await openFixture();
  try {
    const before = await page.evaluate(() => {
      window.hydrationFixture.unmount();
      return localStorage.getItem("agent-workbench:sessions:v1");
    });
    await page.evaluate(async () => {
      window.hydrationFixture.finish(0);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    assert.deepEqual(await page.evaluate(() => window.hydrationFixture.events), []);
    assert.equal(await page.evaluate(() => localStorage.getItem("agent-workbench:sessions:v1")), before);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
