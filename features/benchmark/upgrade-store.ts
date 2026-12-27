import { localBinding } from "./private-scope-server";
import { assertLengths } from "./private-length-server";
import { pilotCalls, trialPending } from "./private-judgement";
import { buildTrail, followOrigins } from "./switch-trail-server";
import { readHistoryFilters } from "./history-filters";
import { assertReviewBinding } from "./review-binding-server";
import { initializeCheckpoints, recoveryReview } from "./upgrade-checkpoints";
import {buildDigest,endpointKind} from "./public-environment-server";
import { revisionSummary } from "./worksheet-revision";
import { changedBaseline } from "./reuse-upgrade";
import { candidateTransitions } from "./retest-history";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { recordBlindVote } from "./blind-review";
import { captureUpgradeRecovery, prepareRecoveryFiles, probeRecoveryDisk, UpgradeRecoveryConflict } from "./upgrade-recovery";
import { getLocalAgentDataDir } from "@/lib/agent/data-dir";
import { createHash, randomUUID } from "node:crypto";
import { dispatchManifest, type SeenGroup, type UpgradePlan } from "./upgrade-planner";
import { projectExposure } from "./upgrade-exposure";
import { withHistory, exposedGroups } from "./upgrade-history";
import { readBenchmarkAnswerLog } from "@/lib/agent/log-store";
import { readBenchmarkProgress } from "@/lib/agent/benchmark-progress-store";
import { readBenchmarkProgressRecord } from "./application";
import { buildUpgradePairs, buildUpgradeReport, parseUpgradePolicy, parseUpgradeVote } from "./upgrade-report";
import { missingStrataInput } from "./upgrade-supplement";
import { regressionCatalog } from "./upgrade-regression-store";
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

