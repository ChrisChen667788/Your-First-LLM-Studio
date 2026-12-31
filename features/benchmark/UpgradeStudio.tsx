"use client";

import dynamic from "next/dynamic";
import { PrivateJudgementReview, JudgementLabel } from "./PrivateJudgement";
import { trialPending } from "./private-judgement";
import { advice, reportIndex } from "./report-labels";
import { explanation } from "./decision-copy";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { ControlTemplates } from "./ControlledComparison";
import { ExportPublicSelection } from "./PublicSelection";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { SwitchTrail } from "./SwitchTrail";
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
import { localBatch, permittedRoute, privateRoute } from "./private-scope";
import { LocalDestinations, scopeMessage } from "./PrivateScope";
import { LengthReview, useLengthChecks } from "./PrivateLength";
import { dispatchManifest, type UpgradePlan } from "./upgrade-planner";
import { useEvaluationTargets } from "./use-evaluation-targets";

function useUpgradeCopy() {
  const { locale } = useLocale();
  const isEnglish = !locale.startsWith("zh");
  return { locale, isEnglish };
}

const endpoint = "/api/benchmarks/upgrade";
const panel = "rounded-2xl border border-white/15 bg-slate-900 p-5 space-y-4";
const button = "rounded-lg border border-cyan-500/40 px-4 py-2 text-sm text-cyan-100 disabled:opacity-40";
const field = "ml-2 rounded-md border border-white/20 bg-slate-950 p-2";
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
  const ui = useInterfaceText();
  const { isEnglish }=useUpgradeCopy();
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
          {ui("快筛用于发现差异。要判断能否换用，请选择分层抽样并留出独立材料。", "Quick screening highlights differences. To evaluate a switch, use stratified sampling and reserve independent material.", "快篩用於發現差異。要判斷能否換用，請選擇分層抽樣並留出獨立材料。", "빠른 평가는 차이를 찾는 데 사용합니다. 교체 여부를 판단하려면 층화 추출을 선택하고 독립 검증 자료를 남겨 두세요.", "簡易チェックは差の発見用です。切替を判断するには層化抽出を選択し、独立した検証用資料を確保してください。")}
        </p>
      )}
      {gaps.length > 0 && (
        <div
          aria-label={ui("选题覆盖情况", "Task coverage", "選題覆蓋情況", "문제 범위", "出題範囲")}
          role="status"
          className="rounded-lg border border-amber-300/25 p-3 text-sm text-amber-100"
        >
          <p>{ui("当前样本不足，可保存方案后试跑。", "Coverage is incomplete. You can still save and run a pilot.", "當前樣本不足，可儲存方案後試跑。", "샘플이 부족합니다. 계획을 저장하고 시험 실행할 수 있습니다.", "サンプルが不足しています。計画を保存して試行できます。")}</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{gaps}</ul>
        </div>
      )}
    </>
  );
}

