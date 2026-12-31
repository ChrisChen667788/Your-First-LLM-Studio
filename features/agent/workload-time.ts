import { z } from "zod";
import { unionSeconds } from "./crossover-time";
import type { Range } from "./crossover-types";

// All offsets are measured from the same local job start, in seconds. A
// device/service tag is an opaque comparison code, never a path or address.
const seconds = z.number().finite().min(0).max(604800);
const spans = z.array(z.tuple([seconds, seconds]).refine(([a, b]) => a < b)).max(32);
const token = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);
const continuity = z.enum(["same", "changed"]);
export const identityKeys = ["instance", "template", "service", "artifact"] as const;
export const timingSchema = z
  .strictObject({
    readable: seconds.optional(),
    opened: seconds.optional(),
    decided: seconds.optional(),
    sent: seconds.optional(),
    away: spans.optional(),
    blocks: spans.optional(),
    cause: z.enum(["pause", "quit", "disconnect", "unknown"]).optional(),
    visible: z.enum(["kept", "lost"]).optional(),
    resume: z.enum(["read", "continue", "restart"]).optional(),
    instance: continuity.optional(),
    template: continuity.optional(),
    service: continuity.optional(),
    artifact: continuity.optional(),
    connected: seconds.optional(),
    ready: seconds.optional(),
    usable: seconds.optional(),
    pace: z.enum(["continuous", "gap"]).optional(),
    stage: z.enum(["draft", "check", "final"]).optional(),
    device: token.optional(),
    setup: token.optional(),
    input: z.int().positive().max(10_000_000).optional(),
    output: token.optional(),
  })
  .superRefine((t, ctx) => {
    function bad(k: keyof typeof t) {
      ctx.addIssue({ code: "custom", path: [k], message: "timing" });
    }
    function sequence(keys: (keyof typeof t)[]) {
      let previous = 0;
      for (const k of keys) {
        const v = t[k];
        if (typeof v !== "number") continue;
        if (v < previous) bad(k);
        previous = v;
      }
    }
    sequence(["readable", "opened", "decided", "sent", "usable"]);
    // The service may already be awake before the next submission.
    sequence(["connected", "ready", "usable"]);
    if (t.visible === "lost" && t.resume === "read") bad("resume");
    if (!Object.values(t).some((v) => v !== undefined)) bad("readable");
  });
export type Timing = z.infer<typeof timingSchema>;
type Span = readonly [number, number];
export type Cost = {
  wait?: number;
  read?: number;
  readBounds?: Range;
  excluded: number;
  overlap: number;
  gap?: number;
  response?: number;
  recoveryWait?: number;
};

function clip(spans: Span[], start: number, end: number): Span[] {
  return spans.map(([a, b]) => [Math.max(a, start), Math.min(b, end)] as const).filter(([a, b]) => a < b);
}
// A person's absence is never active wait. A confirmed pause to wait
// for the next portion takes priority over the surrounding reading span.
function active(blocks: Span[], away: Span[]) {
  return Math.max(0, unionSeconds([...blocks, ...away]) - unionSeconds(away));
}

export function timeCost(t: Timing): Cost {
  const { readable, opened, decided, sent, usable, blocks, away = [] } = timingSchema.parse(t);
  const cost: Cost = { excluded: 0, overlap: 0 };
  if (blocks) cost.wait = active(blocks, away);
  if (readable !== undefined && sent !== undefined) cost.gap = sent - readable;
  if (sent !== undefined && usable !== undefined && t.resume !== "read") {
    cost.response = usable - sent;
    if (blocks) cost.recoveryWait = active(clip(blocks, sent, usable), clip(away, sent, usable));
  }
  const first = opened ?? readable;
  const last = decided ?? sent;
  if (first === undefined || last === undefined) return cost;
  const absent = clip(away, first, last);
  const pauses = clip(blocks ?? [], first, last);
  const upper = Math.max(0, last - first - unionSeconds([...absent, ...pauses]));
  if (opened !== undefined && decided !== undefined) {
    cost.excluded = unionSeconds(absent);
    cost.overlap = active(pauses, absent);
    if (blocks !== undefined || upper === 0) cost.read = upper;
  }
  cost.readBounds = [cost.read ?? 0, upper];
  return cost;
}

export function continuityOf(t: Timing) {
  const changed = identityKeys.filter((k) => t[k] === "changed");
  const missing = identityKeys.filter((k) => t[k] === undefined);
  const state = changed.length ? "changed" : missing.length ? "unknown" : "same";
  return { state, changed, missing } as const;
}
export function recoveryKind(t: Timing) {
  if (t.resume === "read") return t.visible === "kept" ? "read" : "unknown";
  if (!t.visible || !t.resume) return "unknown";
  return t.resume;
}

// Compact entry for confirmed intervals. Explicit zero documents that the
// user did not stop to wait. A blank entry leaves the cost unresolved.
export function parseSpans(s: string): Range[] | undefined {
  if (!s.trim()) return undefined;
  if (s.trim() === "0") return [];
  const values = s.split(/[,，、\n]/).map((item) => {
    const m = /^\s*(\d+(?:\.\d+)?)\s*[-–—~～]\s*(\d+(?:\.\d+)?)\s*$/.exec(item);
    if (!m) throw Error("span");
    return [Number(m[1]), Number(m[2])];
  });
  return spans.parse(values);
}