export class UpgradeConflict extends Error {}
export function previouslyTestedGroups(rows?: UpgradeSession[]): SeenGroup[] {
  return rows ? exposedGroups(rows) : withHistory("read", history => history.seen());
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
function edit(id: string, fn: (session: UpgradeSession) => void) {
  return withHistory("write", history => {
    const row = history.get(id);
    fn(row);
    return history.put(row);
  });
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
    ...(raw.lengthChecks !== undefined && {lengthChecks: raw.lengthChecks}),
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
function currentRecovery(plan: UpgradePlan, config: UpgradeSettings, useStandard = true) {
  const targets = [plan.baselineId,plan.candidateId].map(id=>{
    const target = getEvaluationTarget(id);
    if (!target || target.execution !== "local") throw new Error("目标已不可用，请刷新模型目录。");
    return resolveEvaluationTarget(target,config.thinkingMode);
  });
  return captureUpgradeRecovery(plan,config,targets,undefined,useStandard);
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
export function approveLegacyLocal(id: string, digest: unknown, confirmed: unknown) {
  return withHistory("write", history => {
    const row = history.get(id);
    if (!digest || row.plan.manifestDigest !== digest || Object.values(row.jobs).some(job => job.status === "running"))
      throw new UpgradeConflict("LOCAL_SCOPE_BLOCKED");
    const binding = localBinding(row, confirmed);
    if (!binding || (row.localBinding && binding !== row.localBinding)) throw new UpgradeConflict("LOCAL_SCOPE_BLOCKED");
    if (!row.localBinding) history.put({ ...row, localBinding: binding });
  });
}

export function freezeUpgrade(id: string, draft: unknown, configuration: unknown, declaration: unknown, localConsent?: unknown) {

  probeRecoveryDisk(getLocalAgentDataDir());
  const recipe = settings(configuration);
  const policy = parseUpgradePolicy(declaration);
  const proposed = draft as { input?: UpgradePlan["input"]; manifestDigest?: unknown };
  return withHistory("write", history => {
    const previous = history.has(id) ? history.get(id) : undefined;
    if (previous) {
      if (previous.plan.manifestDigest) {
        if (previous.plan.manifestDigest !== proposed?.manifestDigest ||
            JSON.stringify([previous.plan.input, previous.settings, previous.policy]) !== JSON.stringify([proposed.input, recipe, policy]))
          throw new UpgradeConflict("同一记录编号已用于另一份计划。");
        return previous;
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
      return previous;
    }
    if (recipe.contextWindow < 1024 || recipe.contextWindow > 32768)
      throw new UpgradeConflict("Context window must be 1024–32768 tokens.");
    const catalog = regressionCatalog();
    const parent = (draft as {input?: {supplementOf?:unknown}})?.input?.supplementOf;
    const plan = rebuildUpgradePlan(draft, parent ? [] : catalog, pack =>
      pack.scope ? projectExposure(pack, history.seen(pack.scope.projectId)) : []);
    const source = plan.input.reuseOf && history.get(upgradeId(plan.input.reuseOf.id));
    if (plan.input.reuseOf && source) {
      const job = source.jobs.evaluation;
      if (!source.plan.manifestDigest || !sameUpgradeScope(source.plan.input.pack.scope, plan.input.pack.scope)
          || job?.status !== "completed" || job.runId !== plan.input.reuseOf.runId)
        throw new UpgradeConflict("原评测或题包系列已变化，请重新打开原报告。 Reopen the original report to review this revision.");
    }
    if (parent !== undefined) {
      const prior = detail(history.get(upgradeId(parent)));
      const scope = prior.session.plan.input.pack.scope;
      const seen = scope ? history.seen(scope.projectId) : [];
      const canonical = missingStrataInput(prior,catalog,history.children(prior.session.id), seen);
      if(!canonical || JSON.stringify(rebuildUpgradePlan({input:canonical}).input)!==JSON.stringify(plan.input) ||
         JSON.stringify(recipe)!==JSON.stringify({...prior.session.settings,lengthChecks:undefined}) || JSON.stringify(policy)!==JSON.stringify(prior.session.policy)) {
        throw new UpgradeConflict("补测来源或判定条件已变化，请重新打开原报告。");
      }
    }
    const expected = (draft as {input?: {regressionIds?: string[]}})?.input?.regressionIds ?? [];
    const reviewed = (draft as {input?: {reviewedSources?: string[]}})?.input?.reviewedSources ?? [];
    if (JSON.stringify(expected) !== JSON.stringify(plan.input.regressionIds ?? []) ||
        JSON.stringify(reviewed) !== JSON.stringify(plan.input.reviewedSources ?? []))
      throw new UpgradeConflict("错例库已更新，请刷新题单确认实际调用数。");
    const identities: UpgradeSession["identities"] = [identity(plan.baselineId, recipe), identity(plan.candidateId, recipe)];
    assertLengths(plan, recipe);
    if (!parent && (plan.input.pack.scope || proposed?.manifestDigest !== undefined)) {
      const digest = createHash("sha256").update(dispatchManifest(plan, recipe, policy, identities.map(item => item.variantKey))).digest("hex");
      if (digest !== proposed.manifestDigest)
        throw new UpgradeConflict("预览与当前派发清单不一致，请刷新后核对项目、题目、配置与端点。");
      plan.manifestDigest = digest;
    }
    const binding = localBinding({plan,identities,settings:recipe}, localConsent);
    const recovery = currentRecovery(plan, recipe);
    const revision = source && revisionSummary(source.plan, plan.input.pack, plan.selected);
    const origins=[plan.baselineId,plan.candidateId].map(key=>{
      const url = new URL(resolveEvaluationTarget(getEvaluationTarget(key)!,recipe.thinkingMode).resolvedBaseUrl);
      if (!/^https?:$/.test(url.protocol)) throw new UpgradeConflict("无法核实目标服务地址。");
      return url.origin;
    });
    return history.put({
      ...(binding && {localBinding: binding}),
      id, origins, buildDigest:buildDigest(), endpointKinds:origins.map(endpointKind),
      ...(source && revision && { worksheetChanges: {
        added: revision.added.length, changed: revision.changed.length, removed: revision.removed.length,
        common: revision.common, priorCalls: source.plan.totalCalls,
      } }),
      ...(source && changedBaseline(source, { recovery, plan, identities }) && { baselineChanged: true }),
      createdAt: new Date().toISOString(),
      plan,
      settings: recipe,
      recovery,
      policy,
      identities,
      jobs: {},
      votes: [],
      revisions: [],
    });
  });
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
  return withHistory("read", history => history.has(id));
}
export function readUpgradeSession(id:string) {
  const row = withHistory("read", history => history.get(id));
  reconcileSession(row);
  return row;
}
export function listUpgrades() {
  return withHistory("read", history => history.list());
}
export function upgradeHistoryPage(params: URLSearchParams) {
  const cursor = params.get("cursor");
  const seriesOf = params.get("seriesOf");
  return withHistory("read", history => history.page({
    ...readHistoryFilters(params),
    recent: params.get("recent") === "1",
    state: params.get("state") ?? undefined,
    model: params.get("model")?.trim(),
    limit: params.has("limit") ? Number(params.get("limit")) : undefined,
    projectId: params.get("projectId") ?? undefined,
    seriesOf: seriesOf === null ? undefined : upgradeId(seriesOf),
    query: params.get("q")?.trim(),
    cursor: cursor === null ? undefined : upgradeId(cursor),
  }));
}
function reconcileSession(row: UpgradeSession) {
  reconcile(row.jobs.pilot, pilotCalls(row.plan));
  reconcile(row.jobs.evaluation,row.plan.totalCalls);
}
function currentProgress(jobs: UpgradeSession["jobs"]) {
  const active = Object.values(jobs).find((j) => j.status === "running");
  return active && readBenchmarkProgress(active.runId)
    ? readBenchmarkProgressRecord({ runId: active.runId })
    : null;
}
export function readUpgradeProgress(id: string) {
  const { jobs, total } = withHistory("read", history => history.progress(id));
  reconcile(jobs.pilot, jobs.pilot?.pilotTotal ?? 2);
  reconcile(jobs.evaluation, total);
  const progress = currentProgress(jobs);
  return {
    jobs,
    progress: progress && {
      runId: progress.runId,
      status: progress.status,
      completedSamples: progress.completedSamples,
      totalSamples: progress.totalSamples,
    },
  };
}
export function supplementRuns(parent: string) {
  return withHistory("read", history => history.children(parent));
}
export function readSwitchTrail(id: string, depth: number) {
  const chain = withHistory("read", history =>
    followOrigins(id, depth, key => history.has(upgradeId(key)) ? history.get(key) : undefined)
  );
  return buildTrail(chain, readBenchmarkAnswerLog);
}

export function readUpgrade(id: string) {
  return detail(withHistory("read", history => history.get(id)));
}

// Resolve both ends in the same read transaction. A client cannot nominate a
// different earlier run or silently substitute the latest run in a series.
export function readRetestHistory(id: string) {
  const source = withHistory("read", history => {
    const after = history.get(id);
    const origin = after.plan.input.reuseOf;
    if (!origin || !history.has(upgradeId(origin.id))) return null;
    return { before: history.get(origin.id), after };
  });
  if (!source) return null;
  const { before, after } = source;
  const oldJob = before.jobs.evaluation, newJob = after.jobs.evaluation;
  if (oldJob?.status !== "completed" || newJob?.status !== "completed" ||
      !sameUpgradeScope(before.plan.input.pack.scope, after.plan.input.pack.scope) ||
      oldJob.runId !== after.plan.input.reuseOf!.runId) return null;
  const oldLog = readBenchmarkAnswerLog(oldJob.runId), newLog = readBenchmarkAnswerLog(newJob.runId);
  if (!oldLog || !newLog) return null;
  return candidateTransitions({ session: before, log: oldLog }, { session: after, log: newLog });
}
function detail(row: UpgradeSession) {
  reconcileSession(row);
  const progress = currentProgress(row.jobs);
  const log = (stage: UpgradeStage) => {
    const job = row.jobs[stage];
    return job && job.status !== "running" ? (readBenchmarkAnswerLog(job.runId) ?? null) : null;
  };
  // A damaged dispatch record must block resumption, but never hide the
  // original report. The mutation path independently verifies every slot.
  const review = (stage: UpgradeStage) => {
    try { return recoveryReview(row,stage); }
    catch { return undefined; }
  };
  return {
    session: row,
    recoveryReview: {
      ...(!row.jobs.evaluation && {pilot:review("pilot")}),
      evaluation:review("evaluation"),
    },
    pilot: log("pilot"),
    evaluation: log("evaluation"),
    progress,
  };
}
export function claimUpgrade(id: string, stage: UpgradeStage, previousRunId?: string) {
  let claimed = false;
  const session = withHistory("write", history => {
    const row = history.get(id);
    const active = history.active().map(key => key === id ? row : history.get(key));
    for (const other of active) {
      reconcileSession(other);
      if (!Object.values(other.jobs).some(job => job.status === "running")) history.put(other);
    }
    const previous = row.jobs[stage];
    if (!previousRunId && previous) return row;
    if (previousRunId) {
      if (previous?.previousRuns?.includes(previousRunId)) return row;
      if (!row.recovery || !previous || previousRunId !== previous.runId || previous.status === "running" ||
          !(previous.retryable || previous.status === "failed" || previous.status === "stopped")) {
        throw new UpgradeConflict("仅可继续有未测或执行失败样本的原运行。");
      }
    }
    if (stage === "evaluation" && trialPending(row)) throw new UpgradeConflict("请先按冻结判据完成试评。");
    if (stage === "pilot" && row.jobs.evaluation) throw new UpgradeConflict("正式评测已启动。");
    if (active.some((other) => Object.values(other.jobs).some((job) => job.status === "running")))
      throw new UpgradeConflict("另一次换模评测正在使用本机。请等待或停止该运行。");
    const ids = [row.plan.baselineId, row.plan.candidateId];
    if (
      ids.some(
        (targetId, i) => identity(targetId, row.settings).variantKey !== row.identities[i].variantKey,
      )
    )
      throw new UpgradeConflict("配置从冻结后已更改，请新建比较以记录当前配置。");
    if (row.recovery && currentRecovery(row.plan,row.settings,!!row.recovery.ollamaStandard).fingerprint !== row.recovery.fingerprint)
      throw new UpgradeConflict("卷身份、制品、模板或运行配方已改变。请恢复原环境，或新建比较。");
    if (row.plan.manifestDigest && previousRunId) {
      // Retrying must keep the original frozen selection even if the user has
      // since edited the regression library. Verify it without rebuilding it.
      const digest = createHash("sha256")
        .update(dispatchManifest(row.plan, row.settings, row.policy, row.identities.map(t => t.variantKey)))
        .digest("hex");
      if (digest !== row.plan.manifestDigest) throw new UpgradeConflict("冻结清单已变化，无法继续原运行。");
    }
    if (row.plan.manifestDigest && !previousRunId) {
      // A second frozen comparison can consume the same holdout before this one starts.
      const scope = row.plan.input.pack.scope;
      const seen = scope ? history.seen(scope.projectId) : [];
      let live: UpgradePlan;
      try {
        live = rebuildUpgradePlan(row.plan, regressionCatalog(), pack => projectExposure(pack, seen));
      } catch {
        throw new UpgradeConflict("冻结后题单已不可用，请重新核对错例、来源和预算。");
      }
      const digest = createHash("sha256")
        .update(dispatchManifest(live, row.settings, row.policy, row.identities.map(t=>t.variantKey)))
        .digest("hex");
      if (digest !== row.plan.manifestDigest)
        throw new UpgradeConflict("冻结后错例或已见材料发生变化，请核对新题单后再运行。");
    }
    if (stage === "evaluation" && previous) {
      const log = readBenchmarkAnswerLog(previous.runId);
      if (log) {
        row.revisions.push({
          id: randomUUID(), runId: previous.runId, beforeRetry: true,
          createdAt: new Date().toISOString(), policy: row.policy, votes: row.votes,
          report: buildUpgradeReport(reportInput(row, log), row.policy, row.votes),
        });
      }
      // A vote refers to a specific pair of original answers and log id.
      row.votes = [];
    }
    const previousRuns = previous ? [...(previous.previousRuns ?? []), previous.runId] : [];
    if (previous && !previous.checkpoints)
      throw new UpgradeConflict("旧版记录没有逐题派发凭据，请新建比较。 This older run lacks dispatch records. Start a new comparison.");
    row.jobs[stage] = {
      ...(stage === "pilot" && row.plan.input.judgement && {pilotTotal: pilotCalls(row.plan), pilotManifest: row.plan.manifestDigest}),
      ...(row.recovery && {checkpoints:true as const}),
      ...(previousRuns.length ? {previousRuns} : {}),
      runId: "upgrade-" + id + "-" + stage + (previousRuns.length ? "-r"+(previousRuns.length+1) : ""),
      startedAt: new Date().toISOString(),
      pid: process.pid,
      status: "running",
    };
    if (!previous && row.recovery) initializeCheckpoints(history,row,stage);
    claimed = true;
    return history.put(row);
  });
  return { claimed, session };
}
export function finishUpgrade(
  id: string,
  stage: UpgradeStage,
  status: UpgradeJob["status"],
  message?: string,
  retryable = status === "failed" || status === "stopped",
  runId?: string,
) {
  return edit(id, (row) => {
    const job = row.jobs[stage]!;
    if (runId && (job?.runId !== runId || job.status !== "running")) return;
    job.status = status;
    job.retryable = retryable;
    job.message = message;
  });
}
export function saveUpgradeVote(id: string, raw: unknown) {
  const { session, evaluation } = readUpgrade(id);
  if (!evaluation) throw new Error("需要先取得正式答卷。");
  const input=reportInput(session,evaluation);
  const vote = parseUpgradeVote(raw,input);
  if(vote.check?.binding)assertReviewBinding(buildUpgradePairs(input).find(p=>p.id===vote.pairId),vote);
  return edit(id, (row) => {
    if (row.jobs.evaluation?.runId !== session.jobs.evaluation?.runId)
      throw new UpgradeConflict("原答卷已更新，请刷新后再评阅。");
    row.votes = recordBlindVote(row.votes, vote);
  });
}
export function saveUpgradeRevision(id: string, key: string, raw: unknown) {
  const { evaluation, session } = readUpgrade(id);
  if (!evaluation) throw new Error("需要先取得正式答卷。");
  return edit(id, (row) => {
    if (row.jobs.evaluation?.runId !== session.jobs.evaluation?.runId)
      throw new UpgradeConflict("原答卷已更新，请刷新后再保存。");
    const policy = parseUpgradePolicy(raw);
    if ([policy, ...Object.values(policy.byScenario ?? {})].some(p => p.decisionScope === "confirmation") &&
        JSON.stringify(policy) !== JSON.stringify(row.policy))
      throw new UpgradeConflict("确认规则须在开跑前冻结。请将修改后的判定保存为本题包探索，或用新材料确认。");
    const previous = row.revisions.find((r) => r.id === key);
    if (previous) {
      if ((previous.runId && previous.runId !== row.jobs.evaluation?.runId) || JSON.stringify(policy) !== JSON.stringify(previous.policy))
        throw new UpgradeConflict("判定版本已绑定其他设置。");
      return;
    }
    const report = buildUpgradeReport(reportInput(row, evaluation), policy, row.votes);
    row.revisions.push({
      id: key,
      runId: row.jobs.evaluation?.runId,
      createdAt: new Date().toISOString(),
      policy,
      votes: [...row.votes],
      report,
    });
  });
}
