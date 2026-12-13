import { captureUpgradeRecovery, prepareRecoveryFiles, probeRecoveryDisk, UpgradeRecoveryConflict } from "./upgrade-recovery";
import { getLocalAgentDataDir } from "@/lib/agent/data-dir";
import { createHash } from "node:crypto";
import { dispatchManifest, seenGroupIds, type SeenGroup, type UpgradePlan } from "./upgrade-planner";
import { getLocalAgentDataPath } from "@/lib/agent/data-dir";
import { readJsonFileDurably, updateJsonFileDurably } from "@/features/persistence/durable-json-file";
import { readBenchmarkAnswerLog } from "@/lib/agent/log-store";
import { readBenchmarkProgress } from "@/lib/agent/benchmark-progress-store";
import { readBenchmarkProgressRecord } from "./application";
import { buildUpgradeReport, parseUpgradePolicy, parseUpgradeVote } from "./upgrade-report";
import { missingStrataInput } from "./upgrade-supplement";
import { regressionCatalog } from "./upgrade-regression-store";
import { parseUpgradeScope } from "./upgrade-regression-types";
import { rebuildUpgradePlan } from "./upgrade-planner";
import {
  reportInput,
  type UpgradeJob,
  type UpgradeSession,
  type UpgradeSettings,
  type UpgradeStage,
} from "./upgrade-session";
import { benchmarkModelIdentity } from "./model-identity";
import { getEvaluationTarget, listEvaluationTargets, resolveEvaluationTarget } from "./evaluation-targets";

