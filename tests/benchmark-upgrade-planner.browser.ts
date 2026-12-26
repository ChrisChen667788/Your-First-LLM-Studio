import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import { agentTargets } from "@/lib/agent/catalog";

test("discovery finishes before variant lookup, and a new endpoint pauses freezing until its keys arrive", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  const first = agentTargets.find(row => row.execution === "local")!;
  const next = { ...first, id: "second" };
  const added = { ...first, id: "new-after-refresh" };
  let targets = [first, next];
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const requests: string[] = [];
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/targets")) {
      requests.push("targets");
      return route.fulfill({ json: { ok: true, targets } });
    }
    if (path.endsWith("/regressions")) {
      requests.push("variants");
      if (targets.length === 3) await ready;
      const variants = Object.fromEntries(targets.map(row => [JSON.stringify([row.id, "standard"]), row.id]));
      return route.fulfill({ json: { regressions: [], variants, destinations: variants } });
    }
    if (route.request().method() === "POST") {
      requests.push(route.request().postDataJSON().action);
      return route.fulfill({ status: 409, json: { error: "已取得新端点清单" } });
    }
    return route.fulfill({ json: { sessions: [], promptSets: [] } });
  });
  await page.goto(new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href);
  const candidate = page.getByLabel("候选模型");
  const freeze = page.getByRole("button", { name: "保存评测方案" });
  await page.getByLabel("当前模型").selectOption(first.id);
  await candidate.selectOption(next.id);
  await page.getByText("查看本次题目与执行顺序").waitFor();
  assert.ok(await freeze.isDisabled());
  await page.locator("#approve-dispatch").check();
  assert.ok(await freeze.isEnabled());
  targets = [first, next, added];
  await page.evaluate(() => window.dispatchEvent(new Event("evaluation-targets-changed")));
  await page.getByText("正在核对本机端点与错例库…").waitFor();
  await candidate.selectOption(added.id);
  assert.ok(await freeze.isDisabled());
  release();
  await page.locator("#approve-dispatch").check();
  await freeze.click();
  await page.getByText("已取得新端点清单").waitFor();
  assert.deepEqual(requests.filter(x=>x!=="targets"), ["variants", "variants", "freeze"]);
  assert.equal(requests[0],"targets");
});

test("local JSON pack previews exact calls, selected question IDs and reproducible source holdout in the upgrade workflow", async (t) => {
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011";
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const context = await browser.newContext({ locale: "zh-CN", viewport: { width: 1440, height: 1050 } });
  const page = await context.newPage();
  const target = agentTargets.find((row) => row.execution === "local")!;
  const invalidTarget = { ...target, id: "remote-fixture", execution: "server" };
  const captures: string[] = [];
  await page.route("**/api/**", (route) => {
    const request = route.request();
    if (request.method() !== "GET") {
      captures.push(request.method() + " " + new URL(request.url()).pathname);
      return route.fulfill({
        status: 403,
        json: { error: "This isolated preview test permits reads only." },
      });
    }
    const pathname = new URL(request.url()).pathname;
    const data = pathname.endsWith("/targets")
      ? {
          ok: true,
          targets: [target, { ...target, id: "user-endpoint-fixture", label: "自管配置" }, invalidTarget],
        }
      : pathname.endsWith("/prompt-sets")
        ? { promptSets: [] }
        : { sessions: [] };
    return route.fulfill({ json: data });
  });
  await page.goto(new URL("/benchmarks/upgrade", base).href);
  const planner = page.getByRole("region", { name: "选题方案" });
  await planner.waitFor();
  await planner.getByLabel("当前模型").selectOption(target.id);
  await planner.getByLabel("候选模型").selectOption("user-endpoint-fixture");
  assert.equal(await planner.locator('option[value="remote-fixture"]').count(), 0);
  const cases = Array.from({ length: 24 }, (_, i) => ({
    caseId: "c-" + (i + 1),
    sourceGroupId: "g-" + Math.floor(i / 2),
    source: "票据 " + (i + 1),
    scenario: "金额核对",
    prompt: "请核对金额 " + (i + 1),
    stratum: i < 20 ? "日常" : "边界",
  }));
  const upload = planner.getByLabel("从本机导入 JSON 题包");
  await upload.setInputFiles({
    name: "cases.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ label: "24 道中文金额题", cases })),
  });
  const selectPack = planner.getByRole("combobox", { name: "任务包", exact: true });
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("select")).some((s) => s.value === "file"),
  );
  assert.equal(await selectPack.inputValue(), "file");
  await planner.getByLabel(/确认这份文件中的无标记材料/).check();
  await planner.getByText(/抽样与预算/).first().click();
  await planner.getByLabel("本次取题范围").selectOption("all");
  await planner.getByLabel("每份配置重复轮次").fill("2");
  await planner.getByLabel("调用上限").fill("12");
  const rows = planner.getByRole("listitem");
  await planner.getByText("3 题 × 2 份配置 × 2 轮 = 12 次调用").waitFor();
  await planner.getByText("查看本次题目与执行顺序").click();
  const quick = await rows.allInnerTexts();
  assert.equal(quick.length, 3);
  assert.ok(quick.every((r) => r.includes("日常")));
  await planner.getByLabel("取题方式").selectOption("stratified");
  await rows.filter({ hasText: "边界" }).first().waitFor();
  const stratified = await rows.allInnerTexts();
  await planner.getByLabel("调用上限").fill("96");
  await planner.getByText("24 题 × 2 份配置 × 2 轮 = 96 次调用").waitFor();
  const all = await rows.allInnerTexts();
  assert.equal(all.length, 24);
  // Case IDs are displayed separately from arbitrary imported source/prompt labels.
  const partitions = new Map<string, Set<string>>();
  for (const line of all) {
    const id = line.match(/\bc-(\d+)\b/)![1];
    const source = "g-" + Math.floor((Number(id) - 1) / 2);
    const set = partitions.get(source) ?? new Set();
    set.add(line.includes("留出") ? "holdout" : "development");
    partitions.set(source, set);
  }
  assert.equal(partitions.size, 12);
  assert.ok([...partitions.values()].every((x) => x.size === 1));
  assert.equal([...partitions.values()].filter((x) => x.has("holdout")).length, 3);
  const evidence = process.env.UPGRADE_PLANNER_BROWSER_EVIDENCE_DIR;
  if (evidence) {
    mkdirSync(evidence, { recursive: true });
    await planner
      .getByText("24 题 × 2 份配置 × 2 轮 = 96 次调用")
      .locator("..")
      .screenshot({ path: path.join(evidence, "W05冻结前题单.png") });
  }
  await upload.setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await planner.getByRole("button", { name: "继续使用当前题包" }).click();
  assert.deepEqual(await rows.allInnerTexts(), all);
  assert.deepEqual(captures, []);
  if (evidence) {
    writeFileSync(
      path.join(evidence, "W05题包导入与预览.json"),
      JSON.stringify(
        {
          browser: "Chromium · isolated local HTTP fixtures",
          realModelCalls: 0,
          caseCount: all.length,
          models: 2,
          rounds: 2,
          totalCalls: 96,
          sourceGroups: 12,
          holdoutGroups: 3,
          seed: "local-lab-1",
          quick,
          stratified,
          order: all.map((row) => row.match(/\bc-\d+\b/)![0]),
          inputFailureRecovered: true,
        },
        null,
        2,
      ) + "\n",
    );
  }
});

