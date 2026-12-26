import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { defaultUpgradePolicy, type UpgradeVote } from "@/features/benchmark/upgrade-report";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

test("anonymous left/right swaps retain the canonical vote and revised weights reuse the recorded answers", async () => {
  const x = upgradeReportFixture(3, true);
  x.cases.forEach((c) => (c.critical = false));
  const candidates = x.cases.map((c) => ({ ...c, partition: "holdout", source: c.sourceGroupId }));
  const votes: UpgradeVote[] = [];
  const session = {
    id: "11111111-1111-4111-8111-111111111111",
    createdAt: "2026-12-02T00:00:00Z",
    settings: { thinkingMode: "standard", contextWindow: 4096, maxTokens: 128, changeKind: "model" },
    jobs: { evaluation: { status: "completed" } },
    policy: defaultUpgradePolicy(),
    plan: {
      seed: "seed",
      mode: "stratified",
      rounds: 1,
      sourceCount: 3,
      population: candidates,
      input: { pack: { label: "合成盲评", cases: candidates }, mode: "stratified" },
      baselineId: x.baselineId,
      candidateId: x.candidateId,
      selected: candidates,
      totalCalls: 6,
    },
    votes,
    identities: x.log.results.map((r) => r.modelIdentity),
    revisions: [],
  };
  const detail = { session, evaluation: x.log, pilot: null, progress: null };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: "zh-CN" });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const actions: string[] = [];
    let releaseVote!: () => void;
    const voteBlocked = new Promise<void>((resolve) => { releaseVote = resolve; });
    await page.route("**/api/benchmarks/upgrade*", async (route) => {
      const req = route.request();
      if (req.method() === "GET")
        return route.fulfill({ json: req.url().includes("?id=") ? detail : { sessions: [] } });
      const data = req.postDataJSON();
      actions.push(data.action);
      if (data.action === "vote") {
        if (!votes.length) await voteBlocked;
        const v = data.vote as UpgradeVote;
        const i = votes.findIndex((other) => other.pairId === v.pairId);
        if (i === -1) votes.push(v);
        else votes[i] = v;
      }
      return route.fulfill({ json: detail });
    });
    await page.goto(
      (process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078") +
        "/benchmarks/upgrade?id=" +
        session.id,
    );
    const blind = page
      .locator("section")
      .filter({ has: page.getByRole("button", { name: "交换左右", exact: true }) })
      .last();
    const left = blind
      .locator("div")
      .filter({ has: page.locator('strong:text-is("回答甲")') })
      .last()
      .locator("p");
    const select = page.getByLabel("选择待评题目");
    for (let i = 0; i < 3; i++) {
      await select.selectOption({ index: i });
      const before = await left.innerText();
      await blind.getByRole("button", { name: "交换左右" }).click();
      assert.notEqual(before, await left.innerText());
      assert.ok(await blind.getByRole("button", { name: "更喜欢甲" }).isDisabled());
      await blind.getByLabel("核对甲的关键事实").selectOption("pass");
      await blind.getByLabel("核对乙的关键事实").selectOption("pass");
      await blind.getByLabel(/偏好理由/).fill("喜欢短句");
      await blind
        .getByRole("button", { name: (await left.innerText()).includes("old") ? "更喜欢甲" : "更喜欢乙" })
        .click();
      if (!i) {
        try {
          const save = page.locator("button").filter({hasText:"保存本次判定版本"});
          assert.ok(await save.isDisabled());
        } finally {
          releaseVote();
        }
      }
      await blind.getByRole("status").filter({ hasText: "已保存" }).waitFor();
      await page.locator(".blind-hold").waitFor();
      assert.equal(await page.locator(".up-scene, [data-outcome]").count(), 0);
      if (i < 2) assert.equal(await page.getByRole("button", {name:"显示已评模型归属与判定"}).count(), 0);
      assert.equal(votes[i].choice, "baseline");
      assert.equal(votes[i].reason, "喜欢短句");
      const order = await left.innerText();
      await select.selectOption({ index: (i + 1) % 3 });
      await select.selectOption({ index: i });
      assert.equal(await left.innerText(), order);
      await blind.getByRole("button", { name: "交换左右" }).click();
      assert.ok(await blind.getByRole("button", { name: "更喜欢甲" }).isDisabled());
      assert.equal(await blind.getByLabel("核对甲的关键事实").inputValue(), "");
    }
    const reveal = page.getByRole("button", { name:"显示已评模型归属与判定" });
    await reveal.press("Enter");
    await page.getByText(/给熟人回消息 · 保留当前配置/).waitFor();
    await page.getByRole("button", {name:"隐藏已评原答的模型归属"}).press("Enter");
    await page.locator(".blind-hold").waitFor();
    assert.equal(await page.locator(".up-scene, [data-outcome]").count(), 0);
    await reveal.press("Enter");
    await page.getByText("调整判定条件并复用这份答卷", { exact: true }).click();
    await page.getByLabel("任务质量或口吻权重").fill("10");
    await page.getByLabel("速度权重").fill("90");
    await page.getByText(/给熟人回消息 · 建议该场景换用候选/).waitFor();
    const revision = page.waitForResponse(
      (r) => r.request().method() === "POST" && r.request().postDataJSON().action === "revision",
    );
    await page.getByRole("button", { name: "保存本次判定版本" }).click();
    await revision;
    assert.deepEqual(actions, ["vote", "vote", "vote", "revision"]);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test("a reloaded running session polls only compact progress and retries the final archive after a transient failure", async (t) => {
  const x = upgradeReportFixture(3, true);
  const population = x.cases.map((c) => ({ ...c, partition: "holdout", source: c.sourceGroupId }));
  const id = "22222222-2222-4222-8222-222222222222";
  const job = {
    runId: "upgrade-" + id + "-evaluation",
    status: "running",
    pid: 1,
    startedAt: "2026-12-02T00:00:00Z",
  };
  const session = {
    id,
    createdAt: job.startedAt,
    jobs: { evaluation: job },
    policy: defaultUpgradePolicy(),
    settings: { thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
    plan: {
      rounds: 1,
      sourceCount: 3,
      totalCalls: 6,
      seed: "seed",
      mode: "stratified",
      baselineId: x.baselineId,
      candidateId: x.candidateId,
      population,
      selected: population,
      input: { pack: { label: "进度验证", cases: population } },
    },
    votes: [],
    revisions: [],
    identities: x.log.results.map((r) => r.modelIdentity),
  };
  let detailReads = 0,
    progressReads = 0;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ locale: "zh-CN" });
  await page.route("**/api/benchmarks/upgrade*", async (route) => {
    assert.equal(route.request().method(), "GET");
    const params = new URL(route.request().url()).searchParams;
    if (!params.has("id")) return route.fulfill({ json: { sessions: [] } });
    assert.equal(params.get("id"), id);
    if (params.get("view") === "progress") {
      progressReads++;
      if (progressReads === 3) job.status = "completed";
      return route.fulfill({
        json: {
          jobs: { evaluation: job },
          progress:
            job.status === "running"
              ? { runId: job.runId, status: "running", completedSamples: progressReads, totalSamples: 6 }
              : null,
        },
      });
    }
    detailReads++;
    if (detailReads === 2) return route.fulfill({ status: 503, json: { error: "临时无法读取归档" } });
    return route.fulfill({
      json: { session, pilot: null, progress: null, evaluation: job.status === "running" ? null : x.log },
    });
  });
  await page.goto(
    (process.env.BENCHMARK_BROWSER_BASE_URL || "http://localhost:3078") + "/benchmarks/upgrade?id=" + id,
  );
  await page.getByRole("status").filter({ hasText: "1/6 次" }).waitFor();
  await page.getByRole("status").filter({ hasText: "2/6 次" }).waitFor();
  assert.equal(detailReads, 1);
  await page.getByRole("alert").filter({ hasText: "临时无法读取归档" }).waitFor();
  await page.getByRole("heading", { name: "正式评测性能" }).waitFor();
  assert.equal(progressReads, 4);
  assert.equal(detailReads, 3);
});
