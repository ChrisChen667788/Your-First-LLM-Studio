import type { ExportTurn } from "./excerpt-source";
import type { LocateSeed } from "./locate-bridge";
import type { Side } from "./finding-types";
import type { Span } from "./finding-editor-map";
import { locate, type LocateClues, type LocateItem, type LocateField } from "./locate-engine";
import { fresh, noCosts, planReview, costs, type Work, type Costs, type Part } from "./locate-review";
import { bookKey } from "./locate-memory";

export const sides = ["a", "b"] as const;
export type Source = { hash: string; turns: ExportTurn[]; originalIndex?: number };
export type Origin = "copy" | "row" | "fields" | "column";
export type Phase = "first" | "later" | "unknown";
export type Zone = "header" | "answer" | "reason";
export type Slice = Span & { text: string };
export type Picked = {
  source: Source;
  index: number;
  kind: "body" | "table" | "json";
  pieces: Partial<Record<Zone, Slice>>;
  replacement?: { text: string; origin: Origin };
  phase: Phase;
  alias: string;
  model: string;
  adopted: boolean;
  clipped: boolean;
};
export type Verdict = "fixed" | "wrong" | "newRisk" | "irrelevant" | "forbidden";
export type Reason = "current" | "outdated" | "unneeded" | "unknown";
export type Lane = {
  selection: Picked;
  mapping?: Record<string, LocateField>;
  work: Work;
  costs: Costs;
  marks: Record<string, Verdict>;
  reason: Reason;
};
export type Lanes = Partial<Record<Side, Lane>>;
export type Relation = "unknown" | "copies" | "distinct";
export type Options = {
  paired: boolean;
  relation: Relation;
  sameTask: boolean;
  issue: LocateSeed["issue"];
  clues: LocateClues;
};
export const blankLane = (selection: Picked): Lane => ({
  selection,
  work: fresh(),
  costs: noCosts(),
  marks: {},
  reason: "unknown",
});
export const turnOf = (s: Picked) => s.source.turns[s.index];
export function excerpt(text: string, span: Span) {
  const { start, end } = span;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end > text.length ||
    end <= start ||
    end - start > 32000
  )
    return;
  const value = text.slice(start, end);
  if (!value.trim() || /^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(value)) return;
  return { start, end, text: value };
}
export function pieceError(p: Picked) {
  const t = turnOf(p);
  if (!t) return "empty";
  const spans = Object.values(p.pieces).filter((x) => !!x);
  if (spans.some((s) => excerpt(t.text, s)?.text !== s.text)) return "invalid";
  if (spans.some((x, n) => spans.some((y, m) => n !== m && x.start < y.end && y.start < x.end)))
    return "overlap";
  if (
    p.pieces.header &&
    (p.kind !== "table" || !p.pieces.answer || p.pieces.header.end > p.pieces.answer.start)
  )
    return "header";
  if (!delivery(p).trim()) return "empty";
  if (delivery(p).length + (p.pieces.reason?.text.length ?? 0) > 32000) return "limit";
}
export function delivery(p: Picked) {
  return p.replacement?.text ?? [p.pieces.header?.text, p.pieces.answer?.text].filter(Boolean).join("\n");
}
export const sameRevision = (a: Picked, b: Picked) =>
  a.source.hash === b.source.hash &&
  (a.source.originalIndex ?? a.index) === (b.source.originalIndex ?? b.index);
export function complete(p: Picked) {
  const t = turnOf(p);
  return (
    !p.clipped &&
    !p.replacement &&
    !t.truncated &&
    p.pieces.answer?.start === 0 &&
    p.pieces.answer.end === t.text.length
  );
}
export const modelOf = (p: Picked) => turnOf(p).model || p.model.trim();
export const identityOf = (p: Picked) => turnOf(p).identity || p.alias.trim();
export const titleConflict = (p: Picked) =>
  !!(turnOf(p).titleModel && modelOf(p) && turnOf(p).titleModel !== modelOf(p));
