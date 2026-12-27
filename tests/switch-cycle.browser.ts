import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { checkAnalysisPanel } from "./fixtures/analysis-panel";
import { upgradeReportFixture } from "./fixtures/upgrade-report";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { makeFollowUp } from "@/features/benchmark/follow-up";
import { PIN_KEY } from "@/features/benchmark/history-pins";
import { privacyKey } from "@/features/benchmark/home-evaluations";

const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
const engine = process.env.CYCLE_WEBKIT ? webkit : chromium;
const setup = { locale: "zh-CN", viewport: { width: 320, height: 820 }, reducedMotion: "reduce" as const };
const item = {
  id: randomUUID(),
  state: "reuse",
  createdAt: "2026-12-25T10:10:00Z",
  label: "日程测试",
  planned: 24,
};
const file = (value: unknown) => ({
  name: "private-name.json",
  mimeType: "application/json",
  buffer: Buffer.from(JSON.stringify(value)),
});
const first = () =>
  makeFollowUp(
    {
      schema: "studio.first-use.v1",
      participant: randomUUID(),
      kind: "participant",
      attempt: "first",
      seconds: [0, 2, 6, 12, 17],
      blockedAt: null,
      problem: "无",
      helped: false,
      outcome: "能指出一条原答",
    },
    "self",
  );
async function openFeedback(page: Page) {
  await page.goto(base + "/benchmarks/upgrade");
  const panel = page.locator("details").filter({ has: page.getByText("记录第二次换模", { exact: true }) });
  await panel.locator("summary").first().click();
  return panel;
}
function fixture(chat = false) {
  const x = upgradeReportFixture(3, chat);
  const selected = x.cases.map((c) => ({ ...c, partition: "holdout", source: c.sourceGroupId }));
  const session = {
    id: item.id,
    createdAt: item.createdAt,
    settings: { thinkingMode: "standard", contextWindow: 4096, maxTokens: 128, changeKind: "model" },
    jobs: { evaluation: { status: "completed" } },
    policy: defaultUpgradePolicy(),
    plan: {
      seed: "seed",
      mode: "stratified",
      rounds: 1,
      sourceCount: 3,
      population: selected,
      input: { pack: { label: "测试", cases: selected }, mode: "stratified" },
      baselineId: x.baselineId,
      candidateId: x.candidateId,
      selected,
      totalCalls: 6,
    },
    votes: [],
    identities: x.log.results.map((r) => r.modelIdentity),
    revisions: [],
  };
  return { session, evaluation: x.log, pilot: null, progress: null };
}

