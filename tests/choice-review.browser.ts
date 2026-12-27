import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium, webkit, type Page } from "playwright";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture, scoreFrozenFixture } from "./fixtures/upgrade-report";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
const engine = process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium;

async function openReport(page: Page, blind = false) {
  const input = upgradeReportFixture(6, blind, 2);
  const { log, cases, baselineId, candidateId } = input;
  for (const c of cases) c.critical = false;
  const prompt = "LOCAL-CHOICE-CANARY" + "secret".repeat(120);
  log.personalCaseSnapshot![0].prompt = prompt;
  cases[0].prompt = prompt;
  if (!blind) {
    log.results[1].samples[0].passed = false;
    log.results[0].samples[3].passed = false;
    log.results[1].samples[3].latencyMs = 3600;
    scoreFrozenFixture(input);
  }
  const selected = cases.map((c) => ({ ...c, source: c.sourceGroupId, partition: "holdout" }));
  const id = randomUUID(),
    createdAt = new Date().toISOString();
  const detail = {
    session: {
      id,
      createdAt,
      settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
      jobs: { evaluation: { status: "completed", runId: id, startedAt: createdAt, pid: 1 } },
      policy: defaultUpgradePolicy(),
      plan: {
        baselineId,
        candidateId,
        seed: "seed",
        rounds: 2,
        totalCalls: 24,
        sourceCount: 6,
        mode: "stratified",
        population: selected,
        selected,
        input: { pack: { label: "private-local-work", cases: selected }, mode: "stratified" },
      },
      identities: log.results.map((g) => g.modelIdentity),
      revisions: [],
      votes: [],
    },
    evaluation: log,
    pilot: null,
    progress: null,
  };
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    if (req.method() !== "GET") {
      writes.push(req.method());
      return route.abort();
    }
    return route.fulfill({ json: req.url().includes("?id=") ? detail : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + id, { waitUntil: "domcontentloaded" });
  const scene = page.locator("details.up-scene").first();
  await scene.locator(":scope > summary").press("Enter");
  return { scene, writes, prompt };
}

test("6.35–39 personal choice review · private task trade-offs, frozen priorities and local review in five languages", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  for (const [locale, width] of [
    ["zh-CN", 1300],
    ["en", 1000],
    ["zh-TW", 320],
    ["ko", 680],
    ["ja", 390],
  ] as const) {
    const page = await browser.newPage({
      locale,
      viewport: { width, height: 1024 },
      reducedMotion: "reduce",
      colorScheme: width <= 390 ? "dark" : "light",
    });
    page.setDefaultTimeout(18000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const { scene, writes } = await openReport(page);
    const original = await scene.getAttribute("data-verdict");
    const panel = scene.locator("[data-choice-review]");
    const heading = panel.locator(":scope > summary");
    await heading.press("Enter");
    const filters = panel.locator("[data-choice-filter]");
    await filters.waitFor();
    assert.doesNotMatch(await panel.innerText(), /LOCAL-CHOICE-CANARY|source-0|case-0|回答old/);
    const source = panel.locator("[data-choice-source]");
    await source.selectOption("1");
    await filters.selectOption("fasterLoss");
    assert.match(await panel.locator("[data-choice-count]").innerText(), /1\s*\/\s*6/);
    const mode = (name: string) => panel.locator('[data-choice-view="' + name + '"]');
    const prompts = panel.locator("[data-choice-prompts]");
    await prompts.press("Space");
    assert.match(await panel.innerText(), /LOCAL-CHOICE-CANARY/);
    await prompts.press("Space");
    await source.selectOption("");
    await filters.selectOption("all");
    await panel.locator("[data-choice-scan]").press("Enter");
    await panel
      .locator("[data-choice-progress]")
      .filter({ hasText: /6\s*\/\s*6/ })
      .waitFor();
    await panel.locator("[data-choice-omitted]").waitFor();
    await filters.selectOption("fasterLoss");
    await panel.locator("[data-protect-task]").press("Space");
    await panel.locator('[data-choice-safety="failed"]').waitFor();
    assert.equal(await panel.locator("[data-choice-omit]").count(), 0);
    if (process.env.ANALYSIS_UI_SCREENSHOTS) {
      const height = await panel.evaluate((el) => el.scrollHeight);
      if (height > 820) await page.setViewportSize({ width, height: height + 210 });
    }
    await checkAnalysisPanel(panel, "choice-tasks-" + locale);
    await mode("limits").press("Enter");
    const limit = panel.locator("[data-choice-limit]");
    const compare = panel.locator("[data-choice-grid]");
    await limit.fill("0");
    assert.ok(await compare.isDisabled());
    await limit.fill("400");
    await compare.press("Enter");
    assert.equal(await panel.locator("[data-limit-point]").count(), 12);
    await panel.locator("[data-choice-changed]").press("Space");
    const changed = await panel.locator("[data-limit-point]").count();
    assert.ok(changed > 0 && changed < 12);
    await checkAnalysisPanel(panel, "choice-limits-" + locale);
    await limit.fill("700");
    assert.equal(await panel.locator("[data-limit-point]").count(), 0);
    await mode("next").press("Enter");
    const first = panel.locator('[data-choice-item="1"]');
    await first.locator("[data-choice-done]").press("Space");
    await checkAnalysisPanel(panel, "choice-next-" + locale);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      panel.locator("[data-choice-export]").press("Enter"),
    ]);
    const result = await readFile(await download.path(), "utf8");
    assert.equal(JSON.parse(result).checked, 1);
    assert.doesNotMatch(result, /LOCAL-CHOICE-CANARY|case-|source-|回答|发票|private-local-work|old|new/);
    const progress = panel.locator("[data-review-progress]");
    const [saved] = await Promise.all([
      page.waitForEvent("download"),
      progress.locator("[data-progress-save]").press("Enter"),
    ]);
    const raw = await readFile(await saved.path(), "utf8");
    assert.deepEqual(JSON.parse(raw).checked, [1]);
    assert.doesNotMatch(raw, /LOCAL-CHOICE-CANARY|case-|source-|回答|发票|private-local-work|old|new/);
    const upload = (text: string, name = "private-progress.json") => ({
      name,
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });
    const file = progress.locator("[data-progress-file]");
    assert.equal(await file.isVisible(), false, "The localized button is the only visible file picker");
    const clear = progress.locator("[data-progress-clear]");
    const preview = progress.locator("[data-progress-preview]");
    const restore = progress.locator("[data-progress-apply]");
    const marked = first.locator("[data-choice-done]");
    await clear.press("Enter");
    assert.ok(!(await marked.isChecked()));
    assert.ok(await progress.locator("[data-progress-open]").evaluate((node) => node === document.activeElement));
    await file.setInputFiles(upload(result));
    await progress.getByRole("alert").waitFor();
    assert.equal(await restore.count(), 0);
    await file.setInputFiles(upload(raw));
    await preview.waitFor();
    assert.ok(!(await marked.isChecked()));
    await progress.locator("[data-progress-cancel]").press("Enter");
    assert.ok(!(await marked.isChecked()));
    await file.setInputFiles(upload(raw));
    await preview.waitFor();
    await checkAnalysisPanel(progress, "choice-progress-" + locale);
    await restore.press("Enter");
    assert.ok(await marked.isChecked());
    await progress.locator("[data-progress-next]").press("Enter");
    assert.ok(await panel.locator("[data-choice-done]:focus").evaluate((node) => !(node as HTMLInputElement).checked));
    await page.evaluate(`(() => {
      const original = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        if(this.name === 'late-review.json')await new Promise(resolve=>{
          document.addEventListener('resume-choice',resolve,{once:true});
          document.documentElement.dataset.holdReview='yes';
        });
        return original.call(this);
      };
    })()`);
    await file.setInputFiles(upload(raw, "late-review.json"));
    await page.waitForFunction(() => document.documentElement.dataset.holdReview === "yes");
    await clear.press("Enter");
    await page.evaluate(() => document.dispatchEvent(new Event("resume-choice")));
    await progress.locator('[data-progress-state="cleared"]').waitFor({ state: "attached" });
    assert.ok(!(await marked.isChecked()));
    assert.equal(await restore.count(), 0);
    await first.locator("[data-choice-goto]").press("Enter");
    assert.equal(await panel.locator("[data-choice-task]").inputValue(), "1");
    await panel.locator('[data-review-round="2"]').press("Enter");
    await page.waitForFunction(
      () => document.activeElement?.tagName === "SUMMARY" && document.activeElement.textContent?.includes("#2"),
    );
    assert.equal(await scene.getAttribute("data-verdict"), original);
    await heading.press("Enter");
    await filters.waitFor({ state: "detached" });
    await heading.press("Enter");
    await panel.locator('[data-choice-safety="empty"]').waitFor();
    assert.equal(await filters.inputValue(), "all");
    await mode("next").press("Enter");
    await file.setInputFiles(upload(raw));
    await progress.locator('[data-progress-conflict="queue"]').waitFor();
    assert.equal(await restore.count(), 0);
    assert.deepEqual(writes, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
});

test("6.35 · no directional review before blind review is revealed", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "en" });
  const { scene, writes } = await openReport(page, true);
  await scene.locator("[data-load-rows], .up-breakdown").first().waitFor();
  assert.equal(await scene.locator("[data-choice-review]").count(), 0);
  assert.equal(await scene.locator("[data-review-progress]").count(), 0);
  assert.deepEqual(writes, []);
});
