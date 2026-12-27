import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import { loraSignals } from "@/features/finetune/lora-signals";
import { inspectLoraRetest, readLoraJson } from "@/features/finetune/lora-retest";

function sourceFile() {
  if (process.env.STUDIO_TEST_LORA_RECEIPT) return readFileSync(process.env.STUDIO_TEST_LORA_RECEIPT, "utf8");
  const sha = "b".repeat(64);
  const answer = (effectiveSeed: number | null) => ({
    text: '{"key":1}',
    ms: 1,
    finish: "stop",
    peakBytes: 10,
    effectiveSeed,
  });
  const seeds = [17, 43, 91];
  const cases = ["one", "two"].map((id) => ({
    id,
    language: id === "one" ? "zh-CN" : "en",
    material: id,
    source: id,
    instruction: "Return JSON",
    expected: { key: 1 },
  }));
  return JSON.stringify({
    schema: "studio.lora-retest.v2",
    baseSha256: sha,
    adapterSha256: sha,
    checkpointSha256: sha,
    templateSha256: sha,
    baseRevision: "rev",
    bits: 4,
    mounted: 2,
    mode: "standard",
    mlxLm: "test",
    limit: 80,
    temperature: 0.3,
    audit: { train: 11, validation: 1, dataSha256: sha, overlap: [], custom: false },
    restoration: { before: sha, after: sha, inputs: { one: sha, two: "a".repeat(64) }, trainSeed: 1 },
    sentinel: { prompt: "test", before: answer(null), after: answer(null), remaining: 0 },
    cost: { loadMs: 1, mountMs: 1, unloadMs: 1 },
    cases,
    seeds,
    rows: cases.flatMap((task) =>
      seeds.map((seed) => ({
        id: task.id,
        seed,
        baseline: task.id==="two" ? {...answer(seed),text:"No JSON"} : answer(seed),
        candidate: answer(seed),
        rollback: task.id==="two" ? {...answer(seed),text:"No JSON"} : answer(seed),
      })),
    ),
  });
}
test("offline LoRA importer shows all three answers, switches tasks and saves the same v2 records in Chinese and English", async () => {
  const raw = sourceFile();
  const expected = inspectLoraRetest(readLoraJson(raw));
  const src = await build({
    stdin: {
      contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {LocaleProvider} from './components/layout/LocaleProvider';
    import {LoraRetestPanel} from './features/finetune/LoraRetestPanel';
    createRoot(document.getElementById("root")).render(<LocaleProvider><LoraRetestPanel jobs={[]}/></LocaleProvider>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    platform: "browser",
    write: false,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const outbound: string[] = [];
    await page.route("**/*", (route) => {
      if (route.request().resourceType() !== "document") {
        outbound.push(route.request().resourceType());
        return route.abort();
      }
      return route.fulfill({ contentType: "text/html", body: '<meta charset="utf-8"><div id="root"></div>' });
    });
    for (const english of [false, true]) {
      const t = (zh: string, en: string) => (english ? en : zh);
      await page.goto("http://127.0.0.1:39000/replay");
      await page.evaluate((locale) => localStorage.setItem("agent-ui-locale", locale), t("zh-CN", "en"));
      await page.addScriptTag({ content: src.outputFiles[0].text });
      const picker = page.getByLabel(t("导入 LoRA 复测记录", "Import LoRA replay"));
      const file = (text: string) => ({
        name: "test.json",
        mimeType: "application/json",
        buffer: Buffer.from(text),
      });
      await picker.setInputFiles(file('{"schema":1,"schema":2}'));
      await page.getByRole("alert").waitFor();
      await picker.setInputFiles(file(raw));
      const select = page.getByLabel(t("逐题核对原答和参考值", "Review answers and references"));
      const signals = page.locator("[data-lora-signals]");
      await signals.locator("summary").press("Enter");
      const first = expected.data.cases[0].language ?? "";
      await signals.locator("[data-lora-language]").selectOption(first);
      const data=loraSignals(expected,first);
      const exportCounts=page.waitForEvent("download");
      await signals.locator("[data-counts]").click();
      const counts = await exportCounts;
      const rawCounts = readFileSync(await counts.path(),"utf8");
      assert.deepEqual(JSON.parse(rawCounts),data.summary);
      assert.doesNotMatch(rawCounts,/adapterSha256|checkpointSha256|outputText|instruction|material/);
      await counts.delete();
      await signals.locator("[data-lora-language]").selectOption("*");
      const rescued = loraSignals(expected).matches("rescued");
      if (rescued.length) {
        await signals.locator('[data-signal="rescued"]').click();
        await signals.locator("[data-signal-jump]").press("Enter");
        assert.equal(await select.inputValue(),String(rescued[0]));
        await page.waitForFunction(()=>document.activeElement?.tagName==="SELECT");
      }
      const last = expected.planned.at(-1)!;
      await select.selectOption(String(expected.planned.length - 1));
      await page.getByText(t("固定检查题", "Sentinel"), { exact: false }).first().waitFor();
      assert.deepEqual(await page.locator("pre").allTextContents(), [
        last.raw!.baseline!.text,
        last.raw!.candidate!.text,
        last.raw!.rollback!.text,
      ]);
      assert.equal(await page.locator("tr").count(), 3);
      const download = page.waitForEvent("download");
      await page
        .getByRole("button", { name: t("导出含题目和原答的 JSON", "Export JSON with prompts and answers") })
        .click();
      const saved = await download;
      const second = inspectLoraRetest(readLoraJson(readFileSync(await saved.path(), "utf8")));
      assert.deepEqual(second.data, expected.data);
      assert.deepEqual(second.coverage, expected.coverage);
      await saved.delete();
    }
    assert.deepEqual(outbound, []);
  } finally {
    await browser.close();
  }
});
