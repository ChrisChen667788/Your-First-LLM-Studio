import { returnTaskKey } from "./return-material";
import { verifiedRetestRound } from "./retest-coverage";
import { changeFields, validRetestRun } from "./retest-history";
import { sameUpgradeScope } from "./upgrade-regression-types";
import { reportInput, type UpgradeSession } from "./upgrade-session";
import { buildUpgradePairs, type UpgradePair } from "./upgrade-report";
import type { Trail, TrailColumn, TrailCell, TrailStop } from "./switch-trail";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";

export function followOrigins(start: string, depth: number, find: (id: string) => UpgradeSession | undefined) {
  const sessions: UpgradeSession[] = [];
  const seen = new Set<string>();
  const runs = new Set<string>();
  const stop = (stop: TrailStop) => ({ sessions, stop });
  let id = start,
    expected: string | undefined;
  if (!Number.isInteger(depth) || depth < 2 || depth > 8) return stop("invalid");
  while (sessions.length < depth) {
    if (seen.has(id)) return stop("loop");
    const row = find(id);
    if (!row) return stop("missing");
    if (row.id !== id || !row.plan.input.pack.scope || row.plan.input.supplementOf) return stop("invalid");
    if (sessions.length && !sameUpgradeScope(row.plan.input.pack.scope, sessions[0].plan.input.pack.scope))
      return stop("scope");
    const job = row.jobs.evaluation;
    if (job?.status !== "completed" || job.retryable || !job.runId) return stop("incomplete");
    if (expected !== undefined && expected !== job.runId) return stop("stale");
    if (runs.has(job.runId)) return stop("loop");
    seen.add(id);
    runs.add(job.runId);
    sessions.push(row);
    const parent = row.plan.input.reuseOf;
    if (!parent) return stop("root");
    if (!parent.id || !parent.runId) return stop("invalid");
    id = parent.id;
    expected = parent.runId;
  }
  return stop("depth");
}

function grade(pairs: UpgradePair[] | undefined, n: number): TrailCell {
  if (!pairs || pairs.length !== n) return "unverified";
  const pass: boolean[] = [],
    elapsed: (number | null)[] = [];
  let baseline = 0;
  for (const [index, pair] of pairs.entries()) {
    if (pair.round !== index + 1) return "unverified";
    if (pair.baseline?.resumedFromCheckpoint || pair.candidate?.resumedFromCheckpoint) return "checkpoint";
    const grade = verifiedRetestRound(pair);
    if (grade === "unknown") return "unverified";
    if (grade === "human") return "blind";
    if (grade === "both" || grade === "worse") baseline++;
    pass.push(grade === "gain" || grade === "both");
    const ms = pair.candidate!.latencyMs;
    // A last-attempt time cannot stand in for an end-to-end wait.
    elapsed.push(!pair.candidate!.priorAttempts?.length && Number.isFinite(ms) && ms >= 0 ? ms : null);
  }
  return { pass, elapsed, baseline };
}

function lookup(row: UpgradeSession) {
  const keys = new Map<string, string | null>(),
    ids = new Set<string>();
  for (const task of row.plan.selected) {
    const key = returnTaskKey(task);
    keys.set(key, keys.has(key) ? null : task.caseId);
    ids.add(task.caseId);
  }
  return { ids, keys };
}

// Only one answer log lives here at a time. Prior prompts, IDs, file paths,
// human preferences and model names never leave this module.
export function buildTrail(
  source: ReturnType<typeof followOrigins>,
  read: (run: string) => StoredBenchmarkLog | null | undefined,
): Trail | null {
  const current = source.sessions[0];
  if (!current) return null;
  const anchor = lookup(current);
  const columns: TrailColumn[] = [];
  const logs = new Set<string>(),
    models = new Map<string, number>();
  let logId = "",
    stop = source.stop;
  for (const row of source.sessions) {
    const log = read(row.jobs.evaluation!.runId);
    if (!log) {
      stop = "missing";
      break;
    }
    if (logs.has(log.id)) {
      stop = "loop";
      break;
    }
    if (!validRetestRun({ session: row, log })) {
      stop = "invalid";
      break;
    }
    if (!columns.length) logId = log.id;
    logs.add(log.id);
    const { keys, ids } = lookup(row);
    const changes: TrailColumn["changes"] = changeFields.filter((key) => row.settings[key] !== current.settings[key]);
    if (row.plan.rounds !== current.plan.rounds) changes.push("rounds");
    if (row.identities[0].variantKey !== current.identities[0].variantKey) changes.push("baseline");
    if (row.buildDigest !== current.buildDigest) changes.push("build");
    const candidate = row.identities[1].variantKey;
    if (!models.has(candidate)) models.set(candidate, models.size + 1);
    const byId = new Map<string, UpgradePair[]>();
    if (!changes.length)
      for (const pair of buildUpgradePairs(reportInput(row, log))) {
        const list = byId.get(pair.caseId) ?? [];
        list.push(pair);
        byId.set(pair.caseId, list);
      }
    const cells = current.plan.selected.map((task): TrailCell => {
      if (!task.jsonRule && !task.choiceRule) return "blind";
      const key = returnTaskKey(task),
        match = keys.get(key);
      if (match === null || anchor.keys.get(key) === null) return "ambiguous";
      if (!match) return ids.has(task.caseId) ? "revised" : "absent";
      if (changes.length) return "conditions";
      return grade(byId.get(match), row.plan.rounds);
    });
    columns.push({ cells, runs: row.plan.rounds, changes, model: models.get(candidate)! });
  }
  return columns.length ? { manifest: current.plan.manifestDigest!, logId, stop, columns: columns.reverse() } : null;
}
