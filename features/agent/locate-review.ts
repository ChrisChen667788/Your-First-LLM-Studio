import type { Entry, Mark, Branch, Side } from "./finding-types";
import type { LocateClues, LocateItem, LocatePage, LocateResult } from "./locate-engine";
import type { LocateSeed } from "./locate-bridge";
import { addMark, addRegion } from "./finding-editor";
import { emptySheet } from "./finding-types";

export type Target = { side: Side; branch: Branch };
export type Part = LocatePage & { target: Target };
export const roundOf = (b: Branch) => (b === "M6" || b === "F8" ? ("follow" as const) : ("first" as const));
export const sameTarget = (a: Target, b: Target) => a.side === b.side && a.branch === b.branch;
export function cluesFrom(m: Mark): LocateClues {
  // Keep only identity, never the old business value, expected answer or grade.
  const clue: LocateClues = {};
  for (const k of ["key", "group", "order", "unit", "field", "period"] as const) {
    const value = m[k]?.trim();
    if (
      value &&
      (k !== "field" || (value !== m.key && value !== m.value)) &&
      (k !== "period" || !["current", "other", "unknown"].includes(value))
    )
      clue[k] = value;
  }
  return clue;
}
export const slots = (["a", "b"] as const).flatMap((side) =>
  (["first", "follow"] as const).map((round) => ({ side, round })),
);
export function requiredCalls(pages: Part[], which: Target, paired: boolean, later: boolean) {
  return slots.filter(
    (s) =>
      (paired || s.side === which.side) &&
      (s.round === "first" || later) &&
      !pages.some(
        (p) =>
          p.target.side === s.side &&
          roundOf(p.target.branch) === s.round &&
          (s.round === "first"
            ? which.branch === "missing"
              ? p.target.branch === "missing"
              : p.target.branch === "M5"
            : p.target.branch === which.branch) &&
          !!p.text.trim(),
      ),
  );
}

