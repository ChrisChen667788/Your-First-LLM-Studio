import type { DeviceRow } from "./device-breakdown";
import type { Receipt, Stage } from "./device-receipt";
import { counters } from "./device-cache";
import { publicTasks } from "./device-tasks";

export type ReviewProps = { report: Receipt; logs: DeviceRow[][]; index: number };
const time = (n: number | null): n is number => n !== null && Number.isFinite(n) && n >= 0;
const round = (n: number) => Math.round(n * 1000) / 1000;

// Redact at projection. The review never needs response bodies or endpoint identifiers.
function project(row: DeviceRow, deadline: number) {
  const { plannedMs: start, dispatchedMs: sent, firstDeltaMs: delta, firstVisibleMs: text, endedMs: end } = row;
  const success = row.status === "success";
  const reading = success ? counters(row) : "failed";
  const known = typeof reading === "object" ? reading : null;
  const clock = success && time(start) && time(sent) && time(end) && start <= sent && sent <= end;
  const visible =
    clock &&
    (row.source === "observed" || row.source === "upstream") &&
    time(delta) &&
    time(text) &&
    sent <= delta &&
    delta <= text &&
    text <= end;
  const queue = clock ? round(sent - start) : null;
  const total = clock ? round(end - start) : null;
  const first = visible ? round(text - start) : null;
  const late: "queue" | "first" | "tail" | "service" | null =
    !clock || row.timely
      ? null
      : queue! > deadline
        ? "queue"
        : first === null
          ? "service"
          : first > deadline
            ? "first"
            : "tail";
  return {
    index: row.index,
    sent,
    success,
    known,
    reason: typeof reading === "string" ? reading : null,
    correct: row.correct,
    timely: row.timely,
    queue,
    first,
    total,
    late,
    prompt: Number.isSafeInteger(row.promptTokens) && row.promptTokens! > 0 ? row.promptTokens : null,
  };
}

export function dispatchReview(rows: DeviceRow[], deadline: number) {
  const sent = rows
    .filter((r) => time(r.dispatchedMs))
    .sort((a, b) => a.dispatchedMs! - b.dispatchedMs! || a.index - b.index);
  const projected = sent.map((r) => project(r, deadline));
  let rank = 0,
    comparisons = 0,
    switches = 0,
    gaps = 0,
    longestGap = 0;
  const classes = new Set<string>();
  const validClock = sent.every((s) => time(s.endedMs) && s.endedMs > s.dispatchedMs!);
  const ends = validClock ? sent.map((s) => s.endedMs!).sort((a, b) => a - b) : [];
  let started = 0,
    ended = 0;
  const items = projected.map((r, i) => {
    const prev = projected[i - 1];
    if (prev?.sent !== r.sent) rank = i + 1;
    const tied = prev?.sent === r.sent || projected[i + 1]?.sent === r.sent;
    // Never order equal timestamps by task ID for a transition, or skip over an unknown.
    const adjacent = !tied && prev?.known && projected[i - 2]?.sent !== prev.sent && r.known;
    const changed = !!adjacent && r.known?.kind !== prev.known?.kind;
    if (adjacent) comparisons++;
    if (changed) switches++;
    if (r.known) classes.add(r.known.kind);
    gaps = !tied && r.success && !r.known ? gaps + 1 : 0;
    longestGap = Math.max(longestGap, gaps);
    // Controller concurrency at dispatch includes every start at that instant.
    while (started < sent.length && sent[started].dispatchedMs! <= r.sent!) started++;
    while (ended < ends.length && ends[ended] <= r.sent!) ended++;
    const load = validClock ? started - ended : null;
    return { ...r, rank, tied, changed, load };
  });
  return { items, comparisons, switches, longestGap, mixed: classes.size > 1, unsent: rows.length - sent.length };
}

export function referenceWindows({ report, logs, index }: ReviewProps) {
  const current = report.stages[index];
  const valid = (s: Stage, i: number) =>
    !s.incomplete &&
    s.planned === report.recipe.requests &&
    logs[i]?.length === s.planned &&
    !logs[i].some((r) => r.status === "identity-mismatch" || r.status === "identity-missing");
  if (
    !current ||
    !valid(current, index) ||
    report.stopped === "artifact-mismatch" ||
    report.artifact?.status === "changed" ||
    report.warmup.status !== "success"
  )
    return [];
  return report.stages.flatMap((s, i) =>
    i < index &&
    s.window < current.window &&
    valid(s, i) &&
    s.mode === current.mode &&
    s.level === current.level &&
    s.rate === current.rate &&
    s.maxInFlight === current.maxInFlight
      ? [i]
      : [],
  );
}

type Entry = ReturnType<typeof dispatchReview>["items"][number];
const difference = (a: number | null, b: number | null) => (a == null || b == null ? null : round(b - a));
function paired(before: Entry, after: Entry) {
  const a = before.known,
    b = after.known;
  const sameLength = before.prompt !== null && before.prompt === after.prompt;
  const sameLoad = before.load !== null && before.load === after.load;
  const state =
    before.reason === "missingInput" && after.reason === "missingInput"
      ? "bothMissing"
      : before.prompt && after.reason === "missingInput"
        ? "lost"
        : after.prompt && before.reason === "missingInput"
          ? "restored"
          : !before.prompt || !after.prompt
            ? "unknown"
            : !sameLength
              ? "length"
              : !a || !b
                ? "unknown"
                : a.cached === b.cached
                  ? "same"
                  : a.cached < b.cached
                    ? "more"
                    : "less";
  return {
    before,
    after,
    state,
    sameLoad,
    sameLength,
    fixed: sameLoad && state === "same",
    corrected: !before.correct && after.correct,
    regressed: before.correct && !after.correct,
    late: before.timely && !after.timely,
    recovered: !before.timely && after.timely,
    queue: difference(before.queue, after.queue),
    total: difference(before.total, after.total),
    first: difference(before.first, after.first),
  };
}

export type CachePair = ReturnType<typeof paired>;
export function cachePairs(props: ReviewProps, reference: number) {
  if (!referenceWindows(props).includes(reference)) return null;
  const {
    logs,
    index,
    report: { recipe },
  } = props;
  const tasks = publicTasks(recipe).slice(1);
  const encoder = new TextEncoder();
  function byTask(rows: DeviceRow[]) {
    const map = new Map<number, Entry>();
    for (const row of rows) {
      const prompt = tasks[row.index]?.prompt;
      if (
        !prompt ||
        (row.inputChars != null && row.inputChars !== Array.from(prompt).length) ||
        (row.inputBytes != null && row.inputBytes !== encoder.encode(prompt).length)
      )
        return null;
    }
    if (new Set(rows.map((r) => r.index)).size !== tasks.length) return null;
    for (const entry of dispatchReview(rows, recipe.deadlineMs).items) {
      if (entry.success) map.set(entry.index, entry);
    }
    return map;
  }
  const previous = byTask(logs[reference]),
    current = byTask(logs[index]);
  if (!previous || !current) return null;
  const pairs: CachePair[] = [];
  for (const after of current.values()) {
    const before = previous.get(after.index);
    if (before) pairs.push(paired(before, after));
  }
  return pairs;
}

export function pairedTiming(rows: CachePair[], key: "queue" | "first" | "total") {
  const values = rows
    .map((r) => r[key])
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  return { n: values.length, median: values.length ? values[Math.ceil(values.length / 2) - 1] : null };
}
