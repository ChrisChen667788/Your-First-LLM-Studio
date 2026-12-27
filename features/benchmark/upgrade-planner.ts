import { restrictedTask } from "./private-scope";
import { parseJudgement, type PrivateJudgement } from "./private-judgement";
import { readTaskLanguage, validateLanguages, type TaskLanguage } from "./task-language";
import type { BenchmarkPersonalCase } from "@/lib/agent/types";
import { normalizePersonalCases, UNASSIGNED_LEGACY_SOURCE_GROUP } from "@/lib/agent/benchmark-personal-cases";

import { parseUpgradeScope, sameUpgradeScope, type RegressionEntry, type UpgradeScope } from "./upgrade-regression-types";

export type UpgradePoolCase = BenchmarkPersonalCase & {
  language?: TaskLanguage;
  stratum: string;
  critical: boolean;
  // A portable worksheet is a previously exposed source, even on a machine with an empty library.
  previousRun?: { holdout: boolean; regressionId?: string };
};
export type UpgradeCase = UpgradePoolCase & { partition: "development" | "holdout"; regressionId?: string };
export type UpgradePack = { label: string; sourcePackId?: string; scope?: UpgradeScope; cases: UpgradePoolCase[] };
export type UpgradeBudget =
  { kind: "calls"; calls: number } | { kind: "minutes"; minutes: number; secondsPerCall: number };
export type UpgradePlanInput = {
  judgement?: PrivateJudgement;
  pack: UpgradePack;
  entrySource?: import("./upgrade-entry").EntrySource;
  baselineId: string;
  candidateId: string;
  rounds: number;
  seed: string;
  mode: "quick" | "stratified";
  holdoutPercent: number;
  subset: "all" | "regression" | UpgradeCase["partition"];
  budget: UpgradeBudget;
  regressionIds?: string[];
  reviewedSources?: string[];
  reuseOf?: { id: string; runId: string };
  supplementOf?: string;
};
export type UpgradePlan = {
  version: 1;
  input: UpgradePlanInput;
  baselineId: string;
  candidateId: string;
  rounds: number;
  seed: string;
  mode: UpgradePlanInput["mode"];
  population: UpgradeCase[];
  selected: UpgradeCase[];
  sourceCount: number;
  totalCalls: number;
  manifestDigest?: string;
};

// Normalize keys on both sides of the JSON boundary. Only this digest crosses the wire in
// addition to the ordinary input. Submitted selections are never a source of truth.
export function dispatchManifest(plan: UpgradePlan, settings: unknown, policy: unknown, variants: string[]) {
  return JSON.stringify([plan.input, plan.selected, plan.totalCalls, settings, policy, variants], (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]]))
      : value);
}

export type SeenGroup = { scope: UpgradeScope; sourceGroupId: string; materialDigest?: string };
type Material = Pick<UpgradePoolCase, "prompt" | "sourceGroupId">;
export type MaterialDigest = { sourceGroupId: string; materialDigest: string };

// Scope the hash to the project, not the file or question name. A renamed question
// still matches, without passing its text into another pack's preview or manifest.
export function materialKey(projectId: string, prompt: string) {
  return JSON.stringify(["upgrade-material-v1", projectId, prompt.trim().replace(/\r\n?/g, "\n").normalize("NFC")]);
}

// Only compare within a matched project and lineage. A new source label does not
// make an old failure a new task. Distinct scenarios and scoring rules still do.
function replayKey(row: UpgradePoolCase) {
  const rule = row.jsonRule;
  const fields = rule?.fields.slice().sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  return JSON.stringify([materialKey("", row.prompt), row.scenario.normalize("NFC"), row.contextProbe,
    rule?.version, rule?.exactKeys === true, fields, row.choiceRule,...(row.language?[row.language]:[])]);
}
export function seenGroupIds(
  scope: UpgradeScope | undefined,
  seen: SeenGroup[],
  current: MaterialDigest[] = [],
) {
  if (!scope) return [];
  const project = seen.filter(row => row.scope.projectId === scope.projectId);
  const groups = new Set(project.map(row => row.sourceGroupId));
  const digests = new Set(project.map(row => row.materialDigest).filter(Boolean));
  for (const row of current) if (digests.has(row.materialDigest)) groups.add(row.sourceGroupId);
  return [...groups];
}

// Exposure spans the project. Replaying the old prompt itself still requires
// both project and lineage to match in rebuildUpgradePlan.
export function libraryExposure(pack: UpgradePack, catalog: RegressionEntry[]) {
  const scope = pack.scope;
  if (!scope) return [];
  const entries = catalog.filter(row => row.scope?.projectId === scope.projectId);
  const groups = new Set(entries.map(row => row.item.sourceGroupId));
  const prompts = new Set(entries.map(row => materialKey(scope.projectId, row.item.prompt)));
  for (const row of pack.cases) {
    if (prompts.has(materialKey(scope.projectId, row.prompt))) groups.add(row.sourceGroupId);
  }
  return [...groups];
}

