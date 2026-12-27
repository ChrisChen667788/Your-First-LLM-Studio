import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";
import { compareLoraRuns } from "@/features/finetune/lora-pairs";
import { loraSignals } from "@/features/finetune/lora-signals";
import { inspectLoraRetest, readLoraJson } from "@/features/finetune/lora-retest";

function sourceFile() {
  if (process.env.STUDIO_TEST_LORA_RECEIPT) return readFileSync(process.env.STUDIO_TEST_LORA_RECEIPT, "utf8");
  const sha = "b".repeat(64);
  const answer = (effectiveSeed: number | null, id?: string) => ({
    decode: { inputSha256: id === "one" ? sha : id === "two" ? "a".repeat(64) : "f".repeat(64),
      temperature: effectiveSeed == null ? 0 : 0.3, limit:80, promptTokens:10, outputTokens:7 },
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
    runAt:"2026-01-03T10:00:00Z", runnerSha256:sha, promptSetSha256:sha,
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
        baseline: task.id==="two" ? {...answer(seed,task.id),text:"No JSON"} : answer(seed,task.id),
        candidate: answer(seed,task.id),
        rollback: task.id==="two" ? {...answer(seed,task.id),text:"No JSON"} : answer(seed,task.id),
      })),
    ),
  });
}
test("offline LoRA importer cross-checks two runs in five locales and saves the same v2 records in Chinese and English", async () => {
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
    const languages=[
      ["zh-CN","导入 LoRA 复测记录","核对另一次 LoRA 运行"],
      ["en","Import LoRA replay","Cross-check another LoRA run"],
      ["zh-TW","匯入 LoRA 複測記錄","核對另一次 LoRA 執行"],
      ["ja","LoRA 再テスト記録を読み込む","別の LoRA 実行と照合"],
      ["ko","LoRA 재테스트 기록 가져오기","다른 LoRA 실행 대조"],
    ] as const;
    for (const [lang,importLabel,pairLabel] of languages) {
      const english=lang==="en";
      const t = (zh: string, en: string) => (english ? en : zh);
      await page.goto("http://127.0.0.1:39000/replay");
      await page.evaluate((locale) => localStorage.setItem("agent-ui-locale", locale), lang);
      await page.addScriptTag({ content: src.outputFiles[0].text });
      const picker = page.getByLabel(importLabel);
      const file = (text: string) => ({
        name: "test.json",
        mimeType: "application/json",
        buffer: Buffer.from(text),
      });
      await picker.setInputFiles(file('{"schema":1,"schema":2}'));
      await page.getByRole("alert").waitFor();
      await picker.setInputFiles(file(raw));
      if (process.env.STUDIO_TEST_LORA_REPEAT || !process.env.STUDIO_TEST_LORA_RECEIPT) {
        const sample=structuredClone(expected.data);
        sample.runAt="2026-01-03T11:00:00Z";
        for (const row of sample.rows) row.candidate!.ms++;
        const repeat=process.env.STUDIO_TEST_LORA_REPEAT ? readFileSync(process.env.STUDIO_TEST_LORA_REPEAT,"utf8") : JSON.stringify(sample);
        const pair=compareLoraRuns(expected,inspectLoraRetest(readLoraJson(repeat)));
        assert.ok(pair.summary);
        const panel=page.locator("[data-lora-pairs]");
        assert.equal(await panel.locator("summary").textContent(),pairLabel);
        await panel.locator("summary").press("Enter");
        const secondPicker=panel.locator('input[type=file]');
        await secondPicker.setInputFiles(file(raw));
        await panel.locator('[data-pair-issue="duplicate"]').waitFor();
        await secondPicker.setInputFiles(file(JSON.stringify(pair.summary)));
        await panel.getByRole("alert").waitFor();
        const submit=panel.locator("[data-pair-save]");
        assert.equal(await submit.count(),0);
        await secondPicker.setInputFiles(file(repeat));
        await submit.waitFor();
        assert.ok(await submit.isDisabled());
        await panel.locator("[data-pair-reveal]").click();
        await panel.locator("[data-pair-trace]").waitFor();
        await panel.locator("select").selectOption("1");
        assert.equal(await panel.locator("[data-pair-trace]").count(),0);
        if (pair.summary.counts.complianceBoth) {
          await panel.locator('[data-pair-flag="complianceBoth"]').click();
          assert.equal(await panel.locator("option").count(),pair.summary.counts.complianceBoth);
        }
        await panel.getByRole("checkbox").check();
        const down=page.waitForEvent("download");
        await submit.click();
        const saved=await down;
        const exported=readFileSync(await saved.path(),"utf8");
        assert.doesNotMatch(exported,/material|sourceGroup|seed|Sha256|language|outputText/);
        assert.deepEqual(JSON.parse(exported),{...pair.summary,separateRunsSelfReported:true});
        await saved.delete();
        await panel.locator("summary").press("Enter");
        await submit.waitFor({state:"detached"});
      }
      if (lang!=="zh-CN" && !english) continue;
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
