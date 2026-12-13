import { isInferenceOutOfMemory, isSkippedBenchmarkSample } from "@/lib/agent/metrics";
import type { AgentBenchmarkSample } from "@/lib/agent/types";
import type { UpgradePair, UpgradeReport } from "./upgrade-report";

export const sides = ["baseline", "candidate"] as const;
export type UpgradeSide = (typeof sides)[number];
export const callStates = ["completed", "reused", "timeout", "oom", "cancelled", "failed", "skipped", "missing", "unknown"] as const;
export const grades = ["pass", "wrong", "unverified", "preference"] as const;
export type CallState = (typeof callStates)[number];

// Only a scored rule result on the frozen, verified configuration can pass.
// A preference vote never adds to this denominator.
export function ruleGrade(pair: UpgradePair, side: UpgradeSide): (typeof grades)[number] {
  if (pair.preference) return "preference";
  const s = pair[side];
  const verified = side === "baseline" ? pair.baselineVerified : pair.candidateVerified;
  if (!verified || !s?.ok || s.dispatched === false || s.skipped || s.evaluation?.status !== "scored" || typeof s.passed !== "boolean")
    return "unverified";
  return s.passed ? "pass" : "wrong";
}

export function callState(s?: AgentBenchmarkSample): CallState {
  if (!s) return "missing";
  if (s.dispatched === false || s.skipped || (s.dispatched === undefined && isSkippedBenchmarkSample(s))) return "skipped";
  if (s.resumedFromCheckpoint) return s.ok ? "reused" : "unknown";
  if (s.ok) return "completed";
  // Legacy prewarm failures created one placeholder per question. Without
  // a dispatch marker, a zero cannot prove that a request was attempted.
  if (s.dispatched !== true && !(Number.isFinite(s.latencyMs) && s.latencyMs > 0)) return "unknown";
  if (isInferenceOutOfMemory(s.warning)) return "oom";
  if (/timed?\s*out|deadline|超时/i.test(s.warning ?? "")) return "timeout";
  if (/cancel|abort|取消|中止/i.test(s.warning ?? "")) return "cancelled";
  return "failed";
}

export function measuredWait(s?: AgentBenchmarkSample, state = callState(s)) {
  if (!s || state === "skipped" || state === "missing" || state === "unknown" || state === "reused") return null;
  return Number.isFinite(s.latencyMs) && s.latencyMs >= 0 ? s.latencyMs : null;
}

// Sum request durations independently of load time and elapsed wall time.
// A partial sum cannot stand in for an unknown total.
export function requestAccounting(samples: Array<AgentBenchmarkSample | undefined>) {
  let completed = 0, failed = 0, skipped = 0, missing = 0, reused = 0, unknown = 0;
  let timeouts = 0, oom = 0, cancelled = 0;
  let successfulMs = 0, failedMs = 0, timedSuccesses = 0, timedFailures = 0;
  for (const sample of samples) {
    const state = callState(sample);
    if (state === "skipped") { skipped++; continue; }
    if (state === "missing") { missing++; continue; }
    if (state === "reused") { reused++; continue; }
    if (state === "unknown") { unknown++; continue; }
    const wait = measuredWait(sample, state);
    if (state === "completed") {
      completed++;
      if (wait !== null) { successfulMs += wait; timedSuccesses++; }
    } else {
      failed++;
      if (state === "timeout") timeouts++;
      if (state === "oom") oom++;
      if (state === "cancelled") cancelled++;
      if (wait !== null) { failedMs += wait; timedFailures++; }
    }
  }
  const attempted = completed + failed;
  const incomplete = !!(unknown || missing || failed !== timedFailures || completed !== timedSuccesses);
  return {
    planned: samples.length, attempted, completed, reused, failed, skipped, missing, unknown,
    timeouts, oom, cancelled,
    successfulRequestMs: completed && completed === timedSuccesses ? successfulMs : null,
    failedRequestMs: failed && failed === timedFailures ? failedMs : null,
    attemptedRequestMs: attempted && !incomplete ? successfulMs + failedMs : null,
  };
}

function accountSide(pairs: UpgradePair[], side: UpgradeSide) {
  const results = pairs.map(pair => ruleGrade(pair, side));
  return {
    ...requestAccounting(pairs.map(pair => pair[side])),
    rulePlanned: results.filter(g => g !== "preference").length,
    scored: results.filter(g => g === "pass" || g === "wrong").length,
    strictPassed: results.filter(g => g === "pass").length,
  };
}

export type SideAccounting = ReturnType<typeof accountSide>;
export type ScenarioAccounting = Record<UpgradeSide, SideAccounting>;

/** Same order as the report. Only counts and measurements cross the export boundary. */
export function upgradeAccounting(pairs: UpgradePair[], report: UpgradeReport): ScenarioAccounting[] {
  const byScene = new Map<string, UpgradePair[]>();
  for (const p of pairs) {
    if (!byScene.has(p.scenario)) byScene.set(p.scenario, []);
    byScene.get(p.scenario)!.push(p);
  }
  return report.scenarios.map(s => {
    const rows = byScene.get(s.scenario) ?? [];
    return { baseline: accountSide(rows, "baseline"), candidate: accountSide(rows, "candidate") };
  });
}
