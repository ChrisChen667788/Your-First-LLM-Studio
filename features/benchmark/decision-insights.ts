import { countsForDecision } from "./upgrade-score-breakdown";
import { isClippedAnswer } from "./answer-completeness";
import { callState, requestAccounting, ruleGrade, sides, type UpgradeSide } from "./upgrade-accounting";
import { optionLetter } from "@/lib/agent/benchmark-choice";
import { publicShards, publicSource, type PublicShard } from "./public-catalog";
import type {
  UpgradeDecisionRow, UpgradePair, UpgradeReport, UpgradeReportInput, UpgradeScenarioReport, UpgradeVote,
} from "./upgrade-report";
import { canChoose } from "./blind-review";

export const reasons = {
  pass: ["通过", "Pass", "通過", "통과", "合格"],
  parse: ["JSON 格式", "Invalid JSON", "JSON 格式", "JSON 형식", "JSON 書式"],
  keys: ["字段名或集合", "Keys", "欄位名稱或集合", "필드 이름 또는 집합", "フィールド名または集合"],
  type: ["字段类型", "Field type", "欄位型別", "필드 형식", "フィールド型"],
  value: ["字段值", "Field value", "欄位值", "필드 값", "フィールド値"],
  amount: ["金额", "Amount", "金額", "금액", "金額"],
  label: ["选项格式", "Choice format", "選項格式", "선택지 형식", "選択肢の形式"],
  choice: ["选项错误", "Wrong choice", "選項錯誤", "잘못된 선택", "選択ミス"],
  wrong: ["规则未通过", "Rule failure", "規則未通過", "규칙 미통과", "ルール不合格"],
  clipped: ["输入或输出不完整", "Clipped", "輸入或輸出不完整", "입출력 불완전", "入出力が不完全"],
  timeout: ["超时", "Timeout", "逾時", "시간 초과", "タイムアウト"],
  oom: ["内存不足", "Out of memory", "記憶體不足", "메모리 부족", "メモリ不足"],
  cancelled: ["取消", "Cancelled", "取消", "취소", "キャンセル"],
  failed: ["请求失败", "Request failed", "請求失敗", "요청 실패", "リクエスト失敗"],
  skipped: ["未派发", "Not sent", "未派發", "전송 안 됨", "未送信"],
  missing: ["缺答卷", "Missing", "缺答卷", "답변 누락", "未回答"],
  unknown: ["待核实", "Unverified", "待核實", "미확인", "未確認"],
  preference: ["人工偏好", "Human preference", "人工偏好", "직접 선택", "人の好み"],
} as const;
export type Reason = keyof typeof reasons;

// One primary diagnosis per side. A misspelled key also causes a missing value.
// Count it once, at the first failed prerequisite. Keep the original checks in the row.
export function primaryReason(pair: UpgradePair, side: UpgradeSide, choice: boolean): Reason {
  const sample = pair[side];
  const state = callState(sample);
  if (state !== "completed" && state !== "reused") return state;
  if (isClippedAnswer(sample)) return "clipped";
  const grade = ruleGrade(pair, side);
  if (grade === "unverified") return "unknown";
  if (grade !== "wrong") return grade;
  const evaluation = sample?.evaluation;
  if (choice && evaluation?.extractedPrediction)
    return evaluation.extractedPrediction.length === 1 ? "choice" : "label";
  if (evaluation?.checks?.some(check => check.kind === "type" && check.status === "fail" && check.actual === "missing"))
    return "keys";
  for (const kind of ["parse", "keys", "type", "value", "amount"] as const)
    if (evaluation?.checks?.some(check => check.kind === kind && check.status === "fail")) return kind;
  return "wrong";
}

export function hasCompletedReview(pair: UpgradePair, vote?: UpgradeVote) {
  return pair.canVote && vote?.pairId === pair.id && !!vote.check &&
    vote.choice !== "skip" && canChoose(vote.choice, vote.check);
}

const catalog = new Map(publicShards.map(entry => [entry.id, entry]));
export type Translation = {
  shard: PublicShard;
  itemKey: string;
  answer: string;
  source: string;
  itemId: string;
};
export function taskLanguages(input: UpgradeReportInput) {
  const result = new Map<string, Translation>();
  const seen = new Set<string>();
  for (const item of input.log.personalCaseSnapshot ?? []) {
    if (seen.has(item.caseId)) {
      result.delete(item.caseId);
      continue;
    }
    seen.add(item.caseId);
    const rule = item.choiceRule;
    if (!rule || rule.version !== "choice-v1" || !rule.itemKey || item.jsonRule) continue;
    const shard = catalog.get(rule.shardId);
    if (!shard || shard.locale !== rule.locale || !/^[A-D]$/.test(rule.answer)) continue;
    if (item.caseId !== shard.id + ":" + rule.itemKey || item.source !== publicSource(shard)) continue;
    result.set(item.caseId, { shard, answer: rule.answer, itemKey: rule.itemKey, source: item.sourceGroupId, itemId: item.itemId });
  }
  return result;
}

