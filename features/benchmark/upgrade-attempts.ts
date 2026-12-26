import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type { AgentBenchmarkResult, AgentBenchmarkSample } from "@/lib/agent/types";
import { getEvaluationTarget, resolveEvaluationTarget } from "./evaluation-targets";
import { clampBenchmarkContextWindowForTarget, type PlannedSampleTask } from "./run-plan";
import { buildBenchmarkResultFromSamples } from "./run-result-builders";
import { isFailedRequest, priorRequests } from "./upgrade-accounting";
import { UpgradeRecoveryConflict } from "./upgrade-recovery";
import type { UpgradeSession } from "./upgrade-session";

// A task's numeric run is global across the frozen set (item index × rounds + round).
// Include the stable item id and target as guards against a reordered or swapped log.
function slot(targetId: string, itemId: string | undefined, run: number) {
  return JSON.stringify([targetId, itemId, run]);
}

export function createUpgradeAttempts(
  session: UpgradeSession,
  previous: StoredBenchmarkLog | undefined,
  failuresOnly: boolean,
) {
  const { plan, settings, recovery } = session;
  const ids = [plan.baselineId, plan.candidateId];
  const prior = new Map<string, AgentBenchmarkSample>();
  const failed = new Set<string>();
  const recorded = new Map<string, AgentBenchmarkSample>();
  if (previous) {
    const snapshots = previous.personalCaseSnapshot;
    if (!snapshots || previous.runs !== plan.rounds || snapshots.length !== plan.selected.length ||
        snapshots.some((s, i) => {
          const c = plan.selected[i];
          return s.caseId !== c.caseId || s.prompt !== c.prompt || s.sourceGroupId !== c.sourceGroupId ||
            s.scenario !== c.scenario || s.contextProbe !== c.contextProbe;
        })) throw new UpgradeRecoveryConflict("原答卷与冻结题单不一致，不能补跑。");

    const seenTargets = new Set<string>();
    for (const group of previous.results) {
      if (seenTargets.has(group.targetId)) throw new UpgradeRecoveryConflict("原答卷含重复模型，不能补跑。");
      seenTargets.add(group.targetId);
      const identity = session.identities[ids.indexOf(group.targetId)];
      const expected = recovery?.targets.find(t => t.targetId === group.targetId);
      if (!identity || group.modelIdentity?.variantKey !== identity.variantKey)
        throw new UpgradeRecoveryConflict("原答卷的模型配置与冻结清单不一致。");
      for (const sample of group.samples) {
        const key = slot(group.targetId, sample.itemId, sample.run);
        if (!Number.isSafeInteger(sample.run) || !sample.itemId ||
            snapshots[Math.floor((sample.run - 1) / plan.rounds)]?.itemId !== sample.itemId || prior.has(key))
          throw new UpgradeRecoveryConflict("原答卷含有重复或未知题号，不能补跑。");
        const ev = sample.runtimeEvidence;
        if (failuresOnly && sample.ok && (!expected?.canReuse || !ev ||
            ev.runtimeFingerprint !== expected.runtime || ev.actualArtifactRevision !== identity.artifactRevision ||
            ev.actualModel !== identity.requestedModel || ev.effectiveThinkingMode !== settings.thinkingMode ||
            ev.effectiveContextWindow !== clampBenchmarkContextWindowForTarget(group.targetId, settings.contextWindow) ||
            (identity.adapterId ?? null) !== ev.actualAdapterId || (identity.adapterDigest ?? null) !== ev.actualAdapterDigest ||
            sample.legacyIdentityUnverified || sample.skipped || sample.dispatched === false))
          throw new UpgradeRecoveryConflict("无法核实旧答的运行回执。请使用继续评测重新生成缺少回执的样本。");
        prior.set(key, sample);
        if (isFailedRequest(sample)) failed.add(key);
      }
    }
  }
  if (failuresOnly && !failed.size) throw new UpgradeRecoveryConflict("没有已派发且失败的请求可补跑。");

  const select = failuresOnly ? (id: string, task: PlannedSampleTask) =>
    failed.has(slot(id, task.itemId, task.sampleRun)) : undefined;

  function record(id: string, sample: AgentBenchmarkSample) {
    recorded.set(slot(id, sample.itemId, sample.run), sample);
  }

  // Preserve the immutable old log. Recompute aggregates for this new snapshot,
  // counting each effective answer once while retaining all previous request costs.
  function combine(results: AgentBenchmarkResult[]) {
    if (!previous && results.length) return results;
    for (const group of results) for (const sample of group.samples) record(group.targetId, sample);
    const combined: AgentBenchmarkResult[] = [];
    for (const id of ids) {
      const fresh = results.find(g => g.targetId === id);
      const old = previous?.results.find(g => g.targetId === id);
      const byRun = new Map<number, AgentBenchmarkSample>();
      for (const sample of old?.samples ?? []) {
        const key = slot(id, sample.itemId, sample.run);
        if (recorded.has(key)) continue;
        if (!sample.ok) byRun.set(sample.run, sample);
        else if (failuresOnly)
          byRun.set(sample.run, { ...sample, resumedFromCheckpoint: true, priorAttempts: priorRequests(sample) });
        else {
          // A deadline or stop prevented checkpoint validation. Retain the cost
          // without awarding the answer or treating it as a newly made request.
          byRun.set(sample.run, {
            itemId: sample.itemId, run: sample.run, ok: false, skipped: true, dispatched: false,
            latencyMs: 0, firstTokenLatencyMs: null, tokenThroughputTps: null, totalTokens: 0, completionTokens: 0,
            priorAttempts: priorRequests(sample),
          });
        }
      }
      for (const [key, sample] of recorded) {
        if (key !== slot(id, sample.itemId, sample.run)) continue;
        const before = prior.get(key);
        const history = before ? priorRequests(before) : [];
        byRun.set(sample.run, history.length ? { ...sample, priorAttempts: history } : sample);
      }
      if (!byRun.size && !fresh) continue;
      const target = getEvaluationTarget(id);
      if (!target) throw new UpgradeRecoveryConflict("原模型配置不可用，请恢复冻结时的环境。");
      const result = buildBenchmarkResultFromSamples({
        target, resolvedTarget: resolveEvaluationTarget(target, settings.thinkingMode),
        requestedContextWindow: settings.contextWindow,
        contextWindow: fresh?.contextWindow ?? old?.contextWindow ?? clampBenchmarkContextWindowForTarget(id, settings.contextWindow),
        providerProfile: "balanced", thinkingMode: settings.thinkingMode,
        samples: [...byRun.values()].sort((a, b) => a.run - b.run),
      });
      if (result.modelIdentity?.variantKey !== session.identities[ids.indexOf(id)].variantKey)
        throw new UpgradeRecoveryConflict("运行期间模型配置发生变化，不能合并答卷。");
      if (fresh?.loadEvidence) result.loadEvidence = fresh.loadEvidence;
      combined.push(result);
    }
    return combined;
  }

  return { select, record, combine, selectedCount: failed.size };
}