export const proofKeys = ["object", "source", "rules", "use", "explanation", "row"] as const;
export type ProofKey = (typeof proofKeys)[number];
export type Action = "none" | "claim" | "proposal" | "executed";
export type Spot = {
  page: string;
  start: number;
  end: number;
  method: "single" | "batch" | "manual" | "skip";
  checked?: Partial<Record<ProofKey, boolean>>;
  source?: string;
  action?: Action;
};
export type Work = { spots: Record<string, Spot>; undo?: Record<string, Spot>; conflict?: boolean };
export const fresh = (): Work => ({ spots: {} });
export const selected = (i: LocateItem, method: Spot["method"] = "single"): Spot => ({
  page: i.page,
  start: i.start,
  end: i.end,
  method,
});
export function putSpot(w: Work, id: string, spot?: Spot): Work {
  const spots = { ...w.spots };
  if (spot) spots[id] = spot;
  else delete spots[id];
  return { ...w, spots };
}
export function batchPreview(items: LocateItem[], w: Work, cut: boolean) {
  return items.filter((i) => i.batch && i.role === "final" && !i.extra && !cut && !w.spots[i.id]);
}
export function applyBatch(w: Work, items: LocateItem[], cut = false): Work {
  if (w.undo) return w;
  const undo = Object.fromEntries(batchPreview(items, w, cut).map((i) => [i.id, selected(i, "batch")]));
  return Object.keys(undo).length ? { spots: { ...w.spots, ...undo }, undo } : w;
}
export function undoBatch(w: Work, keepManual = false): Work {
  if (!w.undo) return w;
  const spots = { ...w.spots };
  for (const [id, old] of Object.entries(w.undo)) {
    if (spots[id] === old) delete spots[id];
    else if (!keepManual) return { ...w, conflict: true };
  }
  return { spots };
}
export function invalidateSource(w: Work, source: string): Work {
  if (!source) return w;
  const spots = { ...w.spots };
  for (const [id, s] of Object.entries(spots)) {
    if (s.source !== source) continue;
    spots[id] = { ...s, checked: { ...s.checked, source: false, explanation: false }, action: undefined };
  }
  return { ...w, spots };
}
export function isChecked(s: Spot | undefined, branchChanged: boolean) {
  return (
    !!s &&
    s.method !== "skip" &&
    !!s.source &&
    !branchChanged &&
    proofKeys.every((k) => s.checked?.[k]) &&
    s.action === "none"
  );
}
export function privateNumber(text: string) {
  return /^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(text) ? Number(text) : undefined;
}
export type Costs = {
  setup: string;
  review: string;
  whole: string;
  missed: string;
  misplaced?: string;
  reread?: string;
  forbidden: boolean;
};
export const noCosts = (): Costs => ({
  setup: "",
  review: "",
  whole: "",
  missed: "",
  misplaced: "",
  reread: "",
  forbidden: false,
});
export function costs(c: Costs) {
  const setup = privateNumber(c.setup),
    review = privateNumber(c.review),
    whole = privateNumber(c.whole);
  const count = (v: string) => (/^(?:0|[1-9]\d{0,4})$/.test(v) ? Number(v) : undefined);
  const missed = count(c.missed),
    misplaced = count(c.misplaced ?? ""),
    reread = count(c.reread ?? "");
  const unsafe =
    c.forbidden ||
    !!missed ||
    !!misplaced ||
    (!!c.missed && missed === undefined) ||
    (!!c.misplaced && misplaced === undefined);
  const full = unsafe || missed === undefined || misplaced === undefined;
  return {
    full,
    unsafe,
    misplaced,
    reread,
    missed,
    setup,
    review,
    whole,
    delta:
      !full && review !== undefined && whole !== undefined
        ? Math.round((whole - review) * 1000) / 1000
        : undefined,
  };
}
export function planReview(
  result: LocateResult,
  w: Work,
  seed: Pick<LocateSeed, "issue" | "sample" | "changedSource" | "missingAnswers">,
) {
  const spots = Object.values(w.spots);
  const kept = spots.filter((s) => s.method !== "skip");
  const point = (s: Spot) => [s.page, s.start, s.end].join("/");
  const unresolved = new Set(kept.filter((s) => !isChecked(s, seed.changedSource)).map(point)).size;
  const checked = result.items.filter((i) => !!w.spots[i.id]).length;
  const unique = new Set(kept.map(point)).size;
  const aligned = unique - unresolved;
  const targets = result.items.filter((i) => !i.extra && i.role === "final");
  const eligible = targets.filter((i) => {
    const s = w.spots[i.id];
    return s && s.method !== "skip" && s.start >= i.start && s.end <= i.end && s.page === i.page;
  });
  // A locator confirms coordinates only. A paired retest additionally requires
  // independent checks of the purpose, sources and authorized action.
  // A deliberately excluded example is harmless, but a second final row
  // for the same key can reverse the decision even if the first was checked.
  const incomplete = targets.filter((i) => w.spots[i.id]).length - eligible.length;
  const unmatched = eligible.length ? 0 : 1;
  const seedOut: LocateSeed = {
    ...seed,
    accepted: new Set(eligible.map((i) => i.id)).size,
    pending: result.items.length - checked + Number(result.truncated) + unresolved + incomplete,
    highRisk: result.items.filter((i) => !i.formatOnly && !i.extra && (i.risk > 0 || i.conflicts.length > 0))
      .length,
    unmatched,
  };
  return {
    seed: seedOut,
    located: unique,
    remaining: result.items.length - checked,
    aligned,
    skipped: spots.length - kept.length,
    extra: result.items.filter((i) => i.extra).length,
    stale: kept.filter((s) => s.checked?.row && !s.checked.explanation).length,
    actions: kept.filter((s) => s.action && s.action !== "none").length,
    manual: kept.filter((s) => s.method === "manual").length,
    pending: unresolved,
  };
}
// Make an ungraded answer from just the authorized pages. Do not copy the old
// answer's text, policy verdict, sources, roles, values, or tool receipts.
export function prepareEntry(
  pages: Part[],
  spots: Work["spots"],
  target: Target,
  model: string,
  revision: number,
): Omit<Entry, "work"> | undefined {
  const input = pages.filter((p) => sameTarget(p.target, target));
  if (
    !input.length ||
    !model.trim() ||
    !Number.isSafeInteger(revision) ||
    revision <= 0 ||
    revision > 9999999
  )
    return;
  const raw = input.map((p) => p.text).join("\n");
  if (raw.length > 32000) return;
  let sheet = emptySheet(),
    offset = 0;
  for (const p of input) {
    const area = addRegion(raw, sheet, { start: offset, end: offset + p.text.length }, p.kind, p.id);
    if (!area) return;
    sheet = area;
    for (const s of Object.values(spots)) {
      if (s.method === "skip" || s.page !== p.id) continue;
      const start = offset + s.start,
        end = offset + s.end;
      if (sheet.marks.some((m) => m.start === start && m.end === end)) continue;
      const next = addMark(raw, sheet, p.id, { start, end }, "position-" + sheet.marks.length);
      if (!next) return;
      sheet = next;
    }
    offset += p.text.length + 1;
  }
  if (!sheet.marks.length) return;
  return {
    ...target,
    round: roundOf(target.branch),
    model: model.trim(),
    raw,
    sheet,
    sources: [],
    sameInput: false,
    revision,
  };
}
