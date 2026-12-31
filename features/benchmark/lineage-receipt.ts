import { z } from "zod";
import { readObject } from "./portable-service-parser";
import { parseArguments } from "./tool-trace";
import { equivalent, bag } from "./recheck-trace-core";
import { reviewLimit, type Loaded } from "./recheck-review";
import type { LineageEvent } from "./lineage-types";

export class ReceiptError extends Error {
  constructor(
    readonly reason: "invalid" | "scope" | "limit" | "conflict" | "file" | "restore" | "path",
    readonly line = 0,
    readonly other = 0,
  ) {
    super(reason);
  }
}
const id = z.string().regex(/^[\p{L}\p{N}_.:-]{1,160}$/u);
const clock = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const hash = z.string().regex(/^[0-9a-f]{64}$/);
const run = z.strictObject({ candidate: id, task: id, run: id, round: clock.positive(), fresh: z.boolean() });
const header = z.strictObject({
  format: z.enum(["studio.execution.v1", "studio.status.v1"]),
  sourceDigest: hash.optional(),
  requestDigest: hash.optional(),
  instance: id,
  workspace: id,
  callId: id,
  tool: id,
  permission: id.optional(),
  retryPolicy: id.optional(),
  coverage: z.enum(["complete", "partial"]).optional(),
  run: run.optional(),
});
// Arguments stay local. Never accept a live approval, a callback, or a file system path.

// Changed field paths can appear on screen. Apply the same checks to names,
// and match URI at a field boundary so normal keys such as "security" survive.
const unsafe =
  /(?:\b[a-z][a-z\d+.-]*:\/\/|\b(?:https?|ftp|file|wss?|javascript|data|mailto):|(?:^|[\s=:])(?:[\\/]|~[\\/]|\.{1,2}[\\/]|[a-z]:\\)|\bbearer\s+|[\p{Cc}\p{Cf}\uD800-\uDFFF])/iu;
function field(key: string) {
  if (key.length > 128 || unsafe.test(key)) return false;
  const compact = key.replace(/[-_. ]/g, "");
  return (
    !/(?:proto(?:type)?$|constructor|token|secret|password|credential|callback|webhook|redirect|authorization|cookie|apikey|privatekey|authkey|approvalcode|url|uri$|^uri|path)/i.test(
      compact,
    ) && !/(?:^|[-_. ])uri(?:$|[-_. ])/i.test(key)
  );
}
function inert(value: unknown): boolean {
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER;
  if (typeof value === "string") return value.length <= 8192 && !unsafe.test(value);
  if (Array.isArray(value)) return value.every(inert);
  return bag(value) && Object.entries(value).every(([key, v]) => field(key) && inert(v));
}
const args = z.custom<Record<string, unknown>>((v) => bag(v) && inert(v));
const row = z.strictObject({ commitId: id, args, status: z.enum(["committed", "partial", "reversed"]) });
const event = z
  .strictObject({
    kind: z.enum([
      "proposal",
      "approve",
      "deny",
      "revoke",
      "dispatch",
      "commit",
      "reuse",
      "reverse",
      "timeout",
      "query",
      "blocked",
      "reply",
      "finish",
    ]),
    eventId: id,
    index: clock.optional(),
    attempt: id.optional(),
    retryOf: id.optional(),
    origin: z.enum(["proxy", "model", "host"]).optional(),
    proposalId: id.optional(),
    approvalId: id.optional(),
    dispatchId: id.optional(),
    commitId: id.optional(),
    args: args.optional(),
    workspace: id.optional(),
    instance: id.optional(),
    tool: id.optional(),
    clock: id.optional(),
    atMs: clock.optional(),
    endMs: clock.optional(),
    expiresMs: clock.optional(),
    ttlMs: clock.optional(),
    partial: z.boolean().optional(),
    readOnly: z.boolean().optional(),
    complete: z.boolean().optional(),
    fresh: z.boolean().optional(),
    settled: z.boolean().optional(),
    rows: z.array(row).max(256).optional(),
  })
  .superRefine((e, ctx) => {
    const bad =
      (["approve", "deny", "revoke"].includes(e.kind) && !e.approvalId) ||
      (e.kind === "dispatch" && !e.dispatchId) ||
      (["commit", "reuse", "reverse"].includes(e.kind) && !e.commitId) ||
      (e.kind === "query"
        ? !e.rows
        : [e.rows, e.readOnly, e.complete, e.fresh, e.settled].some((v) => v !== undefined)) ||
      (e.endMs !== undefined && (e.atMs === undefined || e.atMs > e.endMs));
    if (bad) ctx.addIssue({ code: "custom", message: "invalid" });
  });
type Header = z.infer<typeof header>;
export type Receipt = { meta: Header; events: LineageEvent[]; copies: number; positions: [number, number][] };

function decode(line: string, n: number) {
  const parsed = parseArguments(line);
  if (!parsed) throw new ReceiptError("invalid", n);
  return parsed;
}

