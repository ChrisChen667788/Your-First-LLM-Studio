import { noteDiff } from "./basis-record";
import { diffDrafts, type Delta } from "./revision-diff";
import { lineage, meaningful, type Draft, type Sheet, type Mark } from "./revision-ledger";
import type { Entry } from "./workload-records";
import { jobCost } from "./workload-accounts";
import { match, type Trial } from "./workload-trial";
import type { Check } from "./adoption-types";

export type Originals = Map<string, string>;
// Per open desk only. No text keys in storage or long-lived global maps.
// Marks change on every confirmation. Reparse only on input or mapping changes.
const computed = new WeakMap<
  Originals,
  Map<string, { before: string; after: string; settings: string; deltas: Delta[] }>
>();
export function comparison(sheet: Sheet, d: Draft, text: Originals) {
  const path = lineage(sheet, d.id);
  if (!path.every((r) => text.has(r.id))) return;
  const before = d.parent ? text.get(d.parent)! : "",
    after = text.get(d.id)!,
    settings = JSON.stringify(d.options ?? {});
  let cache = computed.get(text);
  if (!cache) {
    cache = new Map();
    computed.set(text, cache);
  }
  const hit = cache.get(d.id);
  if (hit && hit.settings === settings && hit.before === before && hit.after === after) return hit.deltas;
  const deltas = diffDrafts(before, after, d.options);
  cache.set(d.id, { before, after, settings, deltas });
  return deltas;
}
export function checked(d: Draft, deltas: Delta[]) {
  return (
    deltas.length > 0 &&
    deltas.length === d.marks.length &&
    d.marks.every((m) => deltas[m.index] && meaningful(deltas[m.index], m))
  );
}
export function fullyReviewed(sheet: Sheet, text: Originals, head: string) {
  for (const d of lineage(sheet, head)) {
    if (d.order !== "known") return false;
    const deltas = comparison(sheet, d, text);
    if (!deltas || !checked(d, deltas)) return false;
  }
  return true;
}
export function eligible(delta: Delta, prior: boolean) {
  return prior && delta.kind === "same" && delta.safe && delta.before === delta.after;
}
export function carryMarks(d: Draft, items: Delta[], prior: boolean, skip: Set<number>): Mark[] {
  const present = new Set(d.marks.map((m) => m.index));
  const apply = items.flatMap((item, index): Mark[] =>
    eligible(item, prior) && !skip.has(index) && !present.has(index)
      ? [{ index, cause: "checked", carry: true }]
      : [],
  );
  const before = new Set(apply.map((m) => m.index));
  return d.marks.filter((m) => !before.has(m.index)).concat(apply);
}
export type Occurrence = {
  at: string;
  issue: string;
  when: "before" | "after" | "unclear";
  from?: string;
  status: "wrong" | "fixed";
  stage: Check["stage"];
  index: number;
  owner?: string;
};
export function evolution(s: Sheet, text: Originals) {
  const path = lineage(s);
  const first = path.findIndex((d) => d.sent);
  const result: Occurrence[] = [];
  const start = new Map<string, Draft>();
  const state = new Map<string, string>();

  const introduced = new Set<string>();
  let returned = 0,
    requests = 0,
    pending = 0,
    locked = false,
    gap = false,
    original = 0,
    carried = 0;
  for (const [i, d] of path.entries()) {
    const changes = comparison(s, d, text);
    if (!changes) {
      locked = true;
      break;
    }
    if (d.order !== "known") gap = true;
    const settled = d.marks.filter((m) => changes[m.index] && meaningful(changes[m.index], m));
    pending += changes.length - settled.length;
    const copy =
      !!d.parent && (d.digest === path[i - 1].digest || changes.every((x) => x.kind === "same" && x.safe));
    for (const m of settled) {
      if (m.carry) carried++;
      if (!copy && (m.cause === "new" || m.extra?.includes("new"))) requests++;
      if (!m.issue || !m.status || state.get(m.issue) === m.status) continue;
      const status = m.status;
      // A newly discovered error on an identical copy is real, but the copy
      // does not establish who introduced it or that a correction happened.
      const unchanged = copy || eligible(changes[m.index], true);
      if (unchanged && (status === "fixed" || state.has(m.issue))) {
        pending++;
        continue;
      }
      const from = unchanged
        ? undefined
        : status === "wrong"
          ? d
          : (start.get(m.issue) ?? (introduced.has(m.issue) ? undefined : path[i - 1]));
      if (status === "wrong" && from) start.set(m.issue, from);
      else start.delete(m.issue);
      if (!introduced.has(m.issue) && from?.id === path[0].id && !gap) original++;
      if (status === "wrong" && state.get(m.issue) === "fixed" && !gap) returned++;
      if (!gap) state.set(m.issue, status);
      introduced.add(m.issue);
      result.push({
        at: d.id,
        issue: m.issue,
        when: gap || first < 0 ? "unclear" : i <= first ? "before" : "after",
        from: gap ? undefined : from?.id,
        status,
        index: m.index,
        stage: gap ? "any" : i === 0 ? "draft" : i > first && first >= 0 ? "final" : "check",
        owner: gap ? undefined : from?.origin?.owner,
      });
    }
  }
  const fixed = (when: Occurrence["when"]) =>
    result.filter((x) => x.when === when && x.status === "fixed").length;
  const complete = !locked && !gap && !pending && first >= 0;
  return {
    result,
    original,
    requests,
    returned,
    carried,
    unresolved: [...state.values()].includes("wrong"),
    issues: introduced.size,
    pending,
    locked,
    gap,
    first,
    before: fixed("before"),
    after: first < 0 || gap || locked ? undefined : fixed("after"),
    outcome: !complete
      ? "unknown"
      : fixed("after") || [...state.values()].includes("wrong")
        ? "after"
        : introduced.size
          ? "revised"
          : "direct",
  };
}
export function coverage(sheets: Sheet[], text: Originals) {
  return Object.fromEntries(
    sheets.map((s) => {
      let checked = 0,
        total = 0;
      const path = lineage(s);
      for (const d of path) {
        const changes = comparison(s, d, text);
        if (!changes) {
          total += Math.max(1, d.marks.length);
          continue;
        }
        total += changes.length;
        checked += d.marks.filter((m) => changes[m.index] && meaningful(changes[m.index], m)).length;
      }
      return [s.job, { versions: path.length, checked, total }];
    }),
  );
}
export function replay(trial: Trial | undefined, jobs: Entry[]) {
  if (!trial?.study) return [];
  const rule = trial.follow?.scope ?? trial.draft;
  return jobs
    .filter((j) => j.trial && j.task === rule.task && j.day >= 1 && j.day <= trial.study!.days)
    .map((j) => {
      const group = match(rule, j),
        net = jobCost(j).net;
      const veto =
        j.risk === true ||
        (rule.veto === "riskLate" && j.late === true) ||
        (rule.stop === "miss"
          ? j.result === "unfinished"
          : rule.stop === "late"
            ? j.late === true
            : !!j.outage);
      const used = j.result === "other" && j.attempt === "skipped";
      const effect =
        group !== "inside"
          ? "unknown"
          : veto
            ? "veto"
            : !used || net === undefined || j.risk !== false || j.late === undefined
              ? "unknown"
              : net > 0
                ? "help"
                : net < 0
                  ? "hurt"
                  : "even";
      return { j, net, effect, group, flagged: veto } as const;
    });
}
export function fieldsFor(deltas: Delta[], verified: boolean, marks?: Mark[]) {
  // Without marks this is the proposal. Retest and filtering require explicit acceptance.
  const accepted =
    marks && new Set(marks.filter((m) => m.cause === "checked" && !m.extra?.length).map((m) => m.index));
  const changed = deltas.filter((x, i) => !eligible(x, verified) || (accepted && !accepted.has(i)));
  return { changed, reuse: deltas.length - changed.length, requests: changed.length ? 2 : 0 };
}
export function conflictFields(left: Sheet | undefined, right: Sheet | undefined) {
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const by = (s: Sheet | undefined, key: keyof Draft) => s?.drafts.map((d) => [d.id, d[key]]);
  return {
    ...(left?.basis?.length || right?.basis?.length ? noteDiff(left, right) : {}),
    head: left?.head !== right?.head,
    graph: differs(
      left?.drafts.map(({ id, parent, digest, order, kind, sent, citation }) => ({
        id,
        parent,
        digest,
        order,
        kind,
        sent,
        citation,
      })),
      right?.drafts.map(({ id, parent, digest, order, kind, sent, citation }) => ({
        id,
        parent,
        digest,
        order,
        kind,
        sent,
        citation,
      })),
    ),
    review:
      differs(by(left, "marks"), by(right, "marks")) || differs(by(left, "options"), by(right, "options")),
    origin: differs(by(left, "origin"), by(right, "origin")),
    cost: differs(left?.cost, right?.cost),
  };
}
