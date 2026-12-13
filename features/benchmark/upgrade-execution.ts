import { createManagedBenchmarkPromptSet } from "@/lib/agent/benchmark-prompt-set-store";
import { createBenchmarkRunLifecycleRuntime, buildBenchmarkRunErrorResponse } from "./run-lifecycle";
import { executeBenchmarkRunRequest } from "./run-execution";
import {
  claimUpgrade,
  finishUpgrade,
  readUpgrade,
  readUpgradeSession,
  UpgradeConflict,
  prepareUpgradeTargets,
} from "./upgrade-store";
import { getEvaluationTarget, resolveEvaluationTarget } from "./evaluation-targets";
import { guardUpgradeStorage } from "./upgrade-recovery";
import type { UpgradeStage } from "./upgrade-session";

export async function runUpgrade(id: string, stage: UpgradeStage, previousRunId?: string) {
  const initial = readUpgradeSession(id);
  if (!initial.jobs[stage] || previousRunId === initial.jobs[stage]?.runId)
    await prepareUpgradeTargets(
      [initial.plan.baselineId, initial.plan.candidateId],
      initial.settings.thinkingMode,
    );
  if (previousRunId) {
    const session = initial;
    const previous = session.jobs[stage];
    if (previous?.runId === previousRunId && previous.status !== "running" && session.recovery) {
      // A cached catalog alone cannot prove the running server still serves the frozen executable.
      const catalogs = new Map<
        string,
        Array<{ id: string; runtime_fingerprint?: string; adapter_digest?: string }>
      >();
      for (const expected of session.recovery.targets.filter((t) => t.canReuse)) {
        const target = getEvaluationTarget(expected.targetId);
        if (!target) throw new UpgradeConflict("无法核实恢复目标。");
        const resolved = resolveEvaluationTarget(target, session.settings.thinkingMode);
        if (!catalogs.has(resolved.resolvedBaseUrl)) {
          try {
            const res = await fetch(resolved.resolvedBaseUrl.replace(/\/$/, "") + "/models", {
              signal: AbortSignal.timeout(5000),
              cache: "no-store",
            });
            const records = res.ok ? (await res.json()).data : null;
            if (!Array.isArray(records)) throw Error();
            catalogs.set(resolved.resolvedBaseUrl, records);
          } catch {
            throw new UpgradeConflict("无法核实运行时，请恢复冻结时的本机服务。");
          }
        }
        const matching = catalogs
          .get(resolved.resolvedBaseUrl)
          ?.filter((e) => e.id === resolved.resolvedModel);
        const entry = matching?.length === 1 ? matching[0] : null;
        if (
          !entry ||
          entry.runtime_fingerprint !== expected.runtime ||
          (entry.adapter_digest ?? undefined) !== expected.adapter
        )
          throw new UpgradeConflict("运行时或适配器与冻结记录不符，请新建比较。");
      }
    }
  }
  const { session, claimed } = claimUpgrade(id, stage, previousRunId);
  if (!claimed) return readUpgrade(id);
  const { plan, settings } = session;
  const runId = session.jobs[stage]!.runId;
  const lifecycle = createBenchmarkRunLifecycleRuntime(runId);
  try {
    const pilot = stage === "pilot";
    const cases = pilot
      ? [
          {
            caseId: "timing-probe",
            sourceGroupId: "timing-probe",
            scenario: "速度校准",
            source: "内置校准题",
            prompt: "用一句简短的中文介绍春天。",
          },
        ]
      : plan.selected;
    const set = createManagedBenchmarkPromptSet({
      id: "upgrade-" + id + "-" + stage,
      label: pilot ? "换模试跑 · 速度校准" : plan.input.pack.label,
      description: pilot ? "独立短题，用于观察本机耗时" : "运行前冻结的比较题单",
      prompts: cases.map((row) => row.prompt),
      personalCases: cases,
    });
    const budget = plan.input.budget;
    const deadlineMs =
      !pilot && budget.kind === "minutes" ? Date.now() + budget.minutes * 60_000 : undefined;
    const outcome = await executeBenchmarkRunRequest({
      lifecycle,
      executionBudget: {
        deadlineMs,
        ...(session.recovery
          ? {
              recovery: {
                namespace: "upgrade-" + id + "-" + stage,
                fingerprint: session.recovery.fingerprint,
                checkStorage: guardUpgradeStorage(
                  session.recovery,
                  [plan.baselineId, plan.candidateId].map((id) =>
                    resolveEvaluationTarget(getEvaluationTarget(id)!, settings.thinkingMode),
                  ),
                ),
                reusable: Object.fromEntries(
                  session.recovery.targets
                    .filter((t) => t.canReuse && t.runtime)
                    .map((t) => [t.targetId, t.runtime!]),
                ),
              },
            }
          : {}),
      },
      body: {
        runId,
        targetIds: [plan.baselineId, plan.candidateId],
        benchmarkMode: "prompt",
        promptSetId: set.id,
        runs: pilot ? 1 : plan.rounds,
        maxTokens: settings.maxTokens,
        thinkingMode: settings.thinkingMode,
        contextWindow: settings.contextWindow,
        providerProfile: "balanced",
        runNote: pilot ? "换模速度校准" : "场景换模评测",
      },
    });
    const payload = outcome.payload;
    if ("error" in payload) throw new Error(payload.error);
    const exhausted =
      deadlineMs &&
      Date.now() >= deadlineMs &&
      payload.results.reduce((sum, r) => sum + r.samples.length, 0) < plan.totalCalls;
    finishUpgrade(
      id,
      stage,
      payload.ok ? "completed" : "failed",
      exhausted ? "已到机时上限，未启动的样本保留为未测。" : payload.warning,
      Boolean(exhausted) ||
        payload.results.reduce((n, g) => n + g.samples.filter((s) => s.ok && !s.skipped).length, 0) <
          (pilot ? 2 : plan.totalCalls),
    );
  } catch (error) {
    const result = buildBenchmarkRunErrorResponse({ runtime: lifecycle, error });
    const message = "error" in result.payload ? result.payload.error : result.payload.warning;
    finishUpgrade(
      id,
      stage,
      error instanceof Error && error.name === "BenchmarkControlError" ? "stopped" : "failed",
      message,
    );
  } finally {
    lifecycle.cleanup();
  }
  return readUpgrade(id);
}
