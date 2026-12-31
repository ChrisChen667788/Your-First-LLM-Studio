import { timedStream, TimingFault, maxTimingBytes, type Timing } from "./portable-client-clock";
import { StreamFault, maxStreamBytes, type StreamPreview } from "./portable-stream";
import type { NativeStats } from "./portable-native-stats";
import { bindWait, waitLimit, type TimedAttempt } from "./portable-wait-binding";
import type { IntakeProps } from "./portable-intake";

type Data =
  | { kind: "invalid"; issue: "size" | "syntax"; line: number }
  | { kind: "clock"; digest: string; attachment: string }
  | {
      kind: "log";
      digest: string;
      preview: StreamPreview;
      stats: NativeStats;
      parse: (text: string) => Timing;
      input: number | null;
    };
export type Piece = { key: number; name: string; size: number; data: Data };
export const pairLimits = { files: 16, total: 4 * 1024 * 1024 };
export function canRead(items: readonly { size: number }[]) {
  return (
    items.length <= pairLimits.files &&
    items.every((i) => i.size <= maxStreamBytes) &&
    items.reduce((n, i) => n + i.size, 0) <= pairLimits.total
  );
}

export async function readPiece(file: Pick<File, "size" | "arrayBuffer" | "name">, key: number): Promise<Piece> {
  const header = { key, name: file.name, size: file.size };
  try {
    if (!canRead([file])) throw new StreamFault(1, "size");
    const raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    return await decodePiece(header, raw);
  } catch {
    return {
      ...header,
      data: { kind: "invalid", line: 1, issue: file.size > maxStreamBytes ? "size" : "syntax" },
    };
  }
}
export async function decodePiece(header: Omit<Piece, "data">, raw: string): Promise<Piece> {
  try {
    let obj;
    try {
      obj = JSON.parse(raw.replace(/^\uFEFF/, ""));
    } catch {
      /* SSE or NDJSON */
    }
    // The digest is an index hint only. The full attachment parser checks the
    // original bytes, including duplicate keys, before any pair can be staged.
    if (obj && typeof obj === "object" && ("digest" in obj || "frames" in obj)) {
      if (header.size > maxTimingBytes) throw new TimingFault(1, "size");
      if (!/^[a-f0-9]{64}$/.test(obj.digest) || typeof obj.digest !== "string") throw new TimingFault(1, "digest");
      return { ...header, data: { kind: "clock", digest: obj.digest, attachment: raw } };
    }
    const loaded = await timedStream(raw);
    if (!("parse" in loaded)) throw loaded.unavailable;
    const { preview, stats, parse } = loaded;
    return {
      ...header,
      data: {
        kind: "log",
        digest: preview.logDigest,
        preview,
        parse,
        stats,
        input: stats.invalid ? null : stats.input,
      },
    };
  } catch (e) {
    const fault = e instanceof TimingFault || e instanceof StreamFault ? e : null;
    return {
      ...header,
      data: { kind: "invalid", line: fault?.line ?? 1, issue: fault?.issue === "size" ? "size" : "syntax" },
    };
  }
}
export function pairPieces(items: Piece[]) {
  const byDigest = new Map<string, Piece[]>();
  for (const item of items)
    if (item.data.kind !== "invalid") {
      const group = byDigest.get(item.data.digest) ?? [];
      group.push(item);
      byDigest.set(item.data.digest, group);
    }
  const parsed = new Map<string, Timing | number>();
  return items.map((item) => {
    const data = item.data;
    if (data.kind === "invalid") return { item, status: data.issue, line: data.line };
    const group = byDigest.get(data.digest)!;
    const [log, ...moreLogs] = group.filter((p) => p.data.kind === "log");
    const [clock, ...moreClocks] = group.filter((p) => p.data.kind === "clock");
    if (moreLogs.length || moreClocks.length) return { item, status: "ambiguous" as const };
    if (log?.data.kind !== "log" || clock?.data.kind !== "clock") return { item, status: "missing" as const };
    const id = log.key + "-" + clock.key;
    let timing = parsed.get(id);
    if (timing === undefined) {
      try {
        timing = log.data.parse(clock.data.attachment);
      } catch (e) {
        timing = e instanceof TimingFault ? e.line : 1;
      }
      parsed.set(id, timing);
    }
    if (typeof timing === "number")
      return {
        item,
        status: "conflict" as const,
        other: data.kind === "clock" ? log.key : clock.key,
        line: data.kind === "clock" ? timing : undefined,
      };
    if (data.kind === "clock") return { item, status: "linked" as const, other: log.key };
    return {
      item,
      status: "paired" as const,
      other: clock.key,
      pair: { id, timing, preview: data.preview, input: data.input },
    };
  });
}
export type Assignment = { slot: string; checked?: IntakeProps["rows"] };
type Staged = NonNullable<ReturnType<typeof pairPieces>[number]["pair"]>;
function collision(a: TimedAttempt, b: TimedAttempt) {
  return a.request === b.request || a.digest === b.digest || (!!a.responseId && a.responseId === b.responseId);
}
function equal(a: TimedAttempt, b: TimedAttempt) {
  return JSON.stringify(a) === JSON.stringify(b);
}
export function previewPairs(
  intake: Omit<IntakeProps, "accept">,
  pairs: Staged[],
  selection: Record<string, Assignment>,
  runs: TimedAttempt[],
) {
  const entries = pairs.map(({ id, timing, preview, input }) => {
    const { slot, checked } = selection[id] ?? {};
    const run = /^[AB][1-9]\d*$/.test(slot ?? "")
      ? bindWait(intake, preview, timing, slot[0] as "A" | "B", Number(slot.slice(1)), input)
      : undefined;
    return { id, slot, approved: checked === intake.rows, run };
  });
  const additions: TimedAttempt[] = [];
  const decisions = entries.map(({ id, slot, approved, run }) => {
    if (!run) return { id, state: slot ? ("conflict" as const) : ("choose" as const) };
    if (entries.some((e) => e.run && e.run !== run && collision(run, e.run) && !equal(run, e.run)))
      return { id, state: "conflict" as const };
    const existing = [...runs, ...additions].filter((r) => collision(r, run));
    if (existing.length)
      return { id, state: existing.every((r) => equal(r, run)) ? ("duplicate" as const) : ("conflict" as const) };
    if (!approved) return { id, state: "confirm" as const };
    if (runs.length + additions.length >= waitLimit) return { id, state: "limit" as const };
    additions.push(run);
    return { id, state: "ready" as const };
  });
  return {
    additions,
    decisions,
    duplicates: decisions.filter((d) => d.state === "duplicate").length,
    conflicts: decisions.filter((d) => d.state === "conflict").length,
  };
}
