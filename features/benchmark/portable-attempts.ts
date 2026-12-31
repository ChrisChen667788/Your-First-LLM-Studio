import { readLocalDocument } from "./personal-json-document";
import { prepareIntake } from "./portable-intake";
import { scopeSides, type Scope } from "./portable-scope";
import type { PortablePlan, PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";

export const phases = ["start", "blocked", "unknown", "sent", "headers", "partial", "failed", "saved"] as const;
export type AttemptEvent = {
  scope: string;
  side: PortableSide;
  line: number;
  attempt?: string;
  source: string;
  at: string;
  phase: (typeof phases)[number];
  text?: string;
  clock?: string;
  phaseMs?: Partial<Record<"preflight" | "operator" | "load" | "generation", number>>;
  startedAt?: string;
  endedAt?: string;
  config?: string;
  inputBand?: string;
};
export const attemptBytes = 256 * 1024;
const fields = [
  "scope",
  "side",
  "line",
  "attempt",
  "source",
  "at",
  "phase",
  "text",
  "clock",
  "phaseMs",
  "startedAt",
  "endedAt",
  "config",
  "inputBand",
];
const validTag = (s: unknown) => typeof s === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(s);
const validTime = (s: unknown, scope: Scope) =>
  typeof s === "string" &&
  Number.isFinite(Date.parse(s)) &&
  new Date(s).toISOString() === s &&
  s >= scope.issued &&
  Date.parse(s) <= Date.now() + 60000;

// Private JSONL. Never deserialize an unchecked event into scoring history.
// IDs are short labels, never file paths. Missing attempt IDs are review-only.
export function readAttempts(scope: Scope, raw: string): AttemptEvent[] {
  if (raw.length > attemptBytes || new TextEncoder().encode(raw).length > attemptBytes) throw Error("size");
  const lines = raw.replace(/\r?\n$/, "").split(/\r?\n/, 257);
  if (lines.length > 256) throw Error("count");
  return lines.map((line) => {
    const root = readLocalDocument(line).root;
    if (root?.kind !== "object" || [...root.children.keys()].some((k) => !fields.includes(k))) throw Error("fields");
    const e: AttemptEvent = JSON.parse(line);
    if (
      e.scope !== scope.scope ||
      !scopeSides.includes(e.side) ||
      !scope[e.side].includes(e.line) ||
      root.children.get("line")?.token !== String(e.line) ||
      !validTag(e.source) ||
      !validTime(e.at, scope) ||
      !phases.includes(e.phase) ||
      [e.attempt, e.clock, e.config, e.inputBand].some((x) => x !== undefined && !validTag(x)) ||
      (e.phase === "partial" || e.phase === "saved"
        ? typeof e.text !== "string" || !e.text.trim()
        : e.text !== undefined)
    )
      throw Error("event");
    if (
      (e.startedAt !== undefined && !validTime(e.startedAt, scope)) ||
      (e.endedAt !== undefined && !validTime(e.endedAt, scope)) ||
      (e.startedAt && e.endedAt && e.startedAt > e.endedAt)
    )
      throw Error("clock");
    if (e.phaseMs !== undefined) {
      const ms = root.children.get("phaseMs");
      if (
        ms?.kind !== "object" ||
        !ms.children.size ||
        [...ms.children].some(
          ([k, v]) =>
            !["preflight", "operator", "load", "generation"].includes(k) ||
            v.kind !== "number" ||
            !Number.isFinite(Number(v.token)) ||
            v.token.startsWith("-") ||
            Number(v.token) > 86400000,
        )
      )
        throw Error("duration");
    }
    return e;
  });
}
const encode = (events: AttemptEvent[]) => events.map((x) => JSON.stringify(x)).join("\n");
export function mergeAttempts(scope: Scope, current: AttemptEvent[], added: AttemptEvent[]) {
  return readAttempts(scope, encode([...current, ...added]));
}
export async function readAttemptFile(scope: Scope, file: File) {
  if (
    file.size > attemptBytes ||
    !/\.(jsonl|ndjson)$/i.test(file.name) ||
    /(?:^|\.)(?:part|partial|temp|tmp|crdownload)\./i.test(file.name)
  )
    throw Error("file");
  return readAttempts(scope, new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
}

export type AttemptSlot = {
  side: PortableSide;
  line: number;
  status: "received" | "unknown" | "unsent";
  last?: AttemptEvent;
  count: number;
};

// A later preflight block cannot cancel an earlier in-flight request.
// A saved receipt still requires a human check and a successful queue commit.
export function classifyAttempts(scope: Scope, rows: ScoredReply[], events: AttemptEvent[]): AttemptSlot[] {
  return scopeSides.flatMap((side) =>
    scope[side].map((line): AttemptSlot => {
      const history = rows.filter(
        (r) =>
          r.side === side && r.original === line && r.reply.retest === scope.scope && r.reply.round === scope.round,
      );
      const accepted = history.some((r) => r.reply.state === "complete" && !!r.reply.text.trim());
      const local = events.filter((e) => e.scope === scope.scope && e.side === side && e.line === line);
      const known = local.filter(
        (e) =>
          e.attempt && validTag(e.attempt) && validTag(e.source) && validTime(e.at, scope) && phases.includes(e.phase),
      );
      const ids = new Set(known.map((e) => e.attempt));
      const unsent =
        !history.length &&
        ids.size > 0 &&
        local.length === known.length &&
        known.every((e) => e.phase === "start" || e.phase === "blocked") &&
        [...ids].every((id) =>
          known.some(
            (e) => e.attempt === id && e.phase === "blocked" && !known.some((o) => o.attempt === id && o.at > e.at),
          ),
        );
      const newest = known.reduce<AttemptEvent | undefined>(
        (latest, e) => (!latest || latest.at < e.at ? e : latest),
        undefined,
      );
      const last =
        newest &&
        !known.some(
          (other) =>
            other.at === newest.at &&
            (other.attempt !== newest.attempt || other.phase !== newest.phase || other.source !== newest.source),
        )
          ? newest
          : undefined;
      return { side, line, status: accepted ? "received" : unsent ? "unsent" : "unknown", last, count: ids.size };
    }),
  );
}

export function attemptGroups(scope: Scope, events: AttemptEvent[], side: PortableSide, line: number) {
  const groups = new Map<string, AttemptEvent[]>();
  events.forEach((event, index) => {
    if (event.scope !== scope.scope || event.side !== side || event.line !== line) return;
    // Anonymous imports never close or merge into identified attempts.
    const key = event.attempt ?? "#" + index;
    const group = groups.get(key) ?? [];
    group.push(event);
    groups.set(key, group);
  });
  return [...groups.values()].map((items) => {
    const variants = new Map<string, AttemptEvent[]>();
    items.sort((a, b) => a.at.localeCompare(b.at));
    for (const event of items) {
      if (event.phase !== "saved" || !event.text) continue;
      const copies = variants.get(event.text) ?? [];
      copies.push(event);
      variants.set(event.text, copies);
    }
    const conflict = variants.size > 1 || (variants.size > 0 && items.some((e) => e.phase === "blocked"));
    return { items, variants: [...variants.values()], conflict, attempt: items[0].attempt };
  });
}

// Recheck the selected receipt, including the slot's current history,
// immediately before handing it to the existing private rule evaluator.
export function attemptStage(
  plan: PortablePlan,
  active: Scope,
  rows: ScoredReply[],
  events: AttemptEvent[],
  event: AttemptEvent,
) {
  if (
    !events.includes(event) ||
    !event.attempt ||
    event.phase !== "saved" ||
    !event.text ||
    event.scope !== active.scope
  )
    return;
  const checked = prepareIntake(plan, active, rows, event.side, [
    {
      line: event.line,
      manual: true,
      reply: JSON.stringify({ status: "complete", output: event.text, studio: { at: event.at } }),
    },
  ]);
  if ("stage" in checked && checked.stage.replies[0].state === "complete") return checked.stage;
}

// Explicit local checkpoint, never automatic. One atomic Storage replacement,
// only after a staged write reads back in full. Loading never trusts staging.
type Store = Pick<Storage, "setItem" | "getItem" | "removeItem">;
const draftKey = (s: Scope) => "studio.attempts.v1." + s.scope;
export function loadAttemptDraft(s: Scope, storage: Store = localStorage) {
  const raw = storage.getItem(draftKey(s));
  if (!raw) throw Error("missing");
  return readAttempts(s, raw);
}
export function saveAttemptDraft(s: Scope, events: AttemptEvent[], storage: Store = localStorage) {
  const raw = encode(events);
  readAttempts(s, raw);
  const key = draftKey(s),
    before = storage.getItem(key);
  const tmp = key + ".tmp";
  try {
    storage.setItem(tmp, raw);
    if (storage.getItem(tmp) !== raw) throw Error("staging");
  } finally {
    storage.removeItem(tmp);
  }
  if (storage.getItem(key) !== before) throw Error("changed");
  storage.setItem(key, raw);
  const after = storage.getItem(key);
  if (after !== raw) {
    // Do not overwrite another tab's valid save.
    try {
      if (after) readAttempts(s, after);
      else throw Error("missing");
    } catch {
      if (before) storage.setItem(key, before);
    }
    throw Error("readback");
  }
}
export function clearAttemptDraft(s: Scope, storage?: Store) {
  try {
    const store = storage ?? localStorage;
    store.removeItem(draftKey(s) + ".tmp");
    store.removeItem(draftKey(s));
    return true;
  } catch {
    return false;
  }
}