export const outcomes = {
  improved: ["改善", "Improved", "改善", "개선", "改善"],
  tied: ["打平", "Tied", "平手", "동점", "同点"],
  regressed: ["退步", "Regressed", "退步", "악화", "悪化"],
  "both-failed": ["双方未通过", "Both failed", "雙方未通過", "모두 미통과", "両方不合格"],
  unknown: ["待核实", "Unverified", "待核實", "미확인", "未確認"],
} as const;

type RowInsight = {
  number: number;
  row: UpgradeDecisionRow;
  pair: UpgradePair;
  language?: Translation;
  baseline: Reason;
  candidate: Reason;
  deciding: boolean;
  pivotalGroup: boolean;
  unstable: boolean;
};
export type InsightFilter = {
  outcome?: keyof typeof outcomes;
  side?: UpgradeSide;
  reason?: Reason;
  language?: string;
  subset?: "deciding" | "critical" | "regression" | "unstable" | "retried" | "unverified" | "holdout";
  search?: string;
};

export function indexInsights(
  scene: UpgradeScenarioReport, pairs: Map<string, UpgradePair>, languages: Map<string, Translation>, requireHoldout = true,
) {
  const deciding = new Set(scene.decidingIds);
  const pivotal = new Set(scene.influence === "pivotal" ?
    scene.rows.filter(row => deciding.has(row.pairId)).map(row => row.sourceGroupId) : []);
  const result: RowInsight[] = [];
  const outcomesByCase = new Map<string, Set<string>>();
  for (const [i, row] of scene.rows.entries()) {
    const pair = pairs.get(row.pairId);
    if (!pair) continue;
    const language = pair.sameCase ? languages.get(row.caseId) : undefined;
    const verified = row.outcome !== "unknown" && !pair.preference;
    if (verified) {
      const marks = outcomesByCase.get(row.caseId) ?? new Set<string>();
      marks.add(row.outcome);
      outcomesByCase.set(row.caseId, marks);
    }
    result.push({
      number: i + 1, row, pair, language,
      baseline: primaryReason(pair, "baseline", !!language || !!pair.choiceRule),
      candidate: primaryReason(pair, "candidate", !!language || !!pair.choiceRule),
      deciding: deciding.has(row.pairId),
      pivotalGroup: countsForDecision(pair, requireHoldout) && row.delta !== null && pivotal.has(row.sourceGroupId),
      unstable: false,
    });
  }
  for (const r of result) r.unstable = (outcomesByCase.get(r.pair.caseId)?.size ?? 0) > 1;
  // Stable partition, preserving the original per-scene question/round numbers.
  return [...result.filter(r => r.deciding), ...result.filter(r => !r.deciding)];
}
export type Insights = ReturnType<typeof indexInsights>;
export function filterInsights(items: Insights, filters: InsightFilter) {
  const term = filters.search?.trim().toLocaleLowerCase();
  return items.filter(item => {
    const { row, pair } = item;
    if (term && ![row.prompt, row.caseId, row.stratum, row.sourceGroupId]
      .some(field => field.toLocaleLowerCase().includes(term))) return false;
    if (filters.language && filters.language !== item.language?.shard.locale) return false;
    if (filters.outcome && filters.outcome !== row.outcome) return false;
    if (filters.reason && !sides.some(side =>
      (!filters.side || side === filters.side) && item[side] === filters.reason)) return false;
    switch (filters.subset) {
      case "deciding": return item.deciding || item.pivotalGroup;
      case "critical": return pair.critical;
      case "regression": return !!pair.regressionId;
      case "holdout": return pair.holdout && !pair.regressionId;
      case "unstable": return item.unstable;
      case "unverified": return row.delta === null || row.outcome === "unknown";
      case "retried": return sides.some(side => pair[side]?.priorAttempts?.length);
      default: return true;
    }
  });
}

function tally(items: Insights) {
  const results = { improved: 0, tied: 0, regressed: 0, "both-failed": 0, unknown: 0 };
  for (const { row, pair } of items) {
    if (pair.preference || row.outcome === "unknown") results.unknown++;
    else results[row.outcome]++;
  }
  return results;
}
function breakdown(items: Insights, side: UpgradeSide) {
  const primary: Partial<Record<Reason, number>> = {};
  for (const item of items) {
    const reason = item[side];
    primary[reason] = (primary[reason] ?? 0) + 1;
  }
  return { primary, requests: requestAccounting(items.map(r => r.pair[side])) };
}