test("home hides the history before reading, narrows pinned and interrupted results, reuses only complete sessions", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(setup);
  page.setDefaultTimeout(10000);
  let reads = 0,
    errors = 0;
  await page.addInitScript(
    ([key, id, pin]) => {
      if (localStorage.getItem(key) == null) localStorage.setItem(key, "1");
      localStorage.setItem(pin, JSON.stringify([id]));
    },
    [privacyKey, item.id, PIN_KEY],
  );
  await page.route("**/api/benchmarks/upgrade*", (route) => {
    reads++;
    const url = new URL(route.request().url());
    assert.equal(route.request().method(), "GET");
    if (url.searchParams.has("pins")) {
      assert.equal(url.searchParams.get("pins"), item.id);
      if (!errors++) return route.fulfill({ status: 503, json: {} });
    }
    return route.fulfill({ json: { sessions: [item] } });
  });
  await page.goto(base);
  const panel = page.locator("[data-overview-history]");
  await panel.getByText("显示记录").waitFor();
  assert.equal(reads, 0);
  await panel.getByText("显示记录").press("Enter");
  await panel.getByText("沿用题单").waitFor();
  assert.match((await panel.getByText("沿用题单").getAttribute("href")) ?? "", /reuse=1/);
  await panel.getByText("待恢复", { exact: true }).press("Enter");
  await panel.getByText(/没有匹配/).waitFor();
  assert.equal(await panel.getByText("沿用题单").count(), 0);
  await panel.getByText("已固定", { exact: true }).click();
  await panel.getByRole("alert").waitFor();
  await panel.getByText("重试").click();
  await panel.getByText("沿用题单").waitFor();
  await checkAnalysisPanel(panel, "home-pinned");
  await panel.getByText("在首页隐藏").click();
  await panel.getByText("显示记录").waitFor();
  const prior = reads;
  await page.reload();
  await panel.getByText("显示记录").waitFor();
  assert.equal(reads, prior);
  await panel.getByText("显示记录").click();
  await panel.getByText("沿用题单").waitFor();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw Error("no storage");
    };
  });
  await panel.getByText("在首页隐藏").press("Enter");
  await panel.getByText("偏好仅在本页生效").waitFor();
  const previous = reads;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.evaluate(
    () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  );
  assert.equal(await panel.getByText("显示记录").evaluate((node) => document.activeElement === node), true);
  assert.equal(reads, previous);
  const example = page.locator("article.sample").first();
  await example.getByText("试算等待上限").press("Enter");
  await example.getByText(/79 ms/).last().waitFor();
  await example.getByText("刚好赶上本题").click();
  await example.getByText(/余量 0 ms/).waitFor();
  await example.getByLabel("整题时限").fill("0");
  await example.getByText(/请输入正整数/).waitFor();
  await example.getByText("重置", { exact: true }).click();
  await checkAnalysisPanel(example, "home-offline-budget");
});

test("feedback repairs a bad file without losing the batch, invalidates consent, suppresses identifiers in downloads", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(setup);
  page.setDefaultTimeout(11000);
  const panel = await openFeedback(page),
    upload = panel.getByLabel("汇总首次与复访记录");
  const records = Array.from({ length: 5 }, first);
  await upload.setInputFiles([...records.slice(0, 4).map(file), file({ private: "secret" })]);
  const audit = panel.locator("[data-return-audit]");
  await audit.getByRole("alert").waitFor();
  await checkAnalysisPanel(audit, "revisit-file-error");
  await audit.getByLabel("替换文件 5").setInputFiles(file(records[4]));
  const consent = panel.getByRole("status").getByRole("checkbox");
  const reviewed = panel.locator("[data-opportunity-review] input");
  await reviewed.first().waitFor();
  assert.ok(await panel.getByRole("status").getByRole("checkbox").isDisabled());
  for (const entry of await reviewed.all()) await entry.check();
  await consent.check();
  await audit.getByText(/首用过程/).click();
  await audit.getByText(/Wilson 95%/).waitFor();
  await checkAnalysisPanel(audit, "revisit-consented");
  const ready = page.waitForEvent("download");
  await audit.getByText("导出匿名汇总").click();
  const text = await readFile(await (await ready).path(), "utf8");
  assert.equal(JSON.parse(text).voluntary, 5);
  assert.doesNotMatch(text, /secret|private|participant"|checksum|[\da-f]{8}-/);
  await audit.getByText("撤销上次替换").click();
  await audit.getByRole("alert").waitFor();
  assert.doesNotMatch(await audit.innerText(), /%/);
  await audit.getByLabel("替换文件 5").setInputFiles(file(records[4]));
  assert.equal(await consent.isChecked(), false);
  await audit.getByText("清空本批").click();
  await audit.waitFor({ state: "detached" });
  assert.ok(await upload.evaluate((node) => document.activeElement === node));
});

