import assert from "node:assert/strict";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { previewAndSave } from "./fixtures/archive-review";

async function openChats(page: Page, locale: string) {
  page.setDefaultTimeout(20000);
  const unexpected: string[] = [];
  const first = agentTargets.find((t) => t.execution === "local")!;
  const targets = [first, { ...first, id: "second-local" }];
  const variants = Object.fromEntries(targets.map((row) => [JSON.stringify([row.id, "standard"]), row.id]));
  page.on("pageerror", (e) => unexpected.push(e.message));
  await page.addInitScript((lang) => localStorage.setItem("agent-ui-locale", lang), locale);
  await page.route("**/api/**", (route) => {
    const request = route.request();
    if (
      request.method() !== "GET" ||
      /private|hidden-text|demo@example|delivery update/i.test(decodeURIComponent(request.url()))
    )
      unexpected.push(request.method());
    return route.fulfill({
      json: { targets, variants, destinations: variants, sessions: [], promptSets: [], regressions: [] },
    });
  });
  await page.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
  );
  await page.waitForFunction((l) => document.documentElement.lang === l, locale);
  // Default zh-CN is present in the server HTML before the interactive
  // planner mounts. Wait for the requested local catalog to appear, too.
  await page.locator('option[value="second-local"]').first().waitFor({state:"attached"});
  const panel = page.locator("[data-conversation-import]");
  await panel.locator(":scope > summary").press("Enter");
  await panel.locator("[data-conversation-example]").press("Enter");
  await panel.locator("[data-conversation-questions]").waitFor();
  return { panel, unexpected };
}
test("5.10–5.14 · five-language local chat review, keyboard consent and existing task draft", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1280],
    ["ja", 780],
    ["ko", 390],
    ["zh-TW", 1024],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: process.env.ANALYSIS_UI_SCREENSHOTS ? 3200 : 1080 },
      colorScheme: width <= 390 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const { panel, unexpected } = await openChats(page, locale);
    const picks = panel.locator("[data-question-pick]");
    assert.equal(await picks.count(), 5);
    assert.equal(await panel.locator("[data-question-pick]:checked").count(), 0);
    assert.doesNotMatch(await panel.innerHTML(), /Example reply|demo@example|delivery update/);
    await panel.locator("[data-question-batch]").press("Enter");
    assert.equal(await panel.locator("[data-question-pick]:checked").count(), 2);
    await checkAnalysisPanel(panel, "local-chat-" + locale);
    if (locale === "en") {
      await picks.nth(1).press("Space");
      await panel.locator("[data-question-revert]").press("Enter");
      assert.equal(await panel.locator("[data-question-pick]:checked").count(), 1);
      await panel.locator("[data-question-reset]").press("Enter");
      const filter = panel.locator("[data-question-filter]");
      await filter.selectOption("risk");
      assert.equal(await picks.count(), 1);
      const show = panel.locator("[data-question-reveal]");
      await show.press("Enter");
      const editor = panel.locator("[data-question-editor]");
      assert.match(await editor.inputValue(), /demo@example/);
      await editor.fill("Redacted question.");
      await panel.locator("[data-question-undo]").press("Enter");
      assert.match(await editor.inputValue(), /demo@example/);
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await editor.waitFor({ state: "detached" });
      await picks.first().press("Space");
      await panel.locator("[data-question-consent]").press("Space");
      await panel.locator("[data-question-handoff]").press("Enter");
      await panel.locator("[data-question-locate]").press("Enter");
      await editor.fill("A safe standalone question");
      assert.equal(await panel.locator("[data-question-consent]").isChecked(), false);
      await panel.locator("[data-question-reset]").press("Enter");
      await panel.locator("[data-question-batch]").press("Enter");
      const summary = await previewAndSave(panel);
      assert.deepEqual([summary.questions, summary.selected, summary.selectedSources, summary.edited], [5, 3, 3, 1]);
    }
    const handoff = panel.locator("[data-question-handoff]");
    assert.ok(await handoff.isDisabled());
    await panel.locator("[data-question-consent]").press("Space");
    await handoff.press("Enter");
    const review = page.locator("[data-import-review]");
    await review.waitFor();
    assert.doesNotMatch(await review.innerText(), /Example reply|demo@example|delivery update/);
    assert.equal(await panel.count(), 0);
    await checkAnalysisPanel(review, "local-chat-draft-" + locale);
    if (locale === "en") {
      await review.getByRole("button", { name: "Use selected tasks" }).press("Enter");
      await review.waitFor({ state: "detached" });
      await panel.waitFor();
      await panel.locator(":scope > summary").press("Enter");
      assert.equal(await panel.locator("[data-conversation-questions]").count(), 0);
    }
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});