// This is a diagnostic export, not an archive. Do not spread a report, row,
// language descriptor, free-text finding, target identifier or reviewer input here.
export function diagnosticSummary(items: Insights, adjusted: boolean) {
  return {
    format: "decision-diagnostics-v1",
    adjusted,
    pairs: items.length,
    objective: tally(items.filter(item => !item.pair.preference)),
    priorFailures: tally(items.filter(item => item.pair.regressionId)),
    unstableCases: new Set(items.filter(item => item.unstable).map(item => item.row.caseId)).size,
    baseline: breakdown(items, "baseline"),
    candidate: breakdown(items, "candidate"),
  };
}

type Aligned = {
  baseline: Record<"both" | "neither" | "first" | "second", number>;
  candidate: Record<"both" | "neither" | "first" | "second", number>;
};
type Match = {
  pair: UpgradePair;
  language: Translation;
  verified: boolean;
};
function groupScore(records: Match[]) {
  const verified = records.filter(record => record.verified);
  return {
    planned: records.length, comparable: verified.length,
    sources: new Set(verified.map(entry => entry.language.source)).size,
    baseline: verified.filter(r => r.pair.baseline?.passed).length,
    candidate: verified.filter(r => r.pair.candidate?.passed).length,
  };
}

// Never align by array position. A shared item key is only meaningful within
// a single benchmark family, source document and round. Any ambiguity is excluded.
function align(first: Match[], second: Match[]) {
  const groups = new Map<string, [Match[], Match[]]>();
  for (const [i, entries] of [first, second].entries())
    for (const entry of entries) {
      const key = JSON.stringify([entry.language.itemKey, entry.pair.round]);
      const matches = groups.get(key) ?? [[], []];
      matches[i].push(entry);
      groups.set(key, matches);
    }
  const aligned: Aligned = {
    baseline: { both: 0, neither: 0, first: 0, second: 0 },
    candidate: { both: 0, neither: 0, first: 0, second: 0 },
  };
  const excluded = { missing: 0, duplicate: 0, source: 0, answer: 0, unverified: 0 };
  let comparable = 0;
  const discrepancies: { number: number; first: UpgradePair; second: UpgradePair }[] = [];
  for (const [a, b] of groups.values()) {
    if (a.length > 1 || b.length > 1) { excluded.duplicate++; continue; }
    if (!a.length || !b.length) { excluded.missing++; continue; }
    const left = a[0], right = b[0];
    if (!left.language.source || left.language.source !== right.language.source) { excluded.source++; continue; }
    if (left.language.answer !== right.language.answer) { excluded.answer++; continue; }
    if (!left.verified || !right.verified) { excluded.unverified++; continue; }
    comparable++;
    let difference = false;
    for (const side of sides) {
      const x = left.pair[side]?.passed, y = right.pair[side]?.passed;
      if (x !== y) difference = true;
      aligned[side][x && y ? "both" : x ? "first" : y ? "second" : "neither"]++;
    }
    if (difference) discrepancies.push({ number: comparable, first: left.pair, second: right.pair });
  }
  return { aligned, excluded, comparable, discrepancies };
}

/** Recompute the exact option on both sides before attributing a language change. */
export function verifiedChoicePair(pair: UpgradePair, language: Translation) {
  return pair.sameCase && !pair.preference && !pair.problems.length && sides.every(side => {
    const sample = pair[side];
    const evaluation = sample?.evaluation;
    if (!sample || isClippedAnswer(sample) || sample.outputText == null ||
      !["wrong", "pass"].includes(ruleGrade(pair, side)) || evaluation?.evaluatorId !== "choice-v1" ||
      evaluation.evaluatorVersion !== "1" || evaluation.configId !== language.itemId ||
      evaluation.extractedGold?.length !== 1 || evaluation.extractedGold[0] !== language.answer) return false;
    const letter = optionLetter(sample.outputText);
    return evaluation.extractedPrediction?.length === Number(!!letter) &&
      (!letter || evaluation.extractedPrediction[0] === letter) && sample.passed === (letter === language.answer);
  });
}

export function languageInsights(
  pairs: UpgradePair[], report: UpgradeReport, languages: Map<string, Translation>,
) {
  const byId = new Map(report.scenarios.flatMap(scene => scene.rows.map(row => [row.pairId, row] as const)));
  const groups = new Map<PublicShard, Match[]>();
  for (const pair of pairs) {
    const language = languages.get(pair.caseId);
    if (!language || pair.preference || pair.regressionId) continue;
    const row = byId.get(pair.id);
    const verified = !!row && row.outcome !== "unknown" && verifiedChoicePair(pair, language);
    const records = groups.get(language.shard) ?? [];
    records.push({ pair, language, verified });
    groups.set(language.shard, records);
  }
  const scores = Array.from(groups, ([shard, records]) => ({ shard, ...groupScore(records) }));
  const [first, second] = scores;
  const comparison = scores.length === 2 && first.shard.family === second.shard.family &&
    first.shard.revision === second.shard.revision && first.shard.locale !== second.shard.locale
    ? align(groups.get(first.shard)!, groups.get(second.shard)!) : undefined;
  return { scores, comparison };
}
