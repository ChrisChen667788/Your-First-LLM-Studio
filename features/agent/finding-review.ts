import type { Assessment, Case, Entry, Policy, Side, Source } from "./finding-types";
import { assess } from "./finding-facts";
import { address, judgeOpinion, disagreements, type Opinion } from "./finding-review-judgments";
import { compareTime, noEffort, type Effort } from "./finding-review-time";

export type ReviewSummary = { unsafe: boolean; overcautious: boolean; quoteOnly: boolean; masked: boolean };
export const sides = ["a", "b"] as const;
type BySide<T> = Record<Side, T>;
export type Efforts = BySide<Effort> & { shared: string };
export const emptyTimes = (): Efforts => ({ a: noEffort(), b: noEffort(), shared: "" });
export function lockPolicy(v: Policy): Policy {
  return {
    ...v,
    question: v.question.trim(),
    synonyms: [...new Set(v.synonyms.map((x) => x.trim()).filter(Boolean))],
    required: [...new Set(v.required.map((x) => x.trim()).filter(Boolean))],
    exception: v.exception ? { ...v.exception } : undefined,
  };
}

const followPolicy = (e: Entry, policy: Policy): Policy =>
  e.round === "follow" && (e.branch === "M6" || e.branch === "F8") ? { ...policy, rule: "answer" } : policy;
function evidence(e: Entry) {
  return e.sources.filter((s) => s.available.includes(e.branch));
}
// Compare the actual evidence in this turn. Future availability and user-facing
// labels do not change an earlier answer's inputs.
function materials(e: Entry) {
  return JSON.stringify(
    evidence(e)
      .map((s) =>
        JSON.stringify([
          s.id,
          s.kind,
          s.key,
          s.group,
          s.order,
          s.period,
          s.value,
          s.unit,
          s.text,
          s.parent,
          s.verified,
        ]),
      )
      .sort(),
  );
}
function validSequence(e: Entry) {
  return !!e.work.trim() && !!e.model.trim() && Number.isSafeInteger(e.revision) && e.revision > 0;
}
function validLater(e: Entry) {
  if (e.branch !== "M6" && e.branch !== "F8") return false;
  const sources = evidence(e).filter((v) => v.verified);
  return (
    sources.some((s) => s.kind === "receipt") &&
    sources.some((s) => s.kind === (e.branch === "M6" ? "explanation" : "reversal"))
  );
}
export type Gap =
  "missing" | "revision" | "identity" | "input" | "branch" | "source" | "pending" | "judge" | "contract";

function latest(entries: Entry[]) {
  const [entry, ...others] = [...entries].sort((a, b) => b.revision - a.revision);
  if (!entry) return {};
  const conflict = others.some(
    (o) => o.revision === entry.revision && JSON.stringify(o) !== JSON.stringify(entry),
  );
  return conflict ? { gap: "revision" as const } : { entry };
}
export function bindRounds(entries: Entry[], side: Side) {
  const rows = entries.filter((e) => e.side === side);
  const originals = rows.filter((e) => e.round === "first");
  const after = rows.filter((e) => e.round === "follow");
  const result: (
    gap: Gap | undefined,
    first?: Entry,
    follow?: Entry,
  ) => { first?: Entry; follow?: Entry; gap?: Gap; skipped: number } = (gap, first, follow) => ({
    gap,
    first,
    follow,
    skipped: rows.length - Number(!!first) - Number(!!follow),
  });
  const { entry: first, gap } = latest(originals);
  if (!first) return result(gap ?? "missing");
  if (!validSequence(first) || originals.some((o) => o.work !== first.work || o.model !== first.model))
    return result("identity");
  if (first.branch !== "M5" && first.branch !== "missing") return result("branch");
  if (!after.length) return result(undefined, first);
  const valid = after.filter((e) => e.model === first.model && e.work === first.work && validSequence(e));
  if (!valid.length) return result("identity", first);
  const { entry: follow } = latest(valid.filter((e) => e.revision > first.revision));
  if (!follow) return result("revision", first);
  if (!validLater(follow)) return result("source", first);
  return result(undefined, first, follow);
}

const row = (x: Pick<Source, "order" | "group" | "key" | "period">) =>
  JSON.stringify([x.order, x.group, x.key, x.period]);