test("5.10 · replacement confirmation, rejected or late reads and old pasted drafts remain safe", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en", viewport: { width: 940, height: 1200 } });
  const { panel, unexpected } = await openChats(page, "en");
  const file = panel.locator("input[type=file]");
  const upload = (name: string, text: string) =>
    file.setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
  const replace = panel.locator("[data-conversation-replace]");
  const rows = panel.locator("[data-question-row]");
  await panel.locator("[data-question-batch]").press("Enter");
  await upload("bad.json", "private");
  await panel.locator("[data-conversation-keep]").press("Enter");
  assert.equal(await rows.count(), 5);
  await upload("bad.json", "private");
  await replace.press("Enter");
  await panel.getByRole("alert").waitFor();
  assert.equal(await panel.locator("[data-question-pick]:checked").count(), 2);
  const input = JSON.stringify(
    Array.from({ length: 8 }, (_, i) => ({ messages: [{ role: "user", content: "hidden-text-" + i }] })),
  );
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "slow.json") {
        document.documentElement.dataset.readStarted = "true";
        await new Promise<void>((resolve) => window.addEventListener("resume-read", () => resolve(), { once: true }));
        document.documentElement.dataset.readEnded = "true";
      }
      return read.call(this);
    };
  });
  await upload("slow.json", input);
  await replace.press("Enter");
  await page.waitForFunction(() => document.documentElement.dataset.readStarted === "true");
  await panel.locator("[data-conversation-cancel]").press("Enter");
  await page.evaluate(() => window.dispatchEvent(new Event("resume-read")));
  await page.waitForFunction(() => document.documentElement.dataset.readEnded === "true");
  assert.equal(await panel.locator("[data-question-pick]:checked").count(), 2);
  await upload("new.json", input);
  await replace.press("Enter");
  await panel.locator("[data-question-next]").press("Enter");
  assert.equal(await rows.count(), 3);
  assert.doesNotMatch(await panel.innerHTML(), /hidden-text/);
  await panel.locator("[data-question-source]").selectOption("2");
  assert.equal(await rows.count(), 1);
  await panel.locator("[data-question-batch]").press("Enter");
  const editor = page.locator("[data-task-editor]");
  await editor.locator(":scope > summary").press("Enter");
  await editor.getByLabel("Paste tasks").fill("Retain draft");
  await panel.locator("[data-question-protect]").waitFor();
  assert.ok(await panel.locator("[data-question-handoff]").isDisabled());
  await panel.locator(":scope > summary").press("Enter");
  await panel.locator("[data-conversation-questions]").waitFor({ state: "detached" });
  assert.equal(await editor.getByLabel("Paste tasks").inputValue(), "Retain draft");
  assert.deepEqual(unexpected, []);
});

test("5.18 · complete a follow-up, match both previews, withdraw and hand off a citation in five languages", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["en", 320], ["zh-CN", 1280], ["ja", 780], ["ko", 390], ["zh-TW", 1024],
  ] as const) {
    const page = await browser.newPage({
      locale, viewport: { width, height: process.env.ANALYSIS_UI_SCREENSHOTS ? 3200 : 1080 },
      colorScheme: width <= 390 ? "dark" : "light", reducedMotion: "reduce",
    });
    const { panel, unexpected } = await openChats(page, locale);
    const filter = panel.locator("[data-question-filter]");
    await filter.selectOption("pending");
    const pick = panel.locator("[data-question-pick]");
    assert.equal(await pick.count(), 1);
    await pick.press("Space");
    const consent = panel.locator("[data-question-consent]");
    assert.ok(await consent.isDisabled());
    await panel.locator("[data-context-locate]").press("Enter");
    const mode = panel.locator("[data-followup-mode]");
    await mode.selectOption("defer");
    assert.equal(await panel.locator("[data-question-pick]:checked").count(), 0);
    const current = panel.locator("[data-question-row]:has([data-followup-mode])");
    assert.ok(await current.locator("[data-question-pick]").isDisabled());
    await mode.selectOption("premise");
    await current.locator("[data-question-pick]").press("Space");
    const premise = panel.locator("[data-shared-premise]");
    assert.equal(await premise.inputValue(), "");
    await premise.fill("Use the updated pickup schedule.");
    await consent.press("Space");
    await panel.locator("[data-premise-withdraw]").press("Enter");
    assert.equal(await consent.isChecked(), false);
    assert.ok(await consent.isDisabled());
    await mode.selectOption("premise");
    await premise.fill("Use the updated pickup schedule.");
    await panel.locator("[data-question-editor]").fill("What time does the post office open?");
    await panel.locator("[data-material-mode]").selectOption("support");
    assert.ok(await consent.isDisabled());
    await panel.locator("[data-material-excerpts]").fill("Bank opens at 10.\nPost office opens at 8.");
    await panel.locator("[data-citation-number]").selectOption("2");
    const exact = panel.locator("[data-exact-answer]");
    await exact.fill("10");
    assert.ok(await consent.isDisabled());
    await exact.fill("8");
    const preview = panel.locator("[data-context-preview]");
    await preview.locator(":scope > summary").press("Enter");
    const a = await preview.locator('[data-context-side="A"]').innerText();
    const b = await preview.locator('[data-context-side="B"]').innerText();
    assert.equal(a, b);
    assert.match(a, /Use the updated pickup schedule/);
    assert.match(a, /\[2\] Post office opens at 8/);
    assert.doesNotMatch(a, /Example reply|delivery update|Can you make that more formal/);
    await checkAnalysisPanel(current, "follow-up-citation-" + locale);
    await exact.press("Escape");
    await exact.waitFor({ state: "detached" });
    assert.doesNotMatch(await panel.innerHTML(), /updated pickup|office opens|Bank opens/);
    if (locale === "en") {
      const summary = await previewAndSave(panel);
      assert.equal(summary.selectedIncomplete, 0);
      assert.ok(Object.values(summary).every(Number.isSafeInteger));
    }
    await consent.press("Space");
    await panel.locator("[data-question-handoff]").press("Enter");
    const review = page.locator("[data-import-review]");
    await review.waitFor();
    assert.doesNotMatch(await review.innerText(), /Example reply|delivery update|Bank opens|updated pickup/);
    assert.deepEqual(unexpected, []);
    await page.close();
  }
});
