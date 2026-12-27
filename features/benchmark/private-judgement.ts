import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import type {
  UpgradePack,
  UpgradePlan,
  UpgradePoolCase,
} from "./upgrade-planner";
import type { UpgradeSession } from "./upgrade-session";
import { interfaceText } from "@/components/layout/workspace-routes";
import { checkTaskPrivacy } from "./task-input";

export type JudgementRule = {
  caseId: string;
  criterion: string;
  required: string;
  forbidden: string;
};
export type PrivateJudgement = {
  version: 1;
  rules: JudgementRule[];
  groups: string[];
};
export type JudgementProblem =
  "selection" | "criterion" | "privacy" | "conflict";
export type JudgementMark = "met" | "missed" | "unclear";
export type JudgementDiff = {
  added: number;
  removed: number;
  changed: number;
  unchanged: number;
};
const clean = (s: string) => s.trim().normalize("NFC").replace(/\r\n?/g, "\n");
const folded = (s: string) =>
  clean(s)
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .replace(/\s+/gu, " ")
    .toLowerCase();
const keys = ["criterion", "required", "forbidden"] as const;
const isObject = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x);
const criterionChanged = (a: JudgementRule, b: JudgementRule) =>
  keys.some((k) => clean(a[k]) !== clean(b[k]));

export function ruleProblem(row: unknown): JudgementProblem | null {
  if (
    !isObject(row) ||
    typeof row.caseId !== "string" ||
    Object.keys(row).some((k) => !["caseId", ...keys].includes(k))
  )
    return "selection";
  for (const k of keys) {
    const value = row[k];
    if (
      typeof value !== "string" ||
      value.length > (k === "criterion" ? 600 : 120) ||
      (k === "criterion" && !folded(value)) ||
      /[\uD800-\uDFFF]/u.test(value)
    )
      return "criterion";
    try {
      checkTaskPrivacy(value, interfaceText("zh-CN"));
    } catch {
      return "privacy";
    }
  }
  const { required, forbidden } = row as JudgementRule;
  if (folded(forbidden) && folded(required).includes(folded(forbidden)))
    return "conflict";
  return null;
}

export function judgementProblem(
  rows: JudgementRule[],
  pack: UpgradePack,
): JudgementProblem | null {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 3)
    return "selection";
  const seen = new Set<string>();
  for (const row of rows) {
    const error = ruleProblem(row);
    if (error) return error;
    const matches = pack.cases.filter((c) => c.caseId === row.caseId);
    if (matches.length !== 1 || matches[0].choiceRule || seen.has(row.caseId))
      return "selection";
    seen.add(row.caseId);
  }
  return null;
}

// Exposure follows both the original material group and duplicate prompts assigned
// to new source names. Recompute it from the pack, never accept caller-supplied ids.
export function parseJudgement(
  raw: unknown,
  pack: UpgradePack,
): PrivateJudgement | undefined {
  if (raw === undefined) return undefined;
  if (
    !isObject(raw) ||
    raw.version !== 1 ||
    Object.keys(raw).some((k) => !["rules", "version", "groups"].includes(k)) ||
    !Array.isArray(raw.rules) ||
    judgementProblem(raw.rules, pack)
  )
    throw Error("私题试评设置无效。");
  const rules: JudgementRule[] = raw.rules.map(
    ({ caseId, criterion, required, forbidden }) => ({
      caseId,
      criterion: clean(criterion),
      required: clean(required),
      forbidden: clean(forbidden),
    }),
  );
  const selected = new Set(rules.map((r) => r.caseId));
  const groups = new Set(
    pack.cases
      .filter((r) => selected.has(r.caseId))
      .map((r) => r.sourceGroupId),
  );
  const prompts = new Set<string>();
  const material = pack.cases.map((c) => ({
    group: c.sourceGroupId,
    text: clean(c.prompt),
  }));
  let previous = 0;
  while (groups.size !== previous) {
    previous = groups.size;
    for (const { group, text } of material)
      if (groups.has(group)) prompts.add(text);
    for (const { group, text } of material)
      if (prompts.has(text)) groups.add(group);
  }
  return { version: 1, rules, groups: [...groups].sort() };
}

export function judgementCases(plan: UpgradePlan): UpgradePoolCase[] {
  if (!plan.input?.judgement) return [];
  const { pack, judgement } = plan.input;
  const frozen = parseJudgement(judgement, pack)!;
  if (JSON.stringify(frozen.groups) !== JSON.stringify(judgement.groups))
    throw Error("试评来源组已变化。");
  return frozen.rules.map((rule) =>
    pack.cases.find((c) => c.caseId === rule.caseId)!,
  );
}
export function pilotCalls(plan: UpgradePlan) {
  return 2 * Math.max(1, judgementCases(plan).length);
}