const storePath = () => getLocalAgentDataPath("benchmark-upgrades-v1.json");
const empty = (): UpgradeSession[] => [];
function list() {
  return readJsonFileDurably(storePath(), empty, Array.isArray);
}
function update(fn: (rows: UpgradeSession[]) => UpgradeSession[]) {
  if (getLocalAgentDataDir().startsWith("/Volumes/")) probeRecoveryDisk(getLocalAgentDataDir());
  return updateJsonFileDurably(storePath(), empty, fn, Array.isArray);
}
export class UpgradeConflict extends Error {}
// Only exposure keys, never old prompts, are needed for the local preview.
export function previouslyTestedGroups(rows: UpgradeSession[] = list()) {
  const seen = new Map<string, SeenGroup>();
  for (const { plan, jobs } of rows) {
    const scope = plan.input.pack.scope;
    if (!scope || !jobs.evaluation) continue;
    for (const {sourceGroupId} of plan.selected) {
      seen.set(JSON.stringify([scope.projectId, scope.lineageId, sourceGroupId]), {scope, sourceGroupId});
    }
  }
  return [...seen.values()];
}
export function previewVariants() {
  const entries: [string, string][] = [];
  for (const target of listEvaluationTargets().filter(t => t.execution === "local")) {
    for (const mode of ["standard", "thinking"] as const) {
      try {
        const resolved = resolveEvaluationTarget(target, mode);
        entries.push([JSON.stringify([target.id, mode]), benchmarkModelIdentity(resolved, 4096, mode).variantKey]);
      } catch {
        // Unavailable configurations cannot be frozen. Leave other targets available.
      }
    }
  }
  return Object.fromEntries(entries);
}
export function upgradeId(value: unknown) {
  if (typeof value !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value))
    throw new Error("无效的比较记录编号。");
  return value;
}
function find(rows: UpgradeSession[], id: string) {
  const row = rows.find((s) => s.id === id);
  if (!row) throw new Error("找不到这次比较记录。");
  return row;
}
function edit(id: string, fn: (session: UpgradeSession) => void) {
  return find(
    update((rows) => {
      fn(find(rows, id));
      return rows;
    }),
    id,
  );
}
function settings(value: unknown): UpgradeSettings {
  const raw = value as Partial<UpgradeSettings> | null;
  if (
    !raw ||
    !["model", "quantization", "lora"].includes(raw.changeKind ?? "") ||
    !["standard", "thinking"].includes(raw.thinkingMode ?? "") ||
    !Number.isSafeInteger(raw.contextWindow) ||
    raw.contextWindow! < 512 ||
    raw.contextWindow! > 131072 ||
    !Number.isSafeInteger(raw.maxTokens) ||
    raw.maxTokens! < 32 ||
    raw.maxTokens! > 16384 ||
    raw.maxTokens! >= raw.contextWindow!
  )
    throw new Error("请核对替换类型、思考模式及输入输出窗口。");
  return {
    changeKind: raw.changeKind!,
    contextWindow: raw.contextWindow!,
    maxTokens: raw.maxTokens!,
    thinkingMode: raw.thinkingMode!,
  };
}
function identity(id: string, recipe: UpgradeSettings) {
  const target = getEvaluationTarget(id);
  if (!target || target.execution !== "local") throw new Error("选中的本地配置已不可用，请重新选择。");
  return benchmarkModelIdentity(
    resolveEvaluationTarget(target, recipe.thinkingMode),
    recipe.contextWindow,
    recipe.thinkingMode,
  );
}
function currentRecovery(plan: UpgradePlan, config: UpgradeSettings) {
  const targets = [plan.baselineId,plan.candidateId].map(id=>{
    const target = getEvaluationTarget(id);
    if (!target || target.execution !== "local") throw new Error("目标已不可用，请刷新模型目录。");
    return resolveEvaluationTarget(target,config.thinkingMode);
  });
  return captureUpgradeRecovery(plan,config,targets);
}
export async function prepareUpgradeTargets(ids: unknown[], mode: unknown) {
  const targets = ids.filter((id):id is string=>typeof id==="string").map(id=>getEvaluationTarget(id)).filter(t=>t?.execution==="local");
  try {
    await prepareRecoveryFiles(targets.map(t=>resolveEvaluationTarget(t!, mode==="thinking"?"thinking":"standard")));
  } catch (error) {
    if (error instanceof UpgradeRecoveryConflict) throw error;
    throw new UpgradeRecoveryConflict("无法读取模型或适配器文件，检查挂载、空间与读取权限后重试。");
  }
}
export function freezeUpgrade(id: string, draft: unknown, configuration: unknown, declaration: unknown) {

  probeRecoveryDisk(getLocalAgentDataDir());
  const recipe = settings(configuration);
  const policy = parseUpgradePolicy(declaration);
  const proposed = draft as { input?: UpgradePlan["input"]; manifestDigest?: unknown };
  return find(
    update((rows) => {
      const previous = rows.find((row) => row.id === id);
      if (previous) {
        if (previous.plan.manifestDigest) {
          if (previous.plan.manifestDigest !== proposed?.manifestDigest ||
              JSON.stringify([previous.plan.input, previous.settings, previous.policy]) !== JSON.stringify([proposed.input, recipe, policy]))
            throw new UpgradeConflict("同一记录编号已用于另一份计划。");
          return rows;
        }
        const oldCatalog = previous.plan.selected.filter(r=>r.regressionId).map(item=>({id:item.regressionId!,active:true,item,scope:previous.plan.input.pack.scope}));
        for(const source of previous.plan.input.reviewedSources ?? []) {
          if(oldCatalog.some(r=>r.item.sourceGroupId===source)) continue;
          const item=previous.plan.population.find(c=>c.sourceGroupId===source);
          if(item) oldCatalog.push({id:source,active:false,item,scope:previous.plan.input.pack.scope});
        }
        const base = rebuildUpgradePlan(draft,oldCatalog,previous.plan.input.reviewedSources);
        if (!previous.plan.input.reviewedSources) delete base.input.reviewedSources;
        if (
          JSON.stringify([previous.plan.input, previous.settings, previous.policy]) !==
          JSON.stringify([base.input, recipe, policy])
        )
          throw new UpgradeConflict("同一记录编号已用于另一份计划。");
        return rows;
      }
      const catalog = regressionCatalog();
      const parent = (draft as {input?: {supplementOf?:unknown}})?.input?.supplementOf;
      const seen = previouslyTestedGroups(rows);
      const rawScope = proposed?.input?.pack?.scope;
      const scope = rawScope === undefined ? undefined : parseUpgradeScope(rawScope);
      const plan = rebuildUpgradePlan(draft, parent ? [] : catalog, seenGroupIds(scope, seen));
      if (parent !== undefined) {
        const prior = readUpgrade(upgradeId(parent));
        const canonical = missingStrataInput(prior,catalog,rows.filter(r=>r.plan.input.supplementOf===prior.session.id), seen);
        if(!canonical || JSON.stringify(rebuildUpgradePlan({input:canonical}).input)!==JSON.stringify(plan.input) ||
           JSON.stringify(recipe)!==JSON.stringify(prior.session.settings) || JSON.stringify(policy)!==JSON.stringify(prior.session.policy)) {
          throw new UpgradeConflict("补测来源或判定条件已变化，请重新打开原报告。");
        }
      }
      const expected = (draft as {input?: {regressionIds?: string[]}})?.input?.regressionIds ?? [];
      const reviewed = (draft as {input?: {reviewedSources?: string[]}})?.input?.reviewedSources ?? [];
      if (JSON.stringify(expected) !== JSON.stringify(plan.input.regressionIds ?? []) ||
          JSON.stringify(reviewed) !== JSON.stringify(plan.input.reviewedSources ?? []))
        throw new UpgradeConflict("错例库已更新，请刷新题单确认实际调用数。");
      const identities: UpgradeSession["identities"] = [identity(plan.baselineId, recipe), identity(plan.candidateId, recipe)];
      if (!parent && (plan.input.pack.scope || proposed?.manifestDigest !== undefined)) {
        const digest = createHash("sha256").update(dispatchManifest(plan, recipe, policy, identities.map(item => item.variantKey))).digest("hex");
        if (digest !== proposed.manifestDigest)
          throw new UpgradeConflict("预览与当前派发清单不一致，请刷新后核对项目、题目、配置与端点。");
        plan.manifestDigest = digest;
      }
      return [
        ...rows,
        {
          id,
          createdAt: new Date().toISOString(),
          plan,
          settings: recipe,
          recovery: currentRecovery(plan,recipe),
          policy,
          identities,
          jobs: {},
          votes: [],
          revisions: [],
        },
      ];
    }),
    id,
  );
}
function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
function reconcile(job: UpgradeJob | undefined, planned: number) {
  if (!job || job.status !== "running") return;
  if (!alive(job.pid)) {
    const log = readBenchmarkAnswerLog(job.runId);
    job.status = log ? (log.ok ? "completed" : "failed") : "failed";
    job.retryable = !log || log.results.reduce((n,g)=>n+g.samples.filter(s=>s.ok && !s.skipped).length,0) < planned;
    job.message = log?.warning || (!log ? "运行进程已退出，未取得完整答卷，可检查断点后继续。" : undefined);
  }
}
export function hasUpgrade(id:string) {
  return list().some(s=>s.id===id);
}
export function readUpgradeSession(id:string) {
  const row=find(list(),id);
  reconcileSession(row);
  return row;
}
export function listUpgrades() {
  return list()
    .reverse()
    .map(({ id, createdAt, plan }) => ({ id, createdAt, label: plan.input.pack.label }));
}
function reconcileSession(row: UpgradeSession) {
  reconcile(row.jobs.pilot,2);
  reconcile(row.jobs.evaluation,row.plan.totalCalls);
}
function currentProgress(row: UpgradeSession) {
  reconcileSession(row);
  const active = Object.values(row.jobs).find((j) => j.status === "running");
  return active && readBenchmarkProgress(active.runId)
    ? readBenchmarkProgressRecord({ runId: active.runId })
    : null;
}
export function readUpgradeProgress(id: string) {
  const row = find(list(), id);
  const progress = currentProgress(row);
  return {
    jobs: row.jobs,
    progress: progress && {
      runId: progress.runId,
      status: progress.status,
      completedSamples: progress.completedSamples,
      totalSamples: progress.totalSamples,
    },
  };
}
export function supplementRuns(parent: string) { return list().filter(r=>r.plan.input.supplementOf===parent); }
export function readUpgrade(id: string) {
  const row = find(list(), id);
  const progress = currentProgress(row);
  const log = (stage: UpgradeStage) => {
    const job = row.jobs[stage];
    return job && job.status !== "running" ? (readBenchmarkAnswerLog(job.runId) ?? null) : null;
  };
  return {
    session: row,
    pilot: log("pilot"),
    evaluation: log("evaluation"),
    progress,
  };
}
export function claimUpgrade(id: string, stage: UpgradeStage, previousRunId?: string) {
  let claimed = false;
  const rows = update((rows) => {
    const row = find(rows, id);
    for (const other of rows) reconcileSession(other);
    const previous = row.jobs[stage];
    if (!previousRunId && previous) return rows;
    if (previousRunId) {
      if (previous?.previousRuns?.includes(previousRunId)) return rows;
      if (!row.recovery || !previous || previousRunId !== previous.runId || previous.status === "running" ||
          !(previous.retryable || previous.status === "failed" || previous.status === "stopped")) {
        throw new UpgradeConflict("仅可继续有未测或执行失败样本的原运行。");
      }
    }
    if (stage === "pilot" && row.jobs.evaluation) throw new UpgradeConflict("正式评测已启动。");
    if (rows.some((other) => Object.values(other.jobs).some((job) => job.status === "running")))
      throw new UpgradeConflict("另一次换模评测正在使用本机。请等待或停止该运行。");
    const ids = [row.plan.baselineId, row.plan.candidateId];
    if (
      ids.some(
        (targetId, i) => identity(targetId, row.settings).variantKey !== row.identities[i].variantKey,
      )
    )
      throw new UpgradeConflict("配置从冻结后已更改，请新建比较以记录当前配置。");
    if (row.recovery && currentRecovery(row.plan,row.settings).fingerprint !== row.recovery.fingerprint)
      throw new UpgradeConflict("卷身份、制品、模板或运行配方已改变。请恢复原环境，或新建比较。");
    if (row.plan.manifestDigest && !previousRunId) {
      // A second frozen comparison can consume the same holdout before this one starts.
      const seen = seenGroupIds(row.plan.input.pack.scope, previouslyTestedGroups(rows));
      let live: UpgradePlan;
      try {
        live = rebuildUpgradePlan(row.plan, regressionCatalog(), seen);
      } catch {
        throw new UpgradeConflict("冻结后题单已不可用，请重新核对错例、来源和预算。");
      }
      const digest = createHash("sha256")
        .update(dispatchManifest(live, row.settings, row.policy, row.identities.map(t=>t.variantKey)))
        .digest("hex");
      if (digest !== row.plan.manifestDigest)
        throw new UpgradeConflict("冻结后错例或已见材料发生变化，请核对新题单后再运行。");
    }
    const previousRuns = previous ? [...(previous.previousRuns ?? []), previous.runId] : [];
    row.jobs[stage] = {
      ...(previousRuns.length ? {previousRuns} : {}),
      runId: "upgrade-" + id + "-" + stage + (previousRuns.length ? "-r"+(previousRuns.length+1) : ""),
      startedAt: new Date().toISOString(),
      pid: process.pid,
      status: "running",
    };
    claimed = true;
    return rows;
  });
  return { claimed, session: find(rows, id) };
}
export function finishUpgrade(
  id: string,
  stage: UpgradeStage,
  status: UpgradeJob["status"],
  message?: string,
  retryable = status === "failed" || status === "stopped",
) {
  return edit(id, (row) => {
    const job = row.jobs[stage]!;
    job.status = status;
    job.retryable = retryable;
    job.message = message;
  });
}
export function saveUpgradeVote(id: string, raw: unknown) {
  const { session, evaluation } = readUpgrade(id);
  if (!evaluation) throw new Error("需要先取得正式答卷。");
  const vote = parseUpgradeVote(raw, reportInput(session, evaluation));
  return edit(id, (row) => {
    row.votes = [...row.votes.filter((v) => v.pairId !== vote.pairId), vote];
  });
}
export function saveUpgradeRevision(id: string, key: string, raw: unknown) {
  const { evaluation } = readUpgrade(id);
  if (!evaluation) throw new Error("需要先取得正式答卷。");
  return edit(id, (row) => {
    const policy = parseUpgradePolicy(raw);
    if ([policy, ...Object.values(policy.byScenario ?? {})].some(p => p.decisionScope === "confirmation") &&
        JSON.stringify(policy) !== JSON.stringify(row.policy))
      throw new UpgradeConflict("确认规则须在开跑前冻结。请将修改后的判定保存为本题包探索，或用新材料确认。");
    const previous = row.revisions.find((r) => r.id === key);
    if (previous) {
      if (JSON.stringify(policy) !== JSON.stringify(previous.policy))
        throw new UpgradeConflict("判定版本已绑定其他设置。");
      return;
    }
    const report = buildUpgradeReport(reportInput(row, evaluation), policy, row.votes);
    row.revisions.push({
      id: key,
      createdAt: new Date().toISOString(),
      policy,
      votes: [...row.votes],
      report,
    });
  });
}
