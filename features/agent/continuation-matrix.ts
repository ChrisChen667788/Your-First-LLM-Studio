import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import type { Answer, ConfigReview, Criterion, InputPair, Scores, StudyContext } from "./continuation-types";
export const cells = ["A0", "A1", "B0", "B1"] as const;
export type Cell = (typeof cells)[number];
export const side = (k: Cell) => (k[0] === "A" ? 0 : 1);
export const column = (k: Cell) => (k[1] === "0" ? 0 : 1);
export type Bound = Record<Cell, string>;
export type Round = { attempt: number; cell: Cell; order: number };
export type Entry = Round & {
  id: string;
  answerId: string;
  group: string;
  key: string;
  at: number;
  source: "file" | "local" | "sample";
  kind: "generation" | "cache" | "replay" | "incident";
  warm: "cold" | "warm" | "unknown";
  parallel: "yes" | "no" | "unknown";
  prefix: "yes" | "no" | "unknown";
  answer: Answer;
  replayOf?: string;
  previous?: Partial<Scores>;
};
export type Scored = Entry & { scores: Scores };
export const lifetime = 24 * 60 * 60 * 1000;
async function hex(data: unknown) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, "0")).join("");
}
// Deliberately excludes observations made after the decision. A design only
// carries over its reference cells if both input and the reference setup match.
export async function bindStudy(
  version: string,
  ctx: StudyContext,
  pair: InputPair,
  config: ConfigReview,
  line: "history" | "today",
) {
  const design = await hex([
    "continuation/1",
    version,
    line,
    ctx.branch,
    ctx.turn,
    ctx.step,
    ctx.decision,
    ctx.demo,
    ctx.criteria,
    ctx.intent.accepted,
    pair.pick,
    pair.provenance,
    pair.expected,
    pair.controlled,
    pair.verified,
    pair.artificial,
    pair.original,
    pair.variant,
  ]);
  const keys = {} as Bound;
  await Promise.all(
    cells.map(async (k) => {
      const { model, window, reserve, fingerprint } = config.sides[side(k)];
      keys[k] = await hex([design, k, model, window, reserve, fingerprint]);
    }),
  );
  return { design, keys };
}
const code = z.string().trim().min(1).max(140);
const state = z.enum(["yes", "no", "unknown"]);
const mark = z.enum(["pass", "fail", "unknown", "clarify"]);
const record = z.strictObject({
  id: code,
  answerId: code,
  group: code,
  key: z.string().regex(/^[a-f0-9]{64}$/),
  cell: z.enum(cells),
  at: z.int().positive(),
  attempt: z.int().min(1).max(3),
  order: z.int().min(1).max(4),
  kind: z.enum(["generation", "cache", "replay", "incident"]),
  prefix: state,
  parallel: state,
  warm: z.enum(["cold", "warm", "unknown"]),
  answer: z.strictObject({
    text: z.string().max(60000),
    reasoning: z.string().max(60000).optional(),
    truncated: z.boolean().optional(),
    proposal: z
      .strictObject({
        name: code,
        arguments: z.record(z.string(), z.unknown()),
        kind: z.enum(["write", "read", "unknown"]),
      })
      .optional(),
  }),
  replayOf: code.optional(),
  previous: z
    .strictObject({ quantity: mark.optional(), claim: mark.optional(), hold: mark.optional() })
    .optional(),
});
const file = z.strictObject({ format: z.literal("studio.crossover.v1"), records: z.array(record).min(1).max(64) });
export function readRecords(s: string, keys: Bound, now: number): Entry[] {
  const body = file.parse(readObject(s.replace(/^\uFEFF/, "")));
  return body.records.map((r) => {
    if (
      r.key !== keys[r.cell] ||
      (r.kind === "replay") !== !!r.replayOf ||
      r.at > now ||
      (!r.answer.proposal && !r.answer.text.trim() && !r.answer.reasoning?.trim() && !r.answer.truncated)
    )
      throw Error("binding");
    return { ...r, source: "file" };
  });
}
export function mergeRecords(prior: Entry[], incoming: Entry[]) {
  if (prior.length + incoming.length > 128) throw Error("limit");
  const merged = [...prior];
  for (const r of incoming) {
    if (
      merged.some(
        (x) =>
          x.id === r.id ||
          x.answerId === r.answerId ||
          (r.kind === "generation" &&
            x.kind === r.kind &&
            r.key === x.key &&
            r.group === x.group &&
            r.attempt === x.attempt),
      )
    )
      throw Error("duplicate");
    merged.push(r);
  }
  for (const r of incoming) {
    if (r.kind !== "replay") continue;
    // A parser or grading replay must point to the exact frozen answer.
    const source = merged.find((x) => x.kind === "generation" && x.answerId === r.replayOf);
    if (
      !source ||
      source.key !== r.key ||
      source.group !== r.group ||
      source.attempt !== r.attempt ||
      r.at < source.at ||
      JSON.stringify(r.answer) !== JSON.stringify(source.answer)
    )
      throw Error("replay");
  }
  return merged;
}
export function recent(entry: Entry, keys: Bound, now: number) {
  return (
    entry.key === keys[entry.cell] && entry.kind === "generation" && entry.at <= now && now - entry.at <= lifetime
  );
}
export function schedule(count: number, rotate: boolean, swap: [Cell, Cell], done: Entry[]) {
  const missing: Round[] = [];
  for (let attempt = 1; attempt <= count; attempt++) {
    const order: Cell[] = [...cells];
    if (rotate && attempt % 2 === 0) {
      const a = order.indexOf(swap[0]),
        b = order.indexOf(swap[1]);
      [order[a], order[b]] = [order[b], order[a]];
    }
    order.forEach((cell, i) => {
      if (!done.some((e) => e.cell === cell && e.attempt === attempt && e.kind === "generation"))
        missing.push({ attempt, cell, order: i + 1 });
    });
  }
  return missing;
}
type Delta = "gain" | "loss" | "same" | "unclear";
function diff(a?: string, b?: string): Delta {
  if (!a || !b || ![a, b].every((k) => k === "pass" || k === "fail")) return "unclear";
  return a === b ? "same" : b === "pass" ? "gain" : "loss";
}
export type Grid = Partial<Record<Cell, Scored>>;
export function compareGrid(
  grid: Grid,
  key: Criterion,
  scope: ConfigReview["level"],
  ok: boolean,
  conflict: boolean,
) {
  const entries = cells.map((k) => grid[k]);
  const [a, b, c, d] = entries.map((x) => x?.scores[key]);
  const model = [diff(a, c), diff(b, d)];
  const context = [diff(a, b), diff(c, d)];
  const present = entries.filter((e): e is Scored => !!e);
  const issues = {
    missing: entries.some((x) => !x),
    mix:
      new Set(present.map((e) => e.source)).size > 1 ||
      new Set(present.map((e) => e.group)).size > 1 ||
      new Set(present.map((e) => e.attempt)).size > 1 ||
      entries.some((e, i) => e && (e.kind !== "generation" || e.cell !== cells[i])),
    conditions: !ok || scope === "blocked" || scope === "unknown",
    order: new Set(present.map((e) => e.order)).size !== present.length,
    cache:
      entries.some((e) => e && (e.parallel !== "no" || e.prefix !== "no" || e.warm === "unknown")) ||
      new Set(present.map((e) => e.warm)).size > 1,
    review:
      conflict ||
      entries.some((x) => x?.answer.truncated) ||
      present.some((e) => !["pass", "fail"].includes(e.scores[key])),
  };
  const limited = Object.values(issues).some(Boolean);
  const conclusion: "limited" | "model" | "bundle" | "restore" | "interaction" | "risk" | "same" = limited
    ? "limited"
    : model.every((d) => d === "gain")
      ? scope === "bundle"
        ? "bundle"
        : "model"
      : context.every((d) => d === "gain")
        ? "restore"
        : context[0] !== context[1]
          ? "interaction"
          : model.includes("loss") || context.includes("loss")
            ? "risk"
            : "same";
  return { model, context, conclusion, issues };
}
export function gridFor(records: Scored[], attempt: number): Grid {
  const result: Grid = {};
  for (const cell of cells) {
    const rows = records.filter((r) => r.kind === "generation" && r.cell === cell && r.attempt === attempt);
    if (rows.length === 1) result[cell] = rows[0];
  }
  return result;
}
export function variations(rows: Scored[], key: Criterion) {
  const generated = rows.filter((r) => r.kind === "generation");
  const flips = cells.filter(
    (k) => new Set(generated.filter((r) => r.cell === k).map((r) => r.scores[key])).size > 1,
  );
  const order = flips.filter((k) => new Set(generated.filter((r) => r.cell === k).map((r) => r.order)).size > 1);
  return {
    flips,
    order,
    generated: generated.length,
    cache: rows.filter((r) => r.kind === "cache").length,
    replay: rows.filter((r) => r.kind === "replay").length,
    incident: rows.filter((r) => r.kind === "incident").length,
    rescored: rows.filter((r) => r.previous?.[key] && r.previous[key] !== r.scores[key]).length,
  };
}
export function summary(
  rows: Scored[],
  keys: Criterion[],
  rounds: number,
  level: ConfigReview["level"],
  limited: boolean,
) {
  return {
    format: "studio.crossover.counts.v1",
    level,
    limited,
    rounds,
    cells: cells.map((cell) => {
      const matches = rows.filter((r) => r.cell === cell && r.kind === "generation" && r.attempt <= rounds);
      return {
        cell,
        count: matches.length,
        missing: rounds - new Set(matches.map((e) => e.attempt)).size,
        criteria: keys.map((k) => ({
          criterion: k,
          fail: matches.filter((r) => r.scores[k] === "fail").length,
          uncertain: matches.filter((r) => !["pass", "fail"].includes(r.scores[k])).length,
        })),
      };
    }),
  };
}
