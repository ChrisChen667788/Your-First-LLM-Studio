"use client";
import { LanguageFields } from "./LanguageReview";
import { UserManagedEndpointControl } from "./UserManagedEndpointControl";
import { notifyEvaluationTargetsChanged } from "./use-evaluation-targets";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getPersonalCases, UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";
import type { AgentBenchmarkPromptSet, AgentTarget } from "@/lib/agent/types";
import {
  MAX_PACK_BYTES,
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
import { WorksheetRevision } from "./WorksheetRevision";
import { fullRevision, revisionSummary } from "./worksheet-revision";
import { isPrivateReturnTask } from "./return-material";
import { UpgradeFirstRun } from "./UpgradeFirstRun";
import { PublicPackPicker } from "./PublicPackPicker";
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
function presetName(label: string, english: boolean) {
  if (!english) return label;
  const names: Record<string, string> = {
    "中文金额抽取 · 自拟示例": "Receipt totals · Chinese",
    "给熟人回消息 · 自拟示例": "Personal replies · Chinese",
    "同材料位置对照 · 12 段 / 篇": "Matched locations · Chinese · 12 paragraphs",
    "同材料位置对照 · 160 段 / 篇": "Matched locations · Chinese · 160 paragraphs",
    "长文逐字引用 · 12 段 / 篇": "Exact quotes · Chinese · 12 paragraphs",
    "长文逐字引用 · 160 段 / 篇": "Exact quotes · Chinese · 160 paragraphs",
  };
  return names[label] ?? label;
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
  showExample?: boolean;
  draft?: ReturnDraft | null;
  suggestedCandidate?: string;
  entrySource?: UpgradePlanInput["entrySource"];
  catalogLoaded?: boolean;
  thinkingMode?: "thinking" | "standard";
  targets: AgentTarget[];
  promptSets: AgentBenchmarkPromptSet[];
  onChange: (plan: UpgradePlan | null, variants: Record<string,string>, destinations: Record<string,string>) => void;
  isEnglish?: boolean;
}) {
  const t = (zh: string, en: string) => (isEnglish ? en : zh);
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
  const [editing, setEditing] = useState(false);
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
  const { pack, packError } = useMemo((): { pack?: UpgradePack; packError?: string } => {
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
  useEffect(() => {
    onChange(preview, variants, destinations);
  }, [onChange, preview, variants, destinations]);

  function changePack(value: string) {
    selectionVersion.current++;
    fileRequest.current++;
    setReading(false);
    setSeries(null);
    setFresh(false);
    setPackChoice(value);
    setChanges({});
    setFileError("");
  }
  async function importFile(file: File | string, mode: "json" | "single" | "lines" = "json", singleSource?: string) {
    selectionVersion.current++;
    const request = ++fileRequest.current;
    setFileError("");
    setReading(true);
    try {
      if (typeof file !== "string" && file.size > MAX_PACK_BYTES) throw new Error(t("文件超过 1 MiB。", "File exceeds 1 MiB."));
      const parsed = readPersonalImport(typeof file === "string" ? file : await file.text(), mode, isEnglish, singleSource);
      // Labels, case IDs and order can change without making a worksheet independent.
      const material = parsed.cases.map(row=>JSON.stringify([row.sourceGroupId,row.prompt])).sort();
      const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(material)));
      if (request !== fileRequest.current) return false;
      setFileSeries("json-" + Array.from(new Uint8Array(fingerprint).slice(0,12), byte=>byte.toString(16).padStart(2,"0")).join(""));
      setSeries(null);
      setFresh(false);
      setUploaded(parsed);
      setPackChoice("file");
      setChanges({});
      return true;
    } catch (error) {
      if (request === fileRequest.current)
        setFileError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      if (request === fileRequest.current) setReading(false);
    }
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
    {!draft && <UpgradeFirstRun isEnglish={isEnglish} localCount={catalogLoaded === false ? undefined : local.length} refreshKey={refreshKey} showExample={showExample} onReplay={prompt=>void importFile(JSON.stringify({label:"离线示例复测",cases:[{
      caseId:"replay",source:"离线示例",sourceGroupId:"offline-v1",scenario:"日常任务",prompt,previousRun:{holdout:false},
    }]}))} />}
    <section onChangeCapture={e=>{
      if (!(e.target as HTMLElement).closest("[data-public-picker]")) selectionVersion.current++;
    }} id="upgrade-plan" aria-label={t("选题方案", "Question plan")} className="plan-panel space-y-4">
      <h2 className="step-title"><span>1</span>{t("选择模型", "Choose models")}</h2>
      {conflict && manualCandidate === undefined && <p role="status" className="text-sm text-amber-100">
        {t("带入的候选与基线相同，请手动选择两份不同配置。", "The suggested candidate matches the baseline. Choose two different configurations.")}
      </p>}
      {draft && <div className="space-y-1 break-words text-sm">
        <p className="break-all text-slate-300"><bdi>{scope.projectId}</bdi> / <bdi>{scope.lineageId}</bdi></p>
        <p>{t("上次选择", "Previous decision")} · <bdi>{choiceDescription(draft.choice, draft.prior.identities[0].requestedModel, draft.prior.identities[1].requestedModel, isEnglish)}</bdi></p>
        {!draft.baselineId && <p className="text-amber-100">{t("请手动选择这次的当前模型。", "Select your baseline for this comparison.")}</p>}
        {baseline && catalogLoaded && !local.some(r => r.id === baseline) &&
          <p role="alert" className="text-amber-100">{t("原模型已不可用。请恢复本地服务或手动选择当前模型。", "The previous model is unavailable. Restore the service or choose a baseline.")}</p>}
        {changed && <p role="alert" className="text-amber-100">{t("同名模型的配置已变化，保存后请重新核对。", "The configuration changed under the same model name. Check the saved baseline before running.")}</p>}
      </div>}
      <UserManagedEndpointControl isEnglish={isEnglish} picker />
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-slate-400">{t("本机配置", "Local configurations")} · {local.length}</span>
        <button type="button" className="text-cyan-200 hover:underline" onClick={() => {
          setVerifiedTargets(null);
          setRefreshKey(key => key + 1);
          notifyEvaluationTargetsChanged();
        }}>{t("重新检查本机", "Check again")}</button>
        {canSwap && (
          <button type="button" className="text-cyan-200 hover:underline" onClick={() => {
            setBaseline(candidate);
            setCandidate(baseline);
          }}>{t("交换当前与候选", "Swap baseline and candidate")}</button>
        )}
      </div>
      {local.length < 2 && (
        <p role="status" className="text-sm text-slate-300">
          {local.length === 0
            ? t("连接本机推理服务后即可选择模型。也可以先导入任务包。", "Connect a local service to choose models. You can import a task pack now.")
            : t("还需要一份对照配置。在原服务中添加模型后刷新，或连接另一项服务。", "Add another model to the service and refresh, or connect a second service.")}
        </p>
      )}
      <div className={local.length || baseline || candidate ? "grid gap-3 sm:grid-cols-2" : "hidden"}>
        {(
          [
            [t("当前模型", "Baseline model"), baseline, setBaseline, candidate, local.length === 0],
            [t("候选模型", "Candidate model"), candidate, setCandidate, baseline, local.length < 2],
          ] as const
        ).map(([label, id, update, otherId, disabled]) => (
          <Field key={label} title={label}>
            <select className={fieldStyle} value={id} disabled={disabled && !id} onChange={(e) => update(e.target.value)}>
              <option value="">{disabled && !id
                ? t("等待可用配置", "Waiting for a configuration")
                : t("选择本地配置", "Choose a local configuration")}</option>
              {id && !local.some((x) => x.id === id) && (
                <option value={id} disabled>
                  {id} · {t("当前不可用", "unavailable")}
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
      <h2 className="step-title border-t border-white/10 pt-5"><span>2</span>{t("选择任务", "Choose tasks")}</h2>
      {draft && pack ? <>
        <WorksheetRevision english={isEnglish} pack={Object.keys(changes).length ? pool ?? pack : pack} original={draft.pack} setEditing={setEditing}
          onChange={next => { setRevision(next); setChanges({}); }} />
        {summary && !editing && <div className="space-y-2 rounded-lg bg-white/5 p-3 text-sm" aria-live="polite">
          <p>{t("题单变动", "Worksheet changes")} · {t("新增", "Added")} {summary.added.length} · {t("修改", "Edited")} {summary.changed.length} · {t("移除", "Removed")} {summary.removed.length}</p>
          {full && <p>{t("本次旧错", "Failures to retest")} {full.failures} · {t("已停用", "Disabled")} {retired.length} · {t("上次计划", "Last plan")} {previouslyRun} {t("次调用", "calls")} · {t("本次全测", "All tasks")} {full.calls} {t("次调用", "calls")}</p>}
          {plan && <p>{t("当前抽样", "Current sample")} {plan.totalCalls} {t("次调用", "calls")} ({delta > 0 ? "+" : ""}{delta}) · {t("共同私题", "Matching personal tasks")} {summary.common} · {t("新私题", "Unseen personal tasks")} {plan.selected.filter(r => !r.regressionId && isPrivateReturnTask(r) && !r.previousRun && !plan.input.reviewedSources?.includes(r.sourceGroupId)).length} · {t("公开题", "Public tasks")} {plan.selected.filter(r => r.choiceRule).length}</p>}
          {plan && !summary.common && <p className="text-amber-100">{t("未选中可比的共同私题。仅沿用系列，无法核实两轮复用。", "No matching personal tasks selected. Only the series carries over.")}</p>}
          {skipped && <p className="text-amber-100">{t("当前抽样未覆盖全部改动。可选择全测，或确认跳过以下题目。", "Some changes are outside this sample. Budget for all tasks or confirm the exclusions.")}</p>}
          {skipped && <ul className="list-disc pl-5">{pack.cases.filter(r => summary.skipped.includes(r.caseId)).slice(0, 5).map(row =>
            <li key={row.caseId} className="break-words"><bdi>{row.prompt.slice(0, 100)}</bdi></li>)}</ul>}
          {skipped && <label className="block text-amber-100">
            <input type="checkbox" checked={allowPartial === plan} onChange={e => setAllowPartial(e.target.checked ? plan : null)} /> {t("仍按当前抽样，跳过新增或修改的题目", "Keep this sample and skip new or edited tasks")} · {summary.skipped.length}
          </label>}
          {subset === "regression" && <p>{t("本次仅复测旧错，其他题保存在新题包中。", "Only failures will run. Other tasks remain in the saved worksheet.")}</p>}
          {full && (!plan || plan.totalCalls !== full.calls || subset === "regression") && <div className="flex flex-wrap gap-4 text-cyan-200">
            {!!full.failures && subset !== "regression" && <button type="button" className="underline" onClick={() => { setMode("stratified"); setSubset("regression"); }}>
              {t("仅复测旧错", "Retest failures only")} · {full.failures * 2 * Number(rounds)} {t("次调用", "calls")}
            </button>}
            {full.count <= 256 && <button type="button" className="underline" onClick={() => {
              setMode("stratified"); setSubset("all"); setBudgetKind("calls"); setCalls(String(full.calls));
            }}>{t("按全部题目设置预算", "Budget for all tasks")} · {full.calls} {t("次调用", "calls")}</button>}
          </div>}
        </div>}
      </> : <>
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
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title={t("任务包", "Task pack")}>
          <select className={fieldStyle} value={packChoice} onChange={(e) => changePack(e.target.value)}>
            {upgradePlannerPresets.map((p, i) => (
              <option key={i} value={`preset-${i}`}>
                {presetName(p.label, isEnglish)}
              </option>
            ))}
            <optgroup label={t("多语种练习 · 每种 3 题", "Offline language demos · 3 tasks each")}>
              {parallelDemoPacks.map(({id, language, pack}) => (
                <option key={id} value={id} lang={language} dir="auto">{pack.label}</option>
              ))}
            </optgroup>
            {savedPacks.map((p) => (
              <option key={p.id} value={`saved:${p.id}`}>
                {p.label} · {p.id.slice(-8)}
              </option>
            ))}
            {publicChoice && <option value="public">{publicChoice.pack.label} · {publicChoice.pack.cases.length} {t("题","tasks")}</option>}
            {uploaded && <option value="file">{uploaded.label === "我的任务" && isEnglish ? "My tasks" : uploaded.label} · {uploaded.cases.length} {t("题", "cases")}</option>}
          </select>
        </Field>
        <LocalFilePicker
          label={t("从本机导入 JSON 题包", "Import a local JSON pack")}
          hint="≤ 1 MiB"
          className="w-full self-end"
          disabled={reading}
          onFiles={files => importFile(files[0])}
        />
      </div>
      {pack?.cases.some(row=>row.choiceRule) && <div className="space-y-2 rounded-lg bg-cyan-400/5 p-3 text-sm text-slate-200">
        <p>{t("公开选择题仅按生成的单个选项字母计分。结果供参考，换模建议还需要个人任务。","Public multiple-choice tasks use single-letter generation. Use personal tasks for a switch decision.")}</p>
        <details>
          <summary className="cursor-pointer text-cyan-200">{t("预览所选原题","Preview selected questions")} · {pack.cases.length}</summary>
          {pack.cases.slice(0,4).map(c=><p key={c.caseId} className="mt-3 whitespace-pre-wrap break-words" lang={c.choiceRule?.locale} dir="auto">{c.prompt}</p>)}
          {pack.cases.length>4&&<p>{t("仅预览前 4 题。","Showing the first 4 questions.")}</p>}
        </details>
        {subset==="holdout" && <button type="button" className="underline" onClick={()=>setSubset("development")}>{t("仅公开题时请切换到开发题","Use development tasks for public tests")}</button>}
      </div>}
      {packChoice.startsWith("parallel-v1-") && pack && (
        <div className="space-y-1 rounded-lg border border-cyan-300/25 p-3 text-sm">
          <strong>{t("多语种练习 · 已见材料", "Language demo · previously seen")}</strong>
          <p>{t("三道自拟题的平行译文，仅用于检查格式和基本理解，不计入新留出。", "Three translated examples to check format and comprehension. Excluded from new holdouts.")}</p>
          {subset === "holdout" && <button type="button" className="underline" onClick={() => setSubset("development")}>
            {t("切换到开发题", "Use development tasks")}
          </button>}
          <details>
            <summary className="cursor-pointer">{t("查看练习题", "Preview tasks")}</summary>
            {pack.cases.map(row => <p key={row.caseId} dir="auto" className="mt-2">{row.prompt}</p>)}
          </details>
        </div>
      )}
      <UpgradePaste isEnglish={isEnglish} apply={importFile} editing={setEditing} />
      {editing && <p role="status">{t("请先导入或清空已粘贴的题目。", "Import or clear the pasted tasks to continue.")}</p>}
      <button type="button" className="text-xs text-cyan-300 underline" onClick={downloadExample}>
        {t("下载可编辑的 JSON 示例", "Download an editable JSON example")}
      </button>
      <details className="rounded-xl border border-cyan-400/20 p-3 text-sm">
        <summary className="cursor-pointer break-all text-cyan-100">
          {t("复测范围", "Retest scope")} · {isEnglish && scope.projectId === "我的项目" ? "My project" : scope.projectId} / {series === null && packChoice.startsWith("preset-") && pack ? presetName(pack.label, isEnglish) : packChoice.startsWith("parallel-v1-") && series === null ? pack?.label : scope.lineageId} · {owned.filter(r=>r.active).length} {t("条已启用错例","active failures")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field title={t("本地项目","Local project")}>
            <input className={fieldStyle} value={project} maxLength={256} onChange={e=>setProject(e.target.value)} />
          </Field>
          <Field title={t("题包系列（沿用时保持不变）","Pack lineage (reuse this ID)")}>
            <input className={fieldStyle} value={lineageId} maxLength={256} onChange={e=>setSeries(e.target.value)} />
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-300">{t("自动复测仅限同一项目、系列和场景。已测来源或题目即使更换系列，仍计入已见材料。", "Saved failures return within the same project, pack and scenario. Changing the pack ID does not reset previously tested sources or tasks.")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Array.from(new Map([...seen, ...(catalog ?? [])].flatMap(r => r.scope ? [[JSON.stringify(r.scope), r.scope] as const] : [])).entries())
            .filter(([, prior])=>!sameUpgradeScope(prior,scope))
            .map(([key,prior])=><button type="button" key={key} className="break-all rounded border border-white/20 px-2 text-xs"
              onClick={()=>{setProject(prior.projectId);setSeries(prior.lineageId);}}>
              {t("沿用", "Reuse")} {prior.projectId} / {prior.lineageId}
            </button>)}
        </div>
      </details>
      </>}
      {packChoice === "file" && pack && (
        <div className="rounded-lg border border-amber-400/30 p-3 text-sm text-amber-100">
          {pack.cases.some(row=>row.previousRun) && <p>{t("原答卷中的材料只做复测，不再计入新留出。", "Previously tested material counts only toward retests.")}</p>}
          {pack.cases.some(row=>!row.previousRun) && <label>
            <input type="checkbox" checked={fresh} onChange={e=>setFresh(e.target.checked)}/> {t("确认这份文件中的无标记材料此前未用于评测", "I confirm that unmarked material in this file has never been tested.")}
            <span className="block text-xs">{t("未确认时按已见材料处理。同项目已记录的来源或题面不能通过勾选变为新留出。", "Unconfirmed material counts as seen. Sources or prompts already recorded in this project remain ineligible for a new holdout.")}</span>
          </label>}
        </div>
      )}
      {fileError && (
        <p role="alert" className="text-sm text-rose-200">
          {fileError}{" "}
          <button type="button" className="underline" onClick={() => setFileError("")}>
            {t("继续使用当前题包", "Keep current pack")}
          </button>
        </p>
      )}
      {packError && <p role="alert">{packError}</p>}
      <details className="setting-row">
        <summary>{t("抽样与预算", "Sampling and budget")} <span>
          {mode === "quick" ? t("快筛", "Quick screen") : t("分层", "Stratified")} · {rounds} {t("轮", rounds === "1" ? "round" : "rounds")} · {t("最多", "Up to")} {budgetKind === "calls" ? calls + t(" 次调用", " calls") : minutes + t(" 分钟", " min")}
        </span></summary>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field title={t("取题方式", "Sampling method")}>
          <select
            className={fieldStyle}
            value={mode}
            onChange={(e) => setMode(e.target.value as typeof mode)}
          >
            <option value="quick">{t("快筛（最多 5 题）", "Quick screen (up to 5)")}</option>
            <option value="stratified">{t("分层选题", "Stratified selection")}</option>
          </select>
        </Field>
        <Field title={t("本次取题范围", "Selection pool")}>
          <select
            className={fieldStyle}
            value={subset}
            onChange={(e) => setSubset(e.target.value as typeof subset)}
          >
            {draft && <option value="regression">{t("仅复测旧错", "Retest failures only")}</option>}
            <option value="development">{t("仅开发集", "Development only")}</option>
            <option value="holdout">{t("仅留出集", "Holdout only")}</option>
            <option value="all">{t("全部（含留出）", "All, including holdout")}</option>
          </select>
        </Field>
        <Field title={t("每份配置重复轮次", "Rounds per model")}>
          <input
            className={fieldStyle}
            type="number"
            min="1"
            max="10"
            value={rounds}
            onChange={(e) => setRounds(e.target.value)}
          />
        </Field>
        <Field title={t("按材料分组留出（%）", "Hold out source groups (%)")}>
          <input
            className={fieldStyle}
            type="number"
            min="0"
            max="100"
            value={holdout}
            onChange={(e) => setHoldout(e.target.value)}
          />
        </Field>
        <Field title={t("抽样种子", "Sampling seed")}>
          <input
            className={fieldStyle}
            maxLength={100}
            value={seed}
            onChange={(e) => setSeed(e.target.value)}
          />
        </Field>
        <Field title={t("预算单位", "Budget by")}>
          <select
            className={fieldStyle}
            value={budgetKind}
            onChange={(e) => setBudgetKind(e.target.value as typeof budgetKind)}
          >
            <option value="calls">{t("模型调用次数", "Model calls")}</option>
            <option value="minutes">{t("预计运行时间", "Estimated minutes")}</option>
          </select>
        </Field>
        {budgetKind === "calls" ? (
          <Field title={t("调用上限", "Call limit")}>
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
            <Field title={t("预算分钟数", "Time budget (minutes)")}>
              <input
                className={fieldStyle}
                type="number"
                min=".01"
                step="any"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </Field>
            <Field title={t("单模型每题预计秒数", "Estimated seconds per model answer")}>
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
          {t(
            "可按试跑结果调整估时。模型加载计入预算，到时不再开始新题。",
            "Use a pilot to estimate seconds per answer. Cold loading uses wall time. Further samples stop starting at the deadline.",
          )}
        </p>
      )}
      </details>
      {pack && !editing && (
        <details open={showEditor} onToggle={e => setShowEditor(e.currentTarget.open)}>
          <summary className="cursor-pointer text-sm text-cyan-200" onClick={event => {
            event.preventDefault();
            setShowEditor(open => !open);
          }}>
            {t("调整分层与关键题", "Edit strata and critical cases")} · {pack.cases.length} · {t("语言与评阅标准","Languages and rubrics")}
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
                    aria-label={t("分层", "Stratum") + " " + row.caseId}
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
                    {t("关键题", "Critical")}
                  </label>
                  {!row.choiceRule && !row.contextProbe && !row.previousRun?.regressionId && <LanguageFields
                    task={{...row,...edit}} others={pool?.cases??pack.cases} en={isEnglish}
                    onChange={language=>setChanges(prev=>({...prev,[row.caseId]:{...prev[row.caseId],language}}))}
                  />}
                </div>
              );
            })}
          </div>}
        </details>
      )}
      {editing && draft && <p role="status">{t("请先应用修改或取消编辑。", "Apply or cancel your edit before saving the plan.")}</p>}
      {result.error && (
        <p role="alert" className="text-sm text-amber-200">
          {result.error}
        </p>
      )}
      {catalogError && (
        <p role="alert">
          {t("错例库读取失败。", "Could not load saved failures. ")}{catalogError} <button onClick={() => setReloadLibrary((x) => x + 1)}>{t("重试", "Retry")}</button>
        </p>
      )}
      {targets.length > 0 && !catalogError && verifiedTargets !== targets && (
        <p role="status" className="text-sm text-cyan-100">{t("正在核对本机端点与错例库…", "Checking endpoints and saved failures…")}</p>
      )}
      {unassigned.length > 0 && <details className="rounded-lg border border-amber-300/25 p-3 text-sm">
        <summary className="cursor-pointer text-amber-100">{t("待确认归属", "Unassigned")} · {unassigned.length} {t("条错例暂不自动复测", "failures excluded from automatic retests")}</summary>
        {unassigned.map(r=><div key={r.id} className="mt-3 space-y-1">
          <p className="break-words">{r.item.scenario} · {r.item.source} · {r.item.prompt}</p>
          <RegressionOriginals isEnglish={isEnglish} id={r.id} />
          <button type="button" disabled={!scope.projectId || !scope.lineageId} className="rounded border px-2" onClick={async()=>{
            try {
              const data = await regressionRequest({action:"assign", id:r.id,scope});
              setCatalog(data.regressions);
              setCatalogError("");
            } catch(e) {setCatalogError(String(e));}
          }}>{t("确认归入", "Assign to")} {scope.projectId} / {scope.lineageId}</button>
        </div>)}
      </details>}
      {owned.length > 0 && (
        <details className="rounded border border-white/10 p-3 text-sm">
          <summary>{t("本题包错例库（", "Saved failures (")}{owned.filter((r) => r.active).length}{t(" 条启用）", " active)")}</summary>
          {owned.map((r) => (
            <div key={r.id} className="mt-2 flex items-center gap-2">
              <span>
                {r.item.scenario} · {r.item.source} · {r.item.prompt.slice(0, 65)}
              </span>
              <RegressionOriginals isEnglish={isEnglish} id={r.id} />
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
                {r.active ? t("停用复测", "Disable retest") : t("重新启用", "Enable retest")}
              </button>
            </div>
          ))}
        </details>
      )}
      {plan && (
        <div className="rounded-lg border border-white/15 p-3">
          <p aria-live="polite" className="text-sm font-semibold">
            {plan.selected.length} {t("题", "cases")} × 2 {t("份配置", "models")} × {plan.rounds}{" "}
            {t("轮", "rounds")} = {plan.totalCalls} {t("次调用", "calls")}
          </p>
          <p className="mt-1 text-xs text-slate-300">
            {plan.selected.some((r) => r.regressionId) && (
              <>{t("复测", "Retest")} {plan.selected.filter((r) => r.regressionId).length} {t("道旧错例", "saved failures")} · </>
            )}
            {t("已见", "Seen")} {plan.input.reviewedSources?.length ?? 0} {t("组", "groups")} · {t("本次新留出", "New holdout")} {new Set(plan.selected.filter(r=>r.partition==="holdout").map(r=>r.sourceGroupId)).size} {t("组", "groups")} ·{" "}
            {t("选中来源组", "Selected source groups")} {plan.sourceCount} ·{" "}
            {t("题库留出", "Held out in pack")}{" "}
            {plan.population.filter((r) => r.partition === "holdout").length}/{plan.population.length}
            {plan.input.budget.kind === "minutes" &&
              ` · ${t("预计生成", "Est. generation")} ${Math.ceil(plan.input.budget.secondsPerCall * plan.totalCalls)} s`}
          </p>
          {plan.selected.some((r) => r.sourceGroupId === UNASSIGNED_LEGACY_SOURCE_GROUP) && (
            <p className="mt-1 text-xs text-amber-200">
              {t(
                "旧题包的未知来源共用一组；可在新版题包中补充来源。",
                "Unknown sources in this legacy pack share one group.",
              )}
            </p>
          )}
          <details className="mt-2" open={showRows} onToggle={e=>setShowRows(e.currentTarget.open)}>
            <summary className="cursor-pointer text-sm" onClick={event => {
              event.preventDefault();
              setShowRows(open => !open);
            }}>
              {t("查看本次题目与执行顺序", "Selected cases in execution order")}
            </summary>
            {showRows && <ol className="mt-2 max-h-64 list-decimal space-y-2 overflow-auto pl-5 text-xs text-slate-300">
              {plan.selected.map((r) => (
                <li key={r.caseId}>
                  <span className="break-words">
                    {r.source} · {r.scenario} / {r.stratum} ·{" "}
                    {r.partition === "holdout" ? t("留出", "Holdout") : t("开发", "Development")}
                    {r.regressionId && r.stratum !== "旧错例" && t(" · 旧错例", " · Saved failure")}
                    {r.critical && t(" · 关键题", " · Critical")}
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
    </section>
    </>
  );
}
