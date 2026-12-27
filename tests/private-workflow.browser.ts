import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { chromium, webkit, type Page } from "playwright";
import { judgementCases } from "@/features/benchmark/private-judgement";
import { privateTurn } from "@/features/benchmark/private-scope";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { parseUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeDetail, UpgradeSession, UpgradeStage } from "@/features/benchmark/upgrade-session";
import { agentTargets } from "@/lib/agent/catalog";
import { sealRetest } from "./fixtures/retest-history";
import { upgradeReportFixture } from "./fixtures/upgrade-report";

const base = new URL("/benchmarks/upgrade", process.env.BENCHMARK_BROWSER_BASE_URL || "http://127.0.0.1:3011");
const models = [0, 1].map((i) => ({
  ...agentTargets.find((t) => t.execution === "local")!,
  id: "user-endpoint-" + String(i).repeat(24),
  label: "Local endpoint " + i,
  modelDefault: "test-local-" + i,
  artifactRevision: String(i).repeat(64),
  baseUrlDefault: "http://127.0.0.1:11434/v1",
  catalogService: "ollama",
  runtimeOwnership: "user-managed",
}));
const key = (id: string) => JSON.stringify([id, "standard"]);
const catalog = {
  targets: models,
  variants: Object.fromEntries(models.map((m) => [key(m.id), m.id])),
  destinations: Object.fromEntries(
    models.map((m) => [key(m.id), new URL(m.baseUrlDefault).origin + " · " + m.modelDefault]),
  ),
  regressions: [],
  sessions: [],
  promptSets: [],
};
const premise = "Your pickup is at 8 am.";
const criterion = "Mention 8 am and remain polite.";
const replies = ["Please collect your parcel at 8 am.", "Go now."];

// Bind synthetic answers to the plan actually submitted by the UI. The pilot
// and evaluation get distinct runs and answers, even if they cover the same task.
function complete(detail: UpgradeDetail, stage: UpgradeStage) {
  const { session } = detail;
  const { plan, settings } = session;
  const trial = stage === "pilot";
  const tasks = trial ? judgementCases(plan) : plan.selected;
  const { log } = upgradeReportFixture(tasks.length, true, trial ? 1 : plan.rounds);
  log.id = randomUUID();
  log.runId = randomUUID();
  log.contextWindow = settings.contextWindow;
  log.personalCaseSnapshot = tasks.map((task, i) => ({ ...task, itemId: "item-" + i }));
  for (const [i, group] of log.results.entries()) {
    group.targetId = models[i].id;
    group.targetLabel = models[i].label;
    group.resolvedModel = models[i].modelDefault;
    group.modelIdentity = session.identities[i];
    group.contextWindow = settings.contextWindow;
    for (const sample of group.samples) {
      sample.outputText = trial ? replies[i] : "Evaluation answer " + i;
      sample.outputBudgetTokens = settings.maxTokens;
      if (sample.runtimeEvidence) {
        sample.runtimeEvidence.actualModel = group.resolvedModel;
        sample.runtimeEvidence.effectiveContextWindow = settings.contextWindow;
      }
    }
  }
  session.jobs[stage] = {
    status: "completed",
    runId: log.runId,
    pid: 1,
    startedAt: session.createdAt,
    ...(trial && { pilotManifest: plan.manifestDigest, pilotTotal: tasks.length * 2 }),
  };
  detail[stage] = log;
}

