import { PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import { taskLimit } from "./extraction-draft";
import { assessHistory } from "./portable-history";
import { readLocalDocument } from "./personal-json-document";
import type { ScoredReply } from "./portable-review";
import type { PortablePlan, PortableSide } from "./portable-types";

const format = "studio.private-baseline.v1";
export const baselineBytes = 8192;
type Fingerprint = { line: number; prompt: string; rule: string; critical: boolean };
type Grade = { round: number | null; verdict: "pass" | "fail" | "pending" | "missing" | "conflict" };
type Entry = Fingerprint & Grade;
type Snapshot = { format: typeof format; salt: string; side: PortableSide; entries: Entry[] };
export type Baseline = { prior: Snapshot; current: Fingerprint[]; plan: PortablePlan };

function hex(bytes: Uint8Array) {
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}
async function digest(parts: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

// Use the user's original question for alignment. Include the generated
// instructions and output schema in the scoring context to catch locale,
// field contract and reference changes even when the question is unchanged.
async function fingerprints(plan: PortablePlan, salt: string): Promise<Fingerprint[]> {
  return Promise.all(
    plan.tasks.map(async (task) => {
      const question = task.draft.prompt.replace(/\r\n?/g, "\n").trim().normalize("NFC");
      const [prompt, rule] = await Promise.all([
        digest([format, salt, "question", question]),
        digest([format, salt, "rule", PERSONAL_JSON_EVALUATOR_VERSION, task.prompt, task.rule, task.expected]),
      ]);
      return { line: task.line, prompt, rule, critical: task.draft.critical };
    }),
  );
}
export function baselineGrades(plan: PortablePlan, rows: ScoredReply[], side: PortableSide): Grade[] {
  return assessHistory(plan, rows).tasks.map(({ rounds }): Grade => {
    const last = [...rounds].reverse().find((r) => r[side].entries.length);
    if (!last) return { round: null, verdict: "missing" };
    const slot = last[side];
    return {
      round: last.round,
      verdict: slot.conflict || slot.drift ? "conflict" : (slot.answer?.verdict ?? "pending"),
    };
  });
}

export async function makeBaseline(plan: PortablePlan, rows: ScoredReply[], side: PortableSide) {
  const grades = baselineGrades(plan, rows, side);
  if (!grades.some((x) => x.round !== null)) throw Error("missing");
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const entries = (await fingerprints(plan, salt)).map((finger, i) => ({ ...finger, ...grades[i] }));
  const body: Snapshot = { format, salt, side, entries };
  // Local damage detection only. An imported verdict is not authenticated.
  return JSON.stringify({ ...body, checksum: await digest(body) }, null, 2);
}

const hash = (s: unknown) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
function shape(value: unknown, fields: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.hasOwn(value, k))
  );
}
function entry(value: unknown): Entry {
  if (!shape(value, ["line", "prompt", "rule", "critical", "round", "verdict"])) throw Error("entry");
  const { line, prompt, rule, critical, round, verdict } = value;
  if (
    typeof line !== "number" ||
    !Number.isInteger(line) ||
    line < 1 ||
    line > taskLimit ||
    !hash(prompt) ||
    !hash(rule) ||
    typeof critical !== "boolean" ||
    !["pass", "fail", "pending", "missing", "conflict"].some((k) => k === verdict) ||
    (verdict === "missing"
      ? round !== null
      : typeof round !== "number" || !Number.isInteger(round) || round < 1 || round > 9999)
  )
    throw Error("entry");
  return { line, prompt, rule, critical, round, verdict } as Entry;
}
export async function openBaseline(plan: PortablePlan, raw: string): Promise<Baseline> {
  if (
    raw.length > baselineBytes ||
    new TextEncoder().encode(raw).length > baselineBytes ||
    readLocalDocument(raw).root?.kind !== "object"
  )
    throw Error("invalid");
  for (const [, n] of raw.matchAll(/"(?:\\.|[^"\\])*"|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/gu))
    if (n && !/^[1-9]\d{0,3}$/.test(n)) throw Error("integer");
  const obj: unknown = JSON.parse(raw);
  if (
    !shape(obj, ["format", "salt", "side", "entries", "checksum"]) ||
    obj.format !== format ||
    typeof obj.salt !== "string" ||
    !/^[a-f0-9]{32}$/.test(obj.salt) ||
    (obj.side !== "A" && obj.side !== "B") ||
    !hash(obj.checksum) ||
    !Array.isArray(obj.entries) ||
    !obj.entries.length ||
    obj.entries.length > taskLimit
  )
    throw Error("snapshot");
  const entries = obj.entries.map(entry);
  const prior: Snapshot = { format, salt: obj.salt, side: obj.side, entries };
  if (
    new Set(entries.map((e) => e.line)).size !== entries.length ||
    !entries.some((x) => x.round !== null) ||
    obj.checksum !== (await digest(prior))
  )
    throw Error("integrity");
  return { prior, current: await fingerprints(plan, prior.salt), plan };
}

type Trend =
  "new" | "duplicate" | "changed" | "regression" | "fixed" | "persistent" | "untested" | "stable" | "unknown";
function trend(a: Grade, b: Grade): Trend {
  if (a.verdict === "fail") return b.verdict === "pass" ? "fixed" : b.verdict === "fail" ? "persistent" : "untested";
  if (a.verdict === "pass" && b.verdict === "fail") return "regression";
  return a.verdict === "pass" && b.verdict === "pass" ? "stable" : "unknown";
}

export function baselineReview({ prior, current, plan }: Baseline, rows: ScoredReply[]) {
  const grades = baselineGrades(plan, rows, "B");
  const tasks = current.map((item, i) => {
    const matches = prior.entries.filter((e) => e.prompt === item.prompt);
    const duplicate = matches.length > 1 || current.filter((e) => e.prompt === item.prompt).length > 1;
    const before = duplicate ? undefined : matches[0];
    const rule = !!before && before.rule !== item.rule,
      critical = !!before && before.critical !== item.critical;
    const after = grades[i];
    const status: Trend = duplicate
      ? "duplicate"
      : !before
        ? "new"
        : rule || critical
          ? "changed"
          : trend(before, after);
    return { line: item.line, before, after, status, rule, critical };
  });
  const removed = prior.entries.filter((e) => !current.some((v) => v.prompt === e.prompt)).map((e) => e.line);
  const review = tasks.filter((t) => ["persistent", "regression", "untested"].includes(t.status)).map((t) => t.line);
  return { tasks, removed, review };
}
