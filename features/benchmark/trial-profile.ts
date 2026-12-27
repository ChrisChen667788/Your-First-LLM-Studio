import type { Receipt } from "./device-receipt";
import { deviceLanguages, type DeviceLanguage } from "./device-tasks";

export const trialProfiles = {
  short: { timeoutMs: 20_000, maxSeconds: 45 },
  extended: { timeoutMs: 60_000, maxSeconds: 100 },
} as const;
export type TrialProfile = keyof typeof trialProfiles;
export type TrialOption = { id: string; label: string; bytes: number; quantization: string };
export type TrialList = { options: TrialOption[]; excluded: number; ttlMs: number };
export const choiceLifetime = 120_000;
export const ticketLifetime = 45_000;
export function isTrialProfile(input: string | null): input is TrialProfile {
  return !!input && Object.hasOwn(trialProfiles, input);
}
export function isTrialLanguage(input: string | null): input is DeviceLanguage {
  return !!input && Object.hasOwn(deviceLanguages, input);
}
export function isTrialID(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value);
}
export function validTrialName(v: unknown): v is string {
  return (
    typeof v === "string" &&
    v.length <= 180 &&
    !/(^|[.:/_-])cloud($|[.:/_-])/i.test(v) &&
    /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*){0,2}:[a-z0-9][a-z0-9._-]*$/i.test(v) &&
    !v.includes("..")
  );
}
export function validTrialQuant(v: unknown): v is string {
  return typeof v === "string" && /^[a-zA-Z0-9_.-]{1,32}$/.test(v);
}
export function readTrialList(list: TrialList) {
  if (
    !list ||
    list.ttlMs !== choiceLifetime ||
    !Number.isSafeInteger(list.excluded) ||
    list.excluded < 0 ||
    !Array.isArray(list.options) ||
    list.options.length > 512
  )
    throw Error("list");
  const ids = new Set<string>(),
    names = new Set<string>();
  const options = list.options.map(({ id, label, bytes, quantization }) => {
    if (
      !isTrialID(id) ||
      !validTrialName(label) ||
      !validTrialQuant(quantization) ||
      !Number.isSafeInteger(bytes) ||
      bytes <= 0 ||
      ids.has(id) ||
      names.has(label.toLowerCase())
    )
      throw Error("option");
    ids.add(id);
    names.add(label.toLowerCase());
    return { id, label, bytes, quantization };
  });
  return { options, ttlMs: list.ttlMs, excluded: list.excluded };
}

// A refresh can be initiated from an existing lease. Only start may
// associate that lease with a new job or require a stop acknowledgement.
export function trialJob(action: "catalog" | "prepare" | "start", ticket?: string) {
  return { abort: new AbortController(), ticket: action === "start" ? ticket : undefined };
}

export async function trialMatches(
  r: Receipt,
  model: string,
  language: DeviceLanguage,
  profile: TrialProfile,
  expected?: { version: string; quantization: string; digest?: string },
) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(model));
  const id = Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, "0")).join("");
  const p = r.recipe;
  return (
    r.modelHash === id &&
    r.execution.source === "user-declared-local" &&
    r.schema === "local-llm-lab.device-check.v2" &&
    (r.artifact?.status === "catalog-match"
      ? !!expected &&
        r.artifact.version === expected.version &&
        r.artifact.quantization === expected.quantization &&
        (expected.digest === undefined || r.artifact.digest === expected.digest)
      : r.stopped != null && r.artifact?.status === "unknown") &&
    p.id === language + "-receipt-amount-mixed.v1" &&
    (p.inputLanguage ?? "zh") === language &&
    p.api === "ollama" &&
    p.requests === 4 &&
    p.levels.length === 1 &&
    p.levels[0] === 1 &&
    p.windows === 1 &&
    p.rate === null &&
    p.timing === "auto" &&
    p.deadlineMs === 5000 &&
    p.timeoutMs === trialProfiles[profile].timeoutMs &&
    p.maxSeconds === trialProfiles[profile].maxSeconds &&
    p.pressureLimit === "warning" &&
    !p.goals &&
    !r.repeat
  );
}