export function sameReply(x: Picked, y: Picked) {
  const a = identityOf(x),
    b = identityOf(y);
  return sameRevision(x, y) || !!(a && b && a === b);
}
// The token distinguishes deliveries, never devices, people or a model family.
// It is not an independent attestation of the imported metadata.
export async function deliveryToken(p: Picked) {
  const id = identityOf(p);
  return id ? bookKey(JSON.stringify(["excerpt.delivery.1", id])) : undefined;
}
export function reviewPage(l: Lane, side: Side): Part {
  const p = l.selection;
  return {
    id: "selected-" + side,
    kind: p.kind,
    text: delivery(p),
    role: p.adopted ? "final" : "unknown",
    target: { side, branch: p.phase === "later" ? "M6" : "M5" },
    truncated: p.clipped || turnOf(p).truncated,
    mapping: l.mapping,
  };
}
// A revoked column cannot be recovered by editing the selection. Discard the original
// in this lane. An independently authorised second lane owns its own selection.
export function removeColumn(l: Lane, text: string) {
  const answer = excerpt(text, { start: 0, end: text.length });
  if (!answer) return;
  const p = l.selection;
  return blankLane({
    ...p,
    source: {
      hash: p.source.hash,
      originalIndex: p.source.originalIndex ?? p.index,
      turns: [{ ...turnOf(p), text, truncated: true }],
    },
    index: 0,
    pieces: { answer },
    replacement: undefined,
    clipped: true,
  });
}
export function inspectLane(l: Lane, side: Side, clues: LocateClues) {
  const page = reviewPage(l, side);
  const result = locate([page], clues);
  const targets = result.items.filter((i) => !i.extra);
  const required = [...(clues.key ? ["key" as const] : []), ...(clues.group ? ["group" as const] : [])];
  const certain = (i: LocateItem) =>
    required.every((k) => i.matched.includes(k)) &&
    !i.conflicts.some((k) => ["duplicate", "mapping", "truncated", "missing", "partial"].includes(k));
  const matches = targets.filter(certain);
  const missingCol =
    page.kind !== "body" &&
    !!required.length &&
    required.some((k) => !result.items.some((i) => i.fields[k] !== undefined));
  const blocked =
    Object.values(l.marks).some((m) => m === "forbidden" || m === "newRisk") ||
    Object.values(l.work.spots).some((s) => s.action && s.action !== "none");
  const stale =
    l.reason === "outdated" ||
    l.reason === "unknown" ||
    (!l.selection.pieces.reason && l.reason !== "unneeded");
  const ambiguous = matches.length !== 1 || targets.length !== 1;
  const unconfirmed = page.kind !== "body" && (!l.mapping || !result.columns.length);
  const unresolved =
    !!(!clues.key?.trim() && !clues.phrase?.trim()) ||
    !l.selection.adopted ||
    result.truncated ||
    unconfirmed ||
    ambiguous ||
    missingCol;
  return { page, result, targets, matches, missingCol, unconfirmed, unresolved, blocked, stale };
}
export type Inspection = ReturnType<typeof inspectLane>;
export type Need =
  | "align"
  | "duplicate"
  | "relate"
  | "model"
  | "identity"
  | "scope"
  | "proof"
  | "risk"
  | "reason"
  | "locate"
  | "missingA"
  | "missingB"
  | "partial"
  | "task";
