import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { evaluatePersonalJson } from "@/lib/agent/benchmark-personal-json";
import { retestFixture } from "./fixtures/retest-history";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

test("39 · saved JSON answers, offline contract replay, keyboard jumps and counts only", async t => {
  const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;
  const browser = await engine.launch();
  t.after(() => browser.close());
  const { session, log: evaluation } = retestFixture(7, false, 2).prior;
  for (const [side, group] of evaluation.results.entries()) {
    for (const [index, sample] of group.samples.entries()) {
      const rule = evaluation.personalCaseSnapshot![Math.floor(index / 2)].jsonRule!;
      const body = side && index === 0 ? '```json\n{"n":42}\n```'
        : side && index === 1 ? '{"n":"42","secret-key":"private"}' : '{"n":42}';
      Object.assign(sample, { outputText: body }, evaluatePersonalJson(body, rule, sample.itemId!));
    }
  }
  const page = await browser.newPage({ locale: "en-US", viewport: { width: 320, height: 930 }, colorScheme: "dark", reducedMotion: "reduce" });
  const unexpected: string[] = [];
  page.setDefaultTimeout(18000);
  page.on("pageerror", e => unexpected.push(e.message));
  await page.route("**/api/**", route => {
    const request = route.request();
    if (request.method() !== "GET" || /case-|secret-key|private/.test(decodeURIComponent(request.url())))
      unexpected.push(request.method());
    return route.fulfill({ json: new URL(request.url()).searchParams.get("id") === session.id
      ? { session, evaluation, pilot: null, progress: null } : { sessions: [] } });
  });
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  await page.goto(base + "/benchmarks/upgrade?id=" + session.id);
  await page.locator("summary").filter({ hasText: /发票/ }).first().click();
  const pane = page.locator("[data-answer-contract]").first();
  await pane.locator(":scope > summary").press("Enter");
  const cards = pane.locator("[data-contract-results]");
  await cards.waitFor();
  assert.match(await cards.innerText(), /12\s*\/\s*14/);
  assert.doesNotMatch(await pane.innerText(), /secret-key|private/);
  if (process.env.ANALYSIS_UI_SCREENSHOTS) await page.setViewportSize({ width: 320, height: 2900 });
  await checkAnalysisPanel(pane, "answers-contract-narrow");
  if (process.env.ANALYSIS_UI_SCREENSHOTS) await page.setViewportSize({ width: 320, height: 930 });
  const policy = pane.locator("[data-contract-policy]");
  await policy.selectOption("fence");
  assert.match(await cards.innerText(), /13\s*\/\s*14/);
  const paths = pane.getByRole("checkbox").first();
  await paths.press("Space");
  await pane.locator("[data-contract-template]").press("Space");
  const draft = pane.locator("textarea");
  assert.ok(JSON.parse(await draft.inputValue()).properties.n);
  await draft.fill('{"type":"object","unexpected":true}');
  await pane.getByRole("alert").waitFor();
  assert.equal(await cards.count(), 0);
  assert.equal(await pane.locator("[data-contract-download]").count(), 0);
  await draft.fill('{"type":"object","properties":{"n":{"type":"number","minimum":41}},"required":["n"]}');
  await cards.waitFor();
  await paths.press("Space");
  assert.equal(await draft.count(), 0);
  assert.doesNotMatch(await pane.innerText(), /secret-key|private|minimum/);
  await pane.locator("[data-contract-view]").selectOption("loss");
  await pane.locator("[data-contract-fault]").selectOption("type");
  const records = pane.locator("[data-contract-row]");
  assert.equal(await records.count(), 1);
  await pane.locator("[data-contract-origin]").selectOption("retests");
  assert.equal(await records.count(), 0);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    pane.locator("[data-contract-download]").press("Enter"),
  ]);
  const text = await readFile(await file.path(), "utf8");
  const summary = JSON.parse(text);
  assert.equal(summary.counts.planned, 14);
  assert.equal(summary.counts.candidate.accepted, 13);
  assert.equal(summary.counts.candidate.recovered, 1);
  assert.doesNotMatch(text, /secret-key|private|minimum|source-|case-|发票|题目|outputText|variantKey/);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.emulateMedia({ colorScheme: "light" });
  await paths.press("Space");
  await pane.locator("[data-contract-template]").press("Space");
  await pane.locator("[data-contract-next]").press("Enter");
  await pane.locator("[data-contract-next]").press("Enter");
  assert.equal(await records.count(), 4);
  await checkAnalysisPanel(pane, "answers-contract-desktop");
  const number = (await pane.locator("[data-contract-jump]").last().innerText()).match(/#(\d+)/)?.[1];
  assert.ok(number);
  await pane.locator("[data-contract-jump]").last().press("Enter");
  const focused = page.locator(".answer-line[open] > summary:focus");
  await focused.waitFor();
  assert.match(await focused.innerText(), new RegExp("#" + number + "\\b"));
  assert.deepEqual(unexpected, []);
});
