import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright";

test("an internal second-use rehearsal survives an anonymous export, deduplicates and rejects conflicting records", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  const writes: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    if (req.method() === "GET") return route.continue();
    writes.push(req.method() + " " + new URL(req.url()).pathname);
    return route.abort();
  });
  await page.goto(
    (process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078") + "/benchmarks/upgrade",
  );
  const text = (s: string) => page.getByText(s, { exact: true });
  const download = async (label: string) => {
    const receipt = page.waitForEvent("download");
    await page.getByRole("button", { name: label, exact: true }).click();
    const file = await receipt;
    return {
      name: file.suggestedFilename(),
      buffer: await readFile(await file.path()),
      mimeType: "application/json",
    };
  };

  await text("自愿记录首次体验").click();
  await text("开始记录").click();
  const initial = await download("导出本轮记录");
  const first = JSON.parse(initial.buffer.toString());
  assert.equal(first.kind, "internal");
  await page.reload();
  await text("记录第二次换模").click();
  await page.getByLabel("导入一份首次或复访记录").setInputFiles(initial);
  await page.getByLabel("复访结果").selectOption("self");
  const second = await download("导出复访记录");
  const followUp = JSON.parse(second.buffer.toString());
  assert.deepEqual(followUp, { schema: "studio.follow-up.v1", first, result: "self" });
  const upload = page.getByLabel("汇总首次与复访记录");
  await upload.setInputFiles([initial, second, second]);
  await text("暂无可确认的换模机会，无法计算复用率。").waitFor();
  await page.getByText(/参与者 0 人.*内部复访演练 1 人/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  await page.getByLabel("复访结果").selectOption("reminded");
  const different = await download("导出复访记录");
  await upload.setInputFiles([second, different]);
  await page.getByRole("alert").filter({ hasText: "冲突" }).waitFor();
  assert.equal(await text("暂无可确认的换模机会，无法计算复用率。").count(), 0);
  await upload.setInputFiles(different);
  await text("暂无可确认的换模机会，无法计算复用率。").waitFor();
  assert.deepEqual(writes, []);
});