function PlanForm({ source, showExample, entry, settingsRef }: { showExample?:boolean; source?: UpgradeDetail; entry?: UpgradeEntry; settingsRef?: React.Ref<HTMLDetailsElement> }) {
  const ui = useInterfaceText();
  const prior = source?.session;
  const { isEnglish, locale } = useUpgradeCopy();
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
  const [contextBlocked,setContextBlocked] = useState(false);
  const approvedAt=useRef(0);
  useEffect(()=>{
    if(!confirmed)return;
    const timer=setTimeout(()=>setConfirmed(false),300_000);
    return ()=>clearTimeout(timer);
  },[confirmed]);
  const updatePreview = useCallback((value: UpgradePlan | null, keys: Record<string,string>, urls: Record<string,string>, blocked: boolean) => {
    setContextBlocked(blocked);
    setConfirmed(false);
    setDestinations(urls);
    setPlan(value);
    setVariants(keys);
  }, []);
  const [settings, setSettings] = useState<UpgradeSettings>(prior ? {...prior.settings,lengthChecks:undefined} : {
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
  const retry = useRef(new Map<string, string>());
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
  const localOnly = !!plan && localBatch(plan);
  const routes = destinationKeys.map((key,i)=>{
    const target = targets.find(t=>t.id === (i ? plan?.candidateId : plan?.baselineId));
    const [origin,model] = (destinations[key] || "").split(" · ");
    const base = target?.baseUrlDefault || "";
    return privateRoute(target,base.startsWith(origin + "/") ? base : "",model);
  });
  const lengths = useLengthChecks(plan, settings, localOnly);
  const frozenSettings = {...settings,...lengths.extension};
  if (!lengths.extension.lengthChecks) delete frozenSettings.lengthChecks;
  const approval = JSON.stringify([routes,lengths.extension]);
  const approvedSelection = useRef("");
  const consentCurrent = confirmed && approvedSelection.current === approval;
  useEffect(()=>{ if (approvedSelection.current !== approval) setConfirmed(false); }, [approval]);
  const windowMismatch = !Number.isSafeInteger(settings.contextWindow) || settings.contextWindow < 1024 || settings.contextWindow > 32768;
  const ready = !windowMismatch && (!localOnly || routes.every(permittedRoute)) && !lengths.blocked && !contextBlocked && destinationKeys.length===2 && destinationKeys.every(key=>variants[key] && destinations[key]);
  const modelLabel = (id: string) => targets.find(row => row.id === id)?.label || id;
  if (prior && !draft) return <p role="alert">{ui("原答卷与运行记录不一致，请重新打开报告。", "The answer log does not match this run. Reopen the original report.", "原答卷與執行記錄不一致，請重新打開報告。", "원본 답변과 실행 기록이 다릅니다. 보고서를 다시 여세요.", "元の回答と実行履歴が一致しません。レポートを開き直してください。")}</p>;
  async function freeze() {
    if (!plan || !consentCurrent || !ready || !declaredPolicy || submitting.current) return;
    if(Date.now()-approvedAt.current>=300_000){
      setConfirmed(false);
      setError(ui("请重新核对接收地址和用量。", "Check destinations and usage again.", "請重新核對接收地址和用量。", "전송 주소와 사용량을 다시 확인하세요.", "送信先と使用量を再確認してください。"));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const keys = [plan.baselineId,plan.candidateId].map(id => variants[JSON.stringify([id, settings.thinkingMode])]);
      if (!keys.every(Boolean)) throw new Error("无法核实本机配置，请刷新后重新选择。");
      const content = dispatchManifest(plan, frozenSettings, declaredPolicy, keys);
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
      const key = Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2, "0")).join("");
      const id = pendingFreezeKey(key, undefined, retry.current);
      const result = await post({
        action: "freeze",
        id,
        plan: { input: plan.input, manifestDigest: key },
        settings:frozenSettings,
        ...(localOnly && {localConsent: true}),
        policy,
      });
      if (result.session?.id !== id || result.session.plan?.manifestDigest !== key) {
        throw new Error(ui("保存回执与当前方案不符，请先核对历史记录。", "Save receipt does not match this plan. Check history first.", "儲存回執與目前方案不符，請先核對歷史紀錄。", "저장 결과가 현재 계획과 다릅니다. 기록을 먼저 확인하세요.", "保存結果が計画と一致しません。先に履歴を確認してください。"));
      }
      if (prior) {
        try { await linkComparison(localStorage, prior, result.session); }
        catch { /* Optional feedback must never block a saved plan. */ }
      }
      try {
        const pending = "upgrade.pending." + key;
        if (sessionStorage.getItem(pending) === id) sessionStorage.removeItem(pending);
      } catch { /* Tab cleanup must not turn a confirmed save into a failure. */ }
      router.push("/benchmarks/upgrade?id=" + id);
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
        <p>{ui("来自", "From", "來自", "출처", "移動元")} {entryLabel(entrySource, isEnglish, locale)}
          {candidate && <> · {ui("带入候选", "Suggested candidate", "帶入候選", "불러온 후보", "引き継いだ候補")} <bdi className="font-medium text-cyan-100">{candidate.label}</bdi></>}
        </p>
        {entry && loaded && candidate === null && <p className="text-amber-100">{ui("候选配置已变化或不可用，请重新选择。", "The suggested candidate changed or is unavailable. Choose a model manually.", "候選設定已變化或不可用，請重新選擇。", "후보 구성이 변경되었거나 사용할 수 없습니다. 다시 선택하세요.", "候補の設定が変更されたか、利用できません。再選択してください。")}</p>}
        {!prior && <p>{ui("选择原项目继续换模，或在下方新建评测。", "Choose a saved project or start a new comparison below.", "選擇原項目繼續換模，或在下方新建評測。", "기존 프로젝트에서 모델 교체를 계속하거나 아래에서 평가를 새로 만드세요.", "元のプロジェクトで切替の評価を続けるか、下で新しい評価を作成します。")}</p>}
      </aside>}
      {!prior && <UpgradeHistory locale={locale} resume={!showExample} entry={entry} />}
      {catalogError && (
        <p role="alert">
          {catalogError} <button onClick={refresh}>{ui("重试模型目录", "Reload models", "重試模型目錄", "모델 목록 다시 시도", "モデル一覧を再取得")}</button>
        </p>
      )}
      <UpgradePlanner settings={settings} onContextSettings={next=>{setConfirmed(false);setSettings(next);}} entrySource={entrySource} suggestedCandidate={candidate?.id} catalogLoaded={loaded} thinkingMode={settings.thinkingMode} isEnglish={isEnglish} showExample={showExample} draft={draft} targets={targets} promptSets={packs} onChange={updatePreview} />
      <section id="upgrade-review" tabIndex={-1} className={panel + " up-review"} onChangeCapture={e=>{if((e.target as HTMLElement).id!=="approve-dispatch") setConfirmed(false);}}>
        <h2 className="step-title"><span>3</span>{ui("确认评测设置", "Review settings", "確認評測設定", "평가 설정 검토", "評価設定の確認")}</h2>
        <details className="setting-row" ref={settingsRef}>
          <summary>{ui("推理参数与评分规则", "Generation and scoring", "推理參數與評分規則", "추론 및 채점 설정", "生成と採点の設定")} <span>{settings.contextWindow} {ui("上下文 · 每题最多", "context · per task up to", "上下文 · 每題最多", "컨텍스트 · 문제당 최대", "コンテキスト · 1問あたり最大")} {settings.maxTokens} {ui("tokens", "tokens", "tokens", "토큰", "トークン")}</span></summary>
          <ControlTemplates locale={locale} prior={prior} settings={settings} en={isEnglish} apply={s=>{setConfirmed(false);setSettings(s);}}/>
        <div className="flex flex-wrap gap-4 text-sm">
          <label>
            {ui("本次更换", "Change", "本次更換", "변경 항목", "変更対象")}
            <select
              className={field}
              value={settings.changeKind}
              onChange={(e) =>
                setSettings({ ...settings, changeKind: e.target.value as UpgradeSettings["changeKind"] })
              }
            >
              <option value="model">{ui("模型", "Model", "模型", "모델", "モデル")}</option>
              <option value="quantization">{ui("量化", "Quantization", "量化", "양자화", "量子化")}</option>
              <option value="lora">LoRA</option>
            </select>
          </label>
          <label>
            {ui("上下文窗口", "Context window", "上下文窗口", "컨텍스트 창", "コンテキスト長")}
            <input
              className={field + " w-24"}
              type="number"
              min={1024} max={32768}
              value={settings.contextWindow}
              onChange={(e) => setSettings({ ...settings, contextWindow: Number(e.target.value) })}
            />
          </label>
          <label>
            {ui("每题输出上限", "Output limit per task", "每題輸出上限", "문제당 출력 상한", "1問の出力上限")}
            <input
              className={field + " w-24"}
              type="number"
              value={settings.maxTokens}
              onChange={(e) => setSettings({ ...settings, maxTokens: Number(e.target.value) })}
            />
          </label>
          <label>
            {ui("思考模式", "Reasoning mode", "思考模式", "추론 모드", "思考モード")}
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
              <option value="standard">{ui("标准", "Standard", "標準", "표준", "標準")}</option>
              <option value="thinking">{ui("思考", "Reasoning", "思考", "심층 추론", "思考")}</option>
            </select>
          </label>
        </div>
        <UpgradePolicyEditor isEnglish={isEnglish}
          value={policy}
          onChange={value=>{setPolicy(value);setConfirmed(false);}}
          scenarios={plan?.population.map((c) => c.scenario)}
        />
        </details>
        {!declaredPolicy && <p role="alert" className="text-amber-200">{ui("评分规则无效。展开上方设置，检查权重和取值范围。", "Invalid scoring settings. Check the weights and limits above.", "評分規則無效。展開上方設定，檢查權重和取值範圍。", "채점 규칙이 잘못되었습니다. 위 설정에서 가중치와 범위를 확인하세요.", "採点ルールが無効です。上の設定を開き、重みと値の範囲を確認してください。")}</p>}
        {error && (
          <p role="alert" className="text-amber-200">
            {scopeMessage(error,ui)}
          </p>
        )}
        {windowMismatch && <p role="alert">{ui("请将上下文设为 1,024–32,768 tokens，与当前执行器范围一致。","Choose a context window of 1,024–32,768 tokens to match the runner.","請將上下文設為 1,024–32,768 tokens，與目前執行器範圍一致。","실행기 범위에 맞게 문맥을 1,024–32,768 토큰으로 설정하세요.","実行範囲に合わせてコンテキストを 1,024〜32,768 トークンにしてください。")}</p>}
        {lengths.panel}
        {plan && declaredPolicy && <PlanCoverage plan={plan} policy={declaredPolicy} />}
        {plan && <RuntimePreflight locale={locale} plan={plan} settings={settings} targets={targets} isEnglish={isEnglish} />}
        {plan && <div className="space-y-2 rounded-lg border border-cyan-300/30 p-4 text-sm">
          <h3 className="font-semibold">{ui("发送范围", "Destinations", "發送範圍", "전송 범위", "送信範囲")} · {plan.input.pack.scope?.projectId} / {plan.input.pack.scope?.lineageId}</h3>
          {localOnly && <LocalDestinations routes={routes} />}
          {destinationKeys.map((k,i)=><p key={k} className="break-all">{i?ui("候选", "Candidate", "候選", "후보", "候補"):ui("当前", "Baseline", "當前", "현재", "現在")} · <bdi dir="ltr">{destinations[k] || ui("无法确认端点，请刷新模型目录", "Unknown endpoint. Reload the model list.", "無法確認端點，請重新整理模型目錄", "엔드포인트를 확인할 수 없습니다. 모델 목록을 새로고침하세요.", "接続先を確認できません。モデル一覧を更新してください。")}</bdi> · {variants[k]?.slice(0,12)}</p>)}
          <p>{plan.selected.length} / {plan.population.length} {ui("题","tasks","題","문제","問")} · {ui("必过","Required","必過","필수","必須")} {plan.selected.filter(c=>c.critical).length} · {ui("旧错","Previous failures","舊錯","이전 오류","過去の失敗")} {plan.selected.filter(c=>c.regressionId).length} · {ui("未分组","Ungrouped","未分組","미분류","未分類")} {plan.selected.filter(c=>c.sourceGroupId===UNASSIGNED_LEGACY_SOURCE_GROUP).length} · {ui("新留出组","New holdout groups","新留出組","새 검증 그룹","新規保留グループ")} {new Set(plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size}</p>
          <p>{plan.totalCalls} {ui("次推理，输出最多","calls, up to","次推理，輸出最多","회 호출, 출력 최대","回の呼び出し、出力上限")} {plan.totalCalls*settings.maxTokens} {ui("tokens。试跑和重试另计。","output tokens. Pilots and retries are extra.","tokens。試跑和重試另計。","토큰. 시험과 재시도는 별도입니다.","トークン。試行と再試行は別に集計します。")}</p>
          <label className="flex items-start gap-2"><input id="approve-dispatch" className="mt-1" type="checkbox" disabled={!ready || busy} checked={consentCurrent} onChange={e=>{approvedSelection.current=approval;approvedAt.current=Date.now();setConfirmed(e.target.checked);}}/>
            <span className="min-w-0 break-words">
              {entrySource && <>{draft?.baselineId === plan.baselineId ? ui("继续用 ", "Keep ", "繼續用 ", "기준으로 유지할 모델 ", "引き続き基準にするモデル ") : ui("使用 ", "Use ", "使用 ", "기준 모델 ", "基準のモデル ")}<bdi>{modelLabel(plan.baselineId)}</bdi>
                {ui(" 作基线，对比 ", " as baseline against ", " 作基線，對比 ", " · 비교 모델 ", " · 比較モデル ")}<bdi>{modelLabel(plan.candidateId)}</bdi>{ui("。", ". ", "。", ". ", "。")}</>}
              {ui("已核对题目、接收地址和用量。保存后需手动开始评测。", "I checked the tasks, destinations and usage. I will start inference manually after saving.", "已核對題目、接收地址和用量。儲存後需手動開始評測。", "문제, 수신 주소와 사용량을 확인했습니다. 저장 후 수동으로 평가를 시작해야 합니다.", "課題、送信先と使用量を確認しました。保存後に手動で評価を開始します。")}
            </span>
          </label>
        </div>}
        <div className="up-save">
          <button className="studio-primary" onClick={freeze} disabled={!plan || !confirmed || !ready || !declaredPolicy || busy}>
            {busy ? ui("正在保存…", "Saving…", "正在儲存…", "저장 중…", "保存中…") : ui("保存评测方案", "Save comparison plan", "儲存評測方案", "평가 계획 저장", "評価計画を保存")}
          </button>
          <div className="up-note" role="status">
            {contextBlocked ? <a href="#context-check" className="up-advance">{ui("返回上下文检查", "Review context limits", "返回上下文檢查", "컨텍스트 한도 확인", "コンテキスト上限を確認")}</a> : !plan ? <>
              {ui("请先核对", "Check ", "請先核對", "먼저 확인할 항목 · ", "要確認 · ")}
              <a className="up-advance" href="#upgrade-plan">{ui("模型配置", "models", "模型設定", "모델 구성", "モデル設定")}</a>
              {ui("和", " and ", "和", " 및 ", "と")}
              <a className="up-advance" href="#upgrade-tasks">{ui("任务与预算", "tasks and budget", "任務與預算", "문제와 예산", "課題と予算")}</a>
            </> : !declaredPolicy ? ui("请修正评分规则。", "Check scoring rules.", "請修正評分規則。", "채점 규칙을 수정하세요.", "採点ルールを修正してください。")
              : !ready ? <a className="up-advance" href="#upgrade-plan">{ui("返回模型配置，确认服务地址。", "Return to models and verify the server addresses.", "返回模型設定，確認服務地址。", "모델 설정에서 서비스 주소를 확인하세요.", "モデル設定でサービスのアドレスを確認してください。")}</a>
              : !confirmed ? <a className="up-advance" href="#approve-dispatch">{ui("请先确认发送范围和用量", "Confirm destinations and usage first", "請先確認發送範圍和用量", "전송 범위와 사용량을 확인하세요", "送信範囲と使用量を確認してください")}</a>
              : ui("保存不会启动评测。", "Saving does not start inference.", "儲存不會啓動評測。", "저장해도 평가가 시작되지 않습니다.", "保存しても評価は始まりません。")}
          </div>
        </div>
      </section>
    </>
  );
}

function FrozenUpgrade({ id, onReport, resume, entry }: { id: string; resume?: boolean; entry?: UpgradeEntry; onReport: (detail: UpgradeDetail | null) => void }) {
  const ui = useInterfaceText();
  const { isEnglish, locale } = useUpgradeCopy();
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
    if (pending) throw Error(ui("请等当前操作结束。","Wait for the current action to finish.","請等目前操作結束。","현재 작업이 끝날 때까지 기다리세요.","処理が終わるまでお待ちください。"));
    setPending("vote");
    try {
      await mutate("vote", { vote: v });
    } catch (e) {
      setError(message(e));
      throw e;
    } finally {
      setPending("");
    }
  }
  async function saveRevision() {
    if (!policy || !data || pending) return;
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
  const validatedPolicy = useMemo(() => validPolicy(policy), [policy]);
  const reportSnapshot = useMemo(() => data?.evaluation ? reportInput(data.session, data.evaluation) : null, [data]);
  const retry = data ? retryScope(data) : undefined;
  const saved = session?.revisions.find((r) => r.id === archive);
  const jobStatus = {
    running: ui("运行中", "Running", "執行中", "실행 중", "実行中"),
    completed: ui("已完成", "Completed", "已完成", "완료", "完了"),
    failed: ui("失败", "Failed", "失敗", "실패", "失敗"),
    stopped: ui("已停止", "Stopped", "已停止", "중지됨", "停止済み"),
  };
  if (session && data && reusing) return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="break-words text-lg font-medium">{ui("继续换模", "Compare again", "繼續換模", "모델 교체 계속하기", "次のモデルを評価")} · <bdi>{session.plan.input.pack.label}</bdi></h2>
        <button type="button" className={button} onClick={() => {
          setReusing(false);
          if (resume) window.history.replaceState(null, "", upgradeHref(entry, id));
        }}>{ui("返回原报告", "Back to original report", "返回原報告", "이전 보고서로 돌아가기", "前のレポートに戻る")}</button>
      </div>
      <p className="text-sm text-slate-300">
        {ui("沿用上次的参数和评分规则。按当前错例库重新选题，已测来源不再留出。", "Settings and scoring carry over. Active failures are checked again. Seen sources stay out of new holdouts.", "沿用上次的參數和評分規則。按當前錯例庫重新選題，已測來源不再留出。", "이전 설정과 채점 규칙을 재사용합니다. 현재 오답 기록에서 다시 선정하며 이미 사용한 자료는 검증용에서 제외됩니다.", "前回のパラメーターと採点ルールを使用します。現在の誤答集で再抽出し、既出の出典は検証用から除きます。")}
        {session.plan.input.subset === "holdout" && ui("上次仅测留出集，本次默认选开发集。", "Switched from holdout only to development tasks.", "上次僅測留出集，本次預設選開發集。", "이전에는 검증용만 평가했습니다. 이번에는 개발용이 기본입니다.", "前回は検証用のみ評価しました。今回は開発用を既定にします。")}
      </p>
      <PlanForm source={data} entry={entry} settingsRef={draftSettings} />
    </>
  );
  const checkChange = session?.baselineChanged && !reviewedChange;
  return (
    <>
      {error && (
        <div role="alert" className="space-y-2 rounded-xl border border-amber-300/30 p-3 text-sm text-amber-200">
          <p>{ui("无法确认最新评测记录。请先重新读取，再决定是否重试。", "Could not confirm the latest run. Reload its record before retrying.", "無法確認最新評測記錄。請先重新讀取，再決定是否重試。", "최신 평가 기록을 확인할 수 없습니다. 다시 시도하기 전에 기록을 새로 불러오세요.", "最新の評価記録を確認できません。再試行の前に記録を再読み込みしてください。")}</p>
          <details>
            <summary className="cursor-pointer">{ui("查看原始错误", "Original error", "檢視原始錯誤", "원본 오류 보기", "元のエラーを表示")}</summary>
            <p className="my-2 break-words" dir="auto">{scopeMessage(error,ui)}</p>
          </details>
          <button type="button" className={button} onClick={() => setRefresh((n) => n + 1)}>
            {ui("重新读取", "Reload", "重新讀取", "다시 불러오기", "再読み込み")}
          </button>
        </div>
      )}
      {unknownRun&&<p role="alert">{ui("暂时无法核实上次运行。请先查询原记录，系统不会自动重试。", "Run status unknown. Check the saved operation before retrying. No automatic retry.", "暫時無法覈實上次執行。請先查詢原記錄，系統不會自動重試。", "이전 실행을 확인할 수 없습니다. 자동 재시도하지 않으므로 원본 기록을 확인하세요.", "前回の実行を確認できません。自動で再試行しないため、元の記録を確認してください。")}
        <button type="button" className={button} onClick={()=>setRefresh(n=>n+1)}>{ui("只查运行结果", "Check run status", "只查執行結果", "실행 결과만 조회", "結果のみ確認")}</button>
      </p>}
      {session && data ? (
        <>
          {data.evaluation && policy && (
            <nav aria-label={ui("报告章节", "Report sections", "報告章節", "보고서 섹션", "レポートのセクション")} className="up-sections">
              <a href="#upgrade-overview"><StudioIcon name="file" size={16}/>{ui("运行记录", "Run", "執行記錄", "실행 기록", "実行記録")}</a>
              <a href="#upgrade-outcome"><StudioIcon name="bars" size={16}/>{ui("评阅与判定", "Decisions", "評閱與判定", "검토 및 판정", "レビューと判定")}</a>
              <a href="#upgrade-performance"><StudioIcon name="clock" size={16}/>{ui("耗时与性能", "Performance", "耗時與性能", "소요 시간 및 성능", "所要時間と性能")}</a>
              {!busy && <a href="#upgrade-portable-export"><StudioIcon name="arrowDown" size={16}/>{ui("导出", "Export", "匯出", "내보내기", "エクスポート")}</a>}
            </nav>
          )}
          <section id="upgrade-overview" tabIndex={-1} className={panel + " up-record"}>
            <div className="up-record-brief">
            <div className="up-record-context">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="up-record-title"><StudioIcon name="file" size={20}/><bdi>{session.plan.input.pack.label}</bdi></h2>
              <span className="text-sm text-slate-400">
                {ui("已保存", "Saved", "已儲存", "저장됨", "保存済み")} · {new Date(session.createdAt).toLocaleString(locale)}
              </span>
            </div>
            <div className="up-record-models">
              <span><StudioIcon name="models" size={17}/>{ui("当前", "Baseline", "當前", "현재", "現在")} <bdi>{session.identities[0].requestedModel}</bdi></span>
              <StudioIcon name="arrow" size={16}/>
              <span><StudioIcon name="models" size={17}/>{ui("候选", "Candidate", "候選", "후보", "候補")} <bdi>{session.identities[1].requestedModel}</bdi></span>
            </div>
            {session.plan.input.entrySource && <p className="text-sm text-slate-300">{ui("评测入口", "Started from", "評測入口", "평가 시작점", "評価の入口")} · {entryLabel(session.plan.input.entrySource, isEnglish, locale)}</p>}
            <p className="text-sm text-slate-300">
              {session.plan.sourceCount} {ui("份来源", "sources", "份來源", "개 출처", "出典")} · {session.plan.selected.length} {ui("题", "tasks", "題", "문제", "問")} × 2 {ui("份配置", "configurations", "份設定", "개 설정", "設定")} × {session.plan.rounds} {ui("轮", "rounds", "輪", "회차", "回")} · {session.plan.totalCalls} {ui("次计划调用", "planned calls", "次計畫呼叫", "회 호출 예정", "回の呼び出し予定")}
            </p>
            </div>
            <div className="up-record-check">
              <RuntimePreflight locale={locale} plan={session.plan} settings={session.settings} detail={data} isEnglish={isEnglish} />
            </div>
            </div>
            {session.plan.input.pack.scope && (
              <p className="break-words text-sm text-cyan-100">
                {session.plan.input.pack.scope.projectId} / {session.plan.input.pack.scope.lineageId} ·
                {ui("旧错例", "Prior failures", "舊錯例", "이전 오답", "過去の誤答")} {session.plan.selected.filter(c=>c.regressionId).length} ·
                {ui("新留出", "New holdout groups", "新留出", "새 검증용 문제", "新規検証用")} {new Set(session.plan.selected.filter(c=>c.partition==="holdout").map(c=>c.sourceGroupId)).size}
                {session.plan.manifestDigest && <> · {ui("清单摘要", "Manifest", "清單摘要", "목록 요약", "一覧の概要")} <code title={session.plan.manifestDigest}>{session.plan.manifestDigest.slice(0,12)}</code></>}
              </p>
            )}
            {session.plan.selected.some(c=>c.choiceRule&&!c.regressionId) && <ExportPublicSelection key={JSON.stringify([session.id,session.jobs.evaluation?.runId,session.jobs.evaluation?.status])} id={session.id} english={isEnglish}/>}
            {session.worksheetChanges && <p className="text-sm text-slate-300">
              {ui("与上次题单相比", "Since the previous worksheet", "與上次題單相比", "이전 문제 목록 대비", "前回の問題一覧との差分")} · {ui("新增", "Added", "新增", "추가", "追加")} {session.worksheetChanges.added}
              {" · "}{ui("修改", "Edited", "修改", "수정", "変更")} {session.worksheetChanges.changed} · {ui("移除", "Removed", "移除", "제거", "削除")} {session.worksheetChanges.removed}
              {" · "}{ui("选中共同私题", "Matching personal tasks selected", "選中共同私題", "선택된 공통 개인 문제", "選択中の共通の個人課題")} {session.worksheetChanges.common}
              {" · "}{ui("计划调用", "Planned calls", "計劃呼叫", "예정 호출", "予定呼び出し数")} {session.worksheetChanges.priorCalls} → {session.plan.totalCalls}
            </p>}
            {session.plan.input.subset === "regression" && <p>{ui("本次仅复测旧错，不能据此判断新任务表现。", "Only prior failures were retested. Performance on new tasks is unknown.", "本次僅復測舊錯，不能據此判斷新任務表現。", "이전 오답만 재평가하므로 새 문제의 성능은 판단할 수 없습니다.", "過去の誤答のみの再評価です。新たな課題の性能は判断できません。")}</p>}
            {session.plan.input.reuseOf && <Link className="inline-block text-sm text-cyan-200 underline"
              href={"/benchmarks/upgrade?id=" + encodeURIComponent(session.plan.input.reuseOf.id)}>
              {ui("查看上次比较", "Previous comparison", "檢視上次比較", "이전 비교 보기", "前回の比較を表示")}
            </Link>}
            {data.evaluation && session.jobs.evaluation?.status === "completed" && session.plan.manifestDigest && session.plan.input.pack.scope && (
              <button type="button" disabled={busy} className={button} onClick={() => setReusing(true)}>
                {ui("沿用题包换模型", "Reuse tasks with a new model", "沿用題包換模型", "같은 문제로 다른 모델 비교", "同じ問題セットで別のモデルを比較")}
              </button>
            )}
            {!session.plan.manifestDigest && <p className="up-legacy"><StudioIcon name="info" size={15}/>{ui("旧记录没有题单摘要，可回看，无法独立验证。", "This older run can be viewed but has no manifest to verify.", "舊記錄沒有題單摘要，可回看，無法獨立驗證。", "이전 기록에 문제 목록 요약이 없어 열람만 가능하며 독립 검증은 불가능합니다.", "過去の記録に問題一覧の概要がないため、参照のみ可能です。独立した検証はできません。")}</p>}
            <details className="up-record-rules">
              <summary className="cursor-pointer text-cyan-200">{ui("查看题单和评分规则", "View tasks and scoring rules", "檢視題單和評分規則", "문제와 채점 규칙 보기", "問題一覧と採点ルールを表示")}</summary>
              {session.recovery && <p className="mt-2 text-xs text-slate-300">
                {ui("实验指纹", "Run fingerprint", "實驗指紋", "실험 식별자", "実験の識別子")} <code>{session.recovery.fingerprint.slice(0,16)}</code> · {ui("答卷空间预算", "Answer storage budget", "答卷空間預算", "답변 저장 공간 예산", "回答の保存容量の上限")} {Math.ceil(session.recovery.requiredBytes/1024)} KiB
                {session.recovery.targets.map(target=><span className="block" key={target.targetId}>{target.targetId} · {target.canReuse ? ui("模型和模板已核对，可复用条件相同的回答", "Verified model and template. Matching answers can be reused.", "模型和模板已核對，可復用條件相同的回答", "모델과 템플릿을 확인했습니다. 같은 조건의 답변을 재사용할 수 있습니다.", "モデルとテンプレートを確認済みです。同じ条件の回答を再利用できます。") : ui("模型或模板待核实，已发出的请求不会自动重试", "Verify model or template. Sent requests will not be retried automatically.", "模型或模板待覈實，已發出的請求不會自動重試", "모델 또는 템플릿 확인이 필요합니다. 전송한 요청은 자동 재시도하지 않습니다.", "モデルまたはテンプレートの確認が必要です。送信済みの要求は自動再試行しません。")}</span>)}
              </p>}
              <p className="mt-2">
                {ui("种子", "Seed", "種子", "시드", "シード")} {session.plan.seed} · {ui("上下文", "Context", "上下文", "컨텍스트", "コンテキスト")} {session.settings.contextWindow} · {ui("输出上限", "Output limit", "輸出上限", "출력 상한", "出力上限")}{" "}
                {session.settings.maxTokens} · {session.settings.thinkingMode}
              </p>
              <ol className="ml-5 list-decimal">
                {session.plan.selected.map((c) => (
                  <li key={c.caseId} className="break-words">
                    <bdi lang={c.choiceRule?.locale}>{c.partition === "holdout" && !data.evaluation ? c.caseId : c.prompt}</bdi> · <bdi className="break-all">{c.source}</bdi> ·{" "}
                    {c.stratum} · {c.partition === "holdout" ? ui("留出", "Holdout", "留出", "검증용", "検証用") : ui("开发", "Development", "開發", "개발용", "開発用")}
                    {c.critical && ui(" · 关键题", " · Required", " · 關鍵題", " · 필수 문제", " · 必須課題")}
                  </li>
                ))}
              </ol>
              <p className="mt-2">
                {ui("最低独立来源", "Minimum independent sources", "最低獨立來源", "최소 독립 출처 수", "独立した出典の最小数")} {session.policy.minSources} · {ui("最小改善", "Minimum gain", "最小改善", "최소 개선 폭", "最小改善幅")} {session.policy.minGain} · {ui("质量 / 耗时权重", "Quality / time weights", "品質 / 耗時權重", "품질 / 시간 가중치", "品質と所要時間の重み")} {session.policy.qualityWeight} / {session.policy.latencyWeight}
              </p>
            </details>
            {localBatch(session.plan) && !session.localBinding && <div role="status" className="grid gap-2 rounded-lg border border-amber-400/40 p-3 text-sm">
              <p>{ui("旧计划含私题。请核对下方两侧地址，确认后才可启动或继续。","This older plan includes private tasks. Check both destinations below before running or resuming.","舊計畫含私題。請核對下方兩側位址，確認後才可啟動或繼續。","이전 계획에 개인 문제가 있습니다. 실행 전 아래 두 주소를 확인하세요.","以前の計画に個人課題があります。開始や再開の前に両方の送信先を確認してください。")}</p>
              <button type="button" className="justify-self-start rounded-md border px-3 py-1.5" disabled={!session.plan.manifestDigest || !!runningStage} onClick={()=>void mutate("approve-local",{digest:session.plan.manifestDigest,localConsent:true}).catch(e=>setError(message(e)))}>
                {ui("确认整批仅本机","Confirm local-only batch","確認整批僅本機","전체 로컬 실행 확인","端末内のみで実行することを確認")}</button>
            </div>}
            {session.origins && <p className="text-sm break-all">{ui("手动开始时发送至", "Manual runs send tasks to", "手動開始時發送至", "수동 시작 시 전송 대상", "手動開始時の送信先")} {session.origins.map((origin,i)=><bdi dir="ltr" key={i}>{i?" · ":""}{origin}</bdi>)}</p>}
            {session.baselineChanged && <div className="rounded-lg border border-amber-400/40 p-3 text-sm text-amber-100">
              {ui("同名基线的文件、模板或运行配置已变，无法直接沿用上次结论。", "The baseline files, template or runtime changed under the same name. Check it before comparing.", "同名基線的檔案、模板或執行設定已變，無法直接沿用上次結論。", "기존과 이름은 같지만 파일, 템플릿 또는 설정이 변경되어 이전 결론을 재사용할 수 없습니다.", "基準モデルは同名ですがファイル、テンプレート、設定のいずれかが変更され、前回の結論は使えません。")}
              {!session.jobs.evaluation && <label className="block"><input type="checkbox" checked={reviewedChange} onChange={e => setReviewedChange(e.target.checked)} /> {ui("已核对本次基线", "I checked this baseline", "已核對本次基線", "이번 기준 모델을 확인했습니다", "今回の基準モデルを確認しました")}</label>}
            </div>}
            <div className="up-execution flex flex-wrap gap-2">
              {!session.jobs.evaluation && <>
              <button
                className={button}
                disabled={busy || checkChange || !!session.jobs.pilot || !!session.jobs.evaluation}
                onClick={() => void run("pilot")}
              >
                {session.plan.input.judgement ? <JudgementLabel plan={session.plan} /> : ui("先试跑一题（额外 2 次调用）", "Try one pilot task (2 extra calls)", "先試跑一題（額外 2 次呼叫）", "한 문제 시험 실행(2회 추가 호출)", "1問を試行（追加2回の呼び出し）")}
              </button>
              <button
                className="studio-primary"
                disabled={busy || checkChange || trialPending(session) || !!session.jobs.evaluation}
                onClick={() => void run("evaluation")}
              >
                {ui("开始正式评测", "Start evaluation", "開始正式評測", "본 평가 시작", "本評価を開始")}
              </button>
              </>}
              {(["pilot","evaluation"] as const).map(stage=>{
                const review = data.recoveryReview?.[stage];
                if (!review || review.runId!==session.jobs[stage]?.runId || session.jobs[stage]?.status==="running") return null;
                return <UpgradeRecoveryReview locale={locale} key={review.runId} review={review} english={isEnglish}
                  minutes={stage==="evaluation" && session.plan.input.budget.kind==="minutes" ? session.plan.input.budget.minutes : undefined}/>;
              })}
              {(!data.recoveryReview || data.recoveryReview.evaluation) && !data.recoveryReview?.evaluation?.counts.unknown && <UpgradeRetryFailures locale={locale} buttonRef={retryButton} isEnglish={isEnglish} detail={data} busy={busy} onRetry={runId=>void run("evaluation",runId,true)} />}
              {session.recovery && (["pilot","evaluation"] as const).map(stage=>{
                const job=session.jobs[stage];
                if (!job || (stage==="pilot" && session.jobs.evaluation) || !(job.retryable || job.status==="failed" || job.status==="stopped")) return null;
                const review = data.recoveryReview?.[stage];
                if (data.recoveryReview && !review) return <p key={stage} className="text-sm text-amber-100">
                  {ui("缺少可核实的逐题派发记录。本次不会自动续测，请另建一次比较。", "Dispatch records are unavailable. Keep the original answers and start a new comparison.", "缺少可覈實的逐題派發記錄。本次不會自動續測，請另建一次比較。", "확인 가능한 문제별 전송 기록이 없습니다. 자동 재개할 수 없으므로 새 비교를 만드세요.", "設問別の送信記録を確認できません。自動再開は行わないため、新しい比較を作成してください。")}
                </p>;
                const held = review && !review.calls && !review.counts.rescore && review.counts.unknown>0 &&
                  (!!(stage==="pilot" ? data.pilot : data.evaluation) || !review.counts.reuse);
                return <div key={stage}><button ref={stage === "evaluation" ? resumeButton : undefined} className={button} disabled={busy || !!held} onClick={()=>void run(stage,job.runId)}>{stage==="pilot" ? ui("继续试跑", "Resume pilot", "繼續試跑", "시험 실행 재개", "試行を再開") : ui("继续评测", "Resume evaluation", "繼續評測", "평가 재개", "評価を再開")} · {ui("重试未完成项", "Retry unfinished tasks", "重試未完成項", "미완료 항목 재시도", "未完了の項目を再試行")}</button>
                  <p className="mt-1 text-xs text-slate-400">{ui("继续时仅派发未发送和明确失败的请求。已保存的有效答卷不会重复推理。", "Resume sends only unsent and confirmed failed requests. Verified answers are reused.", "繼續時僅派發未發送和明確失敗的請求。已儲存的有效答卷不會重復推理。", "미전송 또는 실패가 확인된 요청만 재개합니다. 유효한 기존 답변은 다시 생성하지 않습니다.", "未送信か失敗を確認した要求のみ送信します。保存済みの有効な回答は再生成しません。")}</p></div>;
              })}
              {active && (
                <button
                  className={button}
                  disabled={!data.progress || stopping===active.runId}
                  onClick={() => void stop(active.runId)}
                >
                  {stopping===active.runId ? ui("正在停止…", "Stopping…", "正在停止…", "중지 중…", "停止中…") : ui("停止本次运行", "Stop this run", "停止本次執行", "실행 중지", "この実行を停止")}
                </button>
              )}
            </div>
            {!session.jobs.evaluation && <p className="text-sm text-slate-400">
              {session.plan.input.judgement ? <JudgementLabel plan={session.plan} hint /> : session.plan.selected.some(c=>c.choiceRule) ? ui("试跑使用相近长度的模拟选择题。多语混合和不同输出长度会影响估时。", "The pilot uses a synthetic choice task of similar length. A language mix or different response lengths can affect timing.", "試跑使用相近長度的模擬選擇題。多語混合和不同輸出長度會影響估時。", "비슷한 길이의 객관식 문제로 시험합니다. 언어와 출력 길이가 다르면 예상 시간이 달라질 수 있습니다.", "同程度の長さの模擬選択問題で試します。言語や出力長により見積時間が変わります。") : ui("试跑只用一道中文短题检查连接。其他语言或长材料的耗时请以正式评测为准。", "The pilot uses one short Chinese task. For other languages or longer inputs, check the actual run time.", "試跑只用一道中文短題檢查連線。其他語言或長材料的耗時請以正式評測為準。", "짧은 중국어 문제 하나로 연결만 확인합니다. 다른 언어나 긴 자료의 소요 시간은 본 평가를 참고하세요.", "試行では短い中国語の1問で接続のみ確認します。他言語や長文の所要時間は本評価をご確認ください。")}
            </p>}
            {Object.entries(session.jobs).map(([stage, job]) => (
              <div key={stage}>
              <p role="status" className="up-run-state" data-state={job.status}><StudioIcon name={job.status === "completed" ? "check" : job.status === "running" ? "clock" : "info"} size={16}/>
                {stage === "pilot" && session.plan.input.judgement ? ui("私题试评", "Private pilot", "私題試評", "개인 문제 예비 평가", "個人問題の試行") : stage === "pilot" ? ui("短题试跑", "Pilot", "短題試跑", "짧은 문제 시험 실행", "短い課題で試行") : ui("正式评测", "Evaluation", "正式評測", "본 평가", "本評価")} · {jobStatus[job.status]}{" "}
                {job.previousRuns?.length ? <span> · {ui("执行轮次", "Attempt", "執行輪次", "실행 회차", "実行回数")} {job.previousRuns.length+1} · {ui("复用", "Reused", "復用", "재사용", "再利用")} {(stage==="pilot" ? data.pilot : data.evaluation)?.results.flatMap(g=>g.samples).filter(s=>s.resumedFromCheckpoint).length ?? 0} {ui("条已验证断点", "verified checkpoints", "條已驗證斷點", "개 검증된 체크포인트", "件の検証済みチェックポイント")}</span> : null}
                {job.status === "running" &&
                  data.progress &&
                  <>
                    {` · ${data.progress.completedSamples}/${data.progress.totalSamples} ${ui("次", "calls", "次", "회", "回")}`}
                    {data.progress.totalSamples > 0 && <progress className="up-progress" aria-label={stage === "pilot" ? ui("试跑进度", "Pilot progress", "試跑進度", "시험 진행률", "試行の進捗") : ui("评测进度", "Evaluation progress", "評測進度", "평가 진행률", "評価の進捗")}
                      value={data.progress.completedSamples} max={data.progress.totalSamples} />}
                  </>}
              </p>
              {job.message && <details className="mt-1 text-xs text-slate-400">
                <summary className="cursor-pointer">{ui("查看运行消息", "Run message", "檢視執行訊息", "실행 메시지", "実行メッセージ")}</summary>
                <p className="my-2 break-words" dir="auto">{scopeMessage(job.message,ui)}</p>
              </details>}
              </div>
            ))}
          </section>
          {data.evaluation && policy && (
            <>
              <section id="upgrade-outcome" tabIndex={-1} className={panel + " up-outcome"}>
                <h2 className="up-record-title"><StudioIcon name="bars" size={20}/>{ui("评阅与场景判定", "Review and recommendations", "評閱與場景判定", "검토 및 시나리오별 판정", "レビューと場面別判定")}</h2>
                {validatedPolicy && reportSnapshot && (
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
                      locale={locale}
                      isEnglish={isEnglish}
                      sessionId={session.id}
                      frozenPolicy={session.policy}
                      activeSession={session}
                      input={reportSnapshot}
                      policy={validatedPolicy}
                      votes={session.votes}
                      onVote={vote}
                    />
                  </RepairContext.Provider>
                )}
                <SwitchTrail key={JSON.stringify([session.id,session.plan.manifestDigest,data.evaluation.id])}
                  session={session} logId={data.evaluation.id} locale={locale} />
                <details ref={criteria}>
                  <summary className="cursor-pointer text-cyan-200">{ui("调整判定条件并复用这份答卷", "Review this run under different criteria", "調整判定條件並復用這份答卷", "판정 조건 변경 후 답변 재사용", "判定条件を変更して回答を再利用")}</summary>
                  <UpgradePolicyEditor isEnglish={isEnglish}
                    revision
                    value={policy}
                    onChange={setPolicy}
                    scenarios={session.plan.population.map((c) => c.scenario)}
                  />
                </details>
                <UpgradeSupplement locale={locale} isEnglish={isEnglish} id={id} parent={session.plan.input.supplementOf} />
                <button className={button} disabled={busy || !validatedPolicy} onClick={saveRevision}>
                  {ui("保存本次判定版本", "Save this decision", "儲存本次判定版本", "이번 판정 버전 저장", "今回の判定を保存")}
                </button>
                {!!session.revisions.length && (
                  <label className="block">
                    {ui("已保存的判定", "Saved decisions", "已儲存的判定", "저장한 판정", "保存した判定")}
                    <select className={field} value={archive} onChange={(e) => setArchive(e.target.value)}>
                      <option value="">{ui("选择版本", "Select a revision", "選擇版本", "버전 선택", "バージョンを選択")}</option>
                      {session.revisions.map((r, i) => (
                        <option key={r.id} value={r.id}>
                          {ui("第 "+(i+1)+" 版", "Revision "+(i+1), "第 "+(i+1)+" 版", "버전 "+(i+1), "第 "+(i+1)+" 版")} · {r.beforeRetry && ui("重试前原判 · ", "Before retry · ", "重試前原判 · ", "재시도 전 판정 · ", "再試行前の判定 · ")}{new Date(r.createdAt).toLocaleString(locale)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {saved && (
                  <div className="space-y-2 rounded-lg border border-white/15 p-3">
                    <p>
                      {ui("已保存版本 · 质量 / 耗时权重", "Saved weights · quality / time", "已儲存版本 · 品質 / 耗時權重", "저장한 버전 · 품질 / 시간 가중치", "保存版 · 品質と所要時間の重み")} {saved.policy.qualityWeight} /{" "}
                      {saved.policy.latencyWeight} · {saved.votes.filter((v) => v.choice !== "skip").length}{" "}
                      {ui("条人工评阅", "human reviews", "條人工評閱", "건의 수동 검토", "件の手動レビュー")}
                    </p>
                    {saved.report.scenarios.map((s) => (
                      <p key={s.scenario}>
                        {s.scenario} · {advice[s.verdict][reportIndex(locale)]} · {explanation(s.reason, isEnglish, locale)}
                      </p>
                    ))}
                    <a className="text-cyan-200 underline" href="#upgrade-portable-export">
                      {ui("下载判定结果和关键回答", "Download decision and supporting answers", "下載判定結果和關鍵回答", "판정 결과와 핵심 답변 다운로드", "判定結果と重要な回答をダウンロード")}
                    </a>
                  </div>
                )}
              </section>
              <section id="upgrade-performance" tabIndex={-1} className={panel}>
                <h2 className="up-record-title"><StudioIcon name="clock" size={19}/>{ui("正式评测性能", "Evaluation performance", "正式評測性能", "본 평가 성능", "本評価の性能")}</h2>
                <UpgradePerformance locale={locale} isEnglish={isEnglish}
                  mode="evaluation"
                  results={data.evaluation.results}
                  callsPerTarget={session.plan.totalCalls / 2}
                />
              </section>
              {!busy && <UpgradeExport key={saved?.id ?? JSON.stringify([data.evaluation.id,data.evaluation.runId,session.votes])} sessionId={session.id} revisionId={saved?.id} />}
            </>
          )}
          {data.evaluation && <LengthReview session={session} log={data.evaluation}/>}
          {data.pilot && session.plan.input.judgement && <LengthReview session={session} log={data.pilot} pilot/>}
          {session.plan.input.judgement && data.pilot ?
            <PrivateJudgementReview key={session.jobs.pilot?.runId} session={session} pilot={data.pilot} />
            : data.pilot && (
            <section className={panel}>
              <h2 className="text-lg font-semibold">{ui("短题试跑与机时预算", "Short pilot and time estimate", "短題試跑與機時預算", "짧은 문제 시험과 시간 예산", "短い課題の試行と時間上限")}</h2>
              <UpgradePerformance locale={locale} isEnglish={isEnglish}
                results={data.pilot.results}
                callsPerTarget={session.plan.totalCalls / 2}
              />
            </section>
          )}
        </>
      ) : (
        !error && <p role="status">{ui("正在读取评测方案…", "Loading comparison…", "正在讀取評測方案…", "평가 계획 불러오는 중…", "評価計画を読み込み中…")}</p>
      )}
    </>
  );
}

const ResponseCheck = dynamic(() => import("./ResponseCheck"));
// Native details may already be open if Enter was pressed before hydration.
// The toggle event is gone by then, so mount the requested panel on attach.
function useReviewDisclosure() {
  const [open, setOpen] = useState(false);
  const attach = useCallback((node: HTMLDetailsElement | null) => {
    if (node?.open) setOpen(true);
  }, []);
  return { open, setOpen, attach };
}
function ResponsePanel() {
  const ui = useInterfaceText();
  const { open, setOpen, attach } = useReviewDisclosure();
  return <details ref={attach} className="analysis-pane" id="response-check" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{ui("检查最终答复","Check final replies","檢查最終答覆","최종 응답 확인","最終回答を確認")}</summary>
    {open && <ResponseCheck />}
  </details>;
}

const SamplingReview = dynamic(() => import("./SamplingReview"));
const StabilityFeedback = dynamic(() => import("./StabilityFeedback"));
function SamplingPanel() {
  const ui = useInterfaceText();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function reveal() {
      if (location.hash !== "#sampling-review" || !panel.current) return;
      panel.current.open = true;
      panel.current.querySelector("summary")?.focus();
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return <details ref={panel} className="analysis-pane" id="sampling-review" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{ui("对照生成参数", "Compare generation settings", "對照生成參數", "생성 설정 비교", "生成設定の比較")}</summary>
    {open && <SamplingReview />}
  </details>;
}

const ToolReplay = dynamic(()=>import("./ToolReplay"));
function ToolPanel(){
  const ui=useInterfaceText();
  const { open, setOpen, attach } = useReviewDisclosure();
  return <details ref={attach} className="analysis-pane" id="tool-replay" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-semibold">{ui("检查工具调用","Check tool calls","檢查工具呼叫","도구 호출 확인","ツールの呼び出しを確認")}</summary>
    {open&&<ToolReplay/>}
  </details>;
}

export function UpgradeStudio({ id, showExample, resume, entry }: { id?: string; resume?: boolean; showExample?:boolean; entry?: UpgradeEntry }) {
  const ui = useInterfaceText();
  const { locale } = useUpgradeCopy();
  const formKey = JSON.stringify([id, showExample, resume, entry]);
  const [report, setReport] = useState<UpgradeDetail | null>(null);
  return (
    <div className="workbench decision">
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-6 sm:px-7">
        <header className="eval-heading">
          <h1 className="decision-title" data-record={id ? true : undefined}>{id ? ui("评测记录", "Evaluation record", "評測記錄", "평가 기록", "評価履歴") : ui("换模评测", "Evaluate upgrade", "換模評測", "모델 교체 평가", "モデル切替の評価")}</h1>
          <nav aria-label={ui("评测工具", "Evaluation tools", "評測工具", "평가 도구", "評価ツール")}>
            <Link href="/benchmarks"><StudioIcon name="test" size={16}/>{ui("全部评测", "All evaluations", "全部評測", "전체 평가", "すべての評価")}</Link>
            <Link href="/benchmarks/upgrade/portable"><StudioIcon name="restore" size={16}/>{ui("恢复归档", "Restore archive", "復原歸檔", "보관 파일 복원", "アーカイブを復元")}</Link>
            <a href="#experience"><StudioIcon name="chat" size={16}/>{ui("体验反馈", "Feedback", "體驗反饋", "피드백", "フィードバック")}</a>
            {id && <Link className="studio-primary" href="/benchmarks/upgrade"><StudioIcon name="plus" size={16}/>{ui("新建评测", "New comparison", "新建評測", "새 평가", "新規評価")}</Link>}
          </nav>
        </header>
        {id && <UpgradeHistory key={id} locale={locale} entry={entry} />}
        {id ? <FrozenUpgrade key={formKey} id={id} resume={resume} entry={entry} onReport={setReport} /> : <PlanForm key={formKey} entry={entry} showExample={showExample} />}
        <ResponsePanel key={"response-"+formKey} />
        <SamplingPanel key={"sampling-"+formKey} />
        {!id && <StabilityFeedback locale={locale} />}
        <ToolPanel key={"tools-"+formKey} />
        <section className="space-y-2 pt-4" id="experience" aria-label={ui("体验反馈", "Feedback", "體驗反饋", "피드백", "フィードバック")}><FirstUseNotes detail={id && report?.session.id===id ? report : null} /></section>
      </main>
    </div>
  );
}