export function judgementChanges(
  before: UpgradePlan | undefined,
  pack: UpgradePack,
  after: JudgementRule[],
): JudgementDiff {
  const old = before?.input.judgement?.rules ?? [];
  const counts = {
    added: 0,
    removed: old.filter((r) => !after.some((n) => n.caseId === r.caseId))
      .length,
    changed: 0,
    unchanged: 0,
  };
  for (const r of after) {
    const prior = old.find((o) => o.caseId === r.caseId);
    if (!prior) {
      counts.added++;
      continue;
    }
    const a = before?.input.pack.cases.find((c) => c.caseId === r.caseId);
    const b = pack.cases.find((c) => c.caseId === r.caseId);
    if (
      !a ||
      !b ||
      a.prompt !== b.prompt ||
      a.sourceGroupId !== b.sourceGroupId ||
      JSON.stringify([a.jsonRule, a.contextProbe, a.scenario]) !==
        JSON.stringify([b.jsonRule, b.contextProbe, b.scenario]) ||
      criterionChanged(prior, r)
    )
      counts.changed++;
    else counts.unchanged++;
  }
  return counts;
}

export type JudgementPair = {
  rule: JudgementRule;
  prompt: string;
  answers: (string | null)[];
};

// Never link a changed rule, an old attempt or a truncated body to a judgement.
// Absence of an answer and a human's inability to judge an answer stay distinct.
export function judgementPairs(
  session: UpgradeSession,
  log: StoredBenchmarkLog | null,
): JudgementPair[] {
  const { plan, jobs } = session;
  const cfg = plan.input.judgement;
  const snapshot = log?.personalCaseSnapshot;
  if (
    !cfg ||
    !plan.manifestDigest ||
    !log ||
    !snapshot ||
    !jobs.pilot ||
    jobs.pilot.pilotManifest !== plan.manifestDigest ||
    (log.runId ?? log.id) !== jobs.pilot.runId ||
    snapshot.length !== cfg.rules.length ||
    log.results.length !== 2
  )
    return [];
  const tasks = judgementCases(plan);
  const result = [plan.baselineId, plan.candidateId].map((id) =>
    log.results.find((t) => t.targetId === id),
  );
  if (
    result.some(
      (r, i) =>
        !r ||
        r.modelIdentity?.variantKey !== session.identities[i]?.variantKey ||
        r.samples.length > tasks.length,
    )
  )
    return [];
  const seen = new Set<string>();
  const pairs: JudgementPair[] = [];
  for (const [i, task] of tasks.entries()) {
    const item = snapshot[i];
    if (
      !item?.itemId ||
      seen.has(item.itemId) ||
      item.caseId !== task.caseId ||
      item.sourceGroupId !== task.sourceGroupId ||
      item.prompt !== task.prompt
    )
      return [];
    seen.add(item.itemId);
    const answers = result.map((group) => {
      const rows = group!.samples.filter((s) => s.itemId === item.itemId);
      const sample = rows[0];
      if (
        rows.length !== 1 ||
        sample.run !== i + 1 ||
        !sample.ok ||
        sample.skipped ||
        sample.dispatched === false ||
        sample.dispatchUnknown ||
        sample.outputTruncated ||
        sample.finishReason === "length" ||
        !sample.outputText?.trim()
      )
        return null;
      return sample.outputText;
    });
    pairs.push({ rule: cfg.rules[i], prompt: task.prompt, answers });
  }
  return pairs;
}

export function judgementCounts(
  pairs: JudgementPair[],
  marks: ReadonlyMap<number, JudgementMark>,
) {
  const counts = {
    tasks: pairs.length,
    met: 0,
    missed: 0,
    unclear: 0,
    unavailable: 0,
    pending: 0,
  };
  for (const [i, p] of pairs.entries())
    for (const [side, answer] of p.answers.entries()) {
      const mark = marks.get(i * 2 + side);
      if (!answer) counts.unavailable++;
      else if (mark === "met" || mark === "missed" || mark === "unclear")
        counts[mark]++;
      else counts.pending++;
    }
  return counts;
}

export function trialPending({ plan, jobs }: UpgradeSession) {
  return (
    !!plan.input?.judgement &&
    (!plan.manifestDigest ||
      jobs.pilot?.pilotManifest !== plan.manifestDigest ||
      jobs.pilot?.status !== "completed" ||
      !!jobs.pilot.retryable)
  );
}
