import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

async function main() {
  const base = process.env.BASE_URL || "http://127.0.0.1:3012";
  const directory = mkdtempSync(path.join(os.tmpdir(), "product-recovery-ui-"));
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  const keyA = "browser-dataset-alpha-key";
  const keyB = "browser-dataset-beta-key";
  process.env.FIRST_LLM_RETRIEVAL_DATASET_KEYS = JSON.stringify([
    { key: keyA, datasetId: "alpha", permissions: ["read", "index"] },
    { key: keyB, datasetId: "beta", permissions: ["read", "index"] },
  ]);
  const handlers = await import("@/features/retrieval/application");
  const queryHandlers = await import("@/features/retrieval/query-application");
  const index = await import("@/lib/agent/knowledge-index");
  const output = path.resolve("output/playwright/product-recovery");
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      for (const locale of ["en-US", "zh-CN"]) {
        rmSync(directory, { recursive: true, force: true }); mkdirSync(directory, { recursive: true });
        const en = locale === "en-US";
        const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
        await context.addInitScript((value) => localStorage.setItem("agent-ui-locale", value), locale);
        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const statuses: number[] = [];
        await page.route("**/api/retrieval{,?*,/query*}", async (route) => {
          const incoming = route.request();
          const request = new Request(incoming.url(), { method: incoming.method(), headers: incoming.headers(), ...(incoming.method() !== "GET" ? { body: incoming.postData() } : {}) });
          const handler = new URL(incoming.url()).pathname.endsWith("/query") ? queryHandlers : handlers;
          const response = incoming.method() === "GET" ? await handler.GET(request) : await handler.POST(request);
          statuses.push(response.status);
          await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
        });
        try {
          await page.goto(`${base}/retrieval`, { waitUntil: "networkidle", timeout: 90000 });
          const panel = page.getByTestId("dataset-index-controls");
          const connect = async (dataset: string, key: string) => {
            await panel.getByLabel(en ? "Dataset" : "数据集", { exact: true }).fill(dataset);
            await panel.getByLabel(en ? "Dataset key" : "数据集密钥", { exact: true }).fill(key);
            await panel.getByRole("button", { name: en ? "Connect" : "连接", exact: true }).click();
            await panel.getByRole("button", { name: en ? "Preview re-index" : "预览重建", exact: true }).waitFor();
            await page.waitForFunction((label) => Array.from(document.querySelectorAll("button")).some((button) => button.textContent === label && !button.disabled), en ? "Preview re-index" : "预览重建");
          };
          await connect("alpha", keyA);
          await page.getByPlaceholder(en ? "Document title" : "文档标题", { exact: true }).fill("accounts.csv");
          await page.getByPlaceholder(en ? "Knowledge content" : "知识内容", { exact: true }).fill('id,note,amount\n0012,"alpha, beta",\n0007,"line one\nline two",0');
          await page.getByRole("button", { name: en ? "Save document" : "保存文档", exact: true }).click();
          await page.getByRole("button", { name: /accounts.csv/ }).waitFor();
          const previewButton = panel.getByRole("button", { name: en ? "Preview re-index" : "预览重建", exact: true });
          await previewButton.click();
          await panel.getByTestId("reindex-preview").waitFor();
          const csv = index.readKnowledgeDataset("alpha");
          assert.equal(csv.chunks[0].table?.cells[0], "0012");
          assert.equal(csv.chunks[0].table?.cells[2], "");
          await panel.screenshot({ path: path.join(output, `preview-${locale}-${viewport.width}.png`) });
          index.upsertKnowledgeDocuments([{ title: "Concurrent write", content: "New content after preview." }], "alpha");
          await panel.getByRole("button", { name: en ? "Apply re-index" : "应用重建", exact: true }).click();
          await panel.getByRole("alert").waitFor();
          assert.ok(statuses.includes(409));
          await previewButton.click();
          await panel.getByTestId("reindex-preview").waitFor();
          await panel.getByRole("button", { name: en ? "Apply re-index" : "应用重建", exact: true }).click();
          const rollback = panel.getByRole("button", { name: en ? "Roll back index" : "回滚索引", exact: true });
          await page.waitForFunction((label) => Array.from(document.querySelectorAll("button")).some((button) => button.textContent === label && !button.disabled), en ? "Roll back index" : "回滚索引");
          const rollbackDone = page.waitForResponse((response) => response.url().endsWith("/api/retrieval") && response.request().method() === "POST");
          page.once("dialog", (dialog) => dialog.accept()); await rollback.click();
          assert.equal((await rollbackDone).status(), 200);
          await page.waitForFunction((label) => Array.from(document.querySelectorAll("button")).some((button) => button.textContent === label && button.disabled), en ? "Roll back index" : "回滚索引");
          assert.equal(index.knowledgeIndexMetadata(index.readKnowledgeDataset("alpha")).rollbackId, null);
          await page.getByPlaceholder(en ? "Ask against indexed knowledge" : "输入针对已索引知识的问题").fill("0012 alpha");
          const queryDone = page.waitForResponse((response) => response.url().endsWith("/api/retrieval/query") && response.request().method() === "POST");
          await page.getByRole("button", { name: en ? "Run retrieval" : "执行检索", exact: true }).click();
          await queryDone;
          await connect("beta", keyB);
          await page.getByText(en ? "No indexed documents." : "暂无已索引文档。", { exact: true }).waitFor();
          assert.equal(await page.getByPlaceholder(en ? "Knowledge content" : "知识内容", { exact: true }).inputValue(), "");
          assert.equal(await page.getByRole("button", { name: /accounts.csv/ }).count(), 0);
          assert.equal(await page.getByPlaceholder(en ? "Ask against indexed knowledge" : "输入针对已索引知识的问题").inputValue(), "");
          const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]));
          assert.ok(!storage.includes(keyA) && !storage.includes(keyB));
          const fits = await panel.evaluate((element) => ({ width: element.clientWidth, scroll: element.scrollWidth, right: element.getBoundingClientRect().right, viewport: innerWidth }));
          assert.ok(fits.scroll <= fits.width + 1 && fits.right <= fits.viewport + 1, JSON.stringify(fits));
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          await panel.screenshot({ path: path.join(output, `final-${locale}-${viewport.width}.png`) });
          assert.deepEqual(errors, []);
          results.push({ viewport, locale, fits, errors, actions: ["key-scope", "csv-save", "preview", "stale-rejection", "reindex", "rollback", "query", "dataset-switch", "credential-storage-check"] });
        } finally { await context.close(); }
      }
    }
  } finally { await browser.close(); rmSync(directory, { recursive: true, force: true }); }
  const report = { generatedAt: new Date().toISOString(), evidenceTier: "production UI with isolated corpus and real application handlers; no real user corpus mutated", results };
  writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
