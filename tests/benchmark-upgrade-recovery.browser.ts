import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";

test("a restored stopped upgrade offers only its original attempt for continuation", async (t) => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  const id = "cccccccc-abcd-4321-aaaa-abcdabcdabcd",
    runId = "upgrade-" + id + "-evaluation";
  const pack = {
    label: "断点 UI 回归",
    cases: [
      {
        caseId: "one",
        sourceGroupId: "g",
        prompt: "给朋友问好。",
        source: "自拟",
        scenario: "消息",
        critical: false,
        stratum: "平时",
      },
    ],
  };
  const plan = rebuildUpgradePlan({
    input: {
      pack,
      baselineId: "a",
      candidateId: "b",
      rounds: 1,
      seed: "run",
      mode: "quick",
      holdoutPercent: 0,
      subset: "all",
      budget: { kind: "calls", calls: 2 },
    },
  });
  const detail = {
    session: {
      id,
      createdAt: new Date().toISOString(),
      settings: { thinkingMode: "standard", maxTokens: 128, contextWindow: 4096, changeKind: "model" },
      jobs: { evaluation: { runId, status: "stopped", retryable: true, checkpoints:true } },
      plan,
      identities: [{ requestedModel: "a" }, { requestedModel: "b" }],
      revisions: [],
      votes: [],
      policy: defaultUpgradePolicy(),
      recovery: { fingerprint: "0".repeat(64), requiredBytes: 1024, targets: [] },
    },
    recoveryReview: {evaluation:{
      runId, counts:{reuse:0,rescore:0,unknown:1,waiting:1,failed:0}, calls:1,
      rows:[{side:"baseline",task:1,round:1,kind:"unknown"},{side:"candidate",task:1,round:1,kind:"waiting"}]
    }},
    pilot: null,
    evaluation: null,
    progress: null,
  };
  const mutations: object[] = [];
  let progressReads = 0;
  await page.route("**/api/benchmarks/upgrade*", async (r) => {
    const q = r.request();
    if (q.method() === "POST") {
      mutations.push(q.postDataJSON());
      detail.session.jobs.evaluation = { runId: runId + "-r2", status: "running", retryable: false, checkpoints:true };
    }
    if (q.url().includes("view=progress")) {
      progressReads++;
      if (detail.session.jobs.evaluation.status === "running")
        detail.session.jobs.evaluation.status = "completed";
    }
    return r.fulfill({
      json: q.url().includes("view=progress")
        ? { jobs: detail.session.jobs, progress: null }
        : q.method() === "POST" || q.url().includes("id=")
          ? detail
          : { sessions: [] },
    });
  });
  await page.goto(
    (process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3079") + "/benchmarks/upgrade?id=" + id,
  );
  const summary=page.locator("[data-recovery-review]");
  await summary.getByText("继续最多调用 1 次").waitFor();
  await summary.getByText("逐题查看恢复安排").click();
  assert.equal(await summary.locator("li").count(),2);
  await summary.getByText(/待核实的请求不会重发/).waitFor();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("button", { name: "继续评测 · 重试未完成项" }).click();
  await page.getByRole("status").filter({ hasText: "正式评测 · 运行中" }).waitFor();
  assert.equal(progressReads, 0);
  await page.evaluate(() => {
    delete (document as {hidden?: boolean}).hidden;
    document.dispatchEvent(new Event("visibilitychange"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.getByRole("status").filter({ hasText: "正式评测 · 已完成" }).waitFor();
  assert.equal(progressReads, 1);
  assert.deepEqual(mutations, [{ action: "resume", id, stage: "evaluation", previousRunId: runId }]);
  assert.equal(await page.getByRole("button", { name: "继续评测 · 重试未完成项" }).count(), 0);
});
