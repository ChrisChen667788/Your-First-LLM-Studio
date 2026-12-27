import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { makeFollowUp, type FollowUpResult } from "@/features/benchmark/follow-up";
import type { FirstUseReceipt } from "@/features/benchmark/first-use";

test("synthetic opt-in feedback is local, hides the rate below five and resets confirmation between batches", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(12000);
  await page.goto(
    (process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078") + "/benchmarks/upgrade",
  );
  const panel = page.locator("details").filter({ has: page.getByText("记录第二次换模", { exact: true }) });
  await panel.locator("summary").click();
  const trial = (): FirstUseReceipt => ({
    schema: "studio.first-use.v1",
    participant: randomUUID(),
    kind: "participant",
    attempt: "first",
    seconds: [0, 3, 6, 9],
    blockedAt: null,
    problem: "无",
    helped: false,
    outcome: "还没判断",
  });
  const file = (data: unknown) => ({
    name: randomUUID() + ".json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  await panel.getByLabel("导入一份首次或复访记录").setInputFiles(file(trial()));
  await panel.getByLabel("复访结果").selectOption("self");
  await panel.getByLabel(/旧错的影响/).selectOption("changed");
  await panel.getByLabel("复访结果").selectOption("declined");
  assert.equal(await panel.getByLabel(/未复用的原因/).inputValue(), "");
  await panel.getByLabel(/未复用的原因/).selectOption("find");
  const download = page.waitForEvent("download");
  await panel.getByRole("button", { name: "导出复访记录" }).click();
  const response = JSON.parse((await readFile(await (await download).path())).toString());
  assert.equal(response.feedback, "find");
  assert.equal(response.record.result, "declined");
  const upload = panel.getByLabel("汇总首次与复访记录");
  const answer = (result: FollowUpResult) => file(makeFollowUp(trial(), result));
  const four = [
    file(response),
    file(response),
    answer("self"),
    answer("self"),
    answer("reminded"),
    answer("none"),
  ];
  await upload.setInputFiles(four);
  const report = panel.getByRole("status");
  const reviewed = panel.locator("[data-opportunity-review] input");
  await report.getByText(/已核实 0 · 待核实 4/).waitFor();
  await report.getByText(/还需核实 5 人/).waitFor();
  for (const entry of await reviewed.all()) await entry.check();
  await report.getByText(/还需核实 1 人/).waitFor();
  assert.doesNotMatch(await report.innerText(), /%|不足一半/);
  assert.equal(await report.getByRole("checkbox").count(), 0);
  await upload.setInputFiles([...four, answer("assisted")]);
  const confirm = report.getByRole("checkbox");
  await confirm.waitFor();
  assert.doesNotMatch(await report.innerText(), /%|不足一半/);
  await report.getByText(/已核实 0 · 待核实 5/).waitFor();
  await reviewed.first().waitFor();
  assert.ok(await panel.getByRole("status").getByRole("checkbox").isDisabled());
  for (const entry of await reviewed.all()) await entry.check();
  assert.equal(await reviewed.count(),5);
  const capture = process.env.ANALYSIS_UI_SCREENSHOTS;
  if (capture) {
    await panel.locator("[data-opportunity-review]").screenshot({path:capture+"/synthetic-review-zh-CN.png"});
    await report.screenshot({path:capture+"/synthetic-unconfirmed-zh-CN.png"});
  }
  await confirm.check();
  await reviewed.last().uncheck();
  await report.getByText(/还需核实 1 人/).waitFor();
  assert.ok(await confirm.isDisabled());
  assert.doesNotMatch(await report.innerText(), /%/);
  await reviewed.last().check();
  assert.equal(await confirm.isChecked(),false);
  await confirm.check();
  await report.getByText(/2 \/ 5 人（40.0%）/).waitFor();
  await report.getByText(/找不到上次的报告 · 1 人/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await upload.setInputFiles([...four, answer("self")]);
  await report.getByText(/仅自报主动复用 3 人/).waitFor();
  assert.equal(await confirm.isChecked(), false);
  assert.ok(await confirm.isDisabled());
  assert.doesNotMatch(await report.innerText(), /%|不足一半/);
  await upload.setInputFiles([...four, answer("self"), answer("declined")]);
  await report.getByText(/已核实 0 · 待核实 6/).waitFor();
  for (const entry of (await reviewed.all()).slice(0, 5)) await entry.check();
  await report.getByText(/已达到最低人数，请核实本批剩余记录/).waitFor();
  assert.ok(await confirm.isDisabled());
  await reviewed.last().check();
  assert.ok(await confirm.isEnabled());
  await upload.setInputFiles([...four, file({ ...response.record, result: "self" })]);
  await panel.getByRole("alert").filter({ hasText: "冲突" }).waitFor();
  assert.equal(await report.count(), 0);
});
