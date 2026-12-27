import { guardPrivateRoute } from "./private-scope-server";
import { guardLengths } from "./private-length-server";
import { judgementCases, pilotCalls, trialPending } from "./private-judgement";
import { openUpgradeCheckpoints, recoveryReview } from "./upgrade-checkpoints";
import { timingProbe } from "./public-instructions";
import { readBenchmarkAnswerLog } from "@/lib/agent/log-store";
import { buildBenchmarkRunPayload } from "./run-payload";
import { appendBenchmarkRunLog } from "./run-log";
import { createUpgradeAttempts } from "./upgrade-attempts";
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

export async function runUpgrade(id: string, stage: UpgradeStage, previousRunId?: string, failuresOnly = false, reviewedBaseline?: string) {
  if (failuresOnly && (stage !== "evaluation" || !previousRunId))
    throw new UpgradeConflict("请选择一次正式评测。");
  const initial = readUpgradeSession(id);
  if (stage === "evaluation" && trialPending(initial)) throw new UpgradeConflict("请先按冻结判据完成试评。");
  // A lost response must not create another request, including a catalog probe.
  const recorded=initial.jobs[stage];
  if (recorded && (!previousRunId || recorded.previousRuns?.includes(previousRunId))) return readUpgrade(id);
  if (previousRunId && recorded?.runId === previousRunId) {
    const review = recoveryReview(initial,stage);
    if (!review) throw new UpgradeConflict("缺少可核实的恢复记录，请重新读取。 Check the original run first.");
    if (failuresOnly && (!review.counts.failed || review.counts.unknown))
      throw new UpgradeConflict("部分请求无法核实，请先核对原运行。 Review unconfirmed calls before retrying.");
    if (!review.calls && !review.counts.rescore && review.counts.unknown && (!review.counts.reuse || readBenchmarkAnswerLog(previousRunId)))
      throw new UpgradeConflict("没有可安全重试的请求。 No safe requests to retry.");
  }
  guardLengths(initial.plan,initial.settings);
  await guardPrivateRoute(initial);
  if (initial.baselineChanged && !initial.jobs[stage] &&
      (!initial.recovery || reviewedBaseline !== initial.recovery.fingerprint))
    throw new UpgradeConflict("同名模型已变化，请核对本次基线。 Check the changed baseline before running.");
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
              redirect:"error",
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
  const current = initial.jobs[stage];
  const previousLog = previousRunId && current?.runId === previousRunId
    ? readBenchmarkAnswerLog(previousRunId) : undefined;
  const attempts = stage === "evaluation" ? createUpgradeAttempts(initial, previousLog, failuresOnly) : undefined;
  const { session, claimed } = claimUpgrade(id, stage, previousRunId);
  if (!claimed) return readUpgrade(id);
  const { plan, settings } = session;
  const runId = session.jobs[stage]!.runId;
  const lifecycle = createBenchmarkRunLifecycleRuntime(runId);
  try {
    const pilot = stage === "pilot";
    const trial = pilot ? judgementCases(plan) : [];
    const cases = trial.length ? trial : pilot
      ? [
          {
            caseId: "timing-probe",
            sourceGroupId: "timing-probe",
            scenario: "速度校准",
            source: "内置校准题",
            prompt: timingProbe(plan.selected),
          },
        ]
      : plan.selected;
    const set = createManagedBenchmarkPromptSet({
      id: "upgrade-" + id + "-" + stage,
      label: trial.length ? "换模试跑 · 私题试评" : pilot ? "换模试跑 · 速度校准" : plan.input.pack.label,
      description: trial.length ? "开发题，不计入正式评测" : pilot ? "独立短题，用于观察本机耗时" : "运行前冻结的比较题单",
      prompts: cases.map((row) => row.prompt),
      personalCases: cases,
    });
    const budget = plan.input.budget;
    const deadlineMs =
      !pilot && budget.kind === "minutes" ? Date.now() + budget.minutes * 60_000 : undefined;
    const outcome = await executeBenchmarkRunRequest({
      lifecycle,
      executionBudget: {
        deadlineMs, attempts, privateRun: !!session.localBinding, legacyOllama: !session.recovery?.ollamaStandard,
        beforeDispatch: async target => {
          guardLengths(plan,settings);
          await guardPrivateRoute(session,target);
        },
        ...(session.recovery
          ? {
              recovery: {
                checkpoints: openUpgradeCheckpoints(session,stage),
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
        runNote: trial.length ? "私题试评" : pilot ? "换模速度校准" : "场景换模评测",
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
          (pilot ? pilotCalls(plan) : plan.totalCalls),
      runId,
    );
  } catch (error) {
    const result = buildBenchmarkRunErrorResponse({ runtime: lifecycle, error });
    const message = "error" in result.payload ? result.payload.error : result.payload.warning;
    // The normal completion path never receives the interrupted group's samples.
    // Save a partial log, including the cancelled request, to preserve its wait.
    if (attempts && lifecycle.responseContext && !readBenchmarkAnswerLog(runId)) {
      try {
        const partial = buildBenchmarkRunPayload(lifecycle.responseContext, attempts.combine([]));
        appendBenchmarkRunLog({ ...partial, ok: false, warning: message });
      } catch {
        finishUpgrade(id, stage, "failed", "未能完整保存中断时的答卷，请检查原卷与可用空间。",true,runId);
        return readUpgrade(id);
      }
    }
    finishUpgrade(
      id,
      stage,
      error instanceof Error && error.name === "BenchmarkControlError" ? "stopped" : "failed",
      message, true, runId,
    );
  } finally {
    lifecycle.cleanup();
  }
  return readUpgrade(id);
}