async function installApi(page: Page) {
  const state = {
    errors: [] as string[],
    actions: [] as string[],
    expectedPrompt: "",
    detail: null as UpgradeDetail | null,
  };
  page.on("pageerror", (e) => state.errors.push(e.message));
  await page.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin !== base.origin) {
      state.errors.push("Unexpected external request " + url.origin);
      return route.abort();
    }
    try {
      assert.doesNotMatch(decodeURIComponent(request.url()), /delivery update|pickup|more formal|remain polite/i);
      if (!url.pathname.startsWith("/api/")) {
        assert.equal(request.method(), "GET");
        return route.continue();
      }
      if (request.method() === "GET") {
        const id = url.searchParams.get("id");
        if (id) assert.equal(id, state.detail?.session.id);
        return route.fulfill({ json: id ? state.detail : catalog });
      }
      assert.equal(request.method(), "POST");
      assert.equal(url.pathname, "/api/benchmarks/upgrade");
      const body = request.postDataJSON();
      if (!state.detail) {
        assert.equal(body.action, "freeze");
        assert.equal(body.localConsent, true);
        assert.doesNotMatch(request.postData()!, /delivery update|Example reply|demo@example|Save changes/);
        const plan = rebuildUpgradePlan(body.plan);
        assert.deepEqual(body.plan.input, plan.input);
        assert.equal(plan.input.pack.cases.length, 1);
        assert.equal(plan.selected.length, 1);
        const task = plan.selected[0];
        assert.ok(privateTurn(task));
        assert.equal(task.prompt, state.expectedPrompt);
        assert.equal(task.partition, "development");
        assert.ok(plan.input.reviewedSources?.includes(task.sourceGroupId));
        assert.equal(plan.input.judgement?.rules.length, 1);
        assert.equal(plan.input.judgement?.rules[0].caseId, task.caseId);
        assert.equal(plan.input.judgement?.rules[0].criterion, criterion);
        assert.deepEqual(
          [plan.baselineId, plan.candidateId],
          models.map((m) => m.id),
        );
        const settings = body.settings;
        const identity = (m: (typeof models)[number]) => ({
          variantKey: m.id,
          provider: "ollama",
          requestedModel: m.modelDefault,
          requestedThinkingMode: settings.thinkingMode,
          requestedContextWindow: settings.contextWindow,
          actualModel: m.modelDefault,
          actualArtifactRevision: m.artifactRevision,
          actualQuantization: null,
          effectiveContextWindow: settings.contextWindow,
          effectiveThinkingMode: settings.thinkingMode,
        });
        const session: UpgradeSession = {
          id: body.id,
          createdAt: new Date().toISOString(),
          plan,
          settings,
          policy: parseUpgradePolicy(body.policy),
          votes: [],
          revisions: [],
          jobs: {},
          identities: [identity(models[0]), identity(models[1])],
          origins: models.map((m) => new URL(m.baseUrlDefault).origin),
          localBinding: "f".repeat(64),
        };
        sealRetest(session);
        assert.equal(session.plan.manifestDigest, body.plan.manifestDigest);
        state.detail = { session, pilot: null, evaluation: null, progress: null };
        state.actions.push("freeze");
      } else {
        const { session } = state.detail;
        const stage = state.detail.pilot ? "evaluation" : "pilot";
        assert.ok(!session.jobs[stage]);
        // No private text or page-local ratings should travel with a run request.
        assert.deepEqual(body, { action: "run", id: session.id, stage });
        complete(state.detail, stage);
        state.actions.push(stage);
      }
      return route.fulfill({ json: state.detail });
    } catch (error) {
      state.errors.push(String(error));
      return route.fulfill({ status: 400, json: { error: "Unexpected API call" } });
    }
  });
  return state;
}