test("case-level trial uses saved scores only, never unmasks a blind assessment", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(setup);
  page.setDefaultTimeout(12000);
  const calls: string[] = [];
  let chat = false;
  await page.route("**/api/benchmarks/upgrade*", (route) => {
    const req = route.request();
    if (req.method() !== "GET") calls.push(req.method());
    return route.fulfill({ json: req.url().includes("?id=") ? fixture(chat) : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + item.id);
  await page.locator(".up-scene > summary").first().click();
  const area = page.locator("[data-trial-panel]").first();
  await area.locator("summary").first().press("Enter");
  const value = area.getByLabel("试算值");
  await value.fill("0");
  await area.getByRole("alert").waitFor();
  await checkAnalysisPanel(area, "trial-invalid");
  await value.fill("600");
  await value.press("Enter");
  await area.getByRole("status").getByText(/600/).waitFor();
  await area.getByLabel("仅调整").selectOption("minSources");
  await area.getByRole("button", { name: "试算", exact: true }).click();
  await area
    .getByRole("status")
    .getByText(/最少独立来源/)
    .waitFor();
  await checkAnalysisPanel(area, "trial-comparison");
  const ready = page.waitForEvent("download");
  await area.getByRole("button", { name: /导出全部试算/ }).click();
  const data = await readFile(await (await ready).path(), "utf8");
  assert.equal(JSON.parse(data).trials.length, 2);
  assert.doesNotMatch(data, /发票|题目|item-|case-/);
  await area.getByText("清空试算").click();
  assert.equal(await area.getByText(/导出全部/).count(), 0);
  chat = true;
  await page.reload();
  await page.getByLabel("选择待评题目").waitFor();
  await page.locator(".up-scene > summary").first().click();
  assert.equal(await page.locator("[data-trial-panel]").count(), 0);
  assert.deepEqual(calls, []);
});

test("2.6.0-dev.4 · two examples count correct answers within the same deadline, including ties", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(setup);
  page.setDefaultTimeout(10000);
  await page.route("**/api/**", route => route.fulfill({ json: { sessions: [] } }));
  await page.goto(base);
  const example = page.locator("article.sample").first();
  await example.getByText("试算等待上限").press("Enter");
  const deadline = example.getByLabel("整题时限");
  for (const [ms, expected] of [[1065, 0], [1066, 1], [1200, 1], [1278, 1], [1279, 2], [999999, 2]]) {
    await deadline.fill(String(ms));
    await example.getByText("A 0/2 · B " + expected + "/2").waitFor();
  }
});

test("2.9.0-dev.3–4 · show two trial conditions and navigate to the second answer of the same task", async (t) => {
  const browser = await engine.launch();
  t.after(() => browser.close());
  const page = await browser.newPage(setup);
  page.setDefaultTimeout(10000);
  const record = fixture();
  record.evaluation = upgradeReportFixture(3, false, 2).log;
  record.session.plan.rounds = 2;
  record.session.plan.totalCalls = 12;
  const writes: string[] = [];
  await page.route("**/api/benchmarks/upgrade*", route => {
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.method());
    return route.fulfill({ json: req.url().includes("?id=") ? record : { sessions: [] } });
  });
  await page.goto(base + "/benchmarks/upgrade?id=" + item.id);
  await page.locator(".up-scene > summary").first().press("Enter");
  const area = page.locator("[data-trial-panel]").first();
  await area.locator("summary").first().press("Enter");
  const value = area.getByLabel("试算值");
  for (const deadline of ["600", "200"]) {
    await value.fill(deadline);
    await value.press("Enter");
    const trial = area.locator("details").filter({ hasText: "→ " + deadline });
    await trial.locator("summary").press("Enter");
    const hard = deadline === "200" ? "6" : "0";
    await trial.getByText("候选触及硬限制 " + hard + " · 待核项 +0 / −0").waitFor();
  }
  const changed = area.locator("details").filter({ hasText: "→ 200" });
  await changed.getByLabel("定位原答").selectOption({ label: "#4 · case-1 · 2" });
  const focused = page.locator("details[open] > summary:focus").filter({ hasText: /#4 .*轮次 2/ });
  await focused.waitFor();
  assert.match(await focused.locator("..").innerText(), /回答new11/);
  assert.deepEqual(writes, []);
});
