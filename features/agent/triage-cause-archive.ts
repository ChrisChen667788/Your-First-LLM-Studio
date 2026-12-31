import { z } from "zod";
import { equivalent } from "@/features/benchmark/recheck-trace-core";
import { check } from "@/features/benchmark/reconcile-adapter-core";
import { parseAdapter } from "@/features/benchmark/reconcile-adapter";

const key = z.string().regex(/^[\p{L}\p{N}_.:-]{1,160}$/u);
const ordinal = z.int().min(1).max(1_000_000);
const snippet = z.string().min(1).max(16384);
const part = z.strictObject({ step: ordinal, event: snippet });
const traceSchema = z.strictObject({
  answer: snippet,
  // Array positions in the original trajectory are one-based. Only saved
  // judge input with matching positions AND values can identify an omission.
  steps: z.array(snippet).min(1).max(8192),
  failures: z.array(ordinal.nullable()).max(8192),
  score: z.number().optional(),
  judge: z.strictObject({
    complete: z.boolean(),
    input: z.strictObject({ prompt: snippet, steps: z.array(part).max(8192) }),
  }).optional(),
});
type Trace = z.infer<typeof traceSchema>;

const pageSchema = z.strictObject({
  start: ordinal,
  rows: z.array(z.strictObject({ testIdx: z.int().nonnegative(), promptIdx: z.int().nonnegative(),
    success: z.boolean(), repeatIndex: z.int().nonnegative().optional() })).min(1).max(2048),
});
export const archiveSchema = z.strictObject({
  traces: z.array(traceSchema).min(1).max(2).optional(),
  results: z.strictObject({
    source: key, evaluation: key, total: ordinal, pages: z.array(pageSchema).max(256),
  }).optional(),
  index: z.strictObject({
    complete: z.boolean(),
    entries: z.array(z.strictObject({ source: key, evaluation: key, purged: z.boolean().optional() })).max(16384),
  }).optional(),
});
type Archive = z.infer<typeof archiveSchema>;

function ranges(sorted: number[]) {
  const result: { start: number; end: number }[] = [];
  for (const n of sorted) {
    const prior = result.at(-1);
    if (prior && prior.end + 1 === n) prior.end = n;
    else result.push({ start: n, end: n });
  }
  return result.map(({ start, end }) => start === end ? String(start) : start + "–" + end).join(", ");
}

export function reviewTrace(trace: Trace) {
  const input = trace.judge?.input.steps ?? [];
  const aligned = input.every(({ step, event }, i) => trace.steps[step - 1] === event &&
    (i === 0 || input[i - 1].step < step));
  const seen = new Set(aligned ? input.map(({ step }) => step) : []);
  const complete = aligned && trace.judge?.complete === true;
  const gaps = complete ? trace.steps.flatMap((_, i) => seen.has(i + 1) ? [] : [i + 1]) : [];
  const hidden = new Set<number>();
  let unknown = 0;
  for (const step of trace.failures) {
    if (!step || step > trace.steps.length || (!seen.has(step) && !complete)) unknown++;
    else if (!seen.has(step)) hidden.add(step);
  }
  return {
    complete, visible: ranges([...seen]), omitted: ranges(gaps), hidden: hidden.size,
    hiddenSteps: ranges([...hidden].sort((a, b) => a - b)), unknown,
    scoreOnly: trace.score !== undefined && !trace.judge,
  };
}

export function compareTraces(a: Trace, b: Trace) {
  const sameAnswer = a.answer === b.answer;
  const changes = Array.from({ length: Math.max(a.steps.length, b.steps.length) }, (_, i) => i + 1)
    .filter(n => a.steps[n - 1] !== b.steps[n - 1]);
  const known = reviewTrace(a).complete && reviewTrace(b).complete;
  const samePrompt = known ? a.judge?.input.prompt === b.judge?.input.prompt : undefined;
  const sameSteps = known ? equivalent(a.judge?.input.steps, b.judge?.input.steps) : undefined;
  return {
    sameAnswer, samePrompt, sameSteps, changes: ranges(changes),
    // A shared final answer or score can't establish that inputs matched.
    indistinguishable: !!(sameAnswer && samePrompt && sameSteps && changes.length &&
      a.steps.length === b.steps.length),
  };
}

export function reviewPages(results: NonNullable<Archive["results"]>) {
  const positions = new Map<number, boolean>();
  for (const { start, rows } of results.pages) {
    check(start + rows.length - 1 <= results.total);
    // Use the existing Promptfoo parser's grade consistency rules. A
    // contiguous page must contain exactly one result per ordinal.
    const report = parseAdapter(JSON.stringify({ evalId: results.evaluation, results: { version: 3, results: rows } }));
    check(report?.kind === "promptfoo" && report.rows.length === rows.length);
    report.rows.forEach((row, i) => {
      check(row.passed !== undefined && !positions.has(start + i));
      positions.set(start + i, row.passed);
    });
  }
  const sorted = [...positions.keys()].sort((a, b) => a - b);
  let next = 1;
  while (positions.has(next)) next++;
  return {
    covered: ranges(sorted), failed: ranges(sorted.filter(n => !positions.get(n))),
    total: results.total, next: next <= results.total ? next : undefined,
  };
}

export function findEvaluation(index: NonNullable<Archive["index"]>, source: string, evaluation: string) {
  const found = index.entries.flatMap((e, i) =>
    e.source === source && e.evaluation === evaluation ? [{ position: i + 1, purged: e.purged }] : []);
  if (found.length > 1) return { state: "ambiguous" } as const;
  if (!found.length) return { state: index.complete ? "outside" : "unfinished" } as const;
  const entry = found[0];
  return { state: entry.purged ? "purged" : "found", position: entry.position } as const;
}

// A selected native v3 export is a single, possibly filtered page. Its
// length alone cannot prove there are no later failures.
export function promptfooPage(raw: string) {
  const report = parseAdapter(raw);
  check(report?.kind === "promptfoo");
  const lines = new Set<number>();
  const failures = new Set<number>();
  let uncertain = false;
  for (const row of report.rows) {
    lines.add(row.line);
    if (row.passed === false) failures.add(row.line);
    if (row.passed === undefined) uncertain = true;
  }
  return { covered: ranges([...lines]), failed: ranges([...failures]), uncertain };
}

export function reviewArchive(archive: Archive) {
  const [a, b] = archive.traces ?? [];
  return {
    traces: archive.traces?.map(reviewTrace),
    pair: a && b ? compareTraces(a, b) : undefined,
    results: archive.results && reviewPages(archive.results),
    index: archive.index,
  };
}