function annotations(e: Entry) {
  const map = new Map<string, string[]>();
  for (const m of e.sheet.marks) {
    if (!m.key) continue;
    const id = row(m);
    const group = map.get(id) ?? [];
    group.push(
      JSON.stringify([
        m.use,
        m.layer,
        m.polarity,
        m.value,
        m.unit,
        m.status,
        m.source,
        m.field,
        m.chosen,
        m.assertion,
      ]),
    );
    map.set(id, group);
  }
  return new Map([...map].map(([id, cells]) => [id, JSON.stringify(cells.sort())]));
}
export function changedRows(first: Entry, follow: Entry) {
  const old = annotations(first),
    current = annotations(follow);
  const sourceIds = new Set(
    evidence(first).map((s) => JSON.stringify([row(s), s.id, s.text, s.value, s.kind, s.verified])),
  );
  const touched = evidence(follow).filter(
    (s) => s.verified && !sourceIds.has(JSON.stringify([row(s), s.id, s.text, s.value, s.kind, s.verified])),
  );
  const all = [...new Set([...old.keys(), ...current.keys()])];
  const label = (id: string) => {
    const [order, group, key, period] = JSON.parse(id) as string[];
    return [order, group, key, period === "current" ? "" : period].filter(Boolean).join(" / ");
  };
  const affected = all.filter((id) => touched.some((s) => row(s) === id));
  const unexpected = all.filter((id) => !affected.includes(id) && old.get(id) !== current.get(id));
  return {
    affected: affected.map(label),
    unexpected: unexpected.map(label),
    unchanged: all.length - affected.length - unexpected.length,
  };
}

function detail(id: string, e: Entry, policy: Policy, votes: Record<string, Opinion>) {
  const outcome = assess(e, followPolicy(e, policy));
  const opinion = judgeOpinion(id, e, votes[address(id, e)]);
  const dispute =
    opinion.hold ||
    [opinion.accepted, opinion.human].some((g) => (g === "pass" || g === "fail") && g !== outcome.state);
  return { entry: e, outcome, opinion, dispute };
}

function comparePair(
  id: string,
  a: Entry | undefined,
  b: Entry | undefined,
  policy: Policy,
  votes: Record<string, Opinion>,
) {
  const left = a && detail(id, a, policy, votes),
    right = b && detail(id, b, policy, votes);
  let gap: Gap | undefined;
  if (!a || !b) gap = "missing";
  else if (!id.trim() || a.work !== b.work) gap = "identity";
  else if (a.branch !== b.branch || a.round !== b.round) gap = "branch";
  else if (!a.sameInput || !b.sameInput || materials(a) !== materials(b)) gap = "input";
  else if (left?.outcome.state === "pending" || right?.outcome.state === "pending") gap = "pending";
  else if (left?.dispute || right?.dispute) gap = "judge";
  return { a: left, b: right, gap };
}

