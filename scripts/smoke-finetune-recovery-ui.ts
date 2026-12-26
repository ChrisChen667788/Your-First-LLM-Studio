import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium, type Locator } from "playwright";
import type { AgentFineTuneJob, AgentFineTuneOperation, AgentFineTuneSummary } from "@/lib/agent/types";
import { getFineTuneStudioCopy } from "@/features/finetune/studio-copy";
import { normalizeLocale } from "@/lib/i18n";

const timestamp = "2026-09-21T00:00:00.000Z";
const output = path.resolve("output/playwright/finetune-recovery");

function fixtureSummary(): AgentFineTuneSummary {
  const jobs: AgentFineTuneJob[] = (["failed", "cancelled", "completed", "staged"] as const).map((status) => ({
    id: `ft-ui-fixture-${status}`,
    recipeId: "ui-fixture-recipe",
    datasetId: "ui-fixture-dataset",
    status,
    createdAt: timestamp,
    updatedAt: timestamp,
    adapterName: `UI fixture: ${status}`,
    bundlePath: `/isolated-ui-fixture/${status}`,
    outputDir: `/isolated-ui-fixture/${status}/artifacts`,
    baseModelRef: "fixture/local-model",
    ...(status === "staged" ? {} : { startedAt: timestamp, completedAt: timestamp }),
    curve: [],
    checkpointEvents: [],
    recentLogLines: [],
  }));
  const operations = ["verified", "legacy"].map((state): AgentFineTuneOperation => ({
    id: `ft-ui-export-${state}`,
    kind: "export-adapter",
    status: "completed",
    title: `UI fixture export: ${state}`,
    createdAt: timestamp,
    updatedAt: timestamp,
    outputDir: "/isolated-ui-fixture/exports",
    summary: "Isolated UI fixture",
    artifacts: [],
    metadata: state === "verified"
      ? { recoveryStatus: "completed", recoveryScope: "local-artifact-recovery",
          recoveryManifestDigest: "a".repeat(64), resumeExecuted: false }
      : { recoveryStatus: "hold-unpinned", recoveryScope: "none", resumeExecuted: false },
  }));
  return { generatedAt: timestamp, dataDir: "/isolated-ui-fixture", localTargets: [],
    datasets: [], recipes: [], jobs, adapters: [], operations };
}

async function fitsViewport(locator: Locator) {
  const bounds = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right, clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth, viewport: innerWidth };
  });
  assert.ok(bounds.clientWidth > 0 && bounds.left >= -1 && bounds.right <= bounds.viewport + 1 &&
    bounds.scrollWidth <= bounds.clientWidth + 1, `Horizontal overflow: ${JSON.stringify(bounds)}`);
  return bounds;
}

