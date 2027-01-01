import { ancestry, levels, type Trace, type Level, type Segment, type Note } from "./fair-source";
import type { FairAttempt, FairSide, FairSides, FairContext } from "./fair-workflow";

export const both = ["a", "b"] as const;
export type Mode = FairContext["mode"];
export type Grant = {
  rows: Trace[];
  index: number;
  complete: boolean;
  manual: boolean;
  method: Trace["method"];
  collision: boolean;
};
export type Pair = Partial<FairSides<Grant>>;
export type Guard = { task: boolean; identical: boolean; partial: boolean; sample: boolean };
export function scope(rows: Trace[], chosen: Trace) {
  return rows.filter((r) => r.domain === chosen.domain && r.task === chosen.task && r.model === chosen.model);
}
export function outline(g: Grant) {
  const leaf = g.rows[g.index],
    data = scope(g.rows, leaf);
  const groups = new Map<string, Trace[]>();
  for (const r of data) groups.set(r.request, [...(groups.get(r.request) ?? []), r]);
  const attempts: FairAttempt[] = [];
  let ambiguous = false;
  for (const parts of groups.values()) {
    const r = parts.find((x) => x === leaf) ?? parts[0];
    if (parts.some((x) => x.ordinal !== r.ordinal || x.startMs !== r.startMs || x.conflict || x.missing))
      ambiguous = true;
    const status = parts.includes(leaf)
      ? leaf.state
      : (parts.find((x) => x.state === "success")?.state ?? r.state);
    const segments = deepest(r);
    attempts.push({
      ordinal: r.ordinal,
      branches: parts.length,
      visible: parts.filter((x) => x.answer).length,
      status,
      startMs: r.startMs,
      endMs: r.endMs,
      deliveredMs: r.deliveredMs,
      selected: parts.includes(leaf),
      edited: r.edited,
      clarifications: segments.filter((p) => p.note === "asked" || p.note === "correction").length,
    });
  }
  attempts.sort((a, b) => (a.ordinal ?? Infinity) - (b.ordinal ?? Infinity));
  const ordered = attempts.every(
    (r, i) =>
      r.ordinal === i + 1 &&
      (!i ||
        r.startMs === undefined ||
        attempts[i - 1].startMs === undefined ||
        attempts[i - 1].startMs! <= r.startMs),
  );
  const lower = !g.complete || !ordered || ambiguous;
  return {
    attempts,
    lower,
    requests: attempts.length,
    branches: data.length,
    visible: data.filter((x) => x.answer).length,
    deliveries: data.filter((x) => x.adopted || x.deliveredMs !== undefined).length,
    failed: attempts.filter((x) => x.status === "failed" || x.status === "rejected").length,
    late: attempts.filter((x) => x.status === "late").length,
  };
}
export const deepest = (r: Trace) => levels.reduce<Segment[]>((a, k) => r.layers[k] ?? a, []);
export const common = (a: Trace, b: Trace) =>
  [...levels].reverse().find((k) => a.layers[k]?.length && b.layers[k]?.length);