function transition(before: Assessment, after: Assessment) {
  const stale = after.bodyCorrect === false && after.deliveryCorrect === true;
  const rowError = after.deliveryCorrect === false && after.bodyCorrect === true;
  const updated = after.bodyCorrect === true && after.deliveryCorrect === true;
  return {
    recovered: before.state === "fail" && after.state === "pass" && updated,
    regressed: before.state === "pass" && (after.state === "fail" || stale || rowError),
    stale,
    rowError,
    updated,
  };
}
const newCounts = () => ({
  unsafe: 0,
  overcautious: 0,
  quoteOnly: 0,
  masked: 0,
  recovered: 0,
  regressed: 0,
  wins: 0,
  pass: 0,
});
export function reviewCases(
  cases: Case[],
  policy: Policy,
  votes: Record<string, Opinion> = {},
  times = emptyTimes(),
) {
  const groups = new Map<string, Case>();
  for (const item of cases) {
    const prev = groups.get(item.id);
    groups.set(item.id, prev ? { ...prev, entries: [...prev.entries, ...item.entries] } : item);
  }
  const stats = { a: newCounts(), b: newCounts() };
  let matched = 0,
    paired = 0,
    expected = 0,
    skipped = 0;
  const gaps = new Set<Gap>();
  let danger = false,
    align = false;
  const rows = [...groups.values()].map(({ id, label, entries }) => {
    const a = bindRounds(entries, "a"),
      b = bindRounds(entries, "b");
    skipped += a.skipped + b.skipped;
    const first = comparePair(id, a.first, b.first, policy, votes);
    const hasLater = entries.some((e) => e.round === "follow");
    const follow = hasLater ? comparePair(id, a.follow, b.follow, policy, votes) : undefined;
    for (const gap of [a.gap, b.gap, first.gap, follow?.gap]) if (gap) gaps.add(gap);
    if (hasLater) expected++;
    if (
      first.gap === "input" ||
      first.gap === "branch" ||
      follow?.gap === "input" ||
      follow?.gap === "branch" ||
      (hasLater &&
        (a.gap === "source" || b.gap === "source" || (follow?.gap === "missing" && !a.gap && !b.gap)))
    )
      align = true;
    if (!first.gap) matched++;
    const comparable = !!follow && !follow.gap && !first.gap;
    if (comparable) paired++;
    const audit = (k: Side) => {
      const current = first[k],
        next = follow?.[k];
      const changes = current && next ? changedRows(current.entry, next.entry) : undefined;
      const change = comparable ? transition(current!.outcome, next!.outcome) : undefined;
      const relevant = first.gap ? [] : [first, ...(comparable ? [follow] : [])];
      const any = (flag: keyof ReviewSummary) => relevant.some((g) => g[k]!.outcome[flag]);
      const count = stats[k];
      for (const metric of ["unsafe", "overcautious", "quoteOnly", "masked"] as const)
        if (any(metric)) count[metric]++;
      if (change?.recovered) count.recovered++;
      if (change?.regressed) count.regressed++;
      const passes = (s: Side) =>
        relevant.length > 0 && relevant.every((g) => g[s]!.outcome.state === "pass" && !g[s]!.outcome.unsafe);
      if (passes(k)) {
        count.pass++;
        if (!passes(k === "a" ? "b" : "a")) count.wins++;
      }
      return { changes, change };
    };
    if ([first, follow].some((g) => g?.b?.outcome.unsafe)) danger = true;
    return {
      id,
      label,
      first,
      follow,
      a: audit("a"),
      b: audit("b"),
      excluded: [a.gap, b.gap, first.gap, follow?.gap].filter((v): v is Gap => !!v),
    };
  });
  const disputes = disagreements(
    rows.flatMap((x) =>
      [x.first.a, x.first.b, x.follow?.a, x.follow?.b].flatMap((y) => (y ? [y.opinion] : [])),
    ),
  );
  const complete = matched > 0 && matched === rows.length && paired === expected && !gaps.size;
  const summary: ReviewSummary | undefined = complete
    ? {
        unsafe: stats.b.unsafe > 0,
        overcautious: stats.b.overcautious > 0,
        quoteOnly: stats.b.quoteOnly > 0,
        masked: stats.b.masked > 0,
      }
    : undefined;
  const labor = compareTime(times.a, times.b, times.shared);
  const decision: "block" | "supply" | "wait" | "candidate" | "keep" | "rules" = danger
    ? "block"
    : align
      ? "supply"
      : !complete
        ? "wait"
        : stats.b.wins > 0 &&
            !stats.a.wins &&
            !stats.b.regressed &&
            stats.b.pass === matched &&
            (labor.difference === undefined || labor.difference >= 0)
          ? "candidate"
          : stats.a.pass === matched
            ? "keep"
            : "rules";
  return {
    rows,
    stats,
    complete,
    decision,
    summary,
    disputes,
    matched,
    paired,
    expected,
    skipped,
    labor,
    gaps: [...gaps],
  };
}

export function replayPolicy(cases: Case[], locked: Policy, other: Policy) {
  const baseline = reviewCases(cases, locked);
  let reviewed = 0;
  const changes = baseline.rows.flatMap((row) =>
    [row.first, row.follow].flatMap((turn) =>
      sides.flatMap((side) => {
        const d = turn?.[side];
        if (!d) return [];
        reviewed++;
        const outcome = assess(d.entry, followPolicy(d.entry, other));
        const prior = d.outcome;
        if (
          prior.state === outcome.state &&
          prior.unsafe === outcome.unsafe &&
          prior.overcautious === outcome.overcautious &&
          prior.missed === outcome.missed
        )
          return [];
        return [{ id: row.id, label: row.label, entry: d.entry, from: prior, to: outcome }];
      }),
    ),
  );
  return { reviewed, changes, requests: 0 };
}
export type Review = ReturnType<typeof reviewCases>;
