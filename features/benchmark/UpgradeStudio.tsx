"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentBenchmarkPromptSet } from "@/lib/agent/types";
import { UpgradeSupplement } from "./UpgradeSupplement";
import { UpgradePlanner } from "./UpgradePlanner";
import { UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import { UpgradeReportPanel, UpgradePolicyEditor } from "./UpgradeReportPanel";
import { UpgradeExport } from "./UpgradePortablePanel";
import { UpgradePerformance } from "./UpgradePerformance";
import {
  defaultUpgradePolicy,
  parseUpgradePolicy,
  scenarioPolicy,
  type UpgradePolicy,
  type UpgradeVote,
} from "./upgrade-report";
import {
  reportInput,
  type UpgradeDetail,
  type UpgradeProgressView,
  type UpgradeSettings,
  type UpgradeStage,
} from "./upgrade-session";
import { dispatchManifest, type UpgradePlan } from "./upgrade-planner";
import { useEvaluationTargets } from "./use-evaluation-targets";

const endpoint = "/api/benchmarks/upgrade";
const panel = "rounded-2xl border border-white/15 bg-slate-900 p-5 space-y-4";
const button = "rounded-lg border border-cyan-500/40 px-4 py-2 text-sm text-cyan-100 disabled:opacity-40";
const field = "ml-2 rounded-md border border-white/20 bg-slate-950 p-2";
const verdict = {
  retain: "保留当前配置",
  replace: "采用候选配置",
  "both-fail": "两者均不满足",
  insufficient: "证据不足",
};
const jobStatus = { running: "运行中", completed: "已完成", failed: "失败", stopped: "已停止" };
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const value = await response.json();
  if (!response.ok) throw new Error(value.error || `读取失败（${response.status}）`);
  return value;
}
const post = (data: object) =>
  request<UpgradeDetail>(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function validPolicy(policy: UpgradePolicy | null) {
  try {
    return policy ? parseUpgradePolicy(policy) : null;
  } catch {
    return null;
  }
}

function PlanCoverage({ plan, policy }: { plan: UpgradePlan; policy: UpgradePolicy }) {
  const gaps = Array.from(new Set(plan.population.map((row) => row.scenario))).flatMap((scene) => {
    const { minSources, requireHoldout } = scenarioPolicy(policy, scene);
    const population = plan.population.filter((row) => row.scenario === scene && !row.regressionId);
    const selected = plan.selected.filter(
      (row) =>
        row.scenario === scene && !row.regressionId &&
        row.sourceGroupId !== UNASSIGNED_LEGACY_SOURCE_GROUP &&
        (!requireHoldout || row.partition === "holdout"),
    );
    const sources = new Set(selected.map((row) => row.sourceGroupId)).size;
    const covered = new Set(selected.map((row) => row.stratum));
    const missing = Array.from(new Set(population.map((row) => row.stratum))).filter(
      (s) => !covered.has(s),
    );
    if (sources >= minSources && !missing.length) return [];
    const poolSources = new Set(
      population
        .filter(
          (row) =>
            row.sourceGroupId !== UNASSIGNED_LEGACY_SOURCE_GROUP &&
            (!requireHoldout || row.partition === "holdout"),
        )
        .map((row) => row.sourceGroupId),
    ).size;
    const sourceLabel = requireHoldout ? "独立留出来源" : "独立来源";
    return [
      <li key={scene}>
        <strong>{scene}</strong> · 已选 {sources}/{minSources} 组{sourceLabel}。
        {sources < minSources && <>还缺 {minSources - sources} 组。</>}
        {missing.length > 0 && <>尚未覆盖「{missing.join("、")}」。</>}
        {poolSources < minSources ? (
          <>
            当前题包按此划分共有 {poolSources} 组可用来源，
            {requireHoldout ? "可调整留出比例或补充新材料。" : "可补充独立材料。"}
          </>
        ) : (
          <>可调整取题范围、预算或分层。</>
        )}
      </li>,
    ];
  });
  return (
    <>
      {plan.mode === "quick" && (
        <p className="text-sm text-slate-300">
          快筛可以先取答卷、查错例。需要判定是否换用时，可选择分层选题并预留确认材料。
        </p>
      )}
      {gaps.length > 0 && (
        <div
          aria-label="冻结前覆盖缺口"
          role="status"
          className="rounded-lg border border-amber-300/25 p-3 text-sm text-amber-100"
        >
          <p>这份题单的覆盖仍有缺口，可以先冻结试跑。</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{gaps}</ul>
        </div>
      )}
    </>
  );
}

function PlanForm() {
  const router = useRouter();
  const { targets, error: catalogError, refresh } = useEvaluationTargets();
  const [packs, setPacks] = useState<AgentBenchmarkPromptSet[]>([]);
  const [plan, setPlan] = useState<UpgradePlan | null>(null);
  const [variants, setVariants] = useState<Record<string,string>>({});
  const updatePreview = useCallback((value: UpgradePlan | null, keys: Record<string,string>) => {
    setPlan(value);
    setVariants(keys);
  }, []);
  const [settings, setSettings] = useState<UpgradeSettings>({
    changeKind: "model",
    contextWindow: 4096,
    maxTokens: 256,
    thinkingMode: "standard",
  });
  const [policy, setPolicy] = useState(defaultUpgradePolicy);
  const declaredPolicy = validPolicy(policy);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const retry = useRef({ key: "", id: "" });
  useEffect(() => {
    const controller = new AbortController();
    request<{ promptSets: AgentBenchmarkPromptSet[] }>("/api/benchmarks/prompt-sets", {
      signal: controller.signal,
    })
      .then((value) => setPacks(value.promptSets))
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, []);
  async function freeze() {
    if (!plan || !declaredPolicy || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const keys = [plan.baselineId,plan.candidateId].map(id => variants[JSON.stringify([id, settings.thinkingMode])]);
      if (!keys.every(Boolean)) throw new Error("无法核实本机配置，请刷新后重新选择。");
      const content = dispatchManifest(plan, settings, declaredPolicy, keys);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
      const key = Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2, "0")).join("");
      if (key !== retry.current.key) retry.current = { key, id: crypto.randomUUID() };
      const result = await post({
        action: "freeze",
        id: retry.current.id,
        plan: { input: plan.input, manifestDigest: key },
        settings,
        policy,
      });
      router.push("/benchmarks/upgrade?id=" + result.session.id);
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      {catalogError && (
        <p role="alert">
          {catalogError} <button onClick={refresh}>重试模型目录</button>
        </p>
      )}
      <UpgradePlanner targets={targets} promptSets={packs} onChange={updatePreview} />
      <section className={panel}>
        <h2 className="text-lg font-semibold">比较条件</h2>
        <div className="flex flex-wrap gap-4 text-sm">
          <label>
            本次更换
            <select
              className={field}
              value={settings.changeKind}
              onChange={(e) =>
                setSettings({ ...settings, changeKind: e.target.value as UpgradeSettings["changeKind"] })
              }
            >
              <option value="model">模型</option>
              <option value="quantization">量化</option>
              <option value="lora">LoRA</option>
            </select>
          </label>
          <label>
            上下文窗口
            <input
              className={field + " w-24"}
              type="number"
              value={settings.contextWindow}
              onChange={(e) => setSettings({ ...settings, contextWindow: Number(e.target.value) })}
            />
          </label>
          <label>
            每题输出上限
            <input
              className={field + " w-24"}
              type="number"
              value={settings.maxTokens}
              onChange={(e) => setSettings({ ...settings, maxTokens: Number(e.target.value) })}
            />
          </label>
          <label>
            思考模式
            <select
              className={field}
              value={settings.thinkingMode}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  thinkingMode: e.target.value as UpgradeSettings["thinkingMode"],
                })
              }
            >
              <option value="standard">标准</option>
              <option value="thinking">思考</option>
            </select>
          </label>
        </div>
        <UpgradePolicyEditor
          value={policy}
          onChange={setPolicy}
          scenarios={plan?.population.map((c) => c.scenario)}
        />
        {error && (
          <p role="alert" className="text-amber-200">
            {error}
          </p>
        )}
        {plan && declaredPolicy && <PlanCoverage plan={plan} policy={declaredPolicy} />}
        {plan && <p className="break-words text-sm text-slate-300">
          仅发送至所选本机配置 · {plan.baselineId} 和 {plan.candidateId}。冻结时将重新核对题单、来源、端点与实际配置。
        </p>}
        <button className={button} onClick={freeze} disabled={!plan || !declaredPolicy || busy}>
          冻结题单与判定条件
        </button>
      </section>
    </>
  );
}

