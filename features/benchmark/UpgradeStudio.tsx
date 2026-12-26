"use client";

import { ControlTemplates } from "./ControlledComparison";
import { ExportPublicSelection } from "./PublicSelection";
import Link from "next/link";
import { useLocale } from "@/components/layout/LocaleProvider";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentBenchmarkPromptSet } from "@/lib/agent/types";
import { UpgradeRecoveryReview } from "./UpgradeRecoveryReview";
import { UpgradeHistory } from "./UpgradeHistory";
import { entryLabel, upgradeHref, type UpgradeEntry } from "./upgrade-entry";
import { useEntryCandidate } from "./UpgradeCandidateLink";
import { FirstUseNotes } from "./FirstUseNotes";
import { RepairContext, showControl } from "./AnswerRepair";
import { retryScope } from "./answer-repair";
import { UpgradeSupplement } from "./UpgradeSupplement";
import { UpgradeRetryFailures } from "./UpgradeCallSummary";
import { pendingFreezeKey } from "./upgrade-import";
import { linkComparison } from "./return-evidence";
import { returnDraft } from "./reuse-upgrade";
import { RuntimePreflight } from "./RuntimePreflight";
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

function useUpgradeCopy() {
  const { locale } = useLocale();
  const isEnglish = !locale.startsWith("zh");
  return { locale, isEnglish, t: (zh: string, en: string) => isEnglish ? en : zh };
}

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
  const response = await fetch(url, { cache: "no-store", ...init, redirect:"error" });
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
  const { isEnglish,t }=useUpgradeCopy();
  const gaps = Array.from(new Set(plan.population.map((row) => row.scenario))).flatMap((scene) => {
    const { minSources, requireHoldout } = scenarioPolicy(policy, scene);
    const population = plan.population.filter((row) => row.scenario === scene && !row.regressionId);
    if (population.length && population.every(row=>row.choiceRule)) return [];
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
    if (isEnglish) return [
      <li key={scene}><strong>{scene}</strong> · {sources}/{minSources} independent {requireHoldout ? "holdout " : ""}sources.
        {missing.length>0 && <> Missing groups: {missing.join(", ")}.</>}
        {poolSources<minSources ? <> Only {poolSources} eligible. Add independent material or change the split.</>
          : <> Adjust the selection, budget or groups.</>}
      </li>
    ];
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
          {t("快筛用于发现差异。要判断能否换用，请选择分层抽样并留出独立材料。","Quick screening highlights differences. To evaluate a switch, use stratified sampling and reserve independent material.")}
        </p>
      )}
      {gaps.length > 0 && (
        <div
          aria-label={t("选题覆盖情况","Task coverage")}
          role="status"
          className="rounded-lg border border-amber-300/25 p-3 text-sm text-amber-100"
        >
          <p>{t("当前样本不足，可保存方案后试跑。","Coverage is incomplete. You can still save and run a pilot.")}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{gaps}</ul>
        </div>
      )}
    </>
  );
}

