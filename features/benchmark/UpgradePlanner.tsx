"use client";
import { useLocale, useInterfaceText } from "@/components/layout/LocaleProvider";
import { JudgementSetup } from "./PrivateJudgement";
import { judgementProblem, type JudgementRule } from "./private-judgement";
import { PrivateScopeEditor } from "./PrivateScope";
import { LanguageFields } from "./LanguageReview";
import { UserManagedEndpointControl } from "./UserManagedEndpointControl";
import { notifyEvaluationTargetsChanged } from "./use-evaluation-targets";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getPersonalCases, UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import type { AgentBenchmarkPromptSet, AgentTarget } from "@/lib/agent/types";
import {
  parseUpgradePack,
  rebuildUpgradePlan,
  seenGroupIds,
  previewMaterialDigests,
  type MaterialDigest,
  type SeenGroup,
  type UpgradePack,
  type UpgradePlan,
  type UpgradePlanInput,
} from "./upgrade-planner";
import { regressionRequest, RegressionOriginals } from "./UpgradeRegressionControl";
import { sameUpgradeScope, type RegressionEntry } from "./upgrade-regression-types";
import { readPersonalImport } from "./upgrade-import";
import type { ReturnDraft } from "./reuse-upgrade";
import { choiceDescription } from "./personal-decision";
import { ContextCheck, useContextPlanning } from "./ContextCheck";
import { sameSelection, type Sizing } from "./context-plan";
import { WorksheetRevision } from "./WorksheetRevision";
import { fullRevision, revisionSummary } from "./worksheet-revision";
import { isPrivateReturnTask } from "./return-material";
import { PreviousSample } from "./RetestCoverage";
import { UpgradeFirstRun } from "./UpgradeFirstRun";
import { PublicPackPicker } from "./PublicPackPicker";
import { StarterPicker } from "./StarterPicker";
import { CaptureDesk } from "./CaptureDesk";
import { ExtractionDraft } from "./ExtractionDraft";
import { readLocalTaskFile, TaskInputError, type TaskFormat } from "./task-input";
import { UpgradePaste } from "./UpgradePaste";
import { parallelDemoPacks, upgradePlannerPresets } from "./upgrade-planner-presets";

const fieldStyle = "mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white";
function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm text-slate-300">
      {title}
      {children}
    </label>
  );
}
function presetName(label: string, ui: ReturnType<typeof useInterfaceText>) {
  const names: Record<string, () => string> = {
    "中文金额抽取 · 自拟示例": () => ui(label, "Receipt totals · Chinese", "中文金額擷取 · 自擬範例", "영수증 금액 추출 · 중국어", "領収金額の抽出 · 中国語"),
    "给熟人回消息 · 自拟示例": () => ui(label, "Personal replies · Chinese", "回覆熟人訊息 · 自擬範例", "지인에게 답장 · 중국어", "知人への返信 · 中国語"),
    "同材料位置对照 · 12 段 / 篇": () => ui(label, "Matched locations · Chinese · 12 paragraphs", "同材料位置對照 · 12 段 / 篇", "위치 비교 · 중국어 · 12단락", "位置の比較 · 中国語 · 12段落"),
    "同材料位置对照 · 160 段 / 篇": () => ui(label, "Matched locations · Chinese · 160 paragraphs", "同材料位置對照 · 160 段 / 篇", "위치 비교 · 중국어 · 160단락", "位置の比較 · 中国語 · 160段落"),
    "长文逐字引用 · 12 段 / 篇": () => ui(label, "Exact quotes · Chinese · 12 paragraphs", "長文逐字引用 · 12 段 / 篇", "원문 인용 · 중국어 · 12단락", "原文引用 · 中国語 · 12段落"),
    "长文逐字引用 · 160 段 / 篇": () => ui(label, "Exact quotes · Chinese · 160 paragraphs", "長文逐字引用 · 160 段 / 篇", "원문 인용 · 중국어 · 160단락", "原文引用 · 中国語 · 160段落"),
  };
  return Object.hasOwn(names, label) ? names[label]() : label;
}

