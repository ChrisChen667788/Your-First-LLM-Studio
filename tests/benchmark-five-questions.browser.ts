import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { chromium } from "playwright";
import type { AgentBenchmarkPromptSet } from "@/lib/agent/types";

// Run against the normal Next app with BENCHMARK_BROWSER_BASE_URL, e.g. http://127.0.0.1:3011.
// Prompt-set requests use an isolated store. The model request is captured at the HTTP boundary.
test("personal packs preserve stable cases across 1, 5 and 12 questions, reordering, and legacy edits", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "benchmark-five-questions-browser-"));
  const previousDirectory = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = directory;
  const base = process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011";
  const browser = await chromium.launch();
  try {
    const { GET, POST, PATCH } = await import("@/features/benchmark/prompt-set-application");
    const legacyResponse = await POST(new Request(new URL("/api/benchmarks/prompt-sets", base), {
      method: "POST",
      body: JSON.stringify({
        label: "Old five", prompts: Array.from({ length: 5 }, (_, i) => `old-question-${i}`),
        fiveQuestionNotes: Array.from({ length: 5 }, (_, i) => ({ scenario: "translation", source: `book-${i}` })),
      }),
    }));
    assert.equal(legacyResponse.status, 200);
    const { promptSet: legacy } = await legacyResponse.json();
    const context = await browser.newContext({ locale: "zh-CN" });
    let failNextSave = false;
    await context.route("**/api/benchmarks/prompt-sets", async (route) => {
      const req = route.request();
      if (failNextSave && req.method() === "POST") {
        failNextSave = false;
        await route.fulfill({ status: 503, json: { error: "暂时无法保存" } });
        return;
      }
      const response = req.method() === "GET" ? await GET() :
        await (req.method() === "POST" ? POST : PATCH)(
          new Request(req.url(), {
            method: req.method(),
            headers: { "Content-Type": "application/json" },
            body: req.postData(),
          }),
        );
      await route.fulfill({ status: response.status, contentType: "application/json", body: await response.text() });
    });
    await context.route("**/api/benchmarks", (route) =>
      route.fulfill({ status: 503, json: { error: "Browser test stopped before model execution." } }),
    );
    const page = await context.newPage();
    await page.goto(new URL("/benchmarks", base).href);
    const enter = page.getByRole("button", { name: "我的任务包", exact: true });
    const save = page.getByRole("button", { name: "保存并选用题集" });
    const questionLabel = "发送给模型的题目";
    async function saveAndSelect(method: string): Promise<AgentBenchmarkPromptSet> {
      const response = page.waitForResponse((res) =>
        res.url().endsWith("/api/benchmarks/prompt-sets") && res.request().method() === method,
      );
      await save.click();
      const res = await response;
      const payload = await res.json();
      assert.equal(res.status(), 200, JSON.stringify(payload));
      const saved = payload.promptSet as AgentBenchmarkPromptSet;
      const selected = page.getByRole("combobox", { name: "选择题包版本", exact: true });
      await selected.waitFor();
      assert.equal(await selected.inputValue(), saved.id);
      return saved;
    }
    async function checkRun(id: string, budget = 160) {
      const captured = page.waitForRequest((req) =>
        new URL(req.url()).pathname === "/api/benchmarks" && req.method() === "POST",
      );
      await page.getByRole("button", { name: "开始评测", exact: true }).click();
      const body = (await captured).postDataJSON();
      assert.equal(body.promptSetId, id);
      assert.equal(body.maxTokens, budget);
      assert.equal(body.benchmarkMode, "prompt");
      assert.ok(body.targetIds.length > 0);
      assert.ok(!("personalCases" in body) && !("prompt" in body));
    }
    await enter.click();
    assert.ok(await page.getByRole("button", { name: "先保存题集，再开始评测" }).isDisabled());
    assert.ok(await page.getByRole("button", { name: "移除本题" }).isDisabled());
    await save.click();
    assert.ok(await page.getByRole("alert").filter({ hasText: "请填写题集名称" }).isVisible());
    await page.getByLabel("题集名称").fill("Browser one");
    await page.getByLabel(questionLabel).fill("One receipt?");
    await page.getByLabel("使用场景").fill("receipts");
    await page.getByText("JSON 判分规则（可选）", { exact: true }).click();
    const reference = page.getByRole("textbox", { name: "参考答案（JSON 对象）" });
    // A half-written rule and unsaved question must survive both mode changes and reload.
    await reference.fill('{"owner":');
    await page.getByRole("button", { name: "单题", exact: true }).click();
    await enter.click();
    assert.equal(await reference.inputValue(), '{"owner":');
    await page.reload();
    await enter.click();
    assert.equal(await page.getByLabel("题集名称").inputValue(), "Browser one");
    assert.equal(await reference.inputValue(), '{"owner":');
    await save.click();
    assert.ok(await page.getByRole("alert").filter({ hasText: "JSON 无法解析" }).isVisible());
    await reference.fill('{"owner":null,"items":["雨衣","手电"],"amount":980}');
    failNextSave = true;
    await save.click();
    await page.getByRole("alert").filter({ hasText: "暂时无法保存" }).waitFor();
    assert.equal(JSON.parse(await reference.inputValue()).amount, 980);
    const one = await saveAndSelect("POST");
    assert.deepEqual(one.personalCases?.[0].jsonRule, { version: 1, exactKeys: true, fields: [
      {key: "owner", type: "null", equals: null}, {key: "items", type: "array", equals: ["雨衣","手电"]},
      {key: "amount", type: "number", equals: 980},
    ] });
    assert.equal(one.personalCases?.length, 1);
    await checkRun(one.id);

    await enter.click();
    assert.deepEqual(JSON.parse(await reference.inputValue()), {owner: null, items: ["雨衣","手电"], amount: 980});
    await page.getByLabel("选择要编辑的题集").selectOption("");
    await page.getByLabel("题集名称").fill("Browser examples");
    await page.getByRole("button", { name: "填入五道合成示例" }).click();
    assert.equal(await page.getByLabel("题集名称").inputValue(), "Browser examples");
    assert.equal(await page.getByLabel("题目来源").inputValue(), "合成示例");
    const five = await saveAndSelect("POST");
    assert.equal(five.personalCases?.length, 5);
    assert.equal(five.personalCases?.[4].concern?.kind, "anticipated");
    await page.getByLabel("每题最大输出 token").fill("768");
    await checkRun(five.id, 768);

    await enter.click();
    const cases = five.personalCases!;
    const first = cases[0];
    const second = cases[1];
    await page.getByRole("button", { name: /^第 2 题/ }).click();
    await page.getByLabel(questionLabel).fill(first.prompt);
    await page.getByLabel("题目来源").fill("Different document");
    await page.getByLabel("观察原因").selectOption("observed");
    await page.getByLabel("需要复核的错误").fill("The original reply asked three questions.");
    await page.getByRole("button", { name: "上移" }).click();
    assert.equal(await page.getByLabel("题目来源").inputValue(), "Different document");
    assert.ok(await page.getByRole("button", { name: "上移" }).isDisabled());

    // Move to the prompt as soon as the new question appears, before the next
    // animation frame. Deferred autofocus must not take this choice away.
    const stayedOnPrompt = page.evaluate(() => new Promise<boolean>(resolve => {
      const previous = document.querySelector("textarea[data-pack-field=prompt]")!;
      const form = previous.closest("fieldset")!;
      const observer = new MutationObserver(() => {
        const prompt = form.querySelector<HTMLTextAreaElement>("textarea[data-pack-field=prompt]");
        if (!prompt || prompt === previous) return;
        observer.disconnect();
        prompt.focus();
        requestAnimationFrame(() => resolve(document.activeElement === prompt));
      });
      observer.observe(form, { childList: true, subtree: true });
    }));
    await page.getByRole("button", { name: "添加一道题" }).click();
    assert.ok(await stayedOnPrompt, "Adding a question must preserve the focus chosen after it renders");
    await page.getByLabel(questionLabel).fill("Disposable draft");
    await page.getByRole("button", { name: "移除本题" }).click();
    await page.getByRole("button", { name: "撤销移除" }).click();
    assert.equal(await page.getByLabel(questionLabel).inputValue(), "Disposable draft");
    await page.getByRole("button", { name: "移除本题" }).click();
    for (let i = 6; i <= 12; i++) {
      await page.getByRole("button", { name: "添加一道题" }).click();
      await page.getByLabel(questionLabel).fill(`Extract the amount from receipt ${i}.`);
      await page.getByLabel("使用场景").fill("extract");
    }
    await page.getByLabel("来源分组").selectOption(second.sourceGroupId);
    const twelve = await saveAndSelect("PATCH");
    const rows = twelve.personalCases!;
    assert.equal(rows.length, 12);
    assert.notEqual(twelve.id, five.id);
    assert.deepEqual(rows.slice(0, 2).map((row) => row.caseId), [second.caseId, first.caseId]);
    assert.equal(rows[0].prompt, rows[1].prompt);
    assert.notEqual(rows[0].sourceGroupId, rows[1].sourceGroupId);
    assert.equal(rows[11].sourceGroupId, second.sourceGroupId);
    assert.equal(rows[0].concern?.kind, "observed");
    assert.equal(rows[4].concern?.kind, "anticipated");
    const localBudget = page.getByLabel("每题最大输出 token");
    assert.equal(await localBudget.getAttribute("max"), "16384");
    await localBudget.fill("16384");
    await checkRun(twelve.id, 16384);

    await page.evaluate(() => localStorage.setItem("agent-ui-locale", "en-US"));
    await page.reload();
    await page.getByRole("button", { name: "My task packs" }).click();
    await page.getByLabel("Question set to edit").selectOption(twelve.id);
    assert.equal(await page.getByLabel("Source", { exact: true }).inputValue(), "Different document");
    assert.equal(await page.getByLabel("Mistake to check").inputValue(), rows[0].concern?.note);
    await page.getByRole("button", { name: /^Question 12/ }).click();
    await page.getByLabel("Source group").selectOption("");
    assert.notEqual(await page.getByLabel("Source group").inputValue(), second.sourceGroupId);
    await page.getByLabel("Question set to edit").selectOption(five.id);
    assert.equal(await page.getByLabel("Question sent to the model").inputValue(), first.prompt);
    assert.equal(await page.getByLabel("Source group").inputValue(), first.sourceGroupId);
    await page.getByLabel("Question set to edit").selectOption(twelve.id);
    assert.equal(await page.getByLabel("Question sent to the model").inputValue(), "Extract the amount from receipt 12.");
    assert.notEqual(await page.getByLabel("Source group").inputValue(), second.sourceGroupId);
    page.once("dialog", dialog => void dialog.dismiss());
    await page.getByRole("button", { name: "Discard draft" }).click();
    assert.notEqual(await page.getByLabel("Source group").inputValue(), second.sourceGroupId);
    page.once("dialog", dialog => void dialog.accept());
    await page.getByRole("button", { name: "Discard draft" }).click();
    await page.getByRole("button", { name: /^Question 12/ }).click();
    assert.equal(await page.getByLabel("Source group").inputValue(), second.sourceGroupId);
    await page.getByLabel("Question set to edit").selectOption(legacy.id);
    assert.equal(await page.getByLabel("Source", { exact: true }).inputValue(), "book-0");
    assert.equal(await page.getByLabel("Source group").locator("option:checked").innerText(), "Source group not recorded in this version");
    await page.getByLabel("Source group").selectOption("");
    assert.notEqual(await page.getByLabel("Source group").inputValue(), "legacy:unassigned");
  } finally {
    await browser.close();
    if (previousDirectory === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = previousDirectory;
    await rm(directory, { recursive: true, force: true });
  }
});