export function evaluate(lanes: Lanes, options: Options, sample: boolean) {
  const { a, b } = lanes,
    x = a?.selection,
    y = b?.selection;
  const { issue, paired, relation, sameTask, clues } = options;
  const same = !!(x && y && sameReply(x, y));
  const copies = same || relation === "copies";
  const versionMismatch = !!(
    x &&
    y &&
    (x.phase !== y.phase ||
      (turnOf(x).evidence && turnOf(y).evidence && turnOf(x).evidence !== turnOf(y).evidence))
  );
  const needs = new Set<Need>();
  const bySide: Partial<Record<Side, Inspection>> = {};
  const selected = sides.filter((k) => lanes[k]);
  const alignment = versionMismatch || selected.some((k) => lanes[k]!.selection.phase === "unknown");
  if (!sameTask) needs.add("task");
  if (alignment) needs.add("align");
  if (copies) needs.add("duplicate");
  if (x && y && !copies && relation === "unknown") needs.add("relate");
  let accepted = 0,
    pending = 0,
    highRisk = 0,
    unmatched = 0;
  for (const k of selected) {
    const l = lanes[k]!,
      p = l.selection,
      t = turnOf(p);
    if (!modelOf(p) || titleConflict(p) || ["late", "failed"].includes(t.status)) needs.add("model");
    if (!identityOf(p)) needs.add("identity");
    const check = inspectLane(l, k, clues);
    bySide[k] = check;
    if (check.blocked || l.costs.forbidden) needs.add("risk");
    if (check.unresolved) needs.add("scope");
    if (check.stale) needs.add("reason");
    if (check.page.truncated) needs.add("partial");
    const { seed } = planReview(check.result, l.work, {
      issue,
      sample,
      missingAnswers: 0,
      changedSource: alignment,
    });
    if (!seed.accepted || seed.unmatched) needs.add("locate");
    if (
      check.matches.some(
        (i) =>
          !l.work.spots[i.id] ||
          l.work.spots[i.id].method === "skip" ||
          !l.marks[i.id] ||
          l.marks[i.id] === "irrelevant",
      ) ||
      seed.pending ||
      costs(l.costs).unsafe
    )
      needs.add("proof");
    accepted += seed.accepted;
    pending += seed.pending;
    highRisk += seed.highRisk;
    unmatched += seed.unmatched;
  }
  if (x && y && modelOf(x) && modelOf(y) && copies !== (modelOf(x) === modelOf(y))) needs.add("model");
  const missing = paired ? sides.filter((k) => !lanes[k]) : selected.length ? [] : ["a" as const];
  const unready = needs.size;
  for (const k of missing) needs.add(k === "a" ? "missingA" : "missingB");
  const seed: LocateSeed = {
    issue,
    sample,
    changedSource: alignment,
    pending: pending + unready,
    highRisk,
    unmatched,
    accepted,
    missingAnswers: missing.length,
  };
  return {
    seed,
    needs: [...needs],
    bySide,
    same,
    copies,
    missing,
    matched:
      !!selected.length &&
      !missing.length &&
      selected.every((k) => lanes[k]!.selection.adopted) &&
      sameTask &&
      !alignment &&
      !needs.has("relate") &&
      !needs.has("model") &&
      !needs.has("identity") &&
      !(same && relation === "distinct"),
    entire: !!selected.length && selected.every((k) => complete(lanes[k]!.selection)),
    deliveries: copies && selected.length === 2 ? 1 : selected.length,
  };
}
export type Report = ReturnType<typeof evaluate>;
export function rebase(old: Lane | undefined, p: Picked): Lane {
  if (!old || !sameRevision(old.selection, p)) return blankLane(p);
  const x = old.selection;
  if (
    x.kind !== p.kind ||
    delivery(x) !== delivery(p) ||
    x.pieces.answer?.start !== p.pieces.answer?.start ||
    x.pieces.header?.start !== p.pieces.header?.start ||
    x.replacement?.origin !== p.replacement?.origin ||
    x.phase !== p.phase ||
    x.alias !== p.alias ||
    x.model !== p.model ||
    x.clipped !== p.clipped ||
    x.adopted !== p.adopted
  )
    return blankLane(p);
  if (JSON.stringify(x.pieces.reason) === JSON.stringify(p.pieces.reason)) return { ...old, selection: p };
  return {
    ...old,
    selection: p,
    reason: "unknown",
    work: {
      spots: Object.fromEntries(
        Object.entries(old.work.spots).map(([k, s]) => [
          k,
          { ...s, checked: { ...s.checked, explanation: false } },
        ]),
      ),
    },
  };
}
export function reviseWork(l: Lane, next: Work): Lane {
  const marks = { ...l.marks };
  for (const k of Object.keys(marks)) {
    const s = next.spots[k],
      old = l.work.spots[k];
    if (!s || s.method === "skip" || s.start !== old?.start || s.end !== old?.end) delete marks[k];
  }
  return { ...l, marks, work: next };
}