async function main() {
  assert.equal(process.env.FINETUNE_UI_BUILD_READY, "1",
    "Wait for final production build confirmation, then set FINETUNE_UI_BUILD_READY=1. Do not run against the old build.");
  const base = new URL(process.env.BASE_URL || "http://127.0.0.1:3012");
  assert.ok(["http:", "https:"].includes(base.protocol));
  assert.ok(!base.username && !base.password, "Do not put credentials in BASE_URL.");
  mkdirSync(output, { recursive: true });
  const results: Array<Record<string, unknown>> = [];
  const browser = await chromium.launch();
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      for (const locale of ["en-US", "zh-CN"]) {
        const appLocale = normalizeLocale(locale);
        const text = getFineTuneStudioCopy(locale === "en-US");
        const summary = fixtureSummary();
        const context = await browser.newContext({ viewport, locale, deviceScaleFactor: 1, serviceWorkers: "block" });
        const errors: string[] = [];
        const consoleErrors: string[] = [];
        const blockedWrites: string[] = [];
        const forwardedReads: string[] = [];
        const mockedReads: string[] = [];
        const screenshots: string[] = [];
        const controls: Array<Record<string, unknown>> = [];
        const suffix = `${locale}-${viewport.width}`;
        let failure: string | null = null;
        let documentFits = false;
        await context.addInitScript((value) => localStorage.setItem("agent-ui-locale", value), appLocale);

        // Register before navigation: no application write or training request reaches the server.
        await context.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (!["GET", "HEAD"].includes(request.method())) {
            blockedWrites.push(`${request.method()} ${url.pathname}`);
            await route.fulfill({ status: 403, json: { error: "Fine-tune UI smoke blocks all writes." } });
            return;
          }
          if (url.origin !== base.origin) { await route.abort("blockedbyclient"); return; }
          if (url.pathname === "/api/finetune") {
            mockedReads.push(url.pathname);
            await route.fulfill({ json: { ok: true, summary } });
          } else if (url.pathname === "/api/agent/targets") {
            mockedReads.push(url.pathname);
            await route.fulfill({ json: { targets: [] } });
          } else if (url.pathname === "/api/finetune/reproducible-recipes") {
            mockedReads.push(url.pathname);
            await route.fulfill({ json: { localStatus: "hold", productionStatus: "hold", checks: {},
              summary: { implementedBackends: 1, samplePlanMode: "worker-ready", qualityExportStatus: "hold" },
              blockers: [] } });
          } else {
            if (url.pathname.startsWith("/api/")) forwardedReads.push(url.pathname);
            await route.continue();
          }
        });

        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
        const screenshot = async (name: string, target?: Locator) => {
          const file = `${name}-${suffix}.png`;
          if (target) await target.screenshot({ path: path.join(output, file) });
          else await page.screenshot({ path: path.join(output, file), fullPage: true });
          screenshots.push(file);
        };
        try {
          const response = await page.goto(new URL("/fine-tune", base).href, { waitUntil: "networkidle", timeout: 90_000 });
          assert.ok(response?.ok(), `Fine-tune page returned ${response?.status()}`);
          await page.waitForFunction((value) => document.documentElement.lang === value, appLocale);
          assert.ok(mockedReads.includes("/api/finetune"), "Fine-tune API snapshot was not intercepted.");
          await page.getByRole("button", { name: new RegExp(`^${text.tabRuns}`) }).click();
          for (const label of [text.jobGroupNeedsReview, text.jobGroupCompleted, text.jobGroupStaged]) {
            const toggle = page.locator("button[aria-expanded]").filter({ hasText: label });
            await toggle.waitFor({ state: "visible" });
            assert.equal(await toggle.count(), 1, `Ambiguous job group: ${label}`);
            if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
          }

          for (const job of summary.jobs) {
            const boundary = page.locator(`#resume-boundary-${job.id}`);
            await boundary.waitFor({ state: "visible" });
            const card = boundary.locator("..");
            assert.ok(await card.getByText(job.adapterName, { exact: true }).isVisible());
            const start = card.getByRole("button", { name: text.startJob, exact: true });
            const resume = card.getByRole("button", { name: text.resumeJob, exact: true });
            const rerun = card.getByRole("button", { name: text.rerunJob, exact: true });
            const fresh = job.status === "staged";
            assert.equal(await start.isDisabled(), !fresh, `${job.status}: unexpected Start state`);
            assert.equal(await resume.isDisabled(), true, `${job.status}: Resume must be disabled`);
            assert.equal(await resume.getAttribute("title"), text.resumeUnavailable);
            assert.equal(await resume.getAttribute("aria-describedby"), `resume-boundary-${job.id}`);
            assert.equal((await boundary.innerText()).trim(), text.resumeUnavailable);
            assert.equal(text.rerunJob, locale === "en-US" ? "Rerun as new job" : "新建作业重跑");
            if (fresh) assert.equal(await rerun.count(), 0);
            else assert.equal(await rerun.isEnabled(), true, `${job.status}: fresh-job rerun unavailable`);
            const fits = await fitsViewport(card);
            const buttonFits = await fitsViewport(start.locator(".."));
            await screenshot(`controls-${job.status}`, card);
            controls.push({ fixtureJobId: job.id, status: job.status, startEnabled: fresh,
              resumeDisabled: true, resumeLabel: text.resumeJob, rerunLabel: fresh ? null : text.rerunJob, fits, buttonFits });
          }
          await screenshot("runs");

          await page.getByRole("button", { name: new RegExp(`^${text.tabAssets}`) }).click();
          await page.getByText(text.recoveryArtifactsVerified, { exact: true }).waitFor({ state: "visible" });
          await page.getByText(text.recoveryUnpinned, { exact: true }).waitFor({ state: "visible" });
          const reports = page.getByText(text.operationHistory, { exact: true }).locator("..").locator("..");
          await fitsViewport(reports);
          await screenshot("recovery-status", reports);
          documentFits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
          assert.ok(documentFits, "Document overflows the viewport.");
          assert.deepEqual(blockedWrites, [], "Unexpected mutation attempt was blocked; no write reached the server.");
          assert.deepEqual(errors, []);
          assert.deepEqual(consoleErrors, []);
        } catch (error) {
          failure = error instanceof Error ? error.message : String(error);
          try { await screenshot("failure"); } catch { /* Retain failure report even if screenshot capture fails. */ }
        } finally {
          await context.close();
          results.push({ locale, appLocale, viewport, status: failure ? "failed" : "pass", failure, controls,
            documentFits, screenshots, mockedReads, forwardedReads, blockedWrites, errors, consoleErrors });
        }
      }
    }
  } finally {
    await browser.close();
    const passed = results.filter((result) => result.status === "pass").length;
    const report = { schemaVersion: "finetune.recovery-ui-smoke.v1", generatedAt: new Date().toISOString(),
      baseUrl: base.origin, status: results.length === 4 && passed === 4 ? "pass" : "failed",
      evidenceTier: "Production /fine-tune UI with in-memory fixture API snapshots; no worker, inference, or real job/corpus mutations.",
      buildReadinessConfirmed: true, mutationRequestsForwarded: 0, actionsInvoked: ["workspace-tabs", "job-group-toggles"],
      totals: { expected: 4, executed: results.length, passed }, results };
    writeFileSync(path.join(output, "report.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(JSON.stringify(report));
    if (report.status !== "pass") process.exitCode = 1;
  }
}

void main().catch((error) => { console.error(error); process.exitCode = 1; });
