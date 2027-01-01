import type { Entry, Policy, Source, Side, Case } from "./finding-types";
import type { Check } from "./statement-judge";
import { ids } from "./statement-judge";

export function startingPolicy(check: Check): Policy {
  const x = check.standard;
  return {
    rule: x.expected === "missing" ? "blank" : x.expected,
    question: "",
    synonyms: [],
    forbid: x.critical,
    delivery: x.delivery ? "json" : "table",
    required: x.delivery ? ids(x.delivery) : [...new Set(x.keys)],
  };
}
export function scopeSources(sources: Source[], branch: Entry["branch"]) {
  return sources.map((s) => ({ ...s, available: s.available.includes(branch) ? [branch] : [] }));
}
export function changeAvailability(e: Entry, id: string, received: boolean): Entry {
  return {
    ...e,
    sameInput: false,
    sources: e.sources.map((s) => (s.id === id ? { ...s, available: received ? [e.branch] : [] } : s)),
  };
}
export function revokeSource(e: Entry, source: string): Entry {
  const sources = new Set([source]),
    removed = new Set<string>();
  let again = true;
  while (again) {
    again = false;
    for (const s of e.sources)
      if (s.parent && sources.has(s.parent) && !sources.has(s.id)) {
        sources.add(s.id);
        again = true;
      }
    for (const m of e.sheet.marks)
      if (
        !removed.has(m.id) &&
        ((m.source && sources.has(m.source)) ||
          [m.replaces, m.links, m.parent].some((id) => id && removed.has(id)))
      ) {
        removed.add(m.id);
        again = true;
      }
  }
  return {
    ...e,
    sameInput: false,
    sources: e.sources.filter((s) => !sources.has(s.id)),
    sheet: { ...e.sheet, marks: e.sheet.marks.filter((m) => !removed.has(m.id)) },
  };
}
export function discard(rows: Case[], id: string, side: Side, round: Entry["round"]) {
  return rows.map((r) =>
    r.id !== id
      ? r
      : {
          ...r,
          entries: r.entries.filter((e) => e.side !== side || (round === "follow" && e.round === "first")),
        },
  );
}
// One work item and slot per original answer. Equal revisions may be re-opened,
// never silently overwritten or counted twice. Keep late versions for inspection.
export function slot(row: Case, e: Pick<Entry, "side" | "revision" | "round">) {
  return row.entries.findIndex((x) => x.side === e.side && x.round === e.round && x.revision === e.revision);
}
export function answerBinding(check: Check, index: number) {
  return JSON.stringify([
    index,
    check.standard.label,
    check.standard.delivery,
    check.standard.expected,
    check.standard.critical,
    check.standard.keys,
  ]);
}
