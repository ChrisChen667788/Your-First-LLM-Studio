import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { fixture, services, digest } from "../tests/helpers/activation-operations";
import { createActivationOperationsHandlers } from "@/features/evidence/activation-operations/application";

async function main() {
  const base = process.env.BASE_URL || "http://127.0.0.1:3011";
  const output = path.resolve("output/playwright/activation-review"); mkdirSync(output, { recursive: true });
  const browser = await chromium.launch(); const results = [];
  try {
    for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      for (const locale of ["en-US", "zh-CN"]) {
        const en = locale === "en-US"; const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
        await context.addInitScript((value) => localStorage.setItem("agent-ui-locale", value), locale);
        const page = await context.newPage(); const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
        const f = fixture(); const s = services(f);
        try {
          await page.goto(`${base}/experiments#activation-operations`, { waitUntil: "domcontentloaded", timeout: 90000 });
          const panel = page.locator("#activation-operations");
          await panel.getByText(en ? "Organization trust and policy configuration required." : "待配置组织受信公钥与运营策略。", { exact: true }).waitFor({ timeout: 90000 });
          await panel.scrollIntoViewIfNeeded();
          await panel.screenshot({ path: path.join(output, `empty-${locale}-${viewport.width}.png`) });
          s.intake.importBatch(f.complete(), 0, false, f.now);
          s.intake.importBatch([f.decision()], 1, false, f.now);
          s.intake.importBatch([{ ...f.envelope(), signature: Buffer.alloc(64).toString("base64") }], 2, false, f.now);
          const handlers = createActivationOperationsHandlers(s.operations);
          let failNext = false;
          await page.route("**/api/experiments/activation-operations**", async (route) => {
            if (failNext) { failNext = false; await route.fulfill({ status: 503, json: { ok: false, code: "unavailable" } }); return; }
            const incoming = route.request();
            const request = new Request(incoming.url(), { method: incoming.method(), headers: incoming.headers(), ...(incoming.method() === "POST" ? { body: incoming.postData() } : {}) });
            const response = incoming.method() === "POST" ? await handlers.POST(request) : await handlers.GET(request);
            await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
          });
          await panel.getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }).click();
          await panel.getByRole("button", { name: new RegExp(f.manifest.id) }).click();
          await panel.locator("tbody tr").first().waitFor(); assert.equal(await panel.locator("tbody tr").count(), 14);
          await panel.screenshot({ path: path.join(output, `coverage-${locale}-${viewport.width}.png`) });
          await panel.getByText(en ? "Operator access" : "操作员身份", { exact: true }).click();
          await panel.getByLabel(en ? "Operator ID" : "操作员 ID", { exact: true }).fill("reviewer-browser");
          await panel.getByRole("tab", { name: en ? "Quarantine" : "隔离事项", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Claim case" : "认领事项", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Release" : "释放认领", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Claim case" : "认领事项", exact: true }).waitFor();
          const quarantineId = s.ledgerStore.read().quarantines[0].id;
          s.intake.importBatch([f.envelope(0, { kind: "resolution", body: { quarantineId, reasonDigest: digest("browser-resolution") } })], 3);
          await panel.getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }).click();
          await panel.getByRole("tab", { name: en ? "Evidence" : "证据明细", exact: true }).click();
          await panel.getByLabel(en ? "Record kind" : "记录类型", { exact: true }).selectOption("decision");
          await panel.getByRole("button", { name: en ? "Preflight" : "预检", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Confirm operation" : "确认操作", exact: true }).click();
          await panel.getByRole("tab", { name: en ? "Admissions" : "接收记录", exact: true }).click();
          await panel.getByText(new RegExp(f.request.id)).waitFor();
          assert.equal(s.operations.summary().decisionAdmissions.length, 1);
          const download = page.waitForEvent("download"); await panel.getByRole("button", { name: en ? "Export audit" : "导出审计", exact: true }).click();
          await (await download).saveAs(path.join(output, `audit-${locale}-${viewport.width}.json`));
          await panel.getByLabel(en ? "Operations backup" : "运营备份", { exact: true }).setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{") });
          await panel.getByRole("alert").waitFor();
          const backup = s.operations.exportBundle(false);
          await panel.getByLabel(en ? "Operations backup" : "运营备份", { exact: true }).setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(backup)) });
          await panel.getByRole("button", { name: en ? "Preview merge" : "预览合并", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Confirm operation" : "确认操作", exact: true }).click();
          await panel.getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }).waitFor();
          await panel.getByLabel(en ? "Search manifests" : "搜索清单", { exact: true }).fill("does-not-exist");
          await panel.getByRole("button", { name: en ? "Search" : "搜索", exact: true }).click();
          await panel.getByText(en ? "No matching manifests." : "没有匹配的清单。", { exact: true }).waitFor();
          failNext = true; await panel.getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }).click();
          await panel.getByRole("alert").waitFor();
          await panel.getByRole("button", { name: en ? "Refresh" : "刷新", exact: true }).click();
          await panel.getByLabel(en ? "Search manifests" : "搜索清单", { exact: true }).fill("");
          await panel.getByRole("button", { name: en ? "Search" : "搜索", exact: true }).click();
          await panel.getByRole("button", { name: new RegExp(f.manifest.id) }).click();
          const fits = await panel.evaluate((element) => { const rect = element.getBoundingClientRect(); return { scrollWidth: element.scrollWidth, clientWidth: element.clientWidth, left: rect.left, right: rect.right, viewport: innerWidth }; });
          assert.ok(fits.scrollWidth <= fits.clientWidth + 1 && fits.left >= 0 && fits.right <= fits.viewport + 1, JSON.stringify(fits));
          await panel.screenshot({ path: path.join(output, `final-${locale}-${viewport.width}.png`) });
          assert.deepEqual(errors, []);
          results.push({ viewport, locale, fits, errors, actions: ["select", "coverage", "claim", "release", "decision-preflight", "decision-admission", "export", "invalid-file", "merge-preview", "merge", "search", "error-recovery"] });
        } finally { await context.close(); rmSync(s.directory, { recursive: true, force: true }); }
      }
    }
  } finally { await browser.close(); }
  const report = { generatedAt: new Date().toISOString(), evidenceTier: "local browser with isolated signed fixtures through the real application handlers; empty state from production server", results };
  writeFileSync(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
}
void main().catch((error) => { console.error(error); process.exitCode = 1; });
