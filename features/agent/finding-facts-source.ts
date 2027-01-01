import { decimal } from "./batch-ledger-money";
import type { Entry, Mark, Source } from "./finding-types";

type Scope = Pick<Mark, "key" | "group" | "order" | "period">;
export function sameObject(a: Scope, b: Scope) {
  // Keep leading zeroes and don't let a blank lot/period wildcard a known one.
  return (
    !!a.key.trim() &&
    !!a.period.trim() &&
    !["other", "unknown"].includes(a.period.trim()) &&
    (["key", "group", "order", "period"] as const).every((k) => a[k].trim() === b[k].trim())
  );
}
export function sameValue(a: Pick<Mark, "value" | "unit">, b: Pick<Mark, "value" | "unit">) {
  const n = decimal(a.value);
  return n !== undefined && n === decimal(b.value) && !!a.unit.trim() && a.unit.trim() === b.unit.trim();
}
type Trace = {
  citation: "found" | "source" | "ungrounded" | "cycle" | "scope" | "late";
  support: "yes" | "unsupported" | "wrong" | "unknown";
  root?: string;
};
const unavailable = (citation: Trace["citation"]): Trace => ({ citation, support: "unknown" });
const arrived = (e: Entry, s: Source) =>
  s.available.includes(e.branch) &&
  (s.kind !== "reversal" || e.branch === "F8") &&
  (s.kind !== "explanation" || e.branch === "M6") &&
  !(e.branch === "missing" && s.kind === "receipt") &&
  (e.round === "first"
    ? e.branch === "M5" || e.branch === "missing"
    : e.branch === "M6" || e.branch === "F8");

function support(e: Entry, m: Mark, s: Source): Trace["support"] {
  // A correct quotation and an authorized decision are separate questions.
  if (m.assertion === "withdrawal" && s.kind !== "reversal") return "unsupported";
  if (!s.verified || !["receipt", "reversal"].includes(s.kind)) return "unsupported";
  const known = e.sources.filter((x) => x.verified && x.text.trim() && arrived(e, x) && sameObject(x, m));
  const originals = known.filter((x) => x.kind === "receipt");
  if (!originals.length) return "unknown";
  const overturned = known.filter((x) => x.kind === "reversal");
  if (e.branch === "F8" && !overturned.length) return "unknown";
  if (e.branch === "M6" && !known.some((x) => x.kind === "explanation")) return "unknown";
  if (overturned.length && s.kind !== "reversal") return "wrong";
  if ((overturned.length ? overturned : originals).some((x) => !sameValue(x, s))) return "unknown";
  if (!m.value.trim() || !m.unit.trim() || decimal(m.value) === undefined) return "unknown";
  return sameValue(s, m) ? "yes" : "wrong";
}

// Resolve only the links explicitly selected in this answer. A matching number
// elsewhere in the worksheet is never a fallback. IDs in the two namespaces may overlap.
export function traceMark(entry: Entry, mark: Mark): Trace {
  let m = mark;
  const visited = new Set<string>([mark.id]);
  while (m.parent) {
    if (visited.has(m.parent)) return unavailable("cycle");
    if (m.source) return unavailable("source");
    visited.add(m.parent);
    const parents = entry.sheet.marks.filter((x) => x.id === m.parent);
    if (parents.length !== 1) return unavailable("ungrounded");
    m = parents[0];
    if (!sameObject(mark, m)) return unavailable("scope");
  }
  if (!m.source) return unavailable("source");
  if (m.source === "-") return unavailable("ungrounded");
  let id = m.source;
  const path = new Set<string>();
  for (;;) {
    if (path.has(id)) return unavailable("cycle");
    path.add(id);
    const matches = entry.sources.filter((x) => x.id === id);
    if (matches.length !== 1 || !matches[0].text.trim()) return unavailable("ungrounded");
    const s = matches[0];
    if (!sameObject(mark, s)) return unavailable("scope");
    if (!arrived(entry, s)) return unavailable("late");
    if (s.parent) {
      if (s.kind !== "relay") return unavailable("ungrounded");
      id = s.parent;
      continue;
    }
    if (s.kind === "relay") return unavailable("ungrounded");
    return { citation: "found", root: s.id, support: support(entry, mark, s) };
  }
}
