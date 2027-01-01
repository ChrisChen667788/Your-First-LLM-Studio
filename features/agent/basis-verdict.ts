import type { InputEvidence, SourceEvidence, MediaEvidence, Labor, Side, Target } from "./basis-types";
import { sourceGrid, sourceOptions } from "./basis-source";
import type { Delta } from "./revision-diff";

export const sides = ["a", "b"] as const;
export const versions = ["unknown", "old", "updated"] as const;
export const findings = [
  "unknown",
  "late",
  "mixed",
  "missing",
  "context",
  "changed",
  "answer",
  "regression",
  "same",
] as const;
export const needs = [
  "input",
  "receipt",
  "identity",
  "row",
  "scope",
  "time",
  "match",
  "media",
  "reply",
  "conditions",
] as const;
export type Finding = (typeof findings)[number];
export type Need = (typeof needs)[number];
export type Focus = { draft: string; issue: string; slot: number; field: number };
export type Evidence = {
  when: (typeof versions)[number];
  input?: InputEvidence;
  source?: SourceEvidence;
  reply?: "previous" | "expected";
};
export type Inquiry = {
  target: Target;
  a: Evidence;
  b: Evidence;
  media?: MediaEvidence;
  labor?: Labor;
  equal: boolean;
};
export const blankSide = (): Evidence => ({ when: "unknown" });
export function unitFor(rows: Delta[], row: Delta) {
  if (
    /^(?:ID|key|unit|units|uom|currency|单位|單位|单号|編號|编号|単位|단위|통화|币种|幣別|通貨)$/iu.test(
      row.name ?? "",
    ) ||
    /date|due|期限|日期|期日|截止|마감|기한/iu.test(row.name ?? "")
  )
    return "";
  return (
    (row.table &&
      rows.find(
        (x) =>
          x.table?.from === row.table?.from &&
          x.table?.to === row.table?.to &&
          x.afterRow === row.afterRow &&
          /^(uom|unit|units|单位|單位|単位|단위|currency|币种|幣別|通貨|통화)$/iu.test(x.name ?? ""),
      )?.after) ||
    ""
  );
}
export function optionsFor(rows: Delta[], index: number) {
  const root = rows[index];
  return rows.flatMap((r, i) =>
    i === index ||
    (!!root?.object &&
      root.object === r.object &&
      root.table &&
      root.table.from === r.table?.from &&
      root.table.to === r.table.to &&
      root.beforeRow === r.beforeRow &&
      root.afterRow === r.afterRow)
      ? [i]
      : [],
  );
}
export function initialTarget(rows: Delta[], index: number): Target {
  const r = rows[index];
  const atom = !!r.table && !!r.name;
  return {
    object: r.object ?? "",
    field: r.name ?? r.oldName ?? "",
    unit: unitFor(rows, r),
    previous: atom ? (r.before ?? "") : "",
    expected: atom ? (r.after ?? "") : "",
  };
}
export function identified(t: Target) {
  return (
    [t.object, t.field, t.expected].every((x) => !!x.trim() && x.length <= 256) &&
    [t.previous, t.unit].every((x) => x.length <= 256)
  );
}
export function inAnswer(answer: string, value: string, focus?: Target) {
  if (!value.trim() || !answer.trim()) return false;
  if (focus) {
    // A value in a different row, the ID or another column is not an answer.
    try {
      const grid = sourceGrid(answer);
      if (grid) {
        const range = sourceOptions(grid, focus);
        if (range.fields.length || grid.rows.length > 1 || range.key !== undefined)
          return (
            range.selected?.value === value && (!range.selected.unit || range.selected.unit === focus.unit)
          );
      }
    } catch {
      return false;
    }
  }
  const numeric = /\p{N}/u.test(value);
  if (!numeric) return answer.includes(value);
  let pos = 0;
  while ((pos = answer.indexOf(value, pos)) >= 0) {
    const before = answer.slice(Math.max(0, pos - 2), pos);
    const after = answer.slice(pos + value.length, pos + value.length + 2);
    if (!/(?:\p{N}[.,，．]?|[-+−])$/u.test(before) && !/^(?:[.,，．]?\p{N}|%|％)/u.test(after)) return true;
    pos++;
  }
  return false;
}
export function sourceMatches(t: Target, s: SourceEvidence) {
  return (
    s.object === t.object &&
    s.field === t.field &&
    s.unit === t.unit &&
    !!s.authorized.trim() &&
    !!s.value.trim()
  );
}
export function sameSettings(a: InputEvidence, b: InputEvidence) {
  return !!a.budget.trim() && a.budget === b.budget && !!a.settings.trim() && a.settings === b.settings;
}
export function knownAttempt(x?: InputEvidence) {
  return (
    !!x?.stable &&
    [
      x.batch,
      x.identity,
      x.artifact,
      x.budget,
      x.settings,
      x.answer,
      x.request,
      x.attempt,
      x.candidate,
    ].every((v) => v.trim().length > 0)
  );
}
export function analyze(q: Inquiry) {
  const { target: t, a, b } = q;
  const mediaRequired = !!(a.input?.media.length || b.input?.media.length || q.media);
  const mediaOk = !mediaRequired || (q.media?.state === "same" && !!q.media.authorized);
  function check(side: Evidence) {
    const { source: s, input: i, when, reply } = side;
    const gaps: Need[] = [];
    if (!i) gaps.push("input");
    else {
      if (!i.confirmed) gaps.push("receipt");
      if (!knownAttempt(i)) gaps.push("identity");
    }
    if (!identified(t) || !s) gaps.push("row");
    else {
      if (!sourceMatches(t, s)) gaps.push("match");
      if (s.state !== "full" || s.order === "mixed" || s.order === "unknown") gaps.push("scope");
    }
    if (when === "unknown") gaps.push("time");
    if (!mediaOk) gaps.push("media");
    const output = reply ? t[reply] : "";
    if (!reply || !i || !inAnswer(i.answer, output, t)) gaps.push("reply");
    if (!q.equal) gaps.push("conditions");
    const due = when === "old" ? t.previous : when === "updated" ? t.expected : "";
    if (when !== "unknown" && !due) gaps.push("time");
    const current = !!s && s.value === t.expected && when === "updated" && s.order === "updated";
    return {
      gaps,
      ready: !gaps.length,
      valid: !!due && s?.value === due && s.order === when,
      correct: !!due && output === due,
      current,
    };
  }
  const left = check(a),
    right = check(b);
  const contextSame =
    !!a.source &&
    !!b.source &&
    a.source.context === b.source.context &&
    a.source.qualifier === b.source.qualifier;
  const paired = !!a.input && !!b.input && sameSettings(a.input, b.input);
  const distinct = !!a.input && !!b.input && a.input.artifact !== b.input.artifact;
  const original = a.source,
    candidate = b.source;
  const sameData =
    !!original &&
    !!candidate &&
    contextSame &&
    original.value === candidate.value &&
    original.order === candidate.order;
  const comparable =
    left.ready &&
    right.ready &&
    sameData &&
    a.when === b.when &&
    left.valid &&
    right.valid &&
    paired &&
    distinct;
  let finding: Finding = "unknown";
  const located = [a, b].every((x) => !!x.input?.confirmed && !!x.source && sourceMatches(t, x.source));
  if (located) {
    if (a.when !== "unknown" && b.when !== "unknown" && a.when !== b.when) finding = "late";
    else if ([a, b].some((x) => x.source?.order === "mixed" || x.source?.state === "ambiguous"))
      finding = "mixed";
    else if ([a, b].some((x) => x.source?.state === "missing")) finding = "missing";
    else if (
      [a, b].some((x) => x.source?.state === "partial") ||
      !contextSame ||
      q.media?.state === "different"
    )
      finding = "context";
    else if (
      left.ready &&
      right.ready &&
      a.when === "updated" &&
      original?.order === "old" &&
      original.value === t.previous &&
      right.current &&
      right.correct &&
      t.expected !== t.previous
    )
      finding = "changed";
    else if (comparable)
      finding = left.correct === right.correct ? "same" : left.correct ? "regression" : "answer";
  }
  // A request estimate is for a fresh comparison under B's effective conditions.
  // Re-checking a historical response is always free and never dispatches.
  const reusable: Record<Side, boolean> = { a: left.ready && left.valid, b: right.ready && right.valid };
  if (a.when !== b.when && b.when !== "unknown") reusable.a = false;
  if (knownAttempt(b.input) && b.input?.confirmed && a.input && (!paired || !distinct)) reusable.a = false;
  if (b.source?.state === "full" && a.source && !contextSame) reusable.a = false;
  const retry: Side[] = sides.filter((k) => !reusable[k]);
  return { left, right, mediaOk, paired, distinct, contextSame, sameData, comparable, finding, retry };
}
export type Verdict = ReturnType<typeof analyze>;
