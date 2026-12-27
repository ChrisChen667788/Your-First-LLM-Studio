import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { readFileSync } from "node:fs";
import { series } from "./fixtures/switch-trail";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("audit a saved sequence with optional prompts, strict time budget, keyboard, stale data and safe export", async (t) => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const { last, build } = series(7);
  const { session, log: evaluation } = last;
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  for (const [locale, width] of [
    ["en", 320],
    ["zh-CN", 1280],
    ["zh-TW", 440],
    ["ko", 720],
    ["ja", 920],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1000 },
      colorScheme: width <= 720 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.setDefaultTimeout(14500);
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/**", async (route) => {
      const req = route.request(),
        p = new URL(req.url()).searchParams;
      if (req.method() !== "GET" || /题目|case-/.test(decodeURIComponent(req.url()))) errors.push(req.method());
      if (p.get("view") === "trail") {
        const index = calls++;
        if (index === 0) await gate;
        const data = build(Number(p.get("depth")));
        if (index === 1) data.logId = "stale";
        return route.fulfill({ json: data });
      }
      return route.fulfill({
        json: p.get("id") === session.id ? { session, evaluation, pilot: null, progress: null } : { sessions: [] },
      });
    });
    await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
    await page.waitForFunction((target) => document.documentElement.lang === target, locale);
    const panel = page.locator("[data-switch-trail]");
    const toggle = panel.locator("summary").first();
    await toggle.press("Enter");
    assert.equal(calls, 0);
    const read = panel.locator("[data-read-trail]");
    const requested = page.waitForRequest(/view=trail/);
    await read.press("Enter");
    await requested;
    await panel.locator("button").first().press("Enter");
    release();
    await read.press("Enter");
    await panel.getByRole("status").filter({ hasText: /.+/ }).first().waitFor();
    assert.equal(await panel.locator("[data-trend]").count(), 0);
    await read.press("Enter");
    const again = panel.locator('[data-trend="again"]');
    await again.waitFor();
    assert.doesNotMatch(await panel.innerText(), /题目\d/);
    await panel.locator("input[type=checkbox]").check();
    assert.match(await panel.innerText(), /题目\d/);
    await panel.locator("input[type=checkbox]").uncheck();
    await panel.locator("[data-deadline]").fill("0");
    await panel.getByRole("alert").waitFor();
    await panel.locator("[data-deadline]").fill("500");
    await panel.locator("[data-pattern]").selectOption("again");
    assert.equal(await panel.locator("[data-trend]").count(), 1);
    await panel.locator("[data-retry-list] summary").press("Enter");
    const retry = panel.locator("[data-retry-list]");
    await retry.locator("input").fill("3");
    assert.match(await retry.innerText(), /0 \/ 3/);
    await retry.locator("input").fill("4");
    assert.match(await retry.innerText(), /4 \/ 4/);
    await page.setViewportSize({ width, height: Math.ceil(await panel.evaluate((n) => n.scrollHeight)) + 460 });
    await checkAnalysisPanel(panel, "switch-trail-" + locale);
    await panel.locator("[data-trail-share] summary").press("Enter");
    const file = page.waitForEvent("download");
    await panel.locator("[data-trail-share] button").press("Enter");
    const text = readFileSync(await (await file).path(), "utf8");
    const totals = JSON.parse(text);
    assert.equal(totals.tasks, 7);
    assert.equal(totals.patterns.again, 1);
    assert.doesNotMatch(text, /source-|case-|题目|invoices|manifest|outputText/);
    await toggle.press("Enter");
    await panel.locator("[data-trail-share]").waitFor({ state: "detached" });
    assert.equal(calls, 3);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("3.16.5 / 3.17.5 / 3.19.5 real timeout, delayed first result, timing ceilings and six-item view reset", async (t) => {
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const page = await browser.newPage({
    locale: "en",
    viewport: { width: 900, height: 950 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(20000);
  const { last, build } = series(8);
  const { session, log: evaluation } = last;
  const writes: string[] = [];
  const taskIndex = (id: number) => session.plan.selected.findIndex(c => c.caseId === "case-" + id);
  let attempts = 0,
    release!: () => void,
    flushed!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const staleHandled = new Promise<void>((resolve) => {
    flushed = resolve;
  });
  t.after(() => release());
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    if (request.method() !== "GET") writes.push(request.method());
    const params = new URL(request.url()).searchParams;
    if (params.get("view") !== "trail")
      return route.fulfill({
        json:
          params.get("id") === session.id
            ? { session, evaluation, pilot: null, progress: null }
            : { sessions: [] },
      });
    const attempt = ++attempts;
    const json = build(Number(params.get("depth")));
    const latest = json.columns.at(-1)!;
    const complete = latest.cells[taskIndex(3)], incomplete = latest.cells[taskIndex(2)];
    assert.ok(typeof complete !== "string" && typeof incomplete !== "string");
    assert.deepEqual(incomplete.pass, [false, false]);
    complete.elapsed = [100, attempt === 1 ? 888 : 100.2];
    incomplete.elapsed = [100.2, null];
    if (attempt === 1) {
      await blocked;
      // The browser may have discarded the intercepted request when its own timer fired.
      try {
        await route.fulfill({ json });
      } catch {
        /* aborted */
      } finally {
        flushed();
      }
    } else await route.fulfill({ json });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
  await page.locator('html[lang="en"]').waitFor();
  const panel = page.locator("[data-switch-trail]");
  await panel.locator("summary").first().press("Enter");
  const read = panel.locator("[data-read-trail]");
  await read.waitFor();
  const rows = panel.locator("[data-trend]");
  const start = performance.now();
  await read.press("Enter");
  await panel.getByText(/Timed out or records changed/).waitFor({ timeout: 30000 });
  assert.ok(performance.now() - start >= 11900, "must use the actual 12-second timeout");
  assert.equal(attempts, 1);
  assert.equal(await rows.count(), 0);
  await read.press("Enter");
  await rows.nth(5).waitFor();
  assert.equal(await rows.count(), 6);
  const more = panel.getByRole("button", { name: "Show more" });
  await more.press("Enter");
  const numbers = async () =>
    (await rows.locator("strong").allInnerTexts())
      .map((s) => Number(s.match(/^#(\d+)/)?.[1]))
      .sort((a, b) => a - b);
  assert.deepEqual(await numbers(), [1, 2, 3, 4, 5, 6, 7, 8]);
  const task = (n: number) =>
    rows.filter({ has: page.locator("strong").filter({ hasText: new RegExp("^#" + n + " ·") }) });
  const latest = (n: number) => task(n).locator("li").last();
  assert.equal(await latest(taskIndex(3) + 1).locator("span").innerText(), "≤ 101 ms");
  assert.equal(await latest(taskIndex(2) + 1).locator("span").count(), 0);
  release();
  await staleHandled;
  await panel.getByRole("combobox", { name: "Order", exact: true }).selectOption("slow");
  assert.equal(await rows.count(), 6);
  await more.press("Enter");
  assert.deepEqual(await numbers(), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(await latest(taskIndex(3) + 1).locator("span").innerText(), "≤ 101 ms");
  assert.doesNotMatch(await panel.innerText(), /888 ms/);
  await panel.getByRole("checkbox", { name: "Show current prompts" }).check();
  await panel.locator("[data-pattern]").selectOption("again");
  assert.deepEqual(await numbers(), [taskIndex(0) + 1]);
  assert.match(await rows.innerText(), /题目0/);
  await panel.getByText("Matching 1 / 8", { exact: true }).waitFor();
  await panel.getByRole("button", { name: "Reset view" }).press("Enter");
  assert.equal(await rows.count(), 6);
  assert.equal(await panel.getByRole("combobox", { name: "Order", exact: true }).inputValue(), "required");
  await panel.getByText("Matching 8 / 8", { exact: true }).waitFor();
  assert.doesNotMatch(await panel.innerText(), /题目\d/);
  assert.equal(attempts, 2);
  assert.deepEqual(writes, []);
});