test("5.15–5.24 · one private follow-up through a frozen pilot, blind review and separate evaluation", async (t) => {
  assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(base.hostname));
  const browser = await (process.env.CONTINUITY_WEBKIT === "1" ? webkit : chromium).launch();
  t.after(() => browser.close());
  const locales = process.env.PRIVATE_FLOW_ALL === "1" ? ["zh-CN", "zh-TW", "en", "ja", "ko"] : ["zh-CN"];
  for (const locale of locales)
    await t.test(locale, async (branch) => {
      const page = await browser.newPage({ locale, reducedMotion: "reduce", serviceWorkers: "block" });
      branch.after(() => page.close());
      page.setDefaultTimeout(45000);
      await page.addInitScript((l) => localStorage.setItem("agent-ui-locale", l), locale);
      const state = await installApi(page);
      branch.after(() => assert.deepEqual(state.errors, []));
      await page.goto(base.href);
      await page.locator('html[lang="' + locale + '"]').waitFor();
      const picker = page.locator("[data-model-choice]");
      for (const [i, model] of models.entries()) await picker.nth(i).selectOption(model.id);
      const chat = page.locator("[data-conversation-import]");
      await chat.locator(":scope > summary").press("Enter");
      await chat.locator("[data-conversation-example]").press("Enter");
      await chat.locator("[data-question-filter]").selectOption("pending");
      await chat.locator("[data-question-pick]").press("Space");
      const consent = chat.locator("[data-question-consent]");
      assert.ok(await consent.isDisabled());
      await chat.locator("[data-context-locate]").press("Enter");
      await chat.locator("[data-followup-mode]").selectOption("premise");
      const text = chat.locator("[data-shared-premise]");
      await text.fill(premise);
      const preview = chat.locator("[data-context-preview]");
      await preview.locator(":scope > summary").press("Enter");
      state.expectedPrompt = await preview.locator('[data-context-side="A"]').innerText();
      assert.equal(await preview.locator('[data-context-side="B"]').innerText(), state.expectedPrompt);
      assert.ok(state.expectedPrompt.includes(premise));
      assert.ok(state.expectedPrompt.includes("Can you make that more formal?"));
      await text.press("Escape");
      await consent.press("Space");
      await chat.locator("[data-question-handoff]").press("Enter");
      const draft = page.locator("[data-import-review]");
      await draft
        .getByRole("button", {
          name: /使用所选任务|Use selected tasks|使用所選任務|선택한 문제 사용|選択した課題を使用/,
        })
        .press("Enter");
      await draft.waitFor({ state: "detached" });
      const panel = page.locator("[data-judgement-setup]");
      await panel.locator(":scope > summary").press("Enter");
      await panel.locator("select").selectOption({ index: 1 });
      await panel.locator("textarea").fill(criterion);
      const scope = page.locator("[data-private-scope]");
      await scope.locator(":scope > summary").press("Enter");
      const locked = scope.getByRole("checkbox");
      assert.ok(await locked.isChecked());
      assert.ok(await locked.isDisabled());
      assert.match(await page.locator("[data-local-destinations]").innerText(), /A Ollama \/ B Ollama/);
      assert.deepEqual(
        await page.locator("[data-local-destinations] ~ p bdi").allInnerTexts(),
        models.map((m) => catalog.destinations[key(m.id)]),
      );
      const save = page.locator("#upgrade-review .up-save button");
      assert.ok(await save.isDisabled());
      assert.deepEqual(state.actions, []);
      await page.locator("#approve-dispatch:enabled").press("Space");
      await save.press("Enter");
      await page.waitForURL((url) => !!url.searchParams.get("id"));
      assert.equal(new URL(page.url()).searchParams.get("id"), state.detail?.session.id);
      const buttons = page.locator(".up-execution > button");
      await buttons.first().waitFor();
      assert.deepEqual(state.actions, ["freeze"]);
      const evaluate = page.locator(".up-execution > button.studio-primary");
      assert.ok(await evaluate.isDisabled());
      await buttons.first().press("Enter");
      const review = page.locator("[data-judgement-review]");
      const trigger = review.locator(":scope > button");
      await trigger.press("Enter");
      const dialog = review.getByRole("dialog");
      await dialog.waitFor();
      const content = await dialog.innerText();
      assert.doesNotMatch(content, /test-local-|user-endpoint-|Local endpoint|delivery update|Example reply/);
      assert.equal(await dialog.locator("fieldset > p[dir=auto]").textContent(), state.expectedPrompt);
      for (const expected of [criterion, ...replies]) assert.ok(content.includes(expected));
      const marks = dialog.locator("select");
      assert.equal(await marks.count(), 2);
      const first = content.indexOf(replies[0]) < content.indexOf(replies[1]) ? 0 : 1;
      await marks.nth(first).selectOption("met");
      await marks.nth(1 - first).selectOption("missed");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      await trigger.press("Enter");
      assert.equal(await marks.nth(first).inputValue(), "met");
      assert.equal(await marks.nth(1 - first).inputValue(), "missed");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.deepEqual(state.actions, ["freeze", "pilot"]);
      assert.ok(await buttons.first().isDisabled());
      assert.ok(await evaluate.isEnabled());
      await evaluate.press("Enter");
      await page.locator("#upgrade-outcome").waitFor();
      assert.deepEqual(state.actions, ["freeze", "pilot", "evaluation"]);
      assert.notEqual(state.detail?.pilot?.runId, state.detail?.evaluation?.runId);
      assert.equal(await evaluate.count(), 0);
    });
});
