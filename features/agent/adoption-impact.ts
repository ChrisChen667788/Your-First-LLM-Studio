import type { Check, Proof } from "./adoption-types";
import { accounts, jobCost } from "./workload-accounts";
import type { Book } from "./workload-book";
import { visibleRows, type Entry } from "./workload-records";
import { route, type Category } from "./workload-types";

export const metrics = ["fill", "fixes", "active", "missing"] as const;
export type Effort = Pick<Proof, (typeof metrics)[number]>;
const clean = (v: number) => Math.round(v * 1e6) / 1e6;
const valid = (v: number | undefined, time: boolean) =>
  v !== undefined && Number.isFinite(v) && v >= 0 && (time ? v <= 604800 : Number.isInteger(v) && v <= 100000);

// Compare the two logs only for the exact same confirmed work. More omissions
// invalidate a claimed saving even if the form was faster to fill in.
export function compareEffort(a: Effort, manual: Effort, confirmed: boolean) {
  const full = confirmed && metrics.every((k) => valid(a[k], k === "active") && valid(manual[k], k === "active"));
  const weaker = full && a.missing! > manual.missing!;
  const result = (k: keyof Effort) => (full && !weaker ? clean(manual[k]! - a[k]!) : undefined);
  return {
    full,
    weaker,
    fill: result("fill"),
    fixes: result("fixes"),
    active: result("active"),
    missing: result("missing"),
  };
}

export const conditions = ["handoff", "format", "value", "scope", "rewrite"] as const;
export const stages = ["draft", "check", "final", "any"] as const;
export function issue(row: Entry) {
  const p = row.proof;
  return (
    route(row) === "fallback" ||
    route(row) === "human" ||
    row.human === "rewrite" ||
    row.human === "restart" ||
    !!p?.corrected ||
    !!p?.conflicts ||
    !!p?.failed ||
    !!p?.pathConflict
  );
}

// Reconstruct the checklist rather than spreading a job, a category, or even a
// structurally compatible object. Retest inputs must be supplied independently.
export function addCheck(
  list: Check[],
  row: Entry | undefined,
  condition: Check["condition"] | "",
  stage: Check["stage"] | "",
) {
  if (
    !row ||
    !issue(row) ||
    row.trial ||
    !condition ||
    !stage ||
    !conditions.includes(condition) ||
    !stages.includes(stage)
  )
    return;
  if (list.some((c) => c.task === row.task && c.condition === condition && c.stage === stage)) return;
  return [...list, { task: row.task, condition, stage }];
}

const sameSlot = (x: Entry, y: Entry) =>
  x.task === y.task && x.slot === y.slot && x.extra === y.extra && !!x.trial === !!y.trial;
// A later reclassification or deletion cannot silently move an old proof.
// Prefer the answer-only revision preceding a final. Otherwise keep the original hand log.
function links(book: Book) {
  const last = new Map<string, Entry>(),
    prior = new Map<string, Entry>(),
    linked = new Map<string, string>();
  for (const x of book.history) {
    const row = x.row,
      before = last.get(row.id);
    if (!before || x.void || !sameSlot(row, before) || !row.proof) {
      prior.delete(row.id);
      linked.delete(row.id);
    }
    if (x.assisted && row.proof) {
      if (
        before &&
        sameSlot(row, before) &&
        (!linked.has(row.id) || (row.proof.kind === "final" && before.proof?.kind === "draft"))
      )
        prior.set(row.id, before);
      linked.set(row.id, row.proof.event);
    }
    if (x.void) last.delete(row.id);
    else last.set(row.id, row);
  }
  return { prior, linked };
}

function kind(p?: Proof): "matched" | "unlinked" | "draft" | "manual" {
  if (p?.kind === "final") return p.parts > 0 && p.attempts > 0 ? "matched" : "unlinked";
  return p?.kind === "draft" ? "draft" : "manual";
}

export function impact(book: Book, categories: Category[]) {
  const { prior, linked } = links(book);
  const jobs = visibleRows(book.history).filter((j) => !j.trial);
  const week = accounts(jobs, categories);
  const all = jobs.map((j) => {
    const stale = !!j.proof && linked.get(j.id) !== j.proof.event;
    const row = stale ? { ...j, proof: undefined } : j;
    const p = row.proof;
    const before = p ? prior.get(j.id) : undefined;
    const cost = jobCost(row);
    const old = before ? jobCost(before) : undefined;
    const matched = kind(p) === "matched";
    const delta =
      matched && old?.net !== undefined && cost.net !== undefined && old.paired === cost.paired
        ? clean(cost.net - old.net)
        : undefined;
    const conflict = stale || !!p?.pathConflict || !!p?.conflicts;
    const open = cost.path === "unknown" || cost.path === "unfinished";
    const swing =
      week.knownNet !== undefined &&
      cost.net !== undefined &&
      week.known > 1 &&
      week.knownNet * (week.knownNet - cost.net) < 0;
    const changed = !!old && (old.path !== cost.path || before!.result !== row.result);
    const flag = conflict || open;
    const hint = week.next?.id === row.id ? week.next : undefined;
    return {
      row,
      cost,
      old,
      delta,
      stale,
      kind: kind(p),
      conflict,
      changed,
      open,
      hint,
      priority: flag || !!hint,
      swing: flag && swing,
    };
  });
  const rows = all.filter((x) => !x.row.extra);
  const targets = rows
    .filter((x) => x.priority)
    .sort(
      (a, b) =>
        Number(b.swing) - Number(a.swing) ||
        Number(b.hint?.threshold !== undefined) - Number(a.hint?.threshold !== undefined) ||
        Number(b.conflict) - Number(a.conflict) ||
        Number(!!b.hint) - Number(!!a.hint),
    );
  function counts(list: typeof rows) {
    const count = (k: ReturnType<typeof kind>) => list.filter((x) => x.kind === k).length;
    return {
      matched: count("matched"),
      unlinked: count("unlinked"),
      draft: count("draft"),
      manual: count("manual"),
    };
  }
  const byTask = week.byTask.map(({ category, gap }) => ({
    category,
    gap,
    ...counts(rows.filter((x) => x.row.task === category.id)),
  }));
  const pairs = rows.filter((x) => x.delta !== undefined);
  const earlier = pairs.length ? clean(pairs.reduce((s, x) => s + x.old!.net!, 0)) : undefined;
  const later = pairs.length ? clean(pairs.reduce((s, x) => s + x.cost.net!, 0)) : undefined;
  const reversed = earlier !== undefined && later !== undefined && earlier * later < 0;
  return {
    week,
    rows,
    byTask,
    targets,
    counts: counts(rows),
    pairs: pairs.length,
    earlier,
    later,
    reversed,
    issues: all.filter(({ row }) => issue(row)),
    linked: all.filter((x) => !!x.row.proof),
  };
}

function band(n: number) {
  return n < 5 ? "suppressed" : n < 10 ? "5–9" : n < 25 ? "10–24" : n < 50 ? "25–49" : "50+";
}
export function impactBands(report: ReturnType<typeof impact>, sample: boolean) {
  const { counts: c, week } = report;
  return {
    format: "studio.adoption.coverage.v1",
    sample,
    matched: band(c.matched),
    manual: band(c.manual),
    partial: band(c.draft + c.unlinked),
    uncovered: [band(week.gaps[0]), band(week.gaps[1])],
    limited: week.net === undefined || c.matched < week.recorded || report.targets.length !== 0,
  };
}