test("coverage before freezing explains independent holdout and stratum gaps using the declared per-scene thresholds", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({ locale: "zh-CN" });
  const first = agentTargets.find((x) => x.execution === "local")!;
  await p.route("**/api/**", (route) => {
    assert.equal(route.request().method(), "GET");
    const pathname = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: pathname.endsWith("/targets")
        ? { ok: true, targets: [first, { ...first, id: "coverage-test" }] }
        : pathname.endsWith("/regressions")
          ? { regressions: [], variants: {}, destinations: {} }
        : pathname.endsWith("/prompt-sets")
          ? { promptSets: [] }
          : { sessions: [] },
    });
  });
  await p.goto(
    new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3011").href,
  );
  await p.getByLabel("当前模型").selectOption(first.id);
  await p.getByLabel("候选模型").selectOption("coverage-test");
  await p.getByText(/推理参数与评分规则/).first().click();
  await p.getByText(/抽样与预算/).first().click();
  const gaps = p.getByRole("status", { name: "选题覆盖情况" });
  await gaps.getByText(/中文金额抽取.*还缺 3 组.*当前题包按此划分共有 2 组可用来源/).waitFor();
  assert.ok(await p.getByText(/快筛用于发现差异/).isVisible());
  assert.ok(await p.getByRole("button", { name: "保存评测方案" }).isDisabled());
  await p.getByLabel("本次取题范围").selectOption("holdout");
  await gaps.getByText(/已选 2\/3 组独立留出来源。还缺 1 组。尚未覆盖/).waitFor();
  const cases = [
    { caseId: "s1", sourceGroupId: "one", scenario: "留言", stratum: "日常" },
    { caseId: "s2", sourceGroupId: "one", scenario: "留言", stratum: "边界" },
    { caseId: "s3", sourceGroupId: "two", scenario: "核单", stratum: "日常" },
    { caseId: "s4", sourceGroupId: "three", scenario: "核单", stratum: "更正" },
  ].map((row) => ({ ...row, prompt: "请回复 " + row.caseId, source: "自拟" }));
  await p
    .getByLabel("从本机导入 JSON 题包")
    .setInputFiles({
      name: "scenes.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ label: "双场景", cases })),
    });
  await p.getByLabel(/确认这份文件中的无标记材料/).check();
  await p.getByLabel("取题方式").selectOption("stratified");
  await p.getByLabel("按材料分组留出（%）").fill("100");
  await gaps.getByText(/留言.*已选 1\/3 组.*还缺 2 组/).waitFor();
  await gaps.getByText(/核单.*已选 2\/3 组.*还缺 1 组/).waitFor();
  assert.equal(await gaps.getByText(/尚未覆盖/).count(), 0);
  await p.getByLabel("适用场景").selectOption("核单");
  await p.getByLabel("最少独立来源").fill("2");
  await gaps.getByText(/核单/).waitFor({ state: "detached" });
  assert.ok(await gaps.getByText(/留言/).isVisible());
  await p.getByLabel("适用场景").selectOption("留言");
  await p.getByLabel("最少独立来源").fill("1");
  await gaps.waitFor({ state: "detached" });
  assert.ok(await p.getByRole("button", { name: "保存评测方案" }).isDisabled());
});