function downloadExample() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(upgradePlannerPresets[1], null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "local-llm-task-pack.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function UpgradePlanner({
  settings,
  onContextSettings,
  draft,
  suggestedCandidate,
  entrySource,
  thinkingMode = "standard",
  catalogLoaded,
  showExample,
  targets,
  promptSets,
  onChange,
  isEnglish = false,
}: {
  settings: import("./upgrade-session").UpgradeSettings;
  onContextSettings?: (next: import("./upgrade-session").UpgradeSettings) => void;
  showExample?: boolean;
  draft?: ReturnDraft | null;
  suggestedCandidate?: string;
  entrySource?: UpgradePlanInput["entrySource"];
  catalogLoaded?: boolean;
  thinkingMode?: "thinking" | "standard";
  targets: AgentTarget[];
  promptSets: AgentBenchmarkPromptSet[];
  onChange: (plan: UpgradePlan | null, variants: Record<string,string>, destinations: Record<string,string>, contextBlocked: boolean) => void;
  isEnglish?: boolean;
}) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const local = useMemo(() => targets.filter((x) => x.execution === "local"), [targets]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [baseline, setBaseline] = useState(draft?.baselineId ?? "");
  // A manual change, including clearing the menu, wins over late catalog reads.
  const [manualCandidate, setCandidate] = useState<string>();
  const conflict = !!suggestedCandidate && suggestedCandidate === baseline;
  const candidate = manualCandidate ?? (conflict ? "" : suggestedCandidate ?? "");
  const [revision, setRevision] = useState<UpgradePack | null>(null);
  const [allowPartial, setAllowPartial] = useState<UpgradePlan | null>(null);
  const [catalog, setCatalog] = useState<RegressionEntry[] | null>(null);
  const [seen, setSeen] = useState<SeenGroup[]>([]);
  const [destinations, setDestinations] = useState<Record<string,string>>({});
  const [editingOther, setEditing] = useState(false);
  const [building, setBuilding] = useState(false);
  const editing = editingOther || building;
  const [variants, setVariants] = useState<Record<string,string>>({});
  const [verifiedTargets, setVerifiedTargets] = useState<AgentTarget[] | null>(null);
  const [project, setProject] = useState(draft?.pack.scope.projectId ?? "我的项目");
  const [series, setSeries] = useState<string | null>(null);
  // The draft owns the edits. Avoid mounting hundreds of hidden controls and
  // prompts until their respective sections are opened.
  const [showEditor, setShowEditor] = useState(false);
  const [showRows, setShowRows] = useState(false);
  const [fresh, setFresh] = useState(false);
  const [fileSeries, setFileSeries] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [reloadLibrary, setReloadLibrary] = useState(0);
  useEffect(() => {
    // Discovery can add or replace an endpoint, even when its public ID stays the same.
    // useEvaluationTargets replaces this array only after a successful catalog read.
    if (!targets.length) return;
    const ctrl = new AbortController();
    regressionRequest(undefined, ctrl.signal)
      .then((data) => {
        if (!ctrl.signal.aborted) {
          setCatalog(data.regressions ?? []);
          setSeen(data.seen ?? []);
          setDestinations(data.destinations ?? {});
          setVariants(data.variants ?? {});
          setVerifiedTargets(targets);
          setCatalogError("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) {
          setCatalog(null);
          setCatalogError(e.message);
        }
      });
    return () => ctrl.abort();
  }, [reloadLibrary, targets]);
  const [packChoice, setPackChoice] = useState(draft ? "history" : "preset-0");
  const [publicChoice,setPublicChoice] = useState<{pack:UpgradePack;lineage:string} | null>(null);
  const [uploaded, setUploaded] = useState<UpgradePack | null>(null);
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const fileRequest = useRef(0);
  const selectionVersion=useRef(0);
  function beginSelection(){
    const version=++selectionVersion.current;
    return ()=>version===selectionVersion.current;
  }
  const [changes, setChanges] = useState<Record<string, { critical?: boolean; stratum?: string; language?:import("./task-language").TaskLanguage }>>({});
  const [mode, setMode] = useState<UpgradePlanInput["mode"]>(draft?.mode ?? "quick");
  const [subset, setSubset] = useState<UpgradePlanInput["subset"]>(draft?.subset ?? "development");
  const [budgetKind, setBudgetKind] = useState<"calls" | "minutes">(draft?.budget.kind ?? "calls");
  const [calls, setCalls] = useState(draft?.budget.kind === "calls" ? String(draft.budget.calls) : "10");
  const [minutes, setMinutes] = useState(draft?.budget.kind === "minutes" ? String(draft.budget.minutes) : "5");
  const [seconds, setSeconds] = useState(draft?.budget.kind === "minutes" ? String(draft.budget.secondsPerCall) : "12");
  const [holdout, setHoldout] = useState(String(draft?.holdoutPercent ?? 25));
  const [rounds, setRounds] = useState(String(draft?.rounds ?? 1));
  const [seed, setSeed] = useState(draft?.seed ?? "local-lab-1");

  const savedPacks = useMemo(() => promptSets.filter((s) => getPersonalCases(s)?.length), [promptSets]);
  const [privateScope, setPrivateScope] = useState<{source: UpgradePack; value: UpgradePack}>();
  const [judgementDraft, setJudgementDraft] = useState<JudgementRule[]>();
  const { pack: sourcePack, packError } = useMemo((): { pack?: UpgradePack; packError?: string } => {
    try {
      if (packChoice === "history" && draft) return { pack: revision ?? draft.pack };
      if (packChoice === "public") return { pack:publicChoice?.pack };
      if (packChoice === "file") return { pack: uploaded ?? undefined };
      const example = parallelDemoPacks.find(row => row.id === packChoice);
      if (example) return { pack: example.pack };
      if (packChoice.startsWith("saved:")) {
        const saved = savedPacks.find((x) => x.id === packChoice.slice(6));
        if (!saved) throw new Error("原题包版本不存在，请重新选择。");
        return {
          pack: parseUpgradePack({
            label: saved.label,
            sourcePackId: saved.id,
            cases: getPersonalCases(saved),
          }),
        };
      }
      return { pack: upgradePlannerPresets[Number(packChoice.slice(7))] };
    } catch (error) {
      return { packError: String(error instanceof Error ? error.message : error) };
    }
  }, [packChoice, savedPacks, uploaded, draft, publicChoice, revision]);
  const pack = privateScope && privateScope.source === sourcePack ? privateScope.value : sourcePack;
  const publicCases = pack?.cases.filter(row => row.choiceRule) ?? [];
  const onlyPublic = !!pack && publicCases.length === pack.cases.length;
  const rules = onlyPublic ? undefined : judgementDraft ?? (packChoice === "history" ? draft?.prior.plan.input.judgement?.rules : undefined);
  const lineageId = series ?? (packChoice === "history" && draft ? draft.pack.scope.lineageId : packChoice === "file" ? fileSeries : packChoice === "public" && publicChoice ? publicChoice.lineage : packChoice);
  const scope = useMemo(() => ({projectId:project.trim(),lineageId:lineageId.trim()}), [project,lineageId]);
  const [checked, setChecked] = useState<{
    pack: UpgradePack; projectId: string; rows: MaterialDigest[]; error?: string;
  } | null>(null);
  const checkMaterials = seen.some(row => row.scope.projectId === scope.projectId && row.materialDigest);
  useEffect(() => {
    const projectId = scope.projectId;
    if (!pack || !checkMaterials || !projectId) return;
    let current = true;
    previewMaterialDigests(projectId, pack.cases).then(
      rows => { if (current) setChecked({ pack, projectId, rows }); },
      () => { if (current) setChecked({ pack, projectId, rows: [], error: "无法核对本项目的已见材料，请刷新后重试。" }); },
    );
    return () => { current = false; };
  }, [pack, scope.projectId, checkMaterials]);
  const matched = checked?.pack === pack && checked?.projectId === scope.projectId ? checked : null;
  const owned = useMemo(() => catalog?.filter(entry=>sameUpgradeScope(entry.scope,scope)) ?? [], [catalog,scope]);
  const unassigned = catalog?.filter(entry=>!entry.scope) ?? [];
  const pool = useMemo(() => pack && ({
    ...pack,
    scope,
    cases: pack.cases.map((row) => ({
      ...row,
      ...(packChoice === "file" && !fresh && !row.previousRun && {previousRun: {holdout:false}}),
      ...(Object.hasOwn(changes, row.caseId) ? changes[row.caseId] : {}),
    })),
  }), [pack, scope, packChoice, fresh, changes]);
  const full = useMemo(() => {
    if (!draft || !pool || !catalog || editing) return null;
    try { return fullRevision(draft, pool, catalog, Number(rounds)); }
    catch { return null; } // Show the actual planner error with the selected settings below.
  }, [draft, pool, catalog, editing, rounds]);
  const result = useMemo((): { plan: UpgradePlan | null; error?: string } => {
    if (verifiedTargets !== targets || !catalog || editing || reading || fileError || !pool || !baseline || !candidate)
      return { plan: null };
    if (rules?.length && judgementProblem(rules, pool)) return { plan: null };
    if (checkMaterials && !matched) return { plan: null };
    if (checkMaterials && matched?.error) return { plan: null, error: matched.error };
    try {
      if (![baseline, candidate].every((id) => local.some((target) => target.id === id)))
        throw new Error("所选模型已不在目录，请重新选择。");
      return {
        plan: rebuildUpgradePlan(
          {
            input: {
              pack: pool,
              ...(rules?.length && { judgement: {version: 1, rules} }),
              ...(entrySource && { entrySource }),
              ...(draft && { reuseOf: draft.reuseOf }),
              baselineId: baseline,
              candidateId: candidate,
              rounds: Number(rounds),
              seed,
              mode,
              subset,
              holdoutPercent: holdout.trim() ? Number(holdout) : NaN,
              budget:
                budgetKind === "calls"
                  ? { kind: "calls", calls: Number(calls) }
                  : { kind: "minutes", minutes: Number(minutes), secondsPerCall: Number(seconds) },
            },
          },
          catalog,
          seenGroupIds(scope, seen, matched?.rows),
        ),
      };
    } catch (error) {
      return { plan: null, error: error instanceof Error ? error.message : String(error) };
    }
  }, [
    targets,
    verifiedTargets,
    checkMaterials,
    matched,
    scope,
    seen,
    draft,
    entrySource,
    pool,
    rules,
    catalog,
    fileError,
    reading,
    editing,
    baseline,
    candidate,
    local,
    rounds,
    seed,
    mode,
    subset,
    holdout,
    budgetKind,
    calls,
    minutes,
    seconds,
  ]);
  const plan = result.plan;
  const summary = useMemo(() => draft && pool && revisionSummary(draft.prior.plan, pool, plan?.selected ?? []), [draft, pool, plan]);
  const skipped = !!(plan && summary?.skipped.length && subset !== "regression");
  const preview = skipped && allowPartial !== plan ? null : plan;
  const planning = useContextPlanning(plan, settings);
  const { blocked, draft: contextDraft, protect } = planning;
  // Revoke dispatch approval before the next frame, including on paste.
  useLayoutEffect(() => {
    onChange(preview, variants, destinations, blocked);
  }, [onChange, preview, variants, destinations, blocked, protect, contextDraft]);
  function allowResize(option: Sizing) {
    if(!plan || !catalog || !preview || plan.input.budget.kind!=="calls") return false;
    try {
      const input = { ...plan.input, rounds:option.rounds, budget:{kind:"calls",calls:option.calls} };
      const rebuilt = rebuildUpgradePlan({input},catalog,seenGroupIds(scope,seen,matched?.rows));
      return sameSelection(plan,rebuilt,option);
    } catch { return false; }
  }
  function applyResize(option: Sizing) {
    if(!allowResize(option)) return;
    setRounds(String(option.rounds));
    setCalls(String(option.calls));
    document.querySelector<HTMLElement>("#context-check > summary")?.focus();
  }

  function changePack(value: string) {
    setPrivateScope(undefined);
    setJudgementDraft(undefined);
    selectionVersion.current++;
    fileRequest.current++;
    setReading(false);
    setSeries(null);
    setFresh(false);
    setPackChoice(value);
    setChanges({});
    setFileError("");
  }
  async function importFile(file: File | string, mode: TaskFormat = "json", singleSource?: string) {
    selectionVersion.current++;
    const request = ++fileRequest.current;
    setFileError("");
    setReading(true);
    try {
      const input = typeof file === "string" ? { text: file, mode } : await readLocalTaskFile(file, locale);
      if (request !== fileRequest.current) return false;
      const parsed = readPersonalImport(input.text, input.mode, locale, singleSource);
      // Labels, case IDs and order can change without making a worksheet independent.
      const material = parsed.cases.map(row=>JSON.stringify([row.sourceGroupId,row.prompt])).sort();
      const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(material)));
      if (request !== fileRequest.current) return false;
      setFileSeries("json-" + Array.from(new Uint8Array(fingerprint).slice(0,12), byte=>byte.toString(16).padStart(2,"0")).join(""));
      setSeries(null);
      setFresh(false);
      setPrivateScope(undefined);
      setJudgementDraft(undefined);
      setUploaded(parsed);
      setPackChoice("file");
      setChanges({});
      return true;
    } catch (error) {
      if (request === fileRequest.current)
        setFileError(error instanceof TaskInputError ? error.message : ui(
          "导入未完成。请检查浏览器支持和本机访问地址后重试。", "Import failed. Check browser support and the local address, then retry.",
          "匯入失敗。請檢查瀏覽器支援與本機網址後重試。", "가져오지 못했습니다. 브라우저와 로컬 주소를 확인하고 다시 시도하세요.", "読み込めませんでした。ブラウザーとローカルアドレスを確認し、再試行してください。"));
      return false;
    } finally {
      if (request === fileRequest.current) setReading(false);
    }
  }
  async function applyStarter(sample:{pack:UpgradePack;rounds:number;calls:number;seed:string}) {
    if (!(await importFile(JSON.stringify(sample.pack)))) return false;
    setMode("stratified");
    setSubset("all");
    setHoldout("0");
    setRounds(String(sample.rounds));
    setBudgetKind("calls");
    setCalls(String(sample.calls));
    setSeed(sample.seed);
    return true;
  }
  const oldSide = draft ? [draft.prior.plan.baselineId, draft.prior.plan.candidateId].indexOf(baseline) : -1;
  const activeVariant = variants[JSON.stringify([baseline, thinkingMode])];
  const changed = draft && oldSide >= 0 && activeVariant && activeVariant !== draft.prior.identities[oldSide].variantKey;
  const retired = owned.filter(r => !r.active && pool?.cases.some(c => c.scenario === r.item.scenario));
  const previouslyRun = draft?.prior.plan.totalCalls ?? 0;
  const delta = plan ? plan.totalCalls - previouslyRun : 0;
  const canSwap = baseline !== candidate &&
    local.some(target => target.id === baseline) && local.some(target => target.id === candidate);
  return (
    <>
    {!draft && <UpgradeFirstRun locale={locale} isEnglish={isEnglish} localCount={catalogLoaded === false ? undefined : local.length} refreshKey={refreshKey} showExample={showExample} onReplay={prompt=>void importFile(JSON.stringify({label:"离线示例复测",cases:[{
      caseId:"replay",source:"离线示例",sourceGroupId:"offline-v1",scenario:"日常任务",prompt,previousRun:{holdout:false},
    }]}))} />}
    <CaptureDesk />
    <section onChangeCapture={e=>{
      if (!(e.target as HTMLElement).closest("[data-public-picker]")) selectionVersion.current++;
    }} id="upgrade-plan" aria-label={ui("选题方案", "Question plan", "選題方案", "문제 선택 계획", "出題計画")} className="plan-panel up-plan space-y-4">
      <div className="up-toolbar">
        <h2 className="step-title"><span>1</span>{ui("选择模型", "Choose models", "選擇模型", "모델 선택", "モデルを選択")}</h2>
        <a className="up-advance" href="#upgrade-tasks">
          {canSwap ? ui("核对任务", "Review tasks", "核對任務", "문제 확인", "課題を確認") : ui("先准备任务", "Prepare tasks first", "先準備任務", "먼저 문제 준비", "先に課題を準備")} ↓
        </a>
      </div>
      {conflict && manualCandidate === undefined && <p role="status" className="text-sm text-amber-100">
        {ui("带入的候选与基线相同，请手动选择两份不同配置。", "The suggested candidate matches the baseline. Choose two different configurations.", "帶入的候選與基線相同，請手動選擇兩份不同設定。", "후보와 기준이 같습니다. 서로 다른 두 구성을 선택하세요.", "候補が基準と同じです。異なる2つの設定を選択してください。")}
      </p>}
      {draft && <div className="space-y-1 break-words text-sm">
        <p className="break-all text-slate-300"><bdi>{scope.projectId}</bdi> / <bdi>{scope.lineageId}</bdi></p>
        <p>{ui("上次选择", "Previous decision", "上次選擇", "이전 선택", "前回の選択")} · <bdi>{choiceDescription(draft.choice, draft.prior.identities[0].requestedModel, draft.prior.identities[1].requestedModel, isEnglish, locale)}</bdi></p>
        {!draft.baselineId && <p className="text-amber-100">{ui("请手动选择这次的当前模型。", "Select your baseline for this comparison.", "請手動選擇這次的當前模型。", "현재 모델을 직접 선택하세요.", "現在のモデルを手動で選択してください。")}</p>}
        {baseline && catalogLoaded && !local.some(r => r.id === baseline) &&
          <p role="alert" className="text-amber-100">{ui("原模型已不可用。请恢复本地服务或手动选择当前模型。", "The previous model is unavailable. Restore the service or choose a baseline.", "原模型已不可用。請復原本地服務或手動選擇當前模型。", "이전 모델을 사용할 수 없습니다. 로컬 서비스를 복구하거나 현재 모델을 선택하세요.", "以前のモデルが利用できません。ローカルサービスを復旧するか、現在のモデルを手動で選択してください。")}</p>}
        {changed && <p role="alert" className="text-amber-100">{ui("同名模型的配置已变化，保存后请重新核对。", "The configuration changed under the same model name. Check the saved baseline before running.", "同名模型的設定已變化，儲存後請重新核對。", "동일한 이름의 모델 구성이 변경되었습니다. 저장 후 다시 확인하세요.", "同名モデルの設定が変更されました。保存後に再確認してください。")}</p>}
      </div>}
      <UserManagedEndpointControl isEnglish={isEnglish} picker />
      <div className="up-configuration flex flex-wrap items-center gap-3 text-sm">
        <span className="text-slate-400">{catalogLoaded === false ? ui("正在检查本机服务…", "Checking local servers…", "正在檢查本機服務…", "로컬 서비스 확인 중…", "ローカルサービスを確認中…") : <>{ui("本机配置", "Local configurations", "本機設定", "로컬 구성", "ローカル設定")} · {local.length}</>}</span>
        <button type="button" className="text-cyan-200 hover:underline" onClick={() => {
          setVerifiedTargets(null);
          setRefreshKey(key => key + 1);
          notifyEvaluationTargetsChanged();
        }}>{ui("重新检查本机", "Check again", "重新檢查本機", "다시 확인", "再確認")}</button>
        {canSwap && (
          <button type="button" className="text-cyan-200 hover:underline" onClick={() => {
            setBaseline(candidate);
            setCandidate(baseline);
          }}>{ui("交换当前与候选", "Swap baseline and candidate", "交換當前與候選", "현재 모델과 후보 교환", "現在のモデルと候補を入れ替え")}</button>
        )}
      </div>
      {catalogLoaded !== false && local.length < 2 && (
        <p role="status" className="text-sm text-slate-300">
          {local.length === 0
            ? ui("连接本机推理服务后即可选择模型。也可以先导入任务包。", "Connect a local service to choose models. You can import a task pack now.", "連線本機推理服務後即可選擇模型。也可以先匯入任務包。", "로컬 추론 서비스를 연결하면 모델을 선택할 수 있습니다. 문제를 먼저 가져와도 됩니다.", "ローカル推論サービスに接続するとモデルを選べます。先に問題セットを読み込むこともできます。")
            : ui("还需要一份对照配置。在原服务中添加模型后刷新，或连接另一项服务。", "Add another model to the service and refresh, or connect a second service.", "還需要一份對照設定。在原服務中添加模型後重新整理，或連線另一項服務。", "비교할 구성이 하나 더 필요합니다. 기존 서비스에 모델을 추가하고 새로고침하거나 다른 서비스를 연결하세요.", "比較用にもう1件の設定が必要です。現在のサービスにモデルを追加して更新するか、別のサービスに接続してください。")}
        </p>
      )}
      <div className={local.length || baseline || candidate ? "grid gap-3 sm:grid-cols-2" : "hidden"}>
        {(
          [
            [ui("当前模型", "Baseline model", "當前模型", "현재 모델", "現在のモデル"), baseline, setBaseline, candidate, local.length === 0],
            [ui("候选模型", "Candidate model", "候選模型", "후보 모델", "候補モデル"), candidate, setCandidate, baseline, local.length < 2],
          ] as const
        ).map(([label, id, update, otherId, disabled]) => (
          <Field key={label} title={label}>
            <select data-model-choice className={fieldStyle} value={id} disabled={disabled && !id} onChange={(e) => update(e.target.value)}>
              <option value="">{disabled && !id
                ? ui("等待可用配置", "Waiting for a configuration", "等待可用設定", "사용 가능한 구성 대기 중", "利用可能な設定を待機中")
                : ui("选择本地配置", "Choose a local configuration", "選擇本地設定", "로컬 구성 선택", "ローカル設定を選択")}</option>
              {id && !local.some((x) => x.id === id) && (
                <option value={id} disabled>
                  {id} · {ui("当前不可用", "unavailable", "當前不可用", "사용 불가", "利用不可")}
                </option>
              )}
              {local.map((target) => (
                <option key={target.id} value={target.id} disabled={target.id === otherId}>
                  {target.label} · {target.runtimeOwnership === "user-managed" ? target.providerLabel : target.id}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      <div className="up-toolbar border-t border-white/10 pt-5" id="upgrade-tasks" tabIndex={-1}>
        <h2 className="step-title"><span>2</span>{ui("选择任务", "Choose tasks", "選擇任務", "문제 선택", "課題を選択")}</h2>
        <div className="up-actions">
          {pool && !editing && <span className="up-note">{ui(`题包共 ${pool.cases.length} 题`, `${pool.cases.length} tasks in pack`, `題組共 ${pool.cases.length} 題`, `총 ${pool.cases.length}문제`, `全${pool.cases.length}問`)}</span>}
          {preview && <a className="up-advance" href="#upgrade-review">{ui("核对设置", "Review settings", "核對設定", "설정 확인", "設定を確認")} ↓</a>}
        </div>
      </div>
      {draft && pack ? <>
        <WorksheetRevision english={isEnglish} pack={Object.keys(changes).length ? pool ?? pack : pack} original={draft.pack} setEditing={setEditing}
          onChange={next => { setRevision(next); setChanges({}); }} />
        {summary && !editing && <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm" aria-live="polite">
          <p>{ui("题单变动", "Worksheet changes", "題單變動", "문제 목록 변경", "問題一覧の変更")} · {ui("新增", "Added", "新增", "추가", "追加")} {summary.added.length} · {ui("修改", "Edited", "修改", "수정", "変更")} {summary.changed.length} · {ui("移除", "Removed", "移除", "제거", "削除")} {summary.removed.length}</p>
          {full && <p>{ui("本次旧错", "Failures to retest", "本次舊錯", "이전 오답", "過去の誤答")} {full.failures} · {ui("已停用", "Disabled", "已停用", "비활성화", "無効化済み")} {retired.length} · {ui("上次计划", "Last plan", "上次計劃", "이전 계획", "前回の計画")} {previouslyRun} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")} · {ui("本次全测", "All tasks", "本次全測", "이번 전체 평가", "今回の全問評価")} {full.calls} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")}</p>}
          {plan && <p>{ui("当前抽样", "Current sample", "當前抽樣", "현재 샘플", "今回の抽出")} {plan.totalCalls} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")} ({delta > 0 ? "+" : ""}{delta}) · {ui("共同私题", "Matching personal tasks", "共同私題", "공통 개인 문제", "共通の個人課題")} {summary.common} · {ui("新私题", "Unseen personal tasks", "新私題", "새 개인 문제", "新しい個人課題")} {plan.selected.filter(r => !r.regressionId && isPrivateReturnTask(r) && !r.previousRun && !plan.input.reviewedSources?.includes(r.sourceGroupId)).length} · {ui("公开题", "Public tasks", "公開題", "공개 문제", "公開課題")} {plan.selected.filter(r => r.choiceRule).length}</p>}
          {plan && <PreviousSample locale={locale} prior={draft.prior.plan} current={plan} />}
          {plan && !summary.common && <p className="text-amber-100">{ui("未选中可比的共同私题。仅沿用系列，无法核实两轮复用。", "No matching personal tasks selected. Only the series carries over.", "未選中可比的共同私題。僅沿用系列，無法覈實兩輪復用。", "공통 개인 문제가 선택되지 않았습니다. 시리즈만 재사용하며 두 평가의 재사용 여부를 검증할 수 없습니다.", "比較可能な共通の個人課題が未選択です。シリーズのみ引き継ぎ、2回の再利用を検証できません。")}</p>}
          {skipped && <p className="text-amber-100">{ui("当前抽样未覆盖全部改动。可选择全测，或确认跳过以下题目。", "Some changes are outside this sample. Budget for all tasks or confirm the exclusions.", "當前抽樣未覆蓋全部改動。可選擇全測，或確認跳過以下題目。", "일부 변경 사항이 샘플에서 제외됩니다. 전체 평가를 선택하거나 다음 문제를 건너뛸지 확인하세요.", "一部の変更が抽出対象外です。全問を評価するか、以下の課題をスキップするか確認してください。")}</p>}
          {skipped && <ul className="list-disc pl-5">{pack.cases.filter(r => summary.skipped.includes(r.caseId)).slice(0, 5).map(row =>
            <li key={row.caseId} className="break-words"><bdi>{row.prompt.slice(0, 100)}</bdi></li>)}</ul>}
          {skipped && <label className="block text-amber-100">
            <input type="checkbox" checked={allowPartial === plan} onChange={e => setAllowPartial(e.target.checked ? plan : null)} /> {ui("仍按当前抽样，跳过新增或修改的题目", "Keep this sample and skip new or edited tasks", "仍按當前抽樣，跳過新增或修改的題目", "현재 샘플을 유지하고 추가 또는 수정된 문제 건너뛰기", "現在の抽出を維持し、新規・変更課題をスキップ")} · {summary.skipped.length}
          </label>}
          {subset === "regression" && <p>{ui("本次仅复测旧错，其他题保存在新题包中。", "Only failures will run. Other tasks remain in the saved worksheet.", "本次僅復測舊錯，其他題儲存在新題包中。", "이전 오답만 다시 평가합니다. 나머지는 새 문제 묶음에 저장됩니다.", "今回は過去の誤答のみ再評価します。他の課題は新しいセットに保存されます。")}</p>}
          {full && (!plan || plan.totalCalls !== full.calls || subset === "regression") && <div className="flex flex-wrap gap-4 text-cyan-200">
            {!!full.failures && subset !== "regression" && <button type="button" className="underline" onClick={() => { setMode("stratified"); setSubset("regression"); }}>
              {ui("仅复测旧错", "Retest failures only", "僅復測舊錯", "이전 오답만 재평가", "過去の誤答のみ再評価")} · {full.failures * 2 * Number(rounds)} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")}
            </button>}
            {full.count <= 256 && <button type="button" className="underline" onClick={() => {
              setMode("stratified"); setSubset("all"); setBudgetKind("calls"); setCalls(String(full.calls));
            }}>{ui("按全部题目设置预算", "Budget for all tasks", "按全部題目設定預算", "전체 문제 기준 예산 설정", "全問分の予算を設定")} · {full.calls} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")}</button>}
          </div>}
        </div>}
      </> : <>
      <StarterPicker catalogReady={catalogLoaded !== false} blocked={editing || reading} apply={applyStarter}/>
      <ExtractionDraft busy={editingOther || reading} editing={setBuilding}
        apply={pack=>applyStarter({pack,rounds:1,calls:2*pack.cases.length,seed:"extract-v1"})}/>
      <div className="up-pack grid gap-3 sm:grid-cols-2">
        <Field title={ui("任务包", "Task pack", "任務包", "문제 묶음", "問題セット")}>
          <select className={fieldStyle} value={packChoice} disabled={building || reading} onChange={(e) => changePack(e.target.value)}>
            {upgradePlannerPresets.map((p, i) => (
              <option key={i} value={`preset-${i}`}>
                {presetName(p.label, ui)}
              </option>
            ))}
            <optgroup label={ui("多语种练习 · 每种 3 题", "Offline language demos · 3 tasks each", "多語種練習 · 每種 3 題", "다국어 연습 · 언어당 3문제", "多言語練習 · 各言語3問")}>
              {parallelDemoPacks.map(({id, language, pack}) => (
                <option key={id} value={id} lang={language} dir="auto">{pack.cases[0].scenario} · {ui("示例", "Demo", "範例", "예시", "例")}</option>
              ))}
            </optgroup>
            {savedPacks.map((p) => (
              <option key={p.id} value={`saved:${p.id}`}>
                {p.label} · {p.id.slice(-8)}
              </option>
            ))}
            {publicChoice && <option value="public">{publicChoice.pack.label} · {publicChoice.pack.cases.length} {ui("题", "tasks", "題", "문제", "問")}</option>}
            {uploaded && <option value="file">{uploaded.label === "我的任务" ? ui("我的任务","My tasks","我的任務","내 문제","自分の課題") : uploaded.label} · {uploaded.cases.length} {ui("题", "cases", "題", "문제", "問")}</option>}
          </select>
        </Field>
        <LocalFilePicker
          label={ui("从本机导入 JSON 题包", "Import a local JSON pack", "從本機匯入 JSON 題包", "로컬 JSON 문제 묶음 가져오기", "ローカルの JSON 問題セットを読み込む")}
          hint="CSV · TSV · TXT · JSONL · ≤ 1 MiB"
          accept=".csv,.tsv,.txt,.jsonl,.ndjson,.json,application/json"
          className="w-full self-end"
          disabled={editing || reading}
          onFiles={files => importFile(files[0])}
        />
      </div>
      <div className="up-sources">
        <UpgradePaste apply={importFile} editing={setEditing} busy={reading || building} />
        <PublicPackPicker project={scope.projectId}
          comparison={{targets:[baseline,candidate],settings,rounds:Number(rounds),budgetUnit:budgetKind,secondsPerCall:budgetKind==="minutes"?Number(seconds):null,budget:Number(budgetKind==="calls"?calls:minutes)}}
          beginSelection={beginSelection} english={isEnglish} blocked={editing || reading} apply={(next,lineage,drawSeed)=>{
          changePack("public");
          setPublicChoice({pack:next,lineage});
          setSeed(drawSeed);
          setSubset("development");
          setMode(next.cases.length>5?"stratified":"quick");
          setBudgetKind("calls");
          setRounds("1");
          setCalls(String(next.cases.length*2));
        }} />
      </div>
      {sourcePack && pack && pool && !editing && !reading && !fileError && sourcePack.cases.some(c => !c.choiceRule) && <>
        <PrivateScopeEditor source={sourcePack} pack={pack} onChange={value => setPrivateScope({source: sourcePack, value})} />
        {!onlyPublic && <JudgementSetup pack={pool} prior={draft?.prior.plan} rules={rules ?? []} onChange={setJudgementDraft} />}
      </>}
      <button type="button" className="text-xs text-cyan-300 underline" onClick={downloadExample}>
        {ui("下载可编辑的 JSON 示例", "Download an editable JSON example", "下載可編輯的 JSON 示例", "편집 가능한 JSON 예제 다운로드", "編集用の JSON サンプルをダウンロード")}
      </button>
      {publicCases.length > 0 && <div data-public-preview className="space-y-2 rounded-lg bg-cyan-400/5 p-3 text-sm text-slate-200">
        <p>{ui("公开选择题仅按生成的单个选项字母计分。结果供参考，换模建议还需要个人任务。", "Public multiple-choice tasks use single-letter generation. Use personal tasks for a switch decision.", "公開選擇題僅按生成的單個選項字母計分。結果供參考，換模建議還需要個人任務。", "공개 객관식 문제는 생성된 단일 선택 문자만 채점합니다. 참고용이며 교체 권장에는 개인 문제가 필요합니다.", "公開選択問題は出力された1文字のみで採点します。参考用であり、切替の推奨には個人の課題が必要です。")}</p>
        <details>
          <summary className="cursor-pointer text-cyan-200">{ui("预览所选原题", "Preview selected questions", "預覽所選原題", "선택한 원문 미리보기", "選択した原文をプレビュー")} · {publicCases.length}</summary>
          {publicCases.slice(0,4).map(c=><p key={c.caseId} className="mt-3 whitespace-pre-wrap break-words" lang={c.choiceRule?.locale} dir="auto">{c.prompt}</p>)}
          {publicCases.length>4&&<p>{ui("仅预览前 4 题。", "Showing the first 4 questions.", "僅預覽前 4 題。", "처음 4문제만 표시합니다.", "最初の4問のみ表示します。")}</p>}
        </details>
        {onlyPublic && subset==="holdout" && <button type="button" className="underline" onClick={()=>setSubset("development")}>{ui("仅公开题时请切换到开发题", "Use development tasks for public tests", "僅公開題時請切換到開發題", "공개 문제만 있으면 개발용으로 전환하세요", "公開課題のみの場合は開発用に切り替えてください")}</button>}
      </div>}
      {packChoice.startsWith("parallel-v1-") && pack && (
        <div className="space-y-1 rounded-lg border border-cyan-300/25 p-3 text-sm">
          <strong>{ui("多语种练习 · 已见材料", "Language demo · previously seen", "多語種練習 · 已見材料", "다국어 연습 · 기존 자료", "多言語練習 · 既出資料")}</strong>
          <p>{ui("三道自拟题的平行译文，仅用于检查格式和基本理解，不计入新留出。", "Three translated examples to check format and comprehension. Excluded from new holdouts.", "三道自擬題的平行譯文，僅用於檢查格式和基本理解，不計入新留出。", "직접 만든 문제 3개의 병렬 번역입니다. 형식과 기본 이해력 점검용이며 새 검증 자료에 포함되지 않습니다.", "独自の3問の対訳です。形式と基本的な理解の確認用で、新規検証用には含みません。")}</p>
          {subset === "holdout" && <button type="button" className="underline" onClick={() => setSubset("development")}>
            {ui("切换到开发题", "Use development tasks", "切換到開發題", "개발용으로 전환", "開発用に切り替え")}
          </button>}
          <details>
            <summary className="cursor-pointer">{ui("查看练习题", "Preview tasks", "檢視練習題", "연습 문제 보기", "練習問題を見る")}</summary>
            {pack.cases.map(row => <p key={row.caseId} dir="auto" className="mt-2">{row.prompt}</p>)}
          </details>
        </div>
      )}
      {building && <p role="status">{ui("请先采用或清空抽取题草稿。","Apply or clear your extraction draft first.","請先套用或清空擷取題草稿。","먼저 추출 문제 초안을 적용하거나 지우세요.","先に抽出課題の下書きを適用または消去してください。")}</p>}
      {editingOther && <p role="status">{ui("请先导入或清空已粘贴的题目。", "Import or clear the pasted tasks to continue.", "請先匯入或清空已貼上的題目。", "붙여넣은 문제를 먼저 가져오거나 지우세요.", "貼り付けた課題を先に読み込むか、削除してください。")}</p>}
      <details className="rounded-xl border border-cyan-400/20 p-3 text-sm">
        <summary className="cursor-pointer break-all text-cyan-100">
          {ui("复测范围", "Retest scope", "復測範圍", "재평가 범위", "再評価範囲")} · {scope.projectId === "我的项目" ? ui("我的项目", "My project", "我的專案", "내 프로젝트", "自分のプロジェクト") : scope.projectId} / {series === null && packChoice.startsWith("preset-") && pack ? presetName(pack.label, ui) : packChoice.startsWith("parallel-v1-") && series === null ? pack?.label : scope.lineageId} · {owned.filter(r=>r.active).length} {ui("条已启用错例", "active failures", "條已啓用錯例", "개 활성 오답", "件の有効な誤答")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field title={ui("本地项目", "Local project", "本地項目", "로컬 프로젝트", "ローカルプロジェクト")}>
            <input className={fieldStyle} value={project} maxLength={256} onChange={e=>setProject(e.target.value)} />
          </Field>
          <Field title={ui("题包系列（沿用时保持不变）", "Pack lineage (reuse this ID)", "題包系列（沿用時保持不變）", "문제 시리즈(재사용 시 유지)", "問題セットのシリーズ（再利用時は維持）")}>
            <input className={fieldStyle} value={lineageId} maxLength={256} onChange={e=>setSeries(e.target.value)} />
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-300">{ui("自动复测仅限同一项目、系列和场景。已测来源或题目即使更换系列，仍计入已见材料。", "Saved failures return within the same project, pack and scenario. Changing the pack ID does not reset previously tested sources or tasks.", "自動復測僅限同一項目、系列和場景。已測來源或題目即使更換系列，仍計入已見材料。", "같은 프로젝트, 시리즈, 시나리오만 자동 재평가합니다. 다른 시리즈에서도 기존 출처와 문제는 이미 본 자료로 처리합니다.", "自動再評価は同じプロジェクト、シリーズ、場面に限定されます。シリーズを変えても既出の出典や課題は既出のままです。")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Array.from(new Map([...seen, ...(catalog ?? [])].flatMap(r => r.scope ? [[JSON.stringify(r.scope), r.scope] as const] : [])).entries())
            .filter(([, prior])=>!sameUpgradeScope(prior,scope))
            .map(([key,prior])=><button type="button" key={key} className="break-all rounded border border-white/20 px-2 text-xs"
              onClick={()=>{setProject(prior.projectId);setSeries(prior.lineageId);}}>
              {ui("沿用", "Reuse", "沿用", "재사용", "引き継ぎ")} {prior.projectId} / {prior.lineageId}
            </button>)}
        </div>
      </details>
      </>}
      {packChoice === "file" && pack && (
        <div className="rounded-lg border border-amber-400/30 p-3 text-sm text-amber-100">
          {pack.cases.some(row=>row.previousRun) && <p>{ui("原答卷中的材料只做复测，不再计入新留出。", "Previously tested material counts only toward retests.", "原答卷中的材料只做復測，不再計入新留出。", "기존 답변 자료는 재평가에만 사용하며 새 검증 자료에는 포함하지 않습니다.", "元の回答に含まれた資料は再評価専用で、新規検証用には含みません。")}</p>}
          {pack.cases.some(row=>!row.previousRun) && <label>
            <input type="checkbox" checked={fresh} onChange={e=>setFresh(e.target.checked)}/> {ui("确认这份文件中的无标记材料此前未用于评测", "I confirm that unmarked material in this file has never been tested.", "確認這份檔案中的無標記材料此前未用於評測", "이 파일에서 표시 없는 자료는 이전 평가에 사용하지 않았음을 확인합니다", "ファイル内の未分類資料が過去の評価で未使用であることを確認しました")}
            <span className="block text-xs">{ui("未确认时按已见材料处理。同项目已记录的来源或题面不能通过勾选变为新留出。", "Unconfirmed material counts as seen. Sources or prompts already recorded in this project remain ineligible for a new holdout.", "未確認時按已見材料處理。同項目已記錄的來源或題面不能通過勾選變為新留出。", "미확인 자료는 기존 자료로 처리합니다. 같은 프로젝트의 기존 출처나 문제는 선택해도 새 검증 자료가 되지 않습니다.", "未確認の資料は既出扱いです。同じプロジェクトで記録済みの出典や課題は選択しても新規検証用になりません。")}</span>
          </label>}
        </div>
      )}
      {fileError && (
        <p role="alert" className="text-sm text-rose-200">
          {fileError}{" "}
          <button type="button" className="underline" onClick={() => setFileError("")}>
            {ui("继续使用当前题包", "Keep current pack", "繼續使用當前題包", "현재 문제 묶음 계속 사용", "現在の問題セットを継続")}
          </button>
        </p>
      )}
      {packError && <p role="alert">{packError}</p>}
      <details className="setting-row">
        <summary>{ui("抽样与预算", "Sampling and budget", "抽樣與預算", "샘플링 및 예산", "抽出と予算")} <span>
          {mode === "quick" ? ui("快筛", "Quick screen", "快篩", "빠른 평가", "簡易チェック") : ui("分层", "Stratified", "分層", "층화", "層化")} · {rounds} {ui("轮", rounds === "1" ? "round" : "rounds", "輪", "회", "回")} · {ui("最多", "Up to", "最多", "최대", "最大")} {budgetKind === "calls" ? calls + ui(" 次调用", " calls", " 次呼叫", "회 호출", "回呼び出し") : minutes + ui(" 分钟", " min", " 分鐘", "분", "分")}
        </span></summary>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field title={ui("取题方式", "Sampling method", "取題方式", "추출 방법", "抽出方法")}>
          <select
            className={fieldStyle}
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            <option value="quick">{ui("快筛（最多 5 题）", "Quick screen (up to 5)", "快篩（最多 5 題）", "빠른 평가(최대 5문제)", "簡易チェック（最大5問）")}</option>
            <option value="stratified">{ui("分层选题", "Stratified selection", "分層選題", "층화 추출", "層化抽出")}</option>
          </select>
        </Field>
        <Field title={ui("本次取题范围", "Selection pool", "本次取題範圍", "이번 문제 범위", "今回の出題範囲")}>
          <select
            className={fieldStyle}
            value={subset}
            onChange={(e) => setSubset(e.target.value as typeof subset)}
          >
            {draft && <option value="regression">{ui("仅复测旧错", "Retest failures only", "僅復測舊錯", "이전 오답만 재평가", "過去の誤答のみ再評価")}</option>}
            <option value="development">{ui("仅开发集", "Development only", "僅開發集", "개발용만", "開発用のみ")}</option>
            <option value="holdout">{ui("仅留出集", "Holdout only", "僅留出集", "검증용만", "検証用のみ")}</option>
            <option value="all">{ui("全部（含留出）", "All, including holdout", "全部（含留出）", "전체(검증용 포함)", "すべて（検証用を含む）")}</option>
          </select>
        </Field>
        <Field title={ui("每份配置重复轮次", "Rounds per model", "每份設定重復輪次", "구성별 반복 횟수", "設定ごとの繰り返し回数")}>
          <input
            className={fieldStyle}
            type="number"
            min="1"
            max="10"
            value={rounds}
            onChange={(e) => setRounds(e.target.value)}
          />
        </Field>
        <Field title={ui("按材料分组留出（%）", "Hold out source groups (%)", "按材料分組留出（%）", "자료 그룹별 검증 비율(%)", "資料グループ別の検証用割合（%）")}>
          <input
            className={fieldStyle}
            type="number"
            min="0"
            max="100"
            value={holdout}
            onChange={(e) => setHoldout(e.target.value)}
          />
        </Field>
        <Field title={ui("抽样种子", "Sampling seed", "抽樣種子", "샘플링 시드", "抽出シード")}>
          <input
            className={fieldStyle}
            maxLength={100}
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
        </Field>
        <Field title={ui("预算单位", "Budget by", "預算單位", "예산 단위", "予算の単位")}>
          <select
            className={fieldStyle}
            value={budgetKind}
            onChange={(e) => setBudgetKind(e.target.value as typeof budgetKind)}
          >
            <option value="calls">{ui("模型调用次数", "Model calls", "模型呼叫次數", "모델 호출 횟수", "モデル呼び出し回数")}</option>
            <option value="minutes">{ui("预计运行时间", "Estimated minutes", "預計執行時間", "예상 실행 시간", "実行時間の見積もり")}</option>
          </select>
        </Field>
        {budgetKind === "calls" ? (
          <Field title={ui("调用上限", "Call limit", "呼叫上限", "최대 호출 횟수", "呼び出し上限")}>
            <input
              className={fieldStyle}
              type="number"
              min="1"
              max="5120"
              value={calls}
              onChange={(e) => setCalls(e.target.value)}
            />
          </Field>
        ) : (
          <>
            <Field title={ui("预算分钟数", "Time budget (minutes)", "預算分鐘數", "예산(분)", "時間上限（分）")}>
              <input
                className={fieldStyle}
                type="number"
                min=".01"
                step="any"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
            <Field title={ui("单模型每题预计秒数", "Estimated seconds per model answer", "單模型每題預計秒數", "모델별 문제당 예상 시간(초)", "モデルごとの1問の推定秒数")}>
              <input
                className={fieldStyle}
                type="number"
                min=".01"
                step="any"
                value={seconds}
                onChange={(e) => setSeconds(e.target.value)}
              />
            </Field>
          </>
        )}
      </div>
      {budgetKind === "minutes" && (
        <p className="text-xs text-slate-300">
          {ui("可按试跑结果调整估时。模型加载计入预算，到时不再开始新题。", "Use a pilot to estimate seconds per answer. Cold loading uses wall time. Further samples stop starting at the deadline.", "可按試跑結果調整估時。模型載入計入預算，到時不再開始新題。", "시험 결과를 바탕으로 예상 시간을 조정하세요. 모델 로딩도 포함하며 시간이 지나면 새 문제를 시작하지 않습니다.", "試行結果に応じて時間を調整できます。読み込み時間を含め、上限に達すると新しい課題は開始しません。")}
        </p>
      )}
      </details>
      {pack && !editing && (
        <details open={showEditor} onToggle={e => setShowEditor(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm text-cyan-200" onClick={event => {
            event.preventDefault();
            setShowEditor(open => !open);
          }}>
            {ui("调整分层与关键题", "Edit strata and critical cases", "調整分層與關鍵題", "층화 및 필수 문제 조정", "層と必須課題を編集")} · {pack.cases.length} · {ui("语言与评阅标准", "Languages and rubrics", "語言與評閱標準", "언어 및 검토 기준", "言語と評価基準")}
          </summary>
          {showEditor && <div className="mt-2 max-h-80 space-y-2 overflow-auto">
            {pack.cases.map((row, i) => {
              const edit = Object.hasOwn(changes, row.caseId) ? changes[row.caseId] : undefined;
              return (
                <div
                  key={row.caseId}
                  className="grid gap-2 border-t border-white/10 py-2 text-sm sm:grid-cols-[1fr_130px_80px]"
                >
                  <p className="break-words">
                    {i + 1}. {row.source} · {row.caseId}
                  </p>
                  <input
                    aria-label={ui("分层", "Stratum", "分層", "층화", "層化") + " " + row.caseId}
                    className={fieldStyle}
                    maxLength={120}
                    value={edit?.stratum ?? row.stratum}
                    onChange={(e) => {
                      const stratum = e.target.value;
                      setChanges((prev) => ({ ...prev, [row.caseId]: { ...prev[row.caseId], stratum } }));
                    }}
                  />
                  <label>
                    <input
                      type="checkbox"
                      checked={edit?.critical ?? row.critical}
                      onChange={(e) => {
                        const critical = e.target.checked;
                        setChanges((prev) => ({
                          ...prev,
                          [row.caseId]: { ...prev[row.caseId], critical },
                        }));
                      }}
                    />{" "}
                    {ui("关键题", "Critical", "關鍵題", "필수 문제", "必須課題")}
                  </label>
                  {!row.choiceRule && !row.contextProbe && !row.previousRun?.regressionId && <LanguageFields locale={locale}
                    task={{...row,...edit}} others={pool?.cases??pack.cases} en={isEnglish}
                    onChange={language=>setChanges(prev=>({...prev,[row.caseId]:{...prev[row.caseId],language}}))}
                  />}
                </div>
              );
            })}
          </div>}
        </details>
      )}
      {editing && draft && <p role="status">{ui("请先应用修改或取消编辑。", "Apply or cancel your edit before saving the plan.", "請先應用修改或取消編輯。", "변경 사항을 적용하거나 편집을 취소하세요.", "先に変更を適用するか編集をキャンセルしてください。")}</p>}
      {result.error && (
        <p role="alert" className="text-sm text-amber-200">
          {result.error}
        </p>
      )}
      {catalogError && (
        <p role="alert">
          {ui("错例库读取失败。", "Could not load saved failures. ", "錯例庫讀取失敗。", "오답 기록을 읽지 못했습니다.", "誤答集を読み込めません。")}{catalogError} <button onClick={() => setReloadLibrary((x) => x + 1)}>{ui("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
        </p>
      )}
      {targets.length > 0 && !catalogError && verifiedTargets !== targets && (
        <p role="status" className="text-sm text-cyan-100">{ui("正在核对本机端点与错例库…", "Checking endpoints and saved failures…", "正在核對本機端點與錯例庫…", "로컬 엔드포인트 및 오답 기록 확인 중…", "接続先と誤答集を確認中…")}</p>
      )}
      {unassigned.length > 0 && <details className="rounded-lg border border-amber-300/25 p-3 text-sm">
        <summary className="cursor-pointer text-amber-100">{ui("待确认归属", "Unassigned", "待確認歸屬", "분류 대기", "所属の確認待ち")} · {unassigned.length} {ui("条错例暂不自动复测", "failures excluded from automatic retests", "條錯例暫不自動復測", "개 오답은 자동 재평가에서 일시 제외", "件の誤答は自動再評価を一時停止中")}</summary>
        {unassigned.map(r=><div key={r.id} className="mt-3 space-y-1">
          <p className="break-words">{r.item.scenario} · {r.item.source} · {r.item.prompt}</p>
          <RegressionOriginals locale={locale} isEnglish={isEnglish} id={r.id} />
          <button type="button" disabled={!scope.projectId || !scope.lineageId} className="rounded border px-2" onClick={async()=>{
            try {
              const data = await regressionRequest({action:"assign", id:r.id,scope});
              setCatalog(data.regressions);
              setCatalogError("");
            } catch(e) {setCatalogError(String(e));}
          }}>{ui("确认归入", "Assign to", "確認歸入", "분류 확인", "所属を確定")} {scope.projectId} / {scope.lineageId}</button>
        </div>)}
      </details>}
      {owned.length > 0 && (
        <details className="rounded border border-white/10 p-3 text-sm">
          <summary>{ui("本题包错例库（", "Saved failures (", "本題包錯例庫（", "이 묶음의 오답(", "このセットの誤答集（")}{owned.filter((r) => r.active).length}{ui(" 条启用）", " active)", " 條啓用）", "개 활성)", "件有効）")}</summary>
          {owned.map((r) => (
            <div key={r.id} className="mt-2 flex items-center gap-2">
              <span>
                {r.item.scenario} · {r.item.source} · {r.item.prompt.slice(0, 65)}
              </span>
              <RegressionOriginals locale={locale} isEnglish={isEnglish} id={r.id} />
              <button
                className="rounded border px-2"
                onClick={async () => {
                  try {
                    const data = await regressionRequest({ action: "active", id: r.id, active: !r.active });
                    setCatalog(data.regressions);
                    setCatalogError("");
                  } catch (e) {
                    setCatalogError(String(e));
                  }
                }}
              >
                {r.active ? ui("停用复测", "Disable retest", "停用復測", "재평가 중지", "再評価を無効化") : ui("重新启用", "Enable retest", "重新啓用", "다시 활성화", "再有効化")}
              </button>
            </div>
          ))}
        </details>
      )}
      {plan && (
        <div className="rounded-lg border border-white/15 p-3">
          <p aria-live="polite" className="text-sm font-semibold">
            {plan.selected.length} {ui("题", "cases", "題", "문제", "問")} × 2 {ui("份配置", "models", "份設定", "개 구성", "件の設定")} × {plan.rounds}{" "}
            {ui("轮", "rounds", "輪", "회", "回")} = {plan.totalCalls} {ui("次调用", "calls", "次呼叫", "회 호출", "回の呼び出し")}
          </p>
          <p className="mt-1 text-xs text-slate-300">
            {plan.selected.some((r) => r.regressionId) && (
              <>{ui("复测", "Retest", "復測", "재평가", "再評価")} {plan.selected.filter((r) => r.regressionId).length} {ui("道旧错例", "saved failures", "道舊錯例", "개 이전 오답", "件の過去の誤答")} · </>
            )}
            {ui("已见", "Seen", "已見", "기존 자료", "既出")} {plan.input.reviewedSources?.length ?? 0} {ui("组", "groups", "組", "그룹", "グループ")} · {ui("本次新留出", "New holdout", "本次新留出", "새 검증용", "今回の新規検証用")} {new Set(plan.selected.filter(r=>r.partition==="holdout").map(r=>r.sourceGroupId)).size} {ui("组", "groups", "組", "그룹", "グループ")} ·{" "}
            {ui("选中来源组", "Selected source groups", "選中來源組", "선택된 출처 그룹", "選択した出典グループ")} {plan.sourceCount} ·{" "}
            {ui("题库留出", "Held out in pack", "題庫留出", "문제 은행 검증용", "問題集の検証用")}{" "}
            {plan.population.filter((r) => r.partition === "holdout").length}/{plan.population.length}
            {plan.input.budget.kind === "minutes" &&
              ` · ${ui("预计生成", "Est. generation", "預計生成", "예상 생성량", "生成見込み")} ${Math.ceil(plan.input.budget.secondsPerCall * plan.totalCalls)} s`}
          </p>
          {plan.selected.some((r) => r.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP) && (
            <p className="mt-1 text-xs text-amber-200">
              {ui("旧题包的未知来源共用一组；可在新版题包中补充来源。", "Unknown sources in this legacy pack share one group.", "舊題包的未知來源共用一組；可在新版題包中補充來源。", "이전 묶음에서 출처를 알 수 없는 문제는 하나로 묶습니다. 새 버전에서 출처를 추가하세요.", "古いセットの出典不明分はまとめて扱います。新しい版で出典を追加できます。")}
            </p>
          )}
          <details className="mt-2" open={showRows} onToggle={e=>setShowRows(e.currentTarget.open)}>
            <summary className="cursor-pointer text-sm" onClick={event => {
              event.preventDefault();
              setShowRows(open => !open);
            }}>
              {ui("查看本次题目与执行顺序", "Selected cases in execution order", "檢視本次題目與執行順序", "이번 문제와 실행 순서 보기", "今回の課題と実行順を表示")}
            </summary>
            {showRows && <ol className="mt-2 max-h-64 list-decimal space-y-2 overflow-auto pl-5 text-xs text-slate-300">
              {plan.selected.map((r) => (
                <li key={r.caseId}>
                  <span className="break-words">
                    {r.source} · {r.scenario} / {r.stratum} ·{" "}
                    {r.partition === "holdout" ? ui("留出", "Holdout", "留出", "검증용", "検証用") : ui("开发", "Development", "開發", "개발용", "開発用")}
                    {r.regressionId && r.stratum !== "旧错例" && ui(" · 旧错例", " · Saved failure", " · 舊錯例", " · 이전 오답", " · 過去の誤答")}
                    {r.critical && ui(" · 关键题", " · Critical", " · 關鍵題", " · 필수 문제", " · 必須課題")}
                  </span>
                  <span className="block break-words">
                    <span title={r.caseId}>{r.caseId.startsWith("regression-") && r.caseId.length > 25 ? r.caseId.slice(0,18)+"…" : r.caseId}</span>
                    {r.partition === "development" && <> · <bdi>{r.prompt}</bdi></>}
                  </span>
                </li>
              ))}
            </ol>}
          </details>
        </div>
      )}
      {plan && <ContextCheck planning={planning} plan={plan} settings={settings} onSettings={onContextSettings}
        allow={allowResize} resize={applyResize}/>}
    </section>
    </>
  );
}