function PlanForm({ source, showExample, entry, settingsRef }: { showExample?:boolean; source?: UpgradeDetail; entry?: UpgradeEntry; settingsRef?: React.Ref<HTMLDetailsElement> }) {
  const prior = source?.session;
  const { isEnglish, t, locale } = useUpgradeCopy();
  const [draft] = useState(() => {
    if (!source) return null;
    let store: Storage | undefined;
    try { store = window.localStorage; } catch { /* Require manual selection when storage is unavailable. */ }
    return returnDraft(source.session, source.evaluation, store);
  });
  const router = useRouter();
  const { targets, loaded, error: catalogError, refresh } = useEvaluationTargets({ observedOnly: true });
  const candidate = useEntryCandidate(targets, entry?.pick);
  const entrySource = entry?.from ?? (prior ? "history" : undefined);
  const [packs, setPacks] = useState<AgentBenchmarkPromptSet[]>([]);
  const [plan, setPlan] = useState<UpgradePlan | null>(null);
  const [variants, setVariants] = useState<Record<string,string>>({});
  const [destinations,setDestinations] = useState<Record<string,string>>({});
  const [confirmed,setConfirmed] = useState(false);
  const approvedAt=useRef(0);
  useEffect(()=>{
    if(!confirmed)return;
    const timer=setTimeout(()=>setConfirmed(false),300_000);
    return ()=>clearTimeout(timer);
  },[confirmed]);
  const updatePreview = useCallback((value: UpgradePlan | null, keys: Record<string,string>, urls: Record<string,string>) => {
    setConfirmed(false);
    setDestinations(urls);
    setPlan(value);
    setVariants(keys);
  }, []);
  const [settings, setSettings] = useState<UpgradeSettings>(prior?.settings ?? {
    changeKind: "model",
    contextWindow: 4096,
    maxTokens: 256,
    thinkingMode: "standard",
  });
  const [policy, setPolicy] = useState(() => prior?.policy ?? defaultUpgradePolicy());
  const declaredPolicy = validPolicy(policy);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const retry = useRef({ key: "", id: "" });
  useEffect(() => {
    if (prior) return;
    const controller = new AbortController();
    request<{ promptSets: AgentBenchmarkPromptSet[] }>("/api/benchmarks/prompt-sets", {
      signal: controller.signal,
    })
      .then((value) => setPacks(value.promptSets))
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, [prior]);
  const destinationKeys = plan ? [plan.baselineId,plan.candidateId].map(id=>JSON.stringify([id,settings.thinkingMode])) : [];
  const ready = destinationKeys.length===2 && destinationKeys.every(key=>variants[key] && destinations[key]);
  const modelLabel = (id: string) => targets.find(row => row.id === id)?.label || id;
  if (prior && !draft) return <p role="alert">{t("原答卷与运行记录不一致，请重新打开报告。", "The answer log does not match this run. Reopen the original report.")}</p>;
  async function freeze() {
    if (!plan || !confirmed || !ready || !declaredPolicy || submitting.current) return;
    if(Date.now()-approvedAt.current>=300_000){
      setConfirmed(false);
      setError(t("请重新核对接收地址和用量。","Check destinations and usage again."));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const keys = [plan.baselineId,plan.candidateId].map(id => variants[JSON.stringify([id, settings.thinkingMode])]);
      if (!keys.every(Boolean)) throw new Error("无法核实本机配置，请刷新后重新选择。");
      const content = dispatchManifest(plan, settings, declaredPolicy, keys);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
      const key = Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2, "0")).join("");
      if (key !== retry.current.key) retry.current = { key, id: pendingFreezeKey(key,sessionStorage) };
      const result = await post({
        action: "freeze",
        id: retry.current.id,
        plan: { input: plan.input, manifestDigest: key },
        settings,
        policy,
      });
      if (prior) {
        try { await linkComparison(localStorage, prior, result.session); }
        catch { /* Optional feedback must never block a saved plan. */ }
      }
      sessionStorage.removeItem("upgrade.pending." + key);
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
      {entrySource && <aside className="space-y-1 break-words text-sm text-slate-300" aria-live="polite">
        <p>{t("来自", "From")} {entryLabel(entrySource, isEnglish)}
          {candidate && <> · {t("带入候选", "Suggested candidate")} <bdi className="font-medium text-cyan-100">{candidate.label}</bdi></>}
        </p>
        {entry && loaded && candidate === null && <p className="text-amber-100">{t("候选配置已变化或不可用，请重新选择。", "The suggested candidate changed or is unavailable. Choose a model manually.")}</p>}
        {!prior && <p>{t("选择原项目继续换模，或在下方新建评测。", "Choose a saved project or start a new comparison below.")}</p>}
      </aside>}
      {!prior && <UpgradeHistory locale={locale} resume={!showExample} entry={entry} />}
      {catalogError && (
        <p role="alert">
          {catalogError} <button onClick={refresh}>{t("重试模型目录", "Reload models")}</button>
        </p>
      )}
      <UpgradePlanner settings={settings} entrySource={entrySource} suggestedCandidate={candidate?.id} catalogLoaded={loaded} thinkingMode={settings.thinkingMode} isEnglish={isEnglish} showExample={showExample} draft={draft} targets={targets} promptSets={packs} onChange={updatePreview} />
      <section className={panel} onChangeCapture={e=>{if((e.target as HTMLElement).id!=="approve-dispatch") setConfirmed(false);}}>
        <h2 className="step-title"><span>3</span>{t("确认评测设置", "Review settings")}</h2>
        <details className="setting-row" ref={settingsRef}>
          <summary>{t("推理参数与评分规则","Generation and scoring")} <span>{settings.contextWindow} {t("上下文 · 每题最多","context · per task up to")} {settings.maxTokens} tokens</span></summary>
          <ControlTemplates prior={prior} settings={settings} en={isEnglish} apply={s=>{setConfirmed(false);setSettings(s);}}/>
        <div className="flex flex-wrap gap-4 text-sm">
          <label>
            {t("本次更换", "Change")}
            <select
              className={field}
              value={settings.changeKind}
              onChange={(e) =>
                setSettings({ ...settings, changeKind: e.target.value as UpgradeSettings["changeKind"] })
              }
            >
              <option value="model">{t("模型","Model")}</option>
              <option value="quantization">{t("量化","Quantization")}</option>
              <option value="lora">LoRA</option>
            </select>
          </label>
          <label>
            {t("上下文窗口", "Context window")}
            <input
              className={field + " w-24"}
              type="number"
              value={settings.contextWindow}
              onChange={(e) => setSettings({ ...settings, contextWindow: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("每题输出上限", "Output limit per task")}
            <input
              className={field + " w-24"}
              type="number"
              value={settings.maxTokens}
              onChange={(e) => setSettings({ ...settings, maxTokens: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("思考模式", "Reasoning mode")}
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
              <option value="standard">{t("标准","Standard")}</option>
              <option value="thinking">{t("思考","Reasoning")}</option>
            </select>
          </label>
        </div>
        <UpgradePolicyEditor isEnglish={isEnglish}
          value={policy}
          onChange={value=>{setPolicy(value);setConfirmed(false);}}
          scenarios={plan?.population.map((c) => c.scenario)}
        />
        </details>
        {!declaredPolicy && <p role="alert" className="text-amber-200">{t("评分规则无效。展开上方设置，检查权重和取值范围。", "Invalid scoring settings. Check the weights and limits above.")}</p>}
        {error && (
          <p role="alert" className="text-amber-200">
            {error}
          </p>
        )}
        {plan && declaredPolicy && <PlanCoverage plan={plan} policy={declaredPolicy} />}
        {plan && <RuntimePreflight plan={plan} settings={settings} targets={targets} isEnglish={isEnglish} />}
        {plan && <div className="space-y-2 rounded-lg border border-cyan-300/30 p-4 text-sm">
          <h3 className="font-semibold">{t("发送范围","Destinations")} · {plan.input.pack.scope?.projectId} / {plan.input.pack.scope?.lineageId}</h3>
          {destinationKeys.map((k,i)=><p key={k} className="break-all">{i?t("候选","Candidate"):t("当前","Baseline")} · <bdi dir="ltr">{destinations[k] || t("无法确认端点，请刷新模型目录","Unknown endpoint. Reload the model list.")}</bdi> · {variants[k]?.slice(0,12)}</p>)}
          {isEnglish ? <>
            <p>{plan.selected.length} of {plan.population.length} tasks · {plan.selected.filter(c=>c.critical).length} required · {plan.selected.filter(c=>c.regressionId).length} previous failures · {plan.selected.filter(c=>c.sourceGroupId===UNASSIGNED_LEGACY_SOURCE_GROUP).length} ungrouped · {new Set(plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size} new holdout groups</p>
            <p>{plan.totalCalls} calls, up to {plan.totalCalls * settings.maxTokens} output tokens. Pilots and retries are extra.</p>
          </> : <>
          <p>选中 {plan.selected.length} / {plan.population.length} 题，含必过 {plan.selected.filter(c=>c.critical).length}、旧错 {plan.selected.filter(c=>c.regressionId).length}、未分组 {plan.selected.filter(c=>c.sourceGroupId===UNASSIGNED_LEGACY_SOURCE_GROUP).length} 题。新留出 {new Set(plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size} 组。</p>
          <p>计划 {plan.totalCalls} 次推理，输出最多 {plan.totalCalls*settings.maxTokens} tokens。试跑和重试另计。</p></>}
          <label className="flex items-start gap-2"><input id="approve-dispatch" className="mt-1" type="checkbox" disabled={!ready || busy} checked={confirmed} onChange={e=>{approvedAt.current=Date.now();setConfirmed(e.target.checked);}}/>
            <span className="min-w-0 break-words">
              {entrySource && <>{draft?.baselineId === plan.baselineId ? t("继续用 ", "Keep ") : t("使用 ", "Use ")}<bdi>{modelLabel(plan.baselineId)}</bdi>
                {t(" 作基线，对比 ", " as baseline against ")}<bdi>{modelLabel(plan.candidateId)}</bdi>{t("。", ". ")}</>}
              {t("已核对题目、接收地址和用量。保存后需手动开始评测。", "I checked the tasks, destinations and usage. I will start inference manually after saving.")}
            </span>
          </label>
        </div>}
        <button className="studio-primary" onClick={freeze} disabled={!plan || !confirmed || !ready || !declaredPolicy || busy}>
          {t("保存评测方案", "Save comparison plan")}
        </button>
      </section>
    </>
  );
}

function FrozenUpgrade({ id, onReport, resume, entry }: { id: string; resume?: boolean; entry?: UpgradeEntry; onReport: (detail: UpgradeDetail | null) => void }) {
  const { isEnglish, t } = useUpgradeCopy();
  const [data, setData] = useState<UpgradeDetail | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState("");
  const [policy, setPolicy] = useState<UpgradePolicy | null>(null);
  const [wantReuse, setReusing] = useState(!!resume);
  const retryButton = useRef<HTMLButtonElement>(null);
  const resumeButton = useRef<HTMLButtonElement>(null);
  const criteria = useRef<HTMLDetailsElement>(null);
  const draftSettings = useRef<HTMLDetailsElement>(null);
  const focusDraft = useRef(false);
  const [reviewedChange, setReviewedChange] = useState(false);
  const reusing = !!(wantReuse && data?.evaluation && data.session.jobs.evaluation?.status === "completed" &&
    data.session.plan.manifestDigest && data.session.plan.input.pack.scope);
  useEffect(() => {
    if (reusing && focusDraft.current) {
      focusDraft.current = false;
      showControl(draftSettings.current);
    }
    onReport(reusing ? null : data);
  }, [data, onReport, reusing]);
  const [archive, setArchive] = useState("");
  const revisionKey = useRef({ key: "", id: "" });
  const sequence = useRef(0);
  const [refresh, setRefresh] = useState(0);
  const active = Object.values(data?.session.jobs ?? {}).find((j) => j.status === "running");
  const [stopping, setStopping] = useState("");
  const stopPending = useRef("");
  const [unknownRun,setUnknownRun]=useState(false);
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
        setUnknownRun(false);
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
    let polling = false;
    function onVisibilityChange() {
      clearTimeout(timer);
      if (!document.hidden && !polling) void poll();
    }
    async function poll() {
      if (document.hidden || controller.signal.aborted) return;
      polling = true;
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
      polling = false;
      if (!document.hidden && !controller.signal.aborted) timer = setTimeout(poll, 1800);
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    void poll();
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      controller.abort();
      clearTimeout(timer);
    };
  }, [detailUrl, runningStage]);
  async function mutate(action: string, payload: object = {}) {
    setError("");
    const result = await post({ action, id, ...payload });
    sequence.current++;
    setData(previous => {
      // A slow stop response may arrive after the terminal poll, or even
      // after another tab has started a later attempt.
      for (const stage of ["pilot","evaluation"] as const) {
        const before = previous?.session.jobs[stage], next = result.session.jobs[stage];
        if (before && (!next || before.previousRuns?.includes(next.runId) ||
            (before.runId===next.runId && before.status!=="running" && next.status==="running"))) return previous;
      }
      return result;
    });
    return result;
  }
  async function stop(runId: string) {
    if (stopPending.current === runId) return;
    stopPending.current = runId;
    setStopping(runId);
    try {
      await mutate("stop", { runId });
    } catch (cause) {
      // Read back an uncertain response. Do not resubmit on reconnect.
      setError(message(cause));
      setRefresh(n=>n+1);
      if (stopPending.current === runId) {
        stopPending.current = "";
        setStopping("");
      }
    }
  }
  const dispatching = useRef(false);
  async function run(stage: UpgradeStage, previousRunId?: string, failuresOnly = false) {
    if (dispatching.current) return;
    dispatching.current = true;
    setArchive("");
    resumingRun.current = previousRunId;
    setPending(stage);
    try {
      await mutate(failuresOnly ? "retry-failed" : previousRunId ? "resume" : "run", { stage, previousRunId, ...(!previousRunId && reviewedChange && { reviewedBaseline: data?.session.recovery?.fingerprint }) });
    } catch (e) {
      // Look up the original operation even after a lost HTTP response.
      // Never re-post uncertain work from the catch path.
      try {
        const result=await request<UpgradeDetail>(detailUrl);
        sequence.current++;
        const recorded=result.session.jobs[stage];
        setData(result);
        setError(recorded && recorded.runId!==previousRunId ? "" : message(e));
      } catch {
        setUnknownRun(true);
      }
    } finally {
      dispatching.current = false;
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
    const key = JSON.stringify([policy, data.session.votes, data.session.jobs.evaluation?.runId]);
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
  const busy = Boolean(pending || active || unknownRun);
  const validatedPolicy = validPolicy(policy);
  const retry = data ? retryScope(data) : undefined;
  const saved = session?.revisions.find((r) => r.id === archive);
  if (session && data && reusing) return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="break-words text-lg font-medium">{t("继续换模", "Compare again")} · <bdi>{session.plan.input.pack.label}</bdi></h2>
        <button type="button" className={button} onClick={() => {
          setReusing(false);
          if (resume) window.history.replaceState(null, "", upgradeHref(entry, id));
        }}>{t("返回原报告", "Back to original report")}</button>
      </div>
      <p className="text-sm text-slate-300">
        {t("沿用上次的参数和评分规则。按当前错例库重新选题，已测来源不再留出。", "Settings and scoring carry over. Active failures are checked again. Seen sources stay out of new holdouts.")}
        {session.plan.input.subset === "holdout" && t("上次仅测留出集，本次默认选开发集。", "Switched from holdout only to development tasks.")}
      </p>
      <PlanForm source={data} entry={entry} settingsRef={draftSettings} />
    </>
  );
  const checkChange = session?.baselineChanged && !reviewedChange;
  return (
    <>
      {error && (
        <p role="alert" className="text-amber-200">
          {error}{" "}
          <button className={button} onClick={() => setRefresh((n) => n + 1)}>
            {t("重新读取", "Reload")}
          </button>
        </p>
      )}
      {unknownRun&&<p role="alert">{t("暂时无法核实上次运行。请先查询原记录，系统不会自动重试。","Run status unknown. Check the saved operation before retrying. No automatic retry.")}
        <button type="button" className={button} onClick={()=>setRefresh(n=>n+1)}>{t("只查运行结果","Check run status")}</button>
      </p>}
      {session && data ? (
        <>
          <section className={panel}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{session.plan.input.pack.label}</h2>
              <span className="text-sm text-slate-400">
                {t("已保存", "Saved")} · {new Date(session.createdAt).toLocaleString(isEnglish ? "en" : "zh-CN")}
              </span>
            </div>
            <p>
              {t("当前", "Baseline")} <bdi>{session.identities[0].requestedModel}</bdi> → {t("候选", "Candidate")} <bdi>{session.identities[1].requestedModel}</bdi>
            </p>
            {session.plan.input.entrySource && <p className="text-sm text-slate-300">{t("评测入口", "Started from")} · {entryLabel(session.plan.input.entrySource, isEnglish)}</p>}
            <p className="text-sm text-slate-300">
              {isEnglish ? <>{session.plan.sourceCount} sources · {session.plan.selected.length} tasks × 2 configurations × {session.plan.rounds} rounds · {session.plan.totalCalls} planned calls</>
                : <>{session.plan.sourceCount} 份来源 · {session.plan.selected.length} 题 × 2 份配置 × {session.plan.rounds} 轮，共 {session.plan.totalCalls} 次计划调用</>}
            </p>
            {session.plan.input.pack.scope && (
              <p className="break-words text-sm text-cyan-100">
                {session.plan.input.pack.scope.projectId} / {session.plan.input.pack.scope.lineageId} ·
                {t("旧错例", "Prior failures")} {session.plan.selected.filter(c=>c.regressionId).length} ·
                {t("新留出", "New holdout groups")} {new Set(session.plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size}
                {session.plan.manifestDigest && <> · {t("清单摘要", "Manifest")} <code title={session.plan.manifestDigest}>{session.plan.manifestDigest.slice(0,12)}</code></>}
              </p>
            )}
            {session.plan.selected.some(c=>c.choiceRule&&!c.regressionId) && <ExportPublicSelection key={JSON.stringify([session.id,session.jobs.evaluation?.runId,session.jobs.evaluation?.status])} id={session.id} english={isEnglish}/>}
            {session.worksheetChanges && <p className="text-sm text-slate-300">
              {t("与上次题单相比", "Since the previous worksheet")} · {t("新增", "Added")} {session.worksheetChanges.added}
              {" · "}{t("修改", "Edited")} {session.worksheetChanges.changed} · {t("移除", "Removed")} {session.worksheetChanges.removed}
              {" · "}{t("选中共同私题", "Matching personal tasks selected")} {session.worksheetChanges.common}
              {" · "}{t("计划调用", "Planned calls")} {session.worksheetChanges.priorCalls} → {session.plan.totalCalls}
            </p>}
            {session.plan.input.subset === "regression" && <p>{t("本次仅复测旧错，不能据此判断新任务表现。","Only prior failures were retested. Performance on new tasks is unknown.")}</p>}
            {session.plan.input.reuseOf && <Link className="inline-block text-sm text-cyan-200 underline"
              href={"/benchmarks/upgrade?id=" + encodeURIComponent(session.plan.input.reuseOf.id)}>
              {t("查看上次比较", "Previous comparison")}
            </Link>}
            {data.evaluation && session.jobs.evaluation?.status === "completed" && session.plan.manifestDigest && session.plan.input.pack.scope && (
              <button type="button" disabled={busy} className={button} onClick={() => setReusing(true)}>
                {t("沿用题包换模型", "Reuse tasks with a new model")}
              </button>
            )}
            {!session.plan.manifestDigest && <p>{t("旧记录没有题单摘要，可回看，无法独立验证。","This older run can be viewed but has no manifest to verify.")}</p>}
            <details>
              <summary className="cursor-pointer text-cyan-200">{t("查看题单和评分规则", "View tasks and scoring rules")}</summary>
              {session.recovery && <p className="mt-2 text-xs text-slate-300">
                {t("实验指纹","Run fingerprint")} <code>{session.recovery.fingerprint.slice(0,16)}</code> · {t("答卷空间预算","Answer storage budget")} {Math.ceil(session.recovery.requiredBytes/1024)} KiB
                {session.recovery.targets.map(target=><span className="block" key={target.targetId}>{target.targetId} · {target.canReuse ? t("模型和模板已核对，可复用条件相同的回答","Verified model and template. Matching answers can be reused.") : t("模型或模板待核实，已发出的请求不会自动重试","Verify model or template. Sent requests will not be retried automatically.")}</span>)}
              </p>}
              <p className="mt-2">
                {t("种子","Seed")} {session.plan.seed} · {t("上下文","Context")} {session.settings.contextWindow} · {t("输出上限","Output limit")}{" "}
                {session.settings.maxTokens} · {session.settings.thinkingMode}
              </p>
              <ol className="ml-5 list-decimal">
                {session.plan.selected.map((c) => (
                  <li key={c.caseId} className="break-words">
                    <bdi lang={c.choiceRule?.locale}>{c.partition === "holdout" && !data.evaluation ? c.caseId : c.prompt}</bdi> · <bdi className="break-all">{c.source}</bdi> ·{" "}
                    {c.stratum} · {c.partition === "holdout" ? t("留出","Holdout") : t("开发","Development")}
                    {c.critical && t(" · 关键题"," · Required")}
                  </li>
                ))}
              </ol>
              <p className="mt-2">
                {t("最低独立来源","Minimum independent sources")} {session.policy.minSources} · {t("最小改善","Minimum gain")} {session.policy.minGain} · {t("质量 / 耗时权重","Quality / time weights")} {session.policy.qualityWeight} / {session.policy.latencyWeight}
              </p>
            </details>
            {session.origins && <p className="text-sm break-all">{t("手动开始时发送至","Manual runs send tasks to")} {session.origins.map((origin,i)=><bdi dir="ltr" key={i}>{i?" · ":""}{origin}</bdi>)}</p>}
            <RuntimePreflight plan={session.plan} settings={session.settings} detail={data} isEnglish={isEnglish} />
            {session.baselineChanged && <div className="rounded-lg border border-amber-400/40 p-3 text-sm text-amber-100">
              {t("同名基线的文件、模板或运行配置已变，无法直接沿用上次结论。", "The baseline files, template or runtime changed under the same name. Check it before comparing.")}
              {!session.jobs.evaluation && <label className="block"><input type="checkbox" checked={reviewedChange} onChange={e => setReviewedChange(e.target.checked)} /> {t("已核对本次基线", "I checked this baseline")}</label>}
            </div>}
            <div className="flex flex-wrap gap-2">
              <button
                className={button}
                disabled={busy || checkChange || !!session.jobs.pilot || !!session.jobs.evaluation}
                onClick={() => void run("pilot")}
              >
                {t("先试跑一题（额外 2 次调用）", "Try one pilot task (2 extra calls)")}
              </button>
              <button
                className="studio-primary"
                disabled={busy || checkChange || !!session.jobs.evaluation}
                onClick={() => void run("evaluation")}
              >
                {t("开始正式评测", "Start evaluation")}
              </button>
              {(["pilot","evaluation"] as const).map(stage=>{
                const review = data.recoveryReview?.[stage];
                if (!review || review.runId!==session.jobs[stage]?.runId || session.jobs[stage]?.status==="running") return null;
                return <UpgradeRecoveryReview key={review.runId} review={review} english={isEnglish}
                  minutes={stage==="evaluation" && session.plan.input.budget.kind==="minutes" ? session.plan.input.budget.minutes : undefined}/>;
              })}
              {(!data.recoveryReview || data.recoveryReview.evaluation) && !data.recoveryReview?.evaluation?.counts.unknown && <UpgradeRetryFailures buttonRef={retryButton} isEnglish={isEnglish} detail={data} busy={busy} onRetry={runId=>void run("evaluation",runId,true)} />}
              {session.recovery && (["pilot","evaluation"] as const).map(stage=>{
                const job=session.jobs[stage];
                if (!job || (stage==="pilot" && session.jobs.evaluation) || !(job.retryable || job.status==="failed" || job.status==="stopped")) return null;
                const review = data.recoveryReview?.[stage];
                if (data.recoveryReview && !review) return <p key={stage} className="text-sm text-amber-100">
                  {t("缺少可核实的逐题派发记录。本次不会自动续测，请另建一次比较。","Dispatch records are unavailable. Keep the original answers and start a new comparison.")}
                </p>;
                const held = review && !review.calls && !review.counts.rescore && review.counts.unknown>0 &&
                  (!!(stage==="pilot" ? data.pilot : data.evaluation) || !review.counts.reuse);
                return <div key={stage}><button ref={stage === "evaluation" ? resumeButton : undefined} className={button} disabled={busy || !!held} onClick={()=>void run(stage,job.runId)}>{stage==="pilot" ? t("继续试跑","Resume pilot") : t("继续评测","Resume evaluation")} · {t("重试未完成项","Retry unfinished tasks")}</button>
                  <p className="mt-1 text-xs text-slate-400">{t("继续时仅派发未发送和明确失败的请求。已保存的有效答卷不会重复推理。","Resume sends only unsent and confirmed failed requests. Verified answers are reused.")}</p></div>;
              })}
              {active && (
                <button
                  className={button}
                  disabled={!data.progress || stopping===active.runId}
                  onClick={() => void stop(active.runId)}
                >
                  {stopping===active.runId ? t("正在停止…","Stopping…") : t("停止本次运行", "Stop this run")}
                </button>
              )}
            </div>
            <p className="text-sm text-slate-400">
              {session.plan.selected.some(c=>c.choiceRule) ? t("试跑使用相近长度的模拟选择题。多语混合和不同输出长度会影响估时。","The pilot uses a synthetic choice task of similar length. A language mix or different response lengths can affect timing.") : t("试跑只用一道中文短题检查连接。其他语言或长材料的耗时请以正式评测为准。", "The pilot uses one short Chinese task. For other languages or longer inputs, check the actual run time.")}
            </p>
            {Object.entries(session.jobs).map(([stage, job]) => (
              <p role="status" key={stage}>
                {stage === "pilot" ? t("短题试跑", "Pilot") : t("正式评测", "Evaluation")} · {isEnglish ? job.status : jobStatus[job.status]} {job.message}{" "}
                {job.previousRuns?.length ? <span> · {t("执行轮次", "Attempt")} {job.previousRuns.length+1} · {t("复用", "Reused")} {(stage==="pilot" ? data.pilot : data.evaluation)?.results.flatMap(g=>g.samples).filter(s=>s.resumedFromCheckpoint).length ?? 0} {t("条已验证断点", "verified checkpoints")}</span> : null}
                {job.status === "running" &&
                  data.progress &&
                  ` · ${data.progress.completedSamples}/${data.progress.totalSamples} ${t("次","calls")}`}
              </p>
            ))}
          </section>
          {data.evaluation && policy && (
            <>
              <section className={panel}>
                <h2 className="text-xl font-semibold">{t("评阅与场景判定", "Review and recommendations")}</h2>
                {isEnglish && <p className="text-sm text-slate-400">Some scoring details are currently in Chinese. Tasks and answers are shown in their original language.</p>}
                {validatedPolicy && (
                  <RepairContext.Provider value={{
                    project: session.plan.input.pack.scope?.projectId,
                    busy, planCalls: session.plan.totalCalls, retryCount: retry?.count ?? 0,
                    showRetry: retry?.count && !retry.blocked ? () => showControl(retryButton.current) : undefined,
                    showResume: retry ? () => showControl(resumeButton.current) : undefined,
                    showCriteria: () => showControl(criteria.current),
                    editDraft: session.jobs.evaluation?.status === "completed" && session.plan.manifestDigest && session.plan.input.pack.scope ?
                      () => { focusDraft.current = true; setReusing(true); } : undefined,
                  }}>
                    <UpgradeReportPanel
                      isEnglish={isEnglish}
                      sessionId={session.id}
                      frozenPolicy={session.policy}
                      activeSession={session}
                      input={reportInput(session, data.evaluation)}
                      policy={validatedPolicy}
                      votes={session.votes}
                      onVote={vote}
                    />
                  </RepairContext.Provider>
                )}
                <details ref={criteria}>
                  <summary className="cursor-pointer text-cyan-200">{t("调整判定条件并复用这份答卷","Review this run under different criteria")}</summary>
                  <UpgradePolicyEditor isEnglish={isEnglish}
                    revision
                    value={policy}
                    onChange={setPolicy}
                    scenarios={session.plan.population.map((c) => c.scenario)}
                  />
                </details>
                <UpgradeSupplement isEnglish={isEnglish} id={id} parent={session.plan.input.supplementOf} />
                <button className={button} disabled={busy || !validatedPolicy} onClick={saveRevision}>
                  {t("保存本次判定版本", "Save this decision")}
                </button>
                {!!session.revisions.length && (
                  <label className="block">
                    {t("已保存的判定","Saved decisions")}
                    <select className={field} value={archive} onChange={(e) => setArchive(e.target.value)}>
                      <option value="">{t("选择版本","Select a revision")}</option>
                      {session.revisions.map((r, i) => (
                        <option key={r.id} value={r.id}>
                          {isEnglish?"Revision "+(i+1):"第 "+(i+1)+" 版"} · {r.beforeRetry && t("重试前原判 · ","Before retry · ")}{new Date(r.createdAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {saved && (
                  <div className="space-y-2 rounded-lg border border-white/15 p-3">
                    <p>
                      {t("已保存版本 · 质量 / 耗时权重","Saved weights · quality / time")} {saved.policy.qualityWeight} /{" "}
                      {saved.policy.latencyWeight} · {saved.votes.filter((v) => v.choice !== "skip").length}{" "}
                      {t("条人工评阅","human reviews")}
                    </p>
                    {saved.report.scenarios.map((s) => (
                      <p key={s.scenario}>
                        {s.scenario} · {isEnglish?s.verdict:verdict[s.verdict]} · {s.reason}
                      </p>
                    ))}
                    <a className="text-cyan-200 underline" href="#upgrade-portable-export">
                      {t("下载判定结果和关键回答","Download decision and supporting answers")}
                    </a>
                  </div>
                )}
              </section>
              <section className={panel}>
                <h2 className="text-lg font-semibold">{t("正式评测性能", "Evaluation performance")}</h2>
                <UpgradePerformance isEnglish={isEnglish}
                  mode="evaluation"
                  results={data.evaluation.results}
                  callsPerTarget={session.plan.totalCalls / 2}
                />
              </section>
              {!busy && <UpgradeExport key={saved?.id ?? JSON.stringify([data.evaluation.id,data.evaluation.runId,session.votes])} sessionId={session.id} revisionId={saved?.id} />}
            </>
          )}
          {data.pilot && (
            <section className={panel}>
              <h2 className="text-lg font-semibold">{t("短题试跑与机时预算","Short pilot and time estimate")}</h2>
              <UpgradePerformance isEnglish={isEnglish}
                results={data.pilot.results}
                callsPerTarget={session.plan.totalCalls / 2}
              />
            </section>
          )}
        </>
      ) : (
        !error && <p role="status">{t("正在读取评测方案…", "Loading comparison…")}</p>
      )}
    </>
  );
}

export function UpgradeStudio({ id, showExample, resume, entry }: { id?: string; resume?: boolean; showExample?:boolean; entry?: UpgradeEntry }) {
  const { locale, t } = useUpgradeCopy();
  const formKey = JSON.stringify([id, showExample, resume, entry]);
  const [report, setReport] = useState<UpgradeDetail | null>(null);
  return (
    <div className="workbench decision">
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-7">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="decision-title">{id ? t("评测记录","Evaluation record") : t("换模评测","Compare models")}</h1>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <Link href="/benchmarks" className="text-cyan-200 hover:underline">{t("全部评测", "All evaluations")}</Link>
            <Link href="/benchmarks/upgrade/portable" className="text-cyan-200 hover:underline">{t("恢复归档", "Restore archive")}</Link>
            <a href="#experience" className="text-slate-400 hover:underline">{t("体验反馈", "Feedback")}</a>
            {id && <Link className="studio-primary" href="/benchmarks/upgrade">{t("新建评测", "New comparison")}</Link>}
          </div>
        </header>
        {id && <UpgradeHistory key={id} locale={locale} entry={entry} />}
        {id ? <FrozenUpgrade key={formKey} id={id} resume={resume} entry={entry} onReport={setReport} /> : <PlanForm key={formKey} entry={entry} showExample={showExample} />}
        <section className="space-y-2 pt-4" id="experience" aria-label={t("体验反馈","Feedback")}><FirstUseNotes detail={id && report?.session.id===id ? report : null} /></section>
      </main>
    </div>
  );
}