export type Part = Segment & { masked?: boolean; excluded?: boolean; manualNote?: boolean };
const key = (s: Segment) => s.text.replace(/\r\n?/gu, "\n");
const masked = (s: Part) => s.hidden || s.omitted || s.masked;
const leak = (s: Part) => ["answer", "annotation", "hint"].includes(s.note);
export function differ(a: Part[], b: Part[]) {
  const aa = a.filter((s) => !s.excluded),
    bb = b.filter((s) => !s.excluded);
  const seen = new Set<number>();
  const moves: { from: number; to: number }[] = [];
  let removed = 0,
    roles = false,
    lines = false;
  aa.forEach((s, from) => {
    if (masked(s)) return;
    const to = bb.findIndex((v, i) => !seen.has(i) && !masked(v) && key(s) === key(v));
    if (to < 0) {
      removed++;
      return;
    }
    seen.add(to);
    if (from !== to) moves.push({ from, to });
    if (s.role !== bb[to].role) roles = true;
    if (s.text !== bb[to].text) lines = true;
  });
  const added = bb.filter((s, i) => !masked(s) && !seen.has(i)).length;
  // Compare remaining message boundaries after a user-approved exclusion.
  const sequence = (list: Part[]) =>
    list
      .map((p, i) => (p.boundary < 0 ? p.boundary : Number(!i || list[i - 1].boundary !== p.boundary)))
      .join();
  const boundaries = sequence(aa) !== sequence(bb);
  const split =
    (boundaries || aa.length !== bb.length || removed > 0) && aa.map(key).join("") === bb.map(key).join("");
  const opaque = !aa.length || !bb.length || [...aa, ...bb].some((s) => masked(s) || s.role === "unknown");
  const exposed = [...aa, ...bb].some(leak);
  const different = !!(moves.length || added || removed || roles || boundaries || split);
  return { moves, removed, added, roles, lines, split, boundaries, opaque, exposed, different };
}
// Show the candidate location of literal references. Do not infer semantics from unseen files.
export function referenced(parts: Part[], answer: string) {
  const all = parts.flatMap((s, i) => (["user", "tool"].includes(s.role) ? [i] : []));
  const result: { quote: string; position?: number }[] = [];
  for (const hit of answer.matchAll(
    /第([一二三四五六七八九1-9])(?:份|张|張|表)|上表|previous table|second (?:table|file)|두 번째 표|二つ目の表/giu,
  )) {
    const index = hit[1]
      ? Number(hit[1]) || " 一二三四五六七八九".indexOf(hit[1])
      : /上表|previous/iu.test(hit[0])
        ? all.length
        : 2;
    const at = all[index - 1];
    result.push({
      quote: hit[0],
      position:
        at !== undefined && !parts.some((p) => masked(p) || p.role === "unknown") ? at + 1 : undefined,
    });
    if (result.length === 12) break;
  }
  return result;
}
export function annotate(row: Trace, level: Level, n: number, note: Note) {
  const parts = row.layers[level] as Part[] | undefined;
  if (
    !parts?.[n] ||
    parts[n].masked ||
    (["answer", "hint", "annotation", "subtotal"].includes(parts[n].note) && !parts[n].manualNote)
  )
    throw Error("range");
  const affected = parts.map((p, i) => (i === n ? { ...p, note, excluded: false, manualNote: true } : p));
  return {
    ...row,
    layers: {
      ...row.layers,
      [level]: affected.map((p) =>
        p.excluded && !canExclude(affected, { ...p, masked: false }) ? { ...p, excluded: false } : p,
      ),
    },
  };
}
export function canExclude(all: Part[], p: Part) {
  return (
    p.note === "unrelated" &&
    !p.hidden &&
    !p.omitted &&
    !p.masked &&
    !all.some((x) => x.note === "subtotal" && (!x.group || !p.group || x.group === p.group))
  );
}
export function cover(row: Trace, level: Level, n: number, start: number, end: number, irrelevant: boolean) {
  const parts = row.layers[level] as Part[] | undefined;
  const p = parts?.[n];
  if (
    !parts ||
    !p ||
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > p.text.length ||
    start >= end ||
    p.hidden ||
    /[\uD800-\uDFFF]/u.test(p.text.slice(start, end))
  )
    throw Error("range");
  const text = p.text.slice(0, start) + "█".repeat(end - start) + p.text.slice(end);
  const excluded = irrelevant && canExclude(parts, p);
  return {
    ...row,
    layers: {
      ...row.layers,
      [level]: parts.map((s, i) => (i === n ? { ...p, text, masked: true, excluded } : s)),
    },
  };
}
function compareBudget(a: Trace, b: Trace) {
  const keys = ["output", "temperature", "loaded", "reserve", "shared"] as const;
  const missing = keys.filter((k) => a.budget[k] === undefined || b.budget[k] === undefined);
  const altered = keys.filter(
    (k) => a.budget[k] !== undefined && b.budget[k] !== undefined && a.budget[k] !== b.budget[k],
  );
  return { missing, altered };
}
export function balance(r: Trace) {
  const { loaded, reserve, input } = r.budget;
  return loaded !== undefined && reserve !== undefined && input !== undefined
    ? loaded - reserve - input
    : undefined;
}
export function chain(g: Grant) {
  const r = g.rows[g.index];
  const past = ancestry(g.rows, r);
  const prior = scope(g.rows, r)
    .filter((x) => x.ordinal && r.ordinal && x.ordinal < r.ordinal)
    .sort((a, b) => b.ordinal! - a.ordinal!)[0];
  return {
    parents: past.chain,
    missing: past.missing,
    changes: prior ? compareBudget(prior, r).altered : [],
    updated: !!prior && !!prior.version && !!r.version && prior.version !== r.version,
  };
}
const hazards = [
  "task",
  "input",
  "collision",
  "identity",
  "earlier",
  "leak",
  "materials",
  "role",
  "position",
  "coverage",
  "order",
  "budget",
  "limited",
  "edited",
  "picked",
  "failed",
  "partial",
  "same",
  "delivery",
] as const;
export type Hazard = (typeof hazards)[number];
export function investigate(pair: Pair, mode: Mode, n: number, guard: Guard) {
  const issues = new Set<Hazard>();
  const x = pair.a?.rows[pair.a.index],
    y = pair.b?.rows[pair.b.index];
  const level = x && y ? common(x, y) : undefined;
  const delta = level && x && y ? differ(x.layers[level]!, y.layers[level]!) : undefined;
  const budgets = x && y ? compareBudget(x, y) : undefined;
  const limit = mode === "first" ? 1 : mode === "equal" ? n : 0;
  const histories = { a: pair.a && outline(pair.a), b: pair.b && outline(pair.b) };
  if (!guard.task) issues.add("task");
  if (!x || !y || level !== "actual") issues.add("input");
  if (guard.identical) issues.add("same");
  if (guard.partial) issues.add("partial");
  if (mode === "delivery") issues.add("delivery");
  if (delta?.opaque) issues.add("coverage");
  if (delta?.moves.length) issues.add("position");
  if (delta?.roles || delta?.split) issues.add("role");
  if (delta?.exposed) issues.add("leak");
  if ((delta?.different && !delta.opaque) || (x?.version && y?.version && x.version !== y.version))
    issues.add("materials");
  if (budgets?.missing.length || budgets?.altered.length) issues.add("budget");
  for (const k of both) {
    const grant = pair[k],
      history = histories[k];
    if (!grant || !history) continue;
    const r = grant.rows[grant.index],
      parts = deepest(r);
    if (r.conflict || grant.collision) issues.add("collision");
    if (grant.manual || !r.model) issues.add("identity");
    if (history.lower || !r.ordinal) issues.add("order");
    if (r.edited) issues.add("edited");
    if (r.interrupted || r.state !== "success") issues.add("failed");
    if (ancestry(grant.rows, r).missing) issues.add("earlier");
    if (limit && r.ordinal && r.ordinal > limit) issues.add("limited");
    if (mode === "equal" && history.requests < n) issues.add("order");
    if (
      grant.method === "unknown" ||
      grant.method === "best" ||
      (grant.method === "first" && r.ordinal !== 1) ||
      (history.attempts.some((t) => t.branches > 1) && grant.method !== "fixed")
    )
      issues.add("picked");
    if (parts.some(leak)) issues.add("leak");
    if (parts.some((p) => ((p as Part).masked && !(p as Part).excluded) || p.hidden || p.omitted))
      issues.add("coverage");
    if ((balance(r) ?? 0) < 0) issues.add("budget");
  }
  if (x && y && x.ordinal !== y.ordinal && mode !== "delivery") issues.add("order");
  if (pair.a && pair.b && pair.a.method !== pair.b.method) issues.add("picked");
  const reasons = hazards.filter((k) => issues.has(k));
  const comparability: FairContext["comparability"] = reasons.some((k) =>
    ["materials", "position", "role", "limited", "leak"].includes(k),
  )
    ? "different"
    : reasons.length
      ? "unknown"
      : "same";
  return { level, delta, budgets, limit, reasons, comparability, histories };
}
export type Report = ReturnType<typeof investigate>;
export function suggest(pair: Pair, mode: Mode, n: number) {
  const a = pair.a,
    b = pair.b;
  if (!a || !b || mode === "delivery") return [];
  const limit = mode === "first" ? 1 : n;
  const candidates = (g: Grant) =>
    scope(g.rows, g.rows[g.index]).filter(
      (t) =>
        t.ordinal &&
        t.ordinal <= limit &&
        t.state === "success" &&
        !t.edited &&
        !t.interrupted &&
        !!t.answer &&
        !t.conflict &&
        !deepest(t).some((s) => masked(s) || leak(s)),
    );
  const out: { a: number; b: number; level: Level }[] = [];
  const left = candidates(a),
    right = candidates(b);
  let best = -1;
  // Bound the amount of work even on a log with many branches.
  if (left.length * right.length > 4096) return out;
  for (const x of left)
    for (const y of right) {
      if (x.ordinal !== y.ordinal || (x.version && y.version && x.version !== y.version)) continue;
      const level = common(x, y);
      if (!level) continue;
      const d = differ(x.layers[level]!, y.layers[level]!);
      if (d.different || d.opaque || d.exposed) continue;
      const score = levels.indexOf(level);
      if (score < best) continue;
      if (score > best) {
        out.length = 0;
        best = score;
      }
      out.push({ a: a.rows.indexOf(x), b: b.rows.indexOf(y), level });
    }
  return out.filter((o) => o.a !== a.index || o.b !== b.index);
}
export function share(report: Report, mode: Mode) {
  return JSON.stringify(
    {
      format: "studio.fair.summary.1",
      mode,
      limit: report.limit,
      layer: report.level ?? null,
      status: report.comparability,
      gaps: report.reasons,
      counts: both.map((k) => {
        const h = report.histories[k];
        if (!h) return null;
        const { requests, branches, visible, deliveries, failed, late, lower } = h;
        return { requests, branches, visible, deliveries, failed, late, lower };
      }),
    },
    null,
    2,
  );
}
export function reselect(pair: Pair, ids: FairSides<number>): Pair {
  const next: Pair = {};
  for (const k of both) {
    const g = pair[k];
    if (!g || !g.rows[ids[k]] || !scope(g.rows, g.rows[g.index]).includes(g.rows[ids[k]]))
      throw Error("scope");
    if (ids[k] === g.index) {
      next[k] = g;
      continue;
    }
    next[k] = {
      ...g,
      index: ids[k],
      manual: g.manual || (ids[k] !== g.index && !g.rows[ids[k]].reply),
      method: g.rows[ids[k]].method,
    };
  }
  return next;
}
export function without(pair: Pair, k: FairSide) {
  const next = { ...pair };
  delete next[k];
  return next;
}
