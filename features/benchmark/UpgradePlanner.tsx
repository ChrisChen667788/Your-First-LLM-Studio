"use client";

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
import { upgradePlannerPresets } from "./upgrade-planner-presets";

const fieldStyle = "mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white";
function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm text-slate-300">
      {title}
      {children}
    </label>
  );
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
  targets,
  promptSets,
  onChange,
  isEnglish = false,
}: {
  targets: AgentTarget[];
  promptSets: AgentBenchmarkPromptSet[];
  onChange: (plan: UpgradePlan | null, variants: Record<string,string>) => void;
  isEnglish?: boolean;
}) {
  const t = (zh: string, en: string) => (isEnglish ? en : zh);
  const local = useMemo(() => targets.filter((x) => x.execution === "local"), [targets]);
  const [baseline, setBaseline] = useState("");
  const [candidate, setCandidate] = useState("");
  const [catalog, setCatalog] = useState<RegressionEntry[] | null>(null);
  const [seen, setSeen] = useState<SeenGroup[]>([]);
  const [variants, setVariants] = useState<Record<string,string>>({});
  const [verifiedTargets, setVerifiedTargets] = useState<AgentTarget[] | null>(null);
  const [project, setProject] = useState("我的项目");
  const [series, setSeries] = useState<string | null>(null);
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
  const [packChoice, setPackChoice] = useState("preset-0");
  const [uploaded, setUploaded] = useState<UpgradePack | null>(null);
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const fileRequest = useRef(0);
  const [changes, setChanges] = useState<Record<string, { critical?: boolean; stratum?: string }>>({});
  const [mode, setMode] = useState<UpgradePlanInput["mode"]>("quick");
  const [subset, setSubset] = useState<UpgradePlanInput["subset"]>("development");
  const [budgetKind, setBudgetKind] = useState<"calls" | "minutes">("calls");
  const [calls, setCalls] = useState("10");
  const [minutes, setMinutes] = useState("5");
  const [seconds, setSeconds] = useState("12");
  const [holdout, setHoldout] = useState("25");
  const [rounds, setRounds] = useState("1");
  const [seed, setSeed] = useState("local-lab-1");

  const savedPacks = useMemo(() => promptSets.filter((s) => getPersonalCases(s)?.length), [promptSets]);
  const { pack, packError } = useMemo((): { pack?: UpgradePack; packError?: string } => {
    try {
      if (packChoice === "file") return { pack: uploaded ?? undefined };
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
  }, [packChoice, savedPacks, uploaded]);
  const lineageId = series ?? (packChoice === "file" ? fileSeries : packChoice);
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
  const result = useMemo((): { plan: UpgradePlan | null; error?: string } => {
    if (verifiedTargets !== targets || !catalog || reading || fileError || !pack || !baseline || !candidate)
      return { plan: null };
    if (checkMaterials && !matched) return { plan: null };
    if (checkMaterials && matched?.error) return { plan: null, error: matched.error };
    try {
      if (![baseline, candidate].every((id) => local.some((target) => target.id === id)))
        throw new Error("所选模型已不在目录，请重新选择。");
      const pool = {
        ...pack,
        scope,
        cases: pack.cases.map((row) => ({
          ...row,
          ...(packChoice === "file" && !fresh && !row.previousRun && {previousRun: {holdout:false}}),
          ...(Object.hasOwn(changes, row.caseId) ? changes[row.caseId] : {}),
        })),
      };
      return {
        plan: rebuildUpgradePlan(
          {
            input: {
              pack: pool,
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
    fresh,
    packChoice,
    pack,
    catalog,
    fileError,
    reading,
    changes,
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
  useEffect(() => {
    onChange(result.plan, variants);
  }, [onChange, result.plan, variants]);

  function changePack(value: string) {
    fileRequest.current++;
    setReading(false);
    setSeries(null);
    setFresh(false);
    setPackChoice(value);
    setChanges({});
    setFileError("");
  }
  async function importFile(file: File | undefined) {
    if (!file) return;
    const request = ++fileRequest.current;
    setFileError("");
    setReading(true);
    try {
      if (file.size > MAX_PACK_BYTES) throw new Error(t("文件超过 1 MiB。", "File exceeds 1 MiB."));
      const content = (await file.text()).replace(/^\uFEFF/u, "");
      const parsed = parseUpgradePack(JSON.parse(content));
      // Labels, case IDs and order can change without making a worksheet independent.
      const material = parsed.cases.map(row=>JSON.stringify([row.sourceGroupId,row.prompt])).sort();
      const fingerprint = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(material)));
      if (request !== fileRequest.current) return;
      setFileSeries("json-" + Array.from(new Uint8Array(fingerprint).slice(0,12), byte=>byte.toString(16).padStart(2,"0")).join(""));
      setSeries(null);
      setFresh(false);
      setUploaded(parsed);
      setPackChoice("file");
      setChanges({});
    } catch (error) {
      if (request === fileRequest.current)
        setFileError(error instanceof Error ? error.message : String(error));
    } finally {
      if (request === fileRequest.current) setReading(false);
    }
  }
  const plan = result.plan;
  return (
    <section aria-label={t("选题方案", "Question plan")} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            [t("基线模型（当前使用）", "Baseline model"), baseline, setBaseline],
            [t("候选模型（准备尝试）", "Candidate model"), candidate, setCandidate],
          ] as const
        ).map(([label, id, update]) => (
          <Field key={label} title={label}>
            <select className={fieldStyle} value={id} onChange={(e) => update(e.target.value)}>
              <option value="">{t("选择本地配置", "Choose a local configuration")}</option>
              {id && !local.some((x) => x.id === id) && (
                <option value={id}>
                  {id} · {t("当前不可用", "unavailable")}
                </option>
              )}
              {local.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.label} · {target.id}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>
      {local.length < 2 && (
        <p className="text-sm text-amber-200">
          {t(
            "需要两份本地模型配置。可以在 Models 中连接另一份用户自管配置。",
            "Connect two local configurations in Models to compare.",
          )}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field title={t("任务包", "Task pack")}>
          <select className={fieldStyle} value={packChoice} onChange={(e) => changePack(e.target.value)}>
            {upgradePlannerPresets.map((p, i) => (
              <option key={i} value={`preset-${i}`}>
                {p.label}
              </option>
            ))}
            {savedPacks.map((p) => (
              <option key={p.id} value={`saved:${p.id}`}>
                {p.label} · {p.id.slice(-8)}
              </option>
            ))}
            {uploaded && <option value="file">{uploaded.label} · JSON</option>}
          </select>
        </Field>
        <Field title={t("从本机导入 JSON 题包（≤ 1 MiB）", "Import a local JSON pack (≤ 1 MiB)")}>
          <input
            type="file"
            accept=".json,application/json"
            className={fieldStyle}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              void importFile(file);
            }}
          />
        </Field>
      </div>
      <button type="button" className="text-xs text-cyan-300 underline" onClick={downloadExample}>
        {t("下载可编辑的 JSON 示例", "Download an editable JSON example")}
      </button>
      <details className="rounded-xl border border-cyan-400/20 p-3 text-sm">
        <summary className="cursor-pointer break-all text-cyan-100">
          {t("复测范围", "Retest scope")} · {scope.projectId} / {scope.lineageId} · {owned.filter(r=>r.active).length} {t("条已启用错例","active failures")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field title={t("本地项目","Local project")}>
            <input className={fieldStyle} value={project} maxLength={256} onChange={e=>setProject(e.target.value)} />
          </Field>
          <Field title={t("题包系列（沿用时保持不变）","Pack lineage (reuse this ID)")}>
            <input className={fieldStyle} value={lineageId} maxLength={256} onChange={e=>setSeries(e.target.value)} />
          </Field>
        </div>
        <p className="mt-2 text-xs text-slate-300">同项目内，即使更换题包系列，已测来源或相同题面仍按已见处理。只有同系列、同场景才会自动带回旧错例。要复测旧错，请沿用原系列。</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Array.from(new Map([...seen, ...(catalog ?? [])].flatMap(r => r.scope ? [[JSON.stringify(r.scope), r.scope] as const] : [])).entries())
            .filter(([, prior])=>!sameUpgradeScope(prior,scope))
            .map(([key,prior])=><button type="button" key={key} className="break-all rounded border border-white/20 px-2 text-xs"
              onClick={()=>{setProject(prior.projectId);setSeries(prior.lineageId);}}>
              沿用 {prior.projectId} / {prior.lineageId}
            </button>)}
        </div>
      </details>
      {packChoice === "file" && pack && (
        <div className="rounded-lg border border-amber-400/30 p-3 text-sm text-amber-100">
          {pack.cases.some(row=>row.previousRun) && <p>原答卷中的材料只做复测，不再计入新留出。</p>}
          {pack.cases.some(row=>!row.previousRun) && <label>
            <input type="checkbox" checked={fresh} onChange={e=>setFresh(e.target.checked)}/> 确认这份文件中的无标记材料此前未用于评测
            <span className="block text-xs">未确认时按已见材料处理。同项目已记录的来源或题面不能通过勾选变为新留出。</span>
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
            "可依据试跑调整每次调用估时。冷加载会占用机时；达到时限后不再启动后续样本。",
            "Use a pilot to estimate seconds per answer. Cold loading uses wall time. Further samples stop starting at the deadline.",
          )}
        </p>
      )}
      {pack && (
        <details>
          <summary className="cursor-pointer text-sm text-cyan-200">
            {t("调整分层与关键题", "Edit strata and critical cases")} · {pack.cases.length}
          </summary>
          <div className="mt-2 max-h-80 space-y-2 overflow-auto">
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
                </div>
              );
            })}
          </div>
        </details>
      )}
      {result.error && (
        <p role="alert" className="text-sm text-amber-200">
          {result.error}
        </p>
      )}
      {catalogError && (
        <p role="alert">
          错例库读取失败。{catalogError} <button onClick={() => setReloadLibrary((x) => x + 1)}>重试</button>
        </p>
      )}
      {targets.length > 0 && !catalogError && verifiedTargets !== targets && (
        <p role="status" className="text-sm text-cyan-100">{t("正在核对本机端点与错例库…", "Checking endpoints and saved failures…")}</p>
      )}
      {unassigned.length > 0 && <details className="rounded-lg border border-amber-300/25 p-3 text-sm">
        <summary className="cursor-pointer text-amber-100">待确认归属 · {unassigned.length} 条错例暂不自动复测</summary>
        {unassigned.map(r=><div key={r.id} className="mt-3 space-y-1">
          <p className="break-words">{r.item.scenario} · {r.item.source} · {r.item.prompt}</p>
          <RegressionOriginals id={r.id} />
          <button type="button" disabled={!scope.projectId || !scope.lineageId} className="rounded border px-2" onClick={async()=>{
            try {
              const data = await regressionRequest({action:"assign", id:r.id,scope});
              setCatalog(data.regressions);
              setCatalogError("");
            } catch(e) {setCatalogError(String(e));}
          }}>确认归入 {scope.projectId} / {scope.lineageId}</button>
        </div>)}
      </details>}
      {owned.length > 0 && (
        <details className="rounded border border-white/10 p-3 text-sm">
          <summary>本题包错例库（{owned.filter((r) => r.active).length} 条启用）</summary>
          {owned.map((r) => (
            <div key={r.id} className="mt-2 flex items-center gap-2">
              <span>
                {r.item.scenario} · {r.item.source} · {r.item.prompt.slice(0, 65)}
              </span>
              <RegressionOriginals id={r.id} />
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
                {r.active ? "停用复测" : "重新启用"}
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
              <>复测 {plan.selected.filter((r) => r.regressionId).length} 道旧错例 · </>
            )}
            已见 {plan.input.reviewedSources?.length ?? 0} 组 · 本次新留出 {new Set(plan.selected.filter(r=>r.partition==="holdout").map(r=>r.sourceGroupId)).size} 组 ·{" "}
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
          <details className="mt-2" open>
            <summary className="cursor-pointer text-sm">
              {t("查看本次题目与执行顺序", "Selected cases in execution order")}
            </summary>
            <ol className="mt-2 max-h-64 list-decimal space-y-2 overflow-auto pl-5 text-xs text-slate-300">
              {plan.selected.map((r) => (
                <li key={r.caseId}>
                  <span className="break-words">
                    {r.source} · {r.scenario} / {r.stratum} ·{" "}
                    {r.partition === "holdout" ? t("留出", "Holdout") : t("开发", "Development")}
                    {r.regressionId && r.stratum !== "旧错例" && " · 旧错例"}
                    {r.critical && t(" · 关键题", " · Critical")}
                  </span>
                  <span className="block break-words">
                    <span title={r.caseId}>{r.caseId.startsWith("regression-") && r.caseId.length > 25 ? r.caseId.slice(0,18)+"…" : r.caseId}</span>
                    {r.partition === "development" && ` · ${r.prompt}`}
                  </span>
                </li>
              ))}
            </ol>
          </details>
        </div>
      )}
    </section>
  );
}
