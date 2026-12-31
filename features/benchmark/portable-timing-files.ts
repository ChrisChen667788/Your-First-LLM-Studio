import { interfaceText } from "@/components/layout/workspace-routes";
import { readLocalTaskFile, readTaskJson, checkTaskPrivacy } from "./task-input";
import { portableKey, readPortableKey, verifyPortableTasks } from "./portable-sheet";
import { readScope } from "./portable-scope";
import {
  clockTag,
  readTiming,
  timingFormat,
  TimingError,
  type TimingBudget,
  type TimingFailure,
  type TimingReport,
} from "./portable-timing";
import type { PortablePlan } from "./portable-types";

const environmentFormat = "studio.environment.v1";
export const materialLimit = 28;
export const requiredMaterials = ["key", "scope", "environment"] as const;
type Kind = (typeof requiredMaterials)[number] | "timing" | "prompts" | "other";
type Risk = "identity" | "prompts" | "path" | "answers" | "private" | "device" | "run";
type Issue = TimingFailure | "read" | "unknown";
type Item = { kind: Kind; risk: Risk[]; issue?: Issue; count?: number };
export type Preflight = { items: Item[]; missing: Kind[]; timing?: TimingReport; complete: boolean };

// Identify likely exposures for human review. No file content, path, model name
// or hash is returned to the UI. Unknown or unparseable files remain unverified.
function sensitivity(text: string, plan: PortablePlan) {
  const risks = new Set<Risk>();
  const note = (s: string) => {
    const v = s.normalize("NFKC").replace(/[\u200B-\u200D\uFEFF]/gu, "");
    if (
      /(?:^|[\s"'=:(])(?:[A-Za-z]:[\\/]|\\\\|~\/|file:\/\/|\/(?:[^/\s"']+\/|Users\b|home\b|tmp\b|var\b|Volumes\b))/iu.test(
        v,
      )
    )
      risks.add("path");
    if (/(?:^|["\s])(?:[\w.-]*model[\w.-]*|alias|instance(?:Id)?|adapter|digest|revision)\b|模型|모델|モデル/iu.test(v))
      risks.add("identity");
    if (/(?:^|["\s])(?:prompt|messages|input|instructions|history|question)\b/iu.test(v)) risks.add("prompts");
    if (/(?:^|["\s])(?:answers?|response|output|expected|reference|draft|fields|completion|reasoning)\b/iu.test(v))
      risks.add("answers");
    if (/(?:^|["\s])(?:host|operator|machine|chip|device|runtime)\b/iu.test(v)) risks.add("device");
    if (/(?:^|["\s])(?:runId|custom_id|responseId|batch|scope)\b/iu.test(v)) risks.add("run");
  };
  note(text);
  const ui = interfaceText(plan.locale);
  try {
    checkTaskPrivacy(text, ui);
  } catch {
    risks.add("private");
  }
  // Include escaped keys and values, even in a malformed multi-line file.
  for (const [, token, colon] of text.matchAll(/("(?:\\.|[^"\\])*")(\s*:)?/gu)) {
    if (!token.includes("\\")) continue;
    try {
      const value = JSON.parse(token) as string;
      note(value);
      checkTaskPrivacy(value + (colon ?? ""), ui);
    } catch {
      risks.add("private");
    }
  }
  return [...risks];
}

const record = (obj: unknown): obj is Record<string, unknown> =>
  !!obj && typeof obj === "object" && !Array.isArray(obj);
function environment(plan: PortablePlan, text: string) {
  const source = readTaskJson(text, interfaceText(plan.locale));
  const label = (s: unknown) =>
    typeof s === "string" &&
    s.trim() === s &&
    s.length > 0 &&
    s.length <= 256 &&
    !/[\p{Cc}\p{Cf}]/u.test(s) &&
    !/^(?:unknown|n\/a|unavailable|none|null|—|-)$/iu.test(s);
  if (
    !record(source) ||
    Object.keys(source).length !== 9 ||
    source.format !== environmentFormat ||
    !clockTag(source.host) ||
    ![source.host, source.system, source.chip, source.runtime, source.version].every(label) ||
    typeof source.memoryGiB !== "number" ||
    !Number.isFinite(source.memoryGiB) ||
    source.memoryGiB <= 0 ||
    !record(source.models) ||
    Object.keys(source.models).length !== 2 ||
    !label(source.models.A) ||
    !label(source.models.B)
  )
    throw new TimingError("shape");
  if (source.batch !== plan.batch) throw new TimingError("batch");
}

function prompts(plan: PortablePlan, budget: TimingBudget, text: string) {
  const ids = new Set<string>();
  const requested = new Set([...budget.A, ...budget.B]);
  for (const line of text
    .replace(/\r\n?/gu, "\n")
    .replace(/\n$/u, "")
    .split("\n", plan.tasks.length + 1)) {
    const entry = JSON.parse(line);
    if (!record(entry) || typeof entry.custom_id !== "string") throw new TimingError("shape");
    ids.add(entry.custom_id);
  }
  const tasks = plan.tasks.filter((t) => requested.has(t.line) && ids.has(t.id));
  if (!tasks.length || tasks.length !== ids.size) throw new TimingError("range");
  verifyPortableTasks({ ...plan, tasks }, text, plan.locale);
  return tasks.length;
}

function identify(text: string): Kind {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return /"custom_id"\s*:/u.test(text) ? "prompts" : "other";
  }
  if (!record(value)) return "other";
  switch (value.format) {
    case "first-llm-studio/answer-key@1":
      return "key";
    case environmentFormat:
      return "environment";
    case "studio.retest-scope.v1":
      return "scope";
    case timingFormat:
      return "timing";
    default:
      return Object.hasOwn(value, "custom_id") && Object.hasOwn(value, "prompt") ? "prompts" : "other";
  }
}

export async function inspectMaterials(
  plan: PortablePlan,
  budget: TimingBudget,
  files: File[],
  active: () => boolean = () => true,
): Promise<Preflight | undefined> {
  if (!files.length || files.length > materialLimit || files.reduce((sum, f) => sum + f.size, 0) > 4 * 1024 * 1024)
    throw new TimingError("range");
  const items: Item[] = [];
  const count = new Map<Kind, number>();
  let timing: TimingReport | undefined;
  for (const file of files) {
    if (!active()) return;
    let text: string;
    try {
      text = (await readLocalTaskFile(file, plan.locale)).text;
    } catch {
      items.push({ kind: "other", risk: [], issue: "read" });
      continue;
    }
    if (!active()) return;
    const kind = identify(text);
    const item: Item = { kind, risk: sensitivity(text, plan) };
    items.push(item);
    count.set(kind, (count.get(kind) ?? 0) + 1);
    try {
      switch (kind) {
        case "timing":
          timing = readTiming(plan, budget, text);
          break;
        case "environment":
          environment(plan, text);
          break;
        case "scope": {
          let saved: TimingBudget;
          try {
            const verified = await readScope(plan, text);
            saved = verified;
            // A verified local digest can contain an incidental 11-digit substring.
            item.risk = sensitivity(JSON.stringify({ ...verified, scope: "" }), plan);
          } catch {
            throw new TimingError("batch");
          }
          if (
            saved.total !== budget.total ||
            !(["A", "B"] as const).every(
              (s) =>
                saved[s].length === budget[s].length &&
                new Set(saved[s]).size === saved[s].length &&
                saved[s].every((line) => budget[s].includes(line)),
            )
          )
            throw new TimingError("range");
          break;
        }
        case "key":
          if (portableKey(readPortableKey(text, plan.locale)) !== portableKey(plan)) throw new TimingError("batch");
          break;
        case "prompts":
          item.count = prompts(plan, budget, text);
          break;
        default:
          item.issue = "unknown";
      }
    } catch (error) {
      item.issue = error instanceof TimingError ? error.reason : "shape";
    }
  }
  if (!active()) return;
  for (const item of items) {
    if (item.kind !== "other" && item.kind !== "prompts" && (count.get(item.kind) ?? 0) > 1) item.issue = "duplicate";
  }
  if (count.get("timing") !== 1) timing = undefined;
  const missing = requiredMaterials.filter((kind) => !items.some((item) => item.kind === kind && !item.issue));
  return {
    items,
    missing,
    timing,
    complete:
      !missing.length &&
      budget.total > 0 &&
      items.every((i) => !i.issue && !i.risk.includes("private") && !i.risk.includes("path")),
  };
}

export function environmentTemplate(plan: PortablePlan) {
  return JSON.stringify(
    {
      format: environmentFormat,
      batch: plan.batch,
      host: "",
      system: "",
      chip: "",
      memoryGiB: null,
      runtime: "",
      version: "",
      models: { A: "", B: "" },
    },
    null,
    2,
  );
}
export function timingTemplate(plan: PortablePlan, budget: TimingBudget) {
  const all = plan.tasks.map((t) => t.line);
  return JSON.stringify(
    {
      format: timingFormat,
      batch: plan.batch,
      runs: (["full", "selected"] as const)
        .filter((k) => k === "full" || budget.total > 0)
        .map((kind) => ({
          kind,
          host: "",
          clock: "",
          rows: (["A", "B"] as const).flatMap((side) =>
            (kind === "full" ? all : budget[side]).map((line) => ({
              side,
              line,
              load: null,
              queue: null,
              generate: null,
              save: null,
            })),
          ),
        })),
    },
    null,
    2,
  );
}
