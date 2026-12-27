import { createHash } from "node:crypto";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import { transitionOf, verifiedRetestRound } from "./retest-coverage";
import { returnTaskKey } from "./return-material";
import { dispatchManifest, type UpgradeCase } from "./upgrade-planner";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { buildUpgradePairs, type UpgradePair } from "./upgrade-report";
import { reportInput, type UpgradeSession } from "./upgrade-session";

type Run = { session: UpgradeSession; log: StoredBenchmarkLog };
type Compared = ReturnType<typeof transitionOf>;
type Skipped = "unverified" | "conditions" | "no-match" | "ambiguous" | "manual";
export type CandidateTransition = { state: Skipped } | { state: Compared; previous: number; current: number };
export const changeFields = ["contextWindow", "maxTokens", "thinkingMode", "changeKind"] as const;
export type ChangedField = typeof changeFields[number];
export type RetestHistory = {
  settingsChanged?: ChangedField[];
  manifest: string;
  logId: string;
  previousRuns: number;
  currentRuns: number;
  entries: Array<CandidateTransition | null>;
};

export function validRetestRun({ session, log }: Run) {
  const { settings, policy, identities, plan, jobs } = session;
  const job = jobs.evaluation;
  if (!job || job.status !== "completed" || job.retryable || !job.runId || !log.id ||
      job.runId !== (log.runId ?? log.id) || !plan.manifestDigest || plan.input.supplementOf ||
      !Number.isInteger(plan.rounds) || plan.rounds < 1 || plan.rounds > 10 || plan.rounds !== log.runs ||
      plan.rounds !== plan.input.rounds || plan.baselineId !== plan.input.baselineId ||
      plan.candidateId !== plan.input.candidateId || plan.totalCalls !== plan.selected.length * plan.rounds * 2 ||
      plan.selected.length > 256 || new Set(plan.selected.map(item => item.caseId)).size !== plan.selected.length)
    return false;
  return createHash("sha256")
    .update(dispatchManifest(plan, settings, policy, identities.map(model => model.variantKey)))
    .digest("hex") === plan.manifestDigest;
}

function index({ session, log }: Run) {
  const tasks = session.plan.selected;
  const keys = tasks.map(returnTaskKey);
  const byKey = new Map<string, UpgradeCase | null>();
  keys.forEach((key, i) => byKey.set(key, byKey.has(key) ? null : tasks[i]));
  const answers = new Map<string, UpgradePair[]>();
  for (const pair of buildUpgradePairs(reportInput(session, log))) {
    const rounds = answers.get(pair.caseId) ?? [];
    rounds.push(pair);
    answers.set(pair.caseId, rounds);
  }
  return { keys, byKey, answers };
}

function passes(pairs: UpgradePair[] | undefined, runs: number) {
  if (!pairs || pairs.length !== runs) return null;
  let count = 0;
  for (const [i, pair] of pairs.entries()) {
    if (pair.round !== i + 1 || pair.candidate?.resumedFromCheckpoint || pair.baseline?.resumedFromCheckpoint) return null;
    const status = verifiedRetestRound(pair);
    if (status === "unknown" || status === "human") return null;
    if (status === "gain" || status === "both") count++;
  }
  return count;
}

// Match the trail's line-ending and Unicode normalization while preserving
// leading and trailing whitespace in saved prompts. Source identities stay exact.
function pairedPrompt(text: string) {
  return text.replace(/\r\n?/g, "\n").normalize("NFC");
}

// Compare observed candidate grades only. These are neither independent test
// cases nor proof that a change of model caused a fix. The old run may predate
// tagging the failure, so regression IDs and case IDs cannot identify a match.
export function candidateTransitions(prior: Run, next: Run): RetestHistory | null {
  const before = prior.session, after = next.session;
  const origin = after.plan.input.reuseOf;
  if (!origin || origin.id !== before.id || before.id === after.id ||
      origin.runId !== before.jobs.evaluation?.runId || origin.runId === after.jobs.evaluation?.runId ||
      prior.log.id === next.log.id || !sameUpgradeScope(before.plan.input.pack.scope, after.plan.input.pack.scope) ||
      !validRetestRun(prior) || !validRetestRun(next)) return null;

  const previousRuns = before.plan.rounds, currentRuns = after.plan.rounds;
  const old = index(prior), recent = index(next);
  const settingsChanged = changeFields.filter(key => before.settings[key] !== after.settings[key]);
  const entries = after.plan.selected.map((task, i): CandidateTransition | null => {
    if (!task.regressionId) return null;
    if (!task.jsonRule && !task.choiceRule) return { state: "manual" };
    const key = recent.keys[i];
    const match = old.byKey.get(key);
    if (match === null || !recent.byKey.get(key)) return { state: "ambiguous" };
    if (!match || pairedPrompt(match.prompt) !== pairedPrompt(task.prompt) || match.sourceGroupId !== task.sourceGroupId ||
      match.scenario !== task.scenario) return { state: "no-match" };
    if (settingsChanged.length) return { state: "conditions" };
    const previous = passes(old.answers.get(match.caseId), previousRuns);
    const current = passes(recent.answers.get(task.caseId), currentRuns);
    if (previous === null || current === null) return { state: "unverified" };
    const state = transitionOf(previous, previousRuns, current, currentRuns);
    return { state, previous, current };
  });
  // Return positions in the current frozen plan, never keys containing
  // prompts, source names, model paths, raw answers or human review votes.
  return { manifest: after.plan.manifestDigest!, logId: next.log.id, previousRuns, currentRuns, entries,
    ...(entries.some(x=>x?.state==="conditions") && {settingsChanged}) };
}