export async function previewMaterialDigests(projectId: string, rows: Material[]): Promise<MaterialDigest[]> {
  const encoder = new TextEncoder();
  return Promise.all(rows.map(async ({ sourceGroupId, prompt }) => {
    const bytes = encoder.encode(materialKey(projectId, prompt));
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return { sourceGroupId, materialDigest: Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("") };
  }));
}

export const MAX_PACK_BYTES = 1024 * 1024;
const MAX_CASES = 256;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("需要 JSON 对象。");
  return value as Record<string, unknown>;
}
function text(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new Error(`${field}不能为空，且最多 ${max} 个字符。`);
  return value.trim();
}
function number(value: unknown, min: number, max: number, label: string, integer = false) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isInteger(value))
  ) {
    throw new Error(`${label}须为 ${min}–${max} 之间的${integer ? "整数" : "数值"}。`);
  }
  return value;
}

// Accept the current personalCases export and a smaller cases-only local file.
export function parseUpgradePack(value: unknown): UpgradePack {
  const pack = object(value);
  const raw = pack.personalCases ?? pack.cases;
  if (!Array.isArray(raw) || !raw.length || raw.length > MAX_CASES)
    throw new Error(`题包需要 1–${MAX_CASES} 条 cases 或 personalCases。`);
  if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_PACK_BYTES)
    throw new Error("本地题包最大为 1 MiB。");
  const rows = raw.map(object);
  const normalized = normalizePersonalCases(pack.prompts ?? rows.map((row) => row.prompt), raw);
  const parsed = {
    label: text(pack.label, "题包名称", 200),
    ...(pack.scope !== undefined && { scope: parseUpgradeScope(pack.scope) }),
    ...(pack.sourcePackId != null && { sourcePackId: text(pack.sourcePackId, "原题包版本", 256) }),
    cases: normalized.map((row, index) => {
      if (rows[index].critical !== undefined && typeof rows[index].critical !== "boolean")
        throw new Error(`第 ${index + 1} 题的 critical 须为布尔值。`);
      const prior = rows[index].previousRun === undefined ? null : object(rows[index].previousRun);
      if (prior && typeof prior.holdout !== "boolean") throw new Error(`第 ${index + 1} 题的历史用途不完整。`);
      return {
        ...row,
        ...(rows[index].language !== undefined && {language: readTaskLanguage(rows[index].language,index)}),
        ...(prior && { previousRun: {
          holdout: prior.holdout === true,
          ...(prior.regressionId !== undefined && { regressionId: text(prior.regressionId, "历史错例编号", 256) }),
        } }),
        critical: rows[index].critical === true,
        stratum: text(rows[index].stratum ?? (row.concern ? "边界" : "常规"), "分层名称", 120),
      };
    }),
  };
  validateLanguages(parsed.cases);
  return parsed;
}