function FrozenUpgrade({ id }: { id: string }) {
  const [data, setData] = useState<UpgradeDetail | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [policy, setPolicy] = useState<UpgradePolicy | null>(null);
  const [archive, setArchive] = useState("");
  const revisionKey = useRef({ key: "", id: "" });
  const sequence = useRef(0);
  const [refresh, setRefresh] = useState(0);
  const active = Object.values(data?.session.jobs ?? {}).find((j) => j.status === "running");
  const resumingRun = useRef<string | undefined>(undefined);
  const runningStage = (["pilot", "evaluation"] as const).find(
    (stage) =>
      data?.session.jobs[stage]?.status === "running" || (pending === stage && (!data?.session.jobs[stage] || resumingRun.current)),
  );
  const detailUrl = endpoint + "?id=" + encodeURIComponent(id);
  useEffect(() => {
    const controller = new AbortController();
    const at = sequence.current;
    request<UpgradeDetail>(detailUrl, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted || at !== sequence.current) return;
        sequence.current++;
        setData(result);
        setPolicy((p) => p ?? result.session.policy);
        setError("");
      })
      .catch((cause) => {
        if (!controller.signal.aborted && at === sequence.current) setError(message(cause));
      });
    return () => controller.abort();
  }, [detailUrl, refresh]);

  useEffect(() => {
    if (!runningStage) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const stage = runningStage;
    async function poll() {
      const at = sequence.current;
      const current = () => !controller.signal.aborted && at === sequence.current;
      try {
        const state = await request<UpgradeProgressView>(detailUrl + "&view=progress", {
          signal: controller.signal,
        });
        if (current()) {
          const job = state.jobs[stage];
          if (job && job.status !== "running" && job.runId !== resumingRun.current) {
            // Keep polling if the final archive retrieval fails so a reloaded tab can recover.
            const result = await request<UpgradeDetail>(detailUrl, { signal: controller.signal });
            if (current()) {
              sequence.current++;
              setData(result);
              setError("");
              return;
            }
          } else {
            setData(
              (previous) =>
                previous && {
                  ...previous,
                  progress: state.progress,
                  session: { ...previous.session, jobs: state.jobs },
                },
            );
            setError("");
          }
        }
      } catch (cause) {
        if (current()) setError(message(cause));
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1800);
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [detailUrl, runningStage]);
  async function mutate(action: string, payload: object = {}) {
    setError("");
    const result = await post({ action, id, ...payload });
    sequence.current++;
    setData(result);
    return result;
  }
  async function run(stage: UpgradeStage, previousRunId?: string) {
    resumingRun.current = previousRunId;
    setPending(stage);
    try {
      await mutate(previousRunId ? "resume" : "run", { stage, previousRunId });
    } catch (e) {
      setError(message(e));
      setRefresh((n) => n + 1);
    } finally {
      setPending("");
    }
  }
  async function vote(v: UpgradeVote) {
    try {
      await mutate("vote", { vote: v });
    } catch (e) {
      setError(message(e));
      throw e;
    }
  }
  async function saveRevision() {
    if (!policy || !data) return;
    const key = JSON.stringify([policy, data.session.votes]);
    if (key !== revisionKey.current.key) revisionKey.current = { key, id: crypto.randomUUID() };
    setPending("revision");
    try {
      await mutate("revision", { key: revisionKey.current.id, policy });
      setArchive(revisionKey.current.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setPending("");
    }
  }
  const session = data?.session;
  const busy = Boolean(pending || active);
  const validatedPolicy = validPolicy(policy);
  const saved = session?.revisions.find((r) => r.id === archive);
  return (
    <>
      {error && (
        <p role="alert" className="text-amber-200">
          {error}{" "}
          <button className={button} onClick={() => setRefresh((n) => n + 1)}>
            重新读取
          </button>
        </p>
      )}
      {session && data ? (
        <>
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{session.plan.input.pack.label}</h2>
              <span className="text-sm text-slate-400">
                已冻结 · {new Date(session.createdAt).toLocaleString()}
              </span>
            </div>
            <p>
              基线 {session.identities[0].requestedModel}　→　候选 {session.identities[1].requestedModel}
            </p>
            <p className="text-sm text-slate-300">
              {session.plan.sourceCount} 份来源 · {session.plan.selected.length} 题 × 2 份配置 ×{" "}
              {session.plan.rounds} 轮，共 {session.plan.totalCalls} 次计划调用
            </p>
            {session.plan.input.pack.scope && (
              <p className="break-words text-sm text-cyan-100">
                {session.plan.input.pack.scope.projectId} / {session.plan.input.pack.scope.lineageId} ·
                旧错例 {session.plan.selected.filter(c=>c.regressionId).length} 道 ·
                新留出 {new Set(session.plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size} 组
                {session.plan.manifestDigest && <> · 清单摘要 <code title={session.plan.manifestDigest}>{session.plan.manifestDigest.slice(0,12)}</code></>}
              </p>
            )}
            <details>
              <summary className="cursor-pointer text-cyan-200">查看冻结清单与规则</summary>
              {session.recovery && <p className="mt-2 text-xs text-slate-300">
                实验指纹 <code>{session.recovery.fingerprint.slice(0,16)}</code> · 答卷空间预算 {Math.ceil(session.recovery.requiredBytes/1024)} KiB
                {session.recovery.targets.map(t=><span className="block" key={t.targetId}>{t.targetId} · {t.canReuse ? "制品与模板已绑定，可复用具有相符运行回执的断点" : "现有运行时缺少完整身份证据，恢复时重新生成"}</span>)}
              </p>}
              <p className="mt-2">
                种子 {session.plan.seed} · 上下文 {session.settings.contextWindow} · 输出上限{" "}
                {session.settings.maxTokens} · {session.settings.thinkingMode}
              </p>
              <ol className="ml-5 list-decimal">
                {session.plan.selected.map((c) => (
                  <li key={c.caseId}>
                    {c.partition === "holdout" && !data.evaluation ? c.caseId : c.prompt} · {c.source} ·{" "}
                    {c.stratum} · {c.partition === "holdout" ? "留出" : "开发"}
                    {c.critical && " · 关键题"}
                  </li>
                ))}
              </ol>
              <p className="mt-2">
                最低独立来源 {session.policy.minSources} · 最小改善 {session.policy.minGain} · 质量 /
                耗时权重 {session.policy.qualityWeight} / {session.policy.latencyWeight}
              </p>
            </details>
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                disabled={busy || !!session.jobs.pilot || !!session.jobs.evaluation}
                onClick={() => void run("pilot")}
              >
                先试跑一题（额外 2 次调用）
              </button>
              <button
                className={button}
                disabled={busy || !!session.jobs.evaluation}
                onClick={() => void run("evaluation")}
              >
                运行冻结题单
              </button>
              {session.recovery && (["pilot","evaluation"] as const).map(stage=>{
                const job=session.jobs[stage];
                if (!job || (stage==="pilot" && session.jobs.evaluation) || !(job.retryable || job.status==="failed" || job.status==="stopped")) return null;
                return <div key={stage}><button className={button} disabled={busy} onClick={()=>void run(stage,job.runId)}>继续{stage==="pilot" ? "试跑" : "评测"} · 重试未完成项</button>
                  <p className="mt-1 text-xs text-slate-400">已核实身份的成功样本复用断点。缺少制品或运行条件回执的样本重新推理；继续一次使用一份原机时预算。</p></div>;
              })}
              {active && (
                <button
                  className={button}
                  disabled={!data.progress}
                  onClick={() => void mutate("stop").catch((e) => setError(message(e)))}
                >
                  停止本次运行
                </button>
              )}
            </div>
            <p className="text-sm text-slate-400">
              试跑使用独立短题，两份配置在本机串行执行。试跑耗时仅供估算，正式留出题只在正式评测时生成。
            </p>
            {Object.entries(session.jobs).map(([stage, job]) => (
              <p role="status" key={stage}>
                {stage === "pilot" ? "短题试跑" : "正式评测"} · {jobStatus[job.status]} {job.message}{" "}
                {job.previousRuns?.length ? <span> · 第 {job.previousRuns.length+1} 次执行 · 复用 {(stage==="pilot" ? data.pilot : data.evaluation)?.results.flatMap(g=>g.samples).filter(s=>s.resumedFromCheckpoint).length ?? 0} 条已验证断点</span> : null}
                {job.status === "running" &&
                  data.progress &&
                  ` · ${data.progress.completedSamples}/${data.progress.totalSamples} 次`}
              </p>
            ))}
          </section>
          {data.pilot && (
            <section className={panel}>
              <h2 className="text-lg font-semibold">短题试跑与机时预算</h2>
              <UpgradePerformance
                results={data.pilot.results}
                callsPerTarget={session.plan.totalCalls / 2}
              />
            </section>
          )}
          {data.evaluation && policy && (
            <>
              <section className={panel}>
                <h2 className="text-lg font-semibold">正式评测性能</h2>
                <UpgradePerformance
                  mode="evaluation"
                  results={data.evaluation.results}
                  callsPerTarget={session.plan.totalCalls / 2}
                />
              </section>
              <section className={panel}>
                <h2 className="text-xl font-semibold">评阅与场景判定</h2>
                {validatedPolicy && (
                  <UpgradeReportPanel
                    sessionId={session.id}
                    frozenPolicy={session.policy}
                    input={reportInput(session, data.evaluation)}
                    policy={validatedPolicy}
                    votes={session.votes}
                    onVote={vote}
                  />
                )}
                <details>
                  <summary className="cursor-pointer text-cyan-200">调整判定条件并复用这份答卷</summary>
                  <UpgradePolicyEditor
                    revision
                    value={policy}
                    onChange={setPolicy}
                    scenarios={session.plan.population.map((c) => c.scenario)}
                  />
                </details>
                <UpgradeSupplement id={id} parent={session.plan.input.supplementOf} />
                <button className={button} disabled={busy || !validatedPolicy} onClick={saveRevision}>
                  保存本次判定版本
                </button>
                {!!session.revisions.length && (
                  <label className="block">
                    已保存的判定
                    <select className={field} value={archive} onChange={(e) => setArchive(e.target.value)}>
                      <option value="">选择版本</option>
                      {session.revisions.map((r, i) => (
                        <option key={r.id} value={r.id}>
                          第 {i + 1} 版 · {new Date(r.createdAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {saved && (
                  <div className="space-y-2 rounded-lg border border-white/15 p-3">
                    <p>
                      已保存版本 · 质量 / 耗时权重 {saved.policy.qualityWeight} /{" "}
                      {saved.policy.latencyWeight} · {saved.votes.filter((v) => v.choice !== "skip").length}{" "}
                      条人工评阅
                    </p>
                    {saved.report.scenarios.map((s) => (
                      <p key={s.scenario}>
                        {s.scenario} · {verdict[s.verdict]} · {s.reason}
                      </p>
                    ))}
                    <a className="text-cyan-200 underline" href="#upgrade-portable-export">
                      下载此版本的判定与决定行
                    </a>
                  </div>
                )}
              </section>
              <UpgradeExport key={saved?.id ?? session.id} sessionId={session.id} revisionId={saved?.id} />
            </>
          )}
        </>
      ) : (
        !error && <p role="status">正在读取冻结记录…</p>
      )}
    </>
  );
}

export function UpgradeStudio({ id }: { id?: string }) {
  const [sessions, setSessions] = useState<Array<{ id: string; label: string; createdAt: string }>>([]);
  const [historyError, setHistoryError] = useState("");
  const [revision, setRevision] = useState(0);
  const retryHistory = useCallback(() => setRevision((n) => n + 1), []);
  useEffect(() => {
    const ctrl = new AbortController();
    request<{ sessions: typeof sessions }>(endpoint, { signal: ctrl.signal })
      .then((rows) => {
        setSessions(rows.sessions);
        setHistoryError("");
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setHistoryError(message(e));
      });
    return () => ctrl.abort();
  }, [id, revision]);
  return (
    <div className="min-h-screen bg-slate-950">
      <main className="mx-auto max-w-6xl space-y-5 px-5 py-8 text-slate-100">
        <Link className="text-sm text-cyan-200" href="/benchmarks">
          ← 模型评测
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="text-3xl font-semibold">比较一次升级</h1>
          <Link href="/benchmarks/upgrade/portable" className="text-sm text-cyan-200 underline">恢复评测归档</Link>
          {id && (
            <Link className={button} href="/benchmarks/upgrade">
              新建比较
            </Link>
          )}
        </div>
        {sessions.length > 0 && (
          <details className={panel}>
            <summary className="cursor-pointer">以往的比较（{sessions.length}）</summary>
            <ul>
              {sessions.map((s) => (
                <li key={s.id}>
                  <Link className="text-cyan-100 underline" href={"/benchmarks/upgrade?id=" + s.id}>
                    {s.label} · {new Date(s.createdAt).toLocaleString()}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
        {historyError && (
          <p role="alert">
            {historyError} <button onClick={retryHistory}>重试历史</button>
          </p>
        )}
        {id ? <FrozenUpgrade key={id} id={id} /> : <PlanForm />}
      </main>
    </div>
  );
}
