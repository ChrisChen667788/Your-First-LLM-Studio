import { interfaceText } from "@/components/layout/workspace-routes";
import { countJsonMembers, PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import type { AppLocale } from "@/lib/i18n";
import type { PortablePlan, PortableTask } from "./portable-types";
import { openPortableData } from "./portable-sheet";
import { readLocalTaskFile, TaskInputError } from "./task-input";
import { emptyReview, tracked, type Lifecycle, type ReviewState } from "./portable-lifecycle";
export { rollbackLifecycle, type Lifecycle } from "./portable-lifecycle";
export const reasonKinds = ["format", "value", "missing", "history"] as const;
export const trialKinds = ["fence", "order", "extras"] as const;
export type Reason = (typeof reasonKinds)[number];
export type Notes = Record<string, Reason>;
export type Trials = Record<string, string[]>;
export type Reminders = { notes: Notes; trials: Trials; changed: number[]; lifecycle?: Lifecycle };
export type ReturningPlan = PortablePlan & { reminders?: Reminders };
const format = "studio.task-reminders.v1";
const withReview = "studio.task-reminders.v2";
const limit = 8192;
async function digest(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const raw = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(raw), (b) => b.toString(16).padStart(2, "0")).join("");
}
const scope = (plan: PortablePlan, version: string) =>
  digest([version, plan.batch, plan.locale, plan.tasks.map((t) => t.line)]);
// The fingerprint is local change detection only. Treat the list as private.
const ruleId = (task: PortableTask) =>
  digest([PERSONAL_JSON_EVALUATOR_VERSION, task.id, task.prompt, task.draft.critical, task.rule, task.expected]);
function validTrials(kinds: unknown): kinds is string[] {
  return (
    Array.isArray(kinds) &&
    kinds.length <= trialKinds.length &&
    new Set(kinds).size === kinds.length &&
    kinds.every((k) => trialKinds.some((v) => v === k))
  );
}
function validReview(value: unknown): value is ReviewState {
  return (
    shape(value, ["deferred", "keep", "archived", "resolved"]) &&
    typeof value.deferred === "boolean" &&
    typeof value.keep === "boolean" &&
    typeof value.archived === "boolean" &&
    (value.resolved === null ||
      (typeof value.resolved === "number" &&
        Number.isSafeInteger(value.resolved) &&
        value.resolved >= 1 &&
        value.resolved <= 9999))
  );
}
export async function reminderFile(plan: PortablePlan, notes: Notes, trials: Trials, lifecycle: Lifecycle = {}) {
  const selected = plan.tasks.filter((task) => Object.hasOwn(notes, task.id));
  const version = selected.some(({ id }) => Object.hasOwn(lifecycle, id)) ? withReview : format;
  const entries = await Promise.all(
    selected.map(async (task) => {
      const reason = notes[task.id],
        kinds = trials[task.id] ?? [];
      if (!reasonKinds.includes(reason) || !validTrials(kinds)) throw Error("selection");
      const entry = { line: task.line, rule: await ruleId(task), reason, try: kinds };
      if (version === format) return entry;
      const review = Object.hasOwn(lifecycle, task.id) ? lifecycle[task.id] : emptyReview;
      if (!validReview(review) || (review.keep && !task.draft.critical)) throw Error("selection");
      return { ...entry, review };
    }),
  );
  if (!entries.length || entries.length !== Object.keys(notes).length) throw Error("selection");
  return JSON.stringify({ format: version, scope: await scope(plan, version), entries });
}
function shape(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((k) => Object.hasOwn(value, k))
  );
}
export async function readReminders(plan: PortablePlan, text: string): Promise<Reminders> {
  if (text.length > limit || new TextEncoder().encode(text).length > limit) throw Error("size");
  const data: unknown = JSON.parse(text);
  if (
    !shape(data, ["format", "scope", "entries"]) ||
    (data.format !== format && data.format !== withReview) ||
    !Array.isArray(data.entries) ||
    !data.entries.length ||
    data.entries.length > plan.tasks.length ||
    countJsonMembers(text, true) !== 3 + (data.format === format ? 4 : 9) * data.entries.length ||
    data.scope !== (await scope(plan, data.format))
  )
    throw Error("batch");
  // JSON.parse may round a fractional round number or task number to an
  // integer. The only number literals here are positive ordinal positions.
  for (const [, numeric] of text.matchAll(/"(?:\\.|[^"\\])*"|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/gu)) {
    if (numeric && !/^[1-9]\d{0,3}$/u.test(numeric)) throw Error("entry");
  }
  const extended = data.format === withReview;
  const lifecycle: Lifecycle = {};
  const notes: Notes = {},
    trials: Trials = {},
    changed: number[] = [],
    seen = new Set<number>();
  for (const item of data.entries) {
    if (
      !shape(item, extended ? ["line", "rule", "reason", "try", "review"] : ["line", "rule", "reason", "try"]) ||
      typeof item.rule !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.rule) ||
      !validTrials(item.try)
    )
      throw Error("entry");
    const task = plan.tasks.find((t) => t.line === item.line);
    const reason = reasonKinds.find((k) => k === item.reason);
    if (!task || !reason || seen.has(task.line)) throw Error("entry");
    const review = extended ? item.review : emptyReview;
    if (!validReview(review)) throw Error("entry");
    seen.add(task.line);
    if ((await ruleId(task)) !== item.rule) {
      changed.push(task.line);
      continue;
    }
    notes[task.id] = reason;
    if (item.try.length) trials[task.id] = item.try;
    if (review.keep && !task.draft.critical) throw Error("entry");
    if (tracked(review)) lifecycle[task.id] = review;
  }
  return { notes, trials, changed, ...(extended ? { lifecycle } : {}) };
}

export async function openReturningPlan(
  files: File[],
  locale: AppLocale,
): Promise<{ plan: ReturningPlan; files: number }> {
  const t = interfaceText(locale);
  const invalid = () =>
    new TaskInputError(
      t(
        "复查清单与题单不符或文件异常。请重新选择同一批次的文件。",
        "Invalid or mismatched checklist. Choose files from one batch.",
        "複查清單與題單不符或檔案異常。請重新選擇同一批次。",
        "목록과 문항이 일치하지 않거나 파일이 잘못되었습니다. 같은 배치에서 다시 선택하세요.",
        "リストと課題が一致しないか、ファイルが無効です。同じバッチから選び直してください。",
      ),
    );
  if (!files.length || files.length > 3) throw invalid();
  const rest: { text: string }[] = [];
  let list: string | undefined;
  for (const f of files) {
    const { text } = await readLocalTaskFile(f, locale);
    if (f.size <= limit) {
      let tag;
      try {
        tag = JSON.parse(text)?.format;
      } catch {
        /* JSONL is checked with the key below. */
      }
      if (tag === format || tag === withReview) {
        if (list !== undefined) throw invalid();
        list = text;
        continue;
      }
    }
    rest.push({ text });
  }
  if (!rest.length || rest.length > 2) throw invalid();
  const plan = openPortableData(rest, locale);
  if (list === undefined) return { plan, files: rest.length };
  try {
    return { plan: { ...plan, reminders: await readReminders(plan, list) }, files: rest.length };
  } catch {
    throw invalid();
  }
}