// File order is preserved even for invalid primitive elements. Slice from the
// original bytes so a decimal rounded by JSON.parse cannot become a replay.
function positions(raw: string) {
  const entries: { start: number; end: number; n: number }[] = [];
  let depth = 0,
    quoted = false,
    start = 0,
    active = false,
    line = 1,
    first = -1,
    n = 1;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "\n" || (c === "\r" && raw[i + 1] !== "\n")) line++;
    if (quoted) {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === '"') {
        quoted = false;
        if (depth === 1) active = JSON.parse(raw.slice(start, i + 1)) === "events";
      }
      continue;
    }
    if (active && depth === 2) {
      if (c === "," || c === "]") {
        if (first >= 0) entries.push({ start: first, end: i, n });
        first = -1;
      } else if (first < 0 && !/\s/.test(c)) {
        first = i;
        n = line;
      }
    }
    if (c === '"') {
      quoted = true;
      start = i;
      continue;
    }
    if (c === "[" || c === "{") depth++;
    if (c === "]" || c === "}") {
      depth--;
      if (depth === 1) active = false;
    }
  }
  return entries;
}

function unpack(raw: string) {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    const entries = raw
      .split(/\r\n?|\n/)
      .map((l, i) => ({ l, n: i + 1 }))
      .filter(({ l }) => l.trim());
    if (entries.length < 2) throw new ReceiptError("invalid", entries[0]?.n ?? 1);
    if (entries.length > 513) throw new ReceiptError("limit");
    const [first, ...rest] = entries;
    return {
      info: decode(first.l, first.n),
      rows: rest.map(({ l, n }) => ({ value: decode(l, n), n })),
      first: first.n,
    };
  }
  if (!bag(value) || !Array.isArray(value.events) || !value.events.length) throw new ReceiptError("invalid", 1);
  if (value.events.length > 512) throw new ReceiptError("limit");
  const coords = positions(raw);
  const parsed = parseArguments(raw);
  if (!parsed) {
    // Recover a precise offending row for duplicate keys or unsafe decimals.
    for (const { start, end, n } of coords) decode(raw.slice(start, end), n);
    throw new ReceiptError("invalid", 1);
  }
  const { events, ...info } = parsed;
  if (!Array.isArray(events) || coords.length !== events.length) throw new ReceiptError("invalid", 1);
  return { info, rows: events.map((value, i) => ({ value, n: coords[i].n })), first: 1 };
}
export function readReceipt(text: string): Receipt {
  if (new TextEncoder().encode(text).length > reviewLimit) throw new ReceiptError("limit");
  const { info, rows, first } = unpack(text.replace(/^\uFEFF/, ""));
  const head = header.safeParse(info);
  if (!head.success) throw new ReceiptError("invalid", first);
  const meta = head.data,
    events: LineageEvent[] = [],
    positions: [number, number][] = [];
  const seen = new Map<string, LineageEvent>(),
    dispatches = new Map<string, number>();
  for (const { value, n } of rows) {
    const decoded = event.safeParse(value);
    if (!decoded.success || (decoded.data.kind === "query") !== (meta.format === "studio.status.v1"))
      throw new ReceiptError("invalid", n);
    const e = { line: n, instance: meta.instance, workspace: meta.workspace, tool: meta.tool, ...decoded.data };
    const k = JSON.stringify([e.instance, e.workspace, e.tool, e.eventId, e.index ?? null]);
    const prior = seen.get(k);
    if (prior) {
      // A missing fragment index cannot certify replay. Keep conflicting locations for correction.
      if (e.index === undefined || !meta.requestDigest || !equivalent({ ...prior, line: n }, e))
        throw new ReceiptError("conflict", prior.line, n);
      positions.push([prior.line, n]);
      continue;
    }
    seen.set(k, e);
    if (e.kind === "dispatch") {
      const target = JSON.stringify([e.workspace, e.instance, e.tool, e.dispatchId]);
      if (dispatches.has(target)) throw new ReceiptError("conflict", dispatches.get(target), n);
      dispatches.set(target, n);
    }
    events.push(e);
  }
  return { meta, events, copies: positions.length, positions };
}
export function originalScope(source: Loaded) {
  try {
    const obj = readObject(source.raw.replace(/^\uFEFF/, ""));
    return { instance: obj.instance, workspace: obj.workspace };
  } catch {
    return {};
  }
}
export function bindReceipt(file: Receipt, source: Loaded, index: number) {
  // A separate captured request takes precedence. For a self-contained
  // transcript the original host file itself is the call source.
  const meta = file.meta,
    call = source.trace.calls[index],
    origin = originalScope(source);
  if (
    !call ||
    source.trace.problem ||
    call.state === "ambiguous" ||
    call.state === "conflict" ||
    (meta.sourceDigest && meta.sourceDigest !== source.digest) ||
    (meta.requestDigest && meta.requestDigest !== (source.requestDigest ?? source.digest)) ||
    (call.id && meta.callId !== call.id) ||
    meta.tool !== call.name ||
    (origin.instance !== undefined && origin.instance !== meta.instance) ||
    (origin.workspace !== undefined && origin.workspace !== meta.workspace)
  )
    throw new ReceiptError("scope");
  return !!(
    meta.sourceDigest &&
    meta.requestDigest &&
    call.id &&
    origin.instance &&
    origin.workspace &&
    source.trace.calls.filter((c) => c.id === call.id).length === 1
  );
}
