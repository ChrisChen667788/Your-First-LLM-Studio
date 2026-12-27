import { portableRecipe, type Receipt } from "./device-receipt";
import { runCoverage } from "./device-insights";
import { publicTasks, workloadOf } from "./device-tasks";

export const sampleLimit = 3;
export const freshnessMs = 30000;
export type Pressure = {
  sensor: "darwin-vm" | "available-ratio";
  level: "normal" | "warning" | "critical";
};
export type Reading = Pressure & { at: number; received: number };
export function decodePressure(value: unknown): Pressure | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { sensor, level } = value as Partial<Pressure>;
  if (
    (sensor !== "darwin-vm" && sensor !== "available-ratio") ||
    (level !== "normal" && level !== "warning" && level !== "critical")
  )
    return null;
  return { sensor, level };
}
export function reading(value: unknown, now: number, tick: number): Reading | null {
  const observed = decodePressure(value);
  if (!observed) return null;
  const at = (value as { at?: unknown }).at;
  if (typeof at !== "number" || !Number.isSafeInteger(at) || at <= 0 || at > now || !Number.isFinite(tick))
    return null;
  return { ...observed, at, received: tick };
}

// Use both clocks. Suspended tabs can skip timer callbacks and the system
// clock can be moved backwards. No stale sample can authorize a new plan.
export function remaining(sample: Reading, now: number, tick: number) {
  const age = now - sample.at;
  const elapsed = tick - sample.received;
  if (age < 0 || elapsed < 0 || !Number.isFinite(age + elapsed)) return 0;
  return Math.max(0, freshnessMs - Math.max(age, elapsed));
}
export function assess(samples: Reading[], now: number, tick: number) {
  if (!samples.length) return "missing";
  if (samples.some((s) => !remaining(s, now, tick))) return "stale";
  if (samples.some((s) => s.level !== "normal")) return "warning";
  if (
    samples.some(
      (s, i) =>
        s.sensor !== samples[0].sensor ||
        (i > 0 && (s.at <= samples[i - 1].at || s.received <= samples[i - 1].received)),
    )
  )
    return "inconsistent";
  return samples.length >= sampleLimit ? "stable" : "single";
}

export function blocksQuickRetry(r: Receipt) {
  return (
    !!r.stopped &&
    (r.stopped === "artifact-mismatch" ||
      r.stopped === "memory-pressure" ||
      r.stopped === "unsafe-escalation" ||
      r.stopped === "pressure-unavailable" ||
      (r.pressure?.peak != null && r.pressure.peak !== "normal"))
  );
}

export function repeatBudget(report: Receipt) {
  const workload = workloadOf(report.recipe.id);
  const requests = workload === "control" ? 4 : workload === "mixed" ? 2 : 1;
  const original = runCoverage(report).restart;
  return { original, short: requests + 1, reduced: requests + 1 < original, requests };
}
async function checksum(v: unknown) {
  const data = new TextEncoder().encode(JSON.stringify(v));
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export type RetryMode = "original" | "short";

// Rebuild in exactly the same key order as the CLI. A reduced plan keeps the
// language, strict rule, task mix, goals, timeout and artifact pin. Only the
// shorter load has different tasks/checksums and a stricter pressure limit.
async function shortRecipe(report: Receipt) {
  const r = report.recipe;
  const { requests } = repeatBudget(report);
  const task = { id: r.id, requests, inputLanguage: r.inputLanguage };
  const recipe: Receipt["recipe"] = {
    id: r.id,
    ...(r.inputLanguage ? { inputLanguage: r.inputLanguage } : {}),
    api: r.api,
    levels: [1],
    requests,
    windows: 1,
    rate: null,
    timing: r.timing,
    queue: r.queue,
    deadlineMs: r.deadlineMs,
    timeoutMs: r.timeoutMs,
    maxSeconds: Math.min(180, r.maxSeconds),
    ...(r.goals
      ? { goals: { minGoodput: r.goals.minGoodput, maxMissPct: r.goals.maxMissPct, firstP50Ms: r.goals.firstP50Ms } }
      : {}),
    pressureLimit: "warning",
    temperature: r.temperature,
    maxTokens: r.maxTokens,
    warmups: 1,
    strictRule: r.strictRule,
    tasksSha256: await checksum(publicTasks(task)),
  };
  return portableRecipe({ ...report, recipe, recipeSha256: await checksum(recipe) });
}
export async function prepareRetry(report: Receipt, mode: RetryMode) {
  if (
    !report.stopped ||
    report.stopped === "artifact-mismatch" ||
    report.artifact?.status === "changed" ||
    (mode === "short" && !repeatBudget(report).reduced)
  )
    throw Error("ineligible");
  const plan = mode === "original" ? portableRecipe(report) : await shortRecipe(report);
  const id = crypto.randomUUID();
  const prefix = "retry-" + id;
  const file = prefix + "-recipe.json";
  const output = prefix + "-summary.json";
  const binding = report.recipe.api === "ollama" ? "--verify-artifact" : "--base http://127.0.0.1:1234/v1";
  const command =
    "node scripts/local-device-check.mjs --recipe " + file + " --model MODEL_ID " + binding + " --out " + output;
  return { id, file, output, plan, command };
}