// Hash UTF-16 code units and break ties by the ID itself. This keeps the same
// source split across browsers, OS locales and differently ordered imports.
function seededRank(seed: string, id: string) {
  let hash = 2166136261;
  for (let i = 0, key = JSON.stringify([seed, id]); i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  return (hash ^ (hash >>> 13)) >>> 0;
}
function seededOrder(seed: string) {
  return (a: string, b: string) => seededRank(seed, a) - seededRank(seed, b) || (a < b ? -1 : a > b ? 1 : 0);
}
function selectStratified(rows: UpgradeCase[], required: UpgradeCase[], count: number, seed: string) {
  const group = (r: UpgradeCase) => JSON.stringify([r.scenario, r.stratum]);
  const perStratum = new Map<string, number>();
  const perSource = new Map<string, number>();
  const note = (r: UpgradeCase) => {
    perStratum.set(group(r), (perStratum.get(group(r)) ?? 0) + 1);
    perSource.set(r.sourceGroupId, (perSource.get(r.sourceGroupId) ?? 0) + 1);
  };
  const order = seededOrder(seed);
  const selected = [...required].sort((a, b) => order(a.caseId, b.caseId));
  selected.forEach(note);
  const candidates = rows.filter((r) => !r.critical).sort((a, b) => order(a.caseId, b.caseId));
  while (selected.length < count && candidates.length) {
    let best = 0;
    for (let i = 1; i < candidates.length; i++) {
      const a = candidates[i],
        b = candidates[best];
      const stratumGap = (perStratum.get(group(a)) ?? 0) - (perStratum.get(group(b)) ?? 0);
      const sourceGap = (perSource.get(a.sourceGroupId) ?? 0) - (perSource.get(b.sourceGroupId) ?? 0);
      if (stratumGap < 0 || (stratumGap === 0 && sourceGap < 0)) best = i;
    }
    const [row] = candidates.splice(best, 1);
    selected.push(row);
    note(row);
  }
  return selected;
}

// The server rebuilds the plan from its input; client-supplied derived counts,
// selected rows, partitions and ordering are never accepted as authoritative.
export function rebuildUpgradePlan(
  value: unknown,
  catalog: RegressionEntry[] = [],
  seenSources: string[] | ((pack: UpgradePack) => string[]) = [],
): UpgradePlan {
  const raw = object(object(value).input);
  const entrySource = raw.entrySource;
  if (entrySource !== undefined && entrySource !== "models" && entrySource !== "compare" && entrySource !== "history")
    throw new Error("无法识别评测入口，请重新选择。");
  const supplementOf = raw.supplementOf === undefined ? undefined : text(raw.supplementOf, "原比较编号", 80);
  const origin = raw.reuseOf === undefined ? null : object(raw.reuseOf);
  const reuseOf = origin ? { id: text(origin.id, "原报告", 80), runId: text(origin.runId, "原运行", 160) } : undefined;
  if (supplementOf && reuseOf) throw new Error("补测和新一轮比较不能共用记录。");
  const pack = parseUpgradePack(raw.pack);
  const judgement = parseJudgement(raw.judgement, pack);
  if (judgement && (!pack.scope || supplementOf)) throw Error("私题试评需要独立的项目与题单。");
  const baselineId = text(raw.baselineId, "基线模型", 256);
  const candidateId = text(raw.candidateId, "候选模型", 256);
  if (baselineId === candidateId) throw new Error("请选择两份不同的模型配置。");
  const rounds = number(raw.rounds, 1, 10, "轮次", true);
  const seed = text(raw.seed, "抽样种子", 100);
  const { mode, subset } = raw;
  if (mode !== "quick" && mode !== "stratified") throw new Error("请选择快筛或分层确认。");
  if (subset !== "all" && subset !== "development" && subset !== "holdout" && !(reuseOf && subset === "regression"))
    throw new Error("请选择本次取题范围。");
  const holdoutPercent = number(raw.holdoutPercent, 0, 100, "留出比例", true);
  const budgetInput = object(raw.budget);
  let budget: UpgradeBudget;
  let maxCalls: number;
  if (budgetInput.kind === "calls") {
    maxCalls = number(budgetInput.calls, 1, MAX_CASES * 20, "调用上限", true);
    budget = { kind: "calls", calls: maxCalls };
  } else if (budgetInput.kind === "minutes") {
    const minutes = number(budgetInput.minutes, 0.01, 10_080, "分钟预算");
    const secondsPerCall = number(budgetInput.secondsPerCall, 0.01, 86_400, "每次调用估时（秒）");
    maxCalls = Math.floor((minutes * 60) / secondsPerCall);
    budget = { kind: "minutes", minutes, secondsPerCall };
  } else throw new Error("请选择调用或时间预算。");

  const scenarios = new Set(pack.cases.map((row) => row.scenario));
  const scoped = catalog.filter((entry) => sameUpgradeScope(pack.scope, entry.scope));
  const packIsPublic = pack.cases.every(row => row.choiceRule);
  const relevant = scoped.filter((entry) => scenarios.has(entry.item.scenario) && (!packIsPublic || entry.item.choiceRule));
  const active = relevant.filter((entry) => entry.active).sort((a, b) => a.id.localeCompare(b.id));
  const regressionIds = active.map((entry) => entry.id);
  const localKeys = new Set(relevant.map(entry => replayKey(entry.item)));
  // All variants of material already reviewed are development data, even after retirement.
  const exposures = typeof seenSources === "function" ? seenSources(pack) : seenSources;
  const knownSources = new Set([...exposures, ...libraryExposure(pack, catalog), ...(judgement?.groups ?? [])]);
  const cases: Array<UpgradePoolCase & { regressionId?: string }> = pack.cases.map((row) => {
    if (row.previousRun || row.choiceRule) knownSources.add(row.sourceGroupId);
    const oldId = row.previousRun?.regressionId;
    // Offline worksheet references only identify rows in this worksheet. They can never fetch a local original.
    if (oldId && !localKeys.has(replayKey(row)))
      return { ...row, critical: true, regressionId: oldId };
    return { ...row };
  });
  const occupied = new Set(cases.map((row) => row.caseId));
  const matches = new Map<string, number[]>();
  if (active.length) cases.forEach((row, index) => {
    const key = replayKey(row);
    matches.set(key, [...(matches.get(key) ?? []), index]);
  });
  const claimed = new Set<string>();
  for (const entry of active) {
    const key = replayKey(entry.item);
    const rows = matches.get(key) ?? [];
    if (claimed.has(key)) throw new Error("同场景、同规则的旧错例重复，请只启用一条后再试。");
    if (rows.length > 1) throw new Error("多道题匹配同一旧错例，请合并重复题后再试。");
    claimed.add(key);
    if (rows.length) {
      const found = cases[rows[0]];
      // Keep the incoming case ID unique, but use the original material so a
      // subsequent failure attaches to its existing history.
      cases[rows[0]] = { ...entry.item, ...((restrictedTask(entry.item) || restrictedTask(found)) && {localOnly:true}), caseId: found.caseId, critical: true, regressionId: entry.id };
    } else {
      let caseId = "regression-" + entry.id;
      while (occupied.has(caseId)) caseId += "-old";
      occupied.add(caseId);
      cases.push({ ...entry.item, ...(restrictedTask(entry.item) && {localOnly:true}), caseId, critical: true, regressionId: entry.id });
    }
  }
  const assigned = [...new Set(cases.map(row => row.sourceGroupId))].filter(id => id !== UNASSIGNED_LEGACY_SOURCE_GROUP);
  const reviewedSources = assigned.filter(id => knownSources.has(id)).sort();
  const groups = assigned.filter(id => !knownSources.has(id)).sort(seededOrder(seed + "/holdout"));
  let reserved = Math.round((groups.length * holdoutPercent) / 100);
  if (groups.length >= 2 && holdoutPercent > 0 && holdoutPercent < 100)
    reserved = Math.min(groups.length - 1, Math.max(1, reserved));
  const holdout = new Set(groups.slice(0, reserved));
  const population: UpgradeCase[] = cases.map((row) => ({
    ...row,
    partition: holdout.has(row.sourceGroupId) ? "holdout" : "development",
  }));
  const eligible = population.filter(
    (row) => row.regressionId || subset === "all" || row.partition === subset,
  );
  if (subset === "regression" && !eligible.length)
    throw new Error("当前没有适用的旧错例。 No active failures for these scenarios.");
  if (reuseOf && subset !== "regression" && population.some(row => row.critical && !eligible.includes(row)))
    throw new Error("有必过题不在取题范围内，请选择全部题目。 Select all tasks to include every required task.");
  if (!eligible.length) throw new Error("当前划分没有可运行的题目；请调整留出比例或取题范围。");
  const capacity = Math.min(
    eligible.length,
    Math.floor(maxCalls / (2 * rounds)),
    mode === "quick" ? 5 : MAX_CASES,
  );
  if (capacity < 1) throw new Error(`至少需要 ${2 * rounds} 次调用才能让两份配置完成一道题。`);
  const required = eligible.filter((row) => row.critical);
  if (required.length > capacity)
    throw new Error("当前预算或快筛上限装不下本集合的全部关键题。请增加预算、使用分层模式或调整关键题。");
  // The adapter has already drawn a reproducible set of source-aligned
  // variants. A second random draw could silently drop one side of a pair.
  const publicOnly = eligible.some(r=>r.choiceRule) && eligible.every(r=>r.choiceRule||r.regressionId);
  if (publicOnly && capacity < eligible.length)
    throw new Error("请增加调用上限或减少公开题数，保留全部译本和旧错。 Increase the budget or sample fewer tasks to keep translations and retests together.");
  const selected = publicOnly ? eligible :
    mode === "quick"
      ? [...required, ...eligible.filter((r) => !r.critical)].slice(0, capacity)
      : selectStratified(eligible, required, capacity, seed);
  if(selected.some(r=>!r.regressionId && r.language?.translationOf && !selected.some(orig=>orig.caseId===r.language?.translationOf)))
    throw Error("译本和原作需要一同选入，请增加预算。 Include the original and its translations together.");
  return {
    version: 1,
    input: {
      pack,
      ...(judgement && { judgement }),
      baselineId,
      candidateId,
      rounds,
      seed,
      mode,
      subset,
      budget,
      holdoutPercent,
      ...(regressionIds.length && { regressionIds }),
      ...(reviewedSources.length && { reviewedSources }),
      ...(entrySource && { entrySource }),
      ...(reuseOf && { reuseOf }),
      ...(supplementOf && { supplementOf }),
    },
    baselineId,
    candidateId,
    rounds,
    seed,
    mode,
    population,
    selected,
    sourceCount: new Set(selected.map((r) => r.sourceGroupId).filter(id => id !== UNASSIGNED_LEGACY_SOURCE_GROUP)).size,
    totalCalls: selected.length * 2 * rounds,
  };
}
