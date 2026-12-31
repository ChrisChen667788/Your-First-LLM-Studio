import { route, type Category, type Job, type Reason, type Route } from "./workload-types";
import { timeCost } from "./workload-time";
import type { Range } from "./crossover-types";

export const segments = ["wait", "read", "handoff", "human", "redo"] as const;
export const paths: Route[] = ["direct", "fallback", "bypass", "mixed", "human", "unfinished", "unknown"];
type Segment = (typeof segments)[number];
type Gap = Segment | "route" | "reference" | "remaining";
type Section = { key: Segment; timed: boolean; seconds?: number; interval?: Range };
const seconds = (v?: number) => (v !== undefined && Number.isFinite(v) && v >= 0 ? v : undefined);
const clean = (v: number) => Math.round(v * 1e6) / 1e6;
function sum(values: number[]) {
  return clean(values.reduce((a, b) => a + b, 0));
}

// An unrecorded component is not a free activity. Timed spans and manual
// estimates for the same stage are alternatives, never additive.
export function jobCost(job: Job) {
  const timing = job.timing && timeCost(job.timing);
  const parts: Section[] = segments.map((key) => {
    if (timing && key === "read")
      return { key, timed: true, seconds: seconds(timing.read), interval: timing.readBounds };
    if (timing && key === "wait") return { key, timed: true, seconds: seconds(timing.wait) };
    return { key, timed: false, seconds: seconds(job.costs[key]) };
  });
  const missing = parts.filter((p) => p.seconds === undefined).map((p) => p.key);
  const spent = sum(parts.map((p) => p.seconds ?? p.interval?.[0] ?? 0));
  const maxSpent = parts.every((p) => p.seconds !== undefined || p.interval)
    ? sum(parts.map((p) => p.seconds ?? p.interval![1]))
    : undefined;
  const path = route(job);
  const complete = !missing.length && path !== "unknown" && path !== "unfinished";
  const base = seconds(job.reference?.seconds);
  const source = base === undefined ? "unknown" : job.reference!.source;
  const paired = source === "paired" ? base : undefined;
  const net = paired !== undefined && complete ? clean(paired - spent) : undefined;
  const estimate = base !== undefined && source === "estimate" && complete ? clean(base - spent) : undefined;
  const remaining = path === "unfinished" ? seconds(job.remaining) : path === "unknown" ? undefined : 0;
  const bounds: Range | undefined =
    paired !== undefined && maxSpent !== undefined && remaining !== undefined
      ? [clean(paired - maxSpent - remaining), clean(paired - spent)]
      : undefined;
  return { job, path, parts, missing, timing, spent, complete, source, paired, net, estimate, bounds };
}
type Row = ReturnType<typeof jobCost>;
function totals(rows: Row[]) {
  const values = rows.flatMap((x) => (x.net === undefined ? [] : [x.net]));
  return {
    n: rows.length,
    known: values.length,
    net: values.length ? sum(values) : undefined,
    spent: sum(rows.map((x) => x.spent)),
  };
}
function group<K>(rows: Row[], key: (x: Row) => K) {
  const groups = new Map<K, Row[]>();
  for (const r of rows) {
    const k = key(r),
      bucket = groups.get(k);
    if (bucket) bucket.push(r);
    else groups.set(k, [r]);
  }
  return Array.from(groups, ([id, items]) => ({ id, items }));
}

function scope(rows: Row[]) {
  const all = totals(rows);
  const byPath = paths.map((id) => ({ id, ...totals(rows.filter((r) => r.path === id)) }));
  const directNet = byPath.find((r) => r.id === "direct")?.net;
  const reversal = directNet !== undefined && all.net !== undefined && directNet * all.net < 0;
  const bounds: Range | undefined =
    rows.length && rows.every((x) => x.bounds)
      ? [sum(rows.map((x) => x.bounds![0])), sum(rows.map((x) => x.bounds![1]))]
      : undefined;
  return { ...all, directNet, byPath, bounds, reversal };
}

type Hint = { id: string; field: Gap; threshold?: number };
// Try one piece of evidence at a time, holding only fully paired deliveries
// fixed. Never assign a made-up duration to other jobs with gaps.
function priority(rows: Row[], knownNet?: number): Hint | undefined {
  const candidates: Hint[] = [];
  for (const { job, missing, paired, path, spent, complete, parts } of rows) {
    const open = path === "unfinished" || path === "unknown";
    const optimistic = paired !== undefined ? clean((knownNet ?? 0) + paired - spent) : undefined;
    const choose = (field: Gap, threshold?: number) => candidates.push({ id: job.id, field, threshold });
    for (const k of missing) {
      const interval = parts.find((p) => p.key === k)?.interval;
      const decisive =
        !open &&
        missing.length === 1 &&
        optimistic !== undefined &&
        optimistic > 0 &&
        (!interval || optimistic < interval[1] - interval[0]);
      choose(k, decisive ? optimistic : undefined);
    }
    if (open) {
      if (path === "unknown") choose("route");
      else if (seconds(job.remaining) === undefined)
        choose(
          "remaining",
          !missing.length && optimistic !== undefined && optimistic > 0 ? optimistic : undefined,
        );
    }
    if (paired === undefined)
      choose("reference", complete && spent > (knownNet ?? 0) ? clean(spent - (knownNet ?? 0)) : undefined);
  }
  const rank = (h: Hint) =>
    (h.threshold === undefined ? 2 : 0) + Number(h.field !== "handoff" && h.field !== "human");
  return candidates.sort((a, b) => rank(a) - rank(b))[0];
}

