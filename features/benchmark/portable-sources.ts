import { readLocalDocument } from "./personal-json-document";
import { IntakeError, limits, readMaterial, type MaterialFile, type PairRow } from "./portable-intake";

export const routes = ["auto", "plain", "raw", "request", "pair", "chat", "assertions", "duration"] as const;
export type RouteChoice = (typeof routes)[number];
export type Route = Exclude<RouteChoice, "auto">;
const storageName = "studio.intake.entry.v1";
export function preferred(storage?: Pick<Storage, "getItem">): RouteChoice {
  try {
    const value = (storage ?? localStorage).getItem(storageName);
    return routes.find((r) => r === value) ?? "auto";
  } catch {
    return "auto";
  }
}
export function remember(mode: RouteChoice, storage?: Pick<Storage, "setItem" | "removeItem">) {
  try {
    const target = storage ?? localStorage;
    if (mode === "auto") target.removeItem(storageName);
    else target.setItem(storageName, mode);
    return true;
  } catch {
    return false;
  }
}
type Kind = "empty" | "text" | "one" | "many" | "broken";
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
function object(text: string) {
  if (text.length > 12000) {
    try {
      const value: unknown = JSON.parse(text);
      return record(value) ? value : undefined;
    } catch {
      return;
    }
  }
  const root = readLocalDocument(text).root;
  return root?.kind === "object" ? (JSON.parse(text) as Record<string, unknown>) : undefined;
}
function usefulId(value: unknown) {
  return (
    typeof value === "string" &&
    !!value &&
    value.length <= 256 &&
    value === value.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
  );
}
export function describeFile(text: string, batch: string) {
  const trimmed = text.trim();
  const whole = trimmed.startsWith("{") ? object(text) : undefined;
  const parts = !trimmed ? [] : whole ? [text] : text.replace(/(?:\r\n|\r|\n)$/, "").split(/\r\n?|\n/);
  const missing: number[] = [],
    bad: number[] = [],
    batches = new Set<string>(),
    hints = new Set<Route>();
  let questions = 0,
    answers = 0,
    identified = 0,
    objects = 0,
    other = false;
  for (const [i, line] of parts.entries()) {
    const row = whole ?? object(line);
    if (!row) {
      bad.push(i + 1);
      continue;
    }
    objects++;
    const id = row.custom_id ?? row.request_id;
    const numbered =
      usefulId(id) &&
      !(Object.hasOwn(row, "request_id") && Object.hasOwn(row, "custom_id") && row.request_id !== row.custom_id);
    for (const key of ["batch", "batch_id"]) {
      if (!Object.hasOwn(row, key)) continue;
      if (row[key] !== batch) other = true;
      if (typeof row[key] === "string") batches.add(row[key]);
    }
    const timing = ["timing", "total_duration", "load_duration", "eval_duration", "prompt_eval_duration"].some(
      (k) => k in row,
    );
    const chat =
      Array.isArray(row.messages) || Array.isArray(row.conversations) || record(row.chat) || record(row.history);
    const assertions = record(row.results) && Array.isArray(row.results.results);
    const answer = ["choices", "output", "message", "response", "reply", "done", "error"].some((k) => k in row);
    const ask = !answer && ("prompt" in row || "messages" in row || "input" in row || record(row.body));
    if (timing) hints.add("duration");
    if (chat) hints.add("chat");
    if (assertions) hints.add("assertions");
    if (answer) {
      answers++;
      hints.add("raw");
    }
    if (ask) questions++;
    if ((ask || answer) && (!chat || numbered)) {
      if (!numbered) missing.push(i + 1);
      else identified++;
      hints.add("request");
    }
    if (!(timing || chat || assertions || answer || ask) || (("request_id" in row || "custom_id" in row) && !numbered))
      bad.push(i + 1);
  }
  const looksJSON = /^[\[{]/.test(trimmed);
  const kind: Kind = !trimmed ? "empty" : whole ? "one" : objects ? "many" : looksJSON ? "broken" : "text";
  if (kind === "text" || (whole && !hints.size)) {
    hints.add("plain");
    bad.length = 0;
  }
  if (kind === "text") missing.length = 0;
  if (kind !== "one") {
    hints.delete("raw");
    hints.delete("assertions");
    hints.delete("chat");
  }
  if (kind === "many" && questions && answers) hints.add("pair");
  return {
    kind,
    missing,
    bad,
    questions,
    answers,
    identified,
    other,
    batches: batches.size,
    hints: [...hints],
    total: parts.length,
  };
}
export type Description = ReturnType<typeof describeFile>;
export function recommend(list: Description[]) {
  if (list.length === 1) return list[0].hints;
  const routes: Route[] = [];
  if (list.some((f) => f.questions) && list.some((f) => f.answers)) routes.push("pair");
  if (list.some((f) => f.questions || f.answers)) routes.push("request");
  if (list.every((f) => f.hints.includes("duration"))) routes.push("duration");
  return routes;
}
// Preserve the file sequence number even after an earlier source is removed.
export async function revise(files: MaterialFile[], index: number, replace: File | undefined, current: () => boolean) {
  const previous = files.find((f) => f.index === index);
  if (!previous) throw new IntakeError("files");
  if (!replace) return files.filter((f) => f !== previous);
  const data = await readMaterial([replace], current);
  if (!current() || !data) return;
  return files.map((f) => (f === previous ? { ...data[0], index } : f));
}
export function delta(before: PairRow[], after: PairRow[]) {
  const old = new Map(before.map((r) => [r.key, r])),
    next = new Map(after.map((r) => [r.key, r]));
  const counts = { added: 0, lost: 0, conflict: 0, same: 0 };
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(key),
      b = next.get(key);
    if (!b || (a?.reply && !b.reply && ["request", "reply", "error"].includes(b.problem ?? ""))) counts.lost++;
    else if (b.problem && (!a || a.problem !== b.problem)) counts.conflict++;
    else if (!a || (b.reply && !a.reply)) counts.added++;
    else if (
      a.prompt !== b.prompt ||
      a.reply !== b.reply ||
      a.inputShape !== b.inputShape ||
      a.endpoint !== b.endpoint ||
      a.manual !== b.manual ||
      a.problem !== b.problem
    )
      counts.conflict++;
    else counts.same++;
  }
  return counts;
}
export function fileCounts(file: MaterialFile, items: PairRow[], info: Description) {
  const issue = new Set(info.bad);
  const log = info.kind === "many" || info.kind === "one";
  if (log) for (const n of info.missing) issue.add(n);
  for (const item of items)
    if (item.problem && !["request", "reply"].includes(item.problem))
      for (const origin of item.source) {
        const [source, line] = origin.split(".").map(Number);
        if (source === file.index) issue.add(line);
      }
  const total = file.lines.length;
  return { ok: Math.max(0, total - issue.size), bad: issue.size };
}
export const detectionBytes = limits.bytes * 2;