function distribution<K>(rows: Row[], key: (r: Row) => K) {
  return group(rows, key).map(({ id, items }) => ({
    id,
    n: items.length,
    tried: items.filter((x) => x.path === "direct" || x.job.attempt === "tried" || x.job.attempt === "mixed")
      .length,
    direct: items.filter((x) => x.path === "direct").length,
    skipped: items.filter((x) => x.job.attempt === "skipped").length,
  }));
}
function bypasses(rows: Row[]) {
  const skipped = rows.filter((x) => x.job.attempt === "skipped");
  return group(skipped, (r): Reason => r.job.reason ?? "unknown").map(({ id, items }) => ({
    id,
    yes: items.filter((x) => x.job.eligibility === "yes").length,
    no: items.filter((x) => x.job.eligibility === "no").length,
    unknown: items.filter((x) => !x.job.eligibility || x.job.eligibility === "unknown").length,
  }));
}

// Input is the visible revision of each delivery. Trials and unplanned jobs
// must never fill holes in the confirmed distribution.
export function accounts(jobs: Job[], categories: Category[]) {
  const catalog = new Map(categories.map((x) => [x.id, x]));
  const seen = new Map<string, Job>();
  const conflict = new Set<string>();
  for (const j of jobs) {
    if (j.trial) continue;
    const prior = seen.get(j.id);
    if (!catalog.has(j.task) || (prior && JSON.stringify(prior) !== JSON.stringify(j))) conflict.add(j.id);
    else seen.set(j.id, j);
  }
  const entries = Array.from(seen.values()).filter((j) => !conflict.has(j.id));
  const extra = entries.filter((j) => j.extra).map(jobCost);
  const rows = entries.filter((j) => !j.extra).map(jobCost);
  const planned: Range = [0, 0],
    gaps: Range = [0, 0];
  const byTask = categories.map((c) => {
    const cohort = scope(rows.filter((x) => x.job.task === c.id));
    const gap: Range = [0, 0];
    for (const i of [0, 1] as const) {
      planned[i] += c.frequency[i];
      gap[i] = Math.max(0, c.frequency[i] - cohort.n);
      gaps[i] += gap[i];
    }
    return { category: c, ...cohort, gap };
  });
  const invalid =
    !!conflict.size || catalog.size !== categories.length || byTask.some((x) => x.n > x.category.frequency[1]);
  const all = scope(rows);
  const covered = !invalid && gaps[1] === 0;
  const incidentRows = rows.filter((x) => x.job.outage);
  const outages = group(incidentRows, (r) => r.job.outage!).map(({ id, items }) => {
    const hit = totals(items);
    return {
      id,
      ...hit,
      remaining: all.net !== undefined && all.known > hit.known ? clean(all.net - (hit.net ?? 0)) : undefined,
    };
  });
  const byRecurrence = group(rows, (r) => r.job.recurrence ?? "unknown").map(({ id, items }) => ({
    id,
    ...totals(items),
  }));
  const estimated = rows.flatMap((r) => (r.estimate === undefined ? [] : [r.estimate]));
  return {
    rows,
    extra: extra.length,
    extraSpent: totals(extra).spent,
    planned,
    gaps,
    byTask,
    invalid,
    recorded: rows.length,
    known: all.known,
    knownNet: all.net,
    directNet: all.directNet,
    spent: all.spent,
    counts: Object.fromEntries(all.byPath.map((x) => [x.id, x.n])) as Record<Route, number>,
    byPath: all.byPath,
    reversal: all.reversal,
    net: covered && all.known === rows.length ? all.net : undefined,
    bounds: covered ? all.bounds : undefined,
    unfinished: rows.filter((x) => x.path === "unfinished").length,
    openSpent: totals(rows.filter((x) => x.path === "unfinished" || x.path === "unknown")).spent,
    references: {
      paired: rows.filter((x) => x.source === "paired").length,
      estimate: rows.filter((x) => x.source === "estimate").length,
      unknown: rows.filter((x) => x.source === "unknown").length,
      estimatedNet: estimated.length ? sum(estimated) : undefined,
      estimatedCount: estimated.length,
    },
    difficulty: distribution(rows, (r) => r.job.before?.difficulty ?? "unknown"),
    deliverables: distribution(rows, (r) => catalog.get(r.job.task)!.parts),
    skipped: bypasses(rows),
    outages,
    byRecurrence,
    withoutExceptions: totals(rows.filter((x) => x.job.recurrence !== "once")),
    next: priority(rows, all.net),
  };
}
