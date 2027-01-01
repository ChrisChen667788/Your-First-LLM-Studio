import { decimal } from "./batch-ledger-money";
import type { FactRule, FactRules, FactDigest } from "./resolve-contract";
import type { FairSide } from "./fair-workflow";
export const maxRules = 8,
  maxHits = 64;
export const kinds = ["exact", "quantity", "forbid"] as const;
export const sides = ["a", "b"] as const;
export const marks = ["pass", "fail", "unknown"] as const;
export type Mark = (typeof marks)[number];
export type Evidence = { result: Mark; at?: number };
export type Entry = { rule: FactRule; marks: Partial<Record<FairSide, Evidence>> };
export type Book = Entry[];
export type Issue = "value" | "number" | "unit" | "conflict" | "duplicate" | "limit" | "shape";
const suspicious = /[\p{Cf}\p{Cs}\ufffd]/u;
function validText(x: string, max: number) {
  return (
    x.length > 0 &&
    x.length <= max &&
    x.trim() === x &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(x) &&
    !suspicious.test(x)
  );
}
export function problem(r: FactRule, others: FactRules): Issue | undefined {
  if (others.length >= maxRules) return "limit";
  if (!validText(r.value, 120)) return "value";
  if (r.kind === "quantity") {
    if (decimal(r.value) === undefined) return "number";
    if (!validText(r.unit, 24) || !/^[\p{L}°℃℉%‰µμ$€¥£][\p{L}\p{N}°℃℉%‰./·²³^-]*$/u.test(r.unit))
      return "unit";
  } else if (r.unit) return "unit";
  for (const x of others) {
    if (r.kind === "quantity" || x.kind === "quantity") {
      if (r.kind === x.kind && r.unit === x.unit && decimal(r.value) === decimal(x.value)) return "duplicate";
    } else if (x.value === r.value) return x.kind === r.kind ? "duplicate" : "conflict";
  }
}
// Intentionally narrow transfer format. Derived judgements, text offsets and model names stay local.
export function parseFactRules(data: unknown): FactRules {
  if (!Array.isArray(data) || data.length > maxRules) throw Error("limit");
  const result: FactRules = [];
  for (const x of data) {
    if (
      !x ||
      typeof x !== "object" ||
      Array.isArray(x) ||
      Object.keys(x).sort().join(",") !== "kind,required,unit,value" ||
      !kinds.includes(x.kind) ||
      typeof x.value !== "string" ||
      typeof x.unit !== "string" ||
      typeof x.required !== "boolean"
    )
      throw Error("shape");
    const item: FactRule = { kind: x.kind, value: x.value, unit: x.unit, required: x.required };
    const issue = problem(item, result);
    if (issue) throw Error(issue);
    result.push(item);
  }
  return result;
}
export const createBook = (data: FactRules): Book =>
  parseFactRules(data).map((rule) => ({ rule, marks: {} }));
export const rulesOf = (book: Book) => book.map((x) => ({ ...x.rule }));
export function updateRule(book: Book, index: number, rule: FactRule) {
  if (!Number.isInteger(index) || index < 0 || index > book.length) throw Error("index");
  const data = rulesOf(book);
  data[index] = rule;
  const next = parseFactRules(data)[index];
  if (JSON.stringify(next) === JSON.stringify(book[index]?.rule)) return book;
  const copy = book.slice();
  copy[index] = { rule: next, marks: {} };
  return copy;
}
export function decide(book: Book, index: number, side: FairSide, mark: Evidence): Book {
  if (!book[index]) throw Error("index");
  return book.map((entry, i) =>
    i === index ? { ...entry, marks: { ...entry.marks, [side]: mark } } : entry,
  );
}
export function digest(book: Book): FactDigest | undefined {
  if (!book.length) return;
  const d: FactDigest = {
    total: book.length * 2,
    confirmed: 0,
    unknown: 0,
    failed: { a: 0, b: 0 },
    risk: { a: false, b: false },
  };
  for (const item of book)
    for (const s of sides) {
      const result = item.marks[s]?.result;
      if (result === "pass" || result === "fail") d.confirmed++;
      else d.unknown++;
      if (result === "fail") {
        d.failed[s]++;
        if (item.rule.required || item.rule.kind === "forbid") d.risk[s] = true;
      }
    }
  return d;
}
export type Match = "literal" | "related" | "inside";
export type Hit = { start: number; end: number; line: number; kind: Match; caution: boolean };
const lookBack =
  /(?:["'“”「」『』〈〉《》]|并非|並非|未曾|不|没有|沒有|曾|旧|舊|\bnot\b|\bnever\b|\bexample\b|\bold\b|원본|기존|이전|예시|以前|事例)/iu;
const atom = /[a-z0-9_\p{N}\p{M}]/iu;
const numericNeighbor = /[.,~～±+\-–—−﹣－/]/u;
export function scan(raw: string, r: FactRule) {
  const text = raw.replace(/\r\n?/gu, "\n");
  const hits: Hit[] = [];
  let count = 0,
    line = 1,
    last = 0;
  function hit(start: number, end: number, kind: Match) {
    count++;
    if (hits.length >= maxHits) return;
    for (; last < start; last++) if (text[last] === "\n") line++;
    const context =
      text
        .slice(Math.max(0, start - 40), start)
        .split("\n")
        .at(-1) ?? "";
    hits.push({ start, end, line, kind, caution: lookBack.test(context) });
  }
  if (r.kind === "quantity") {
    const expected = decimal(r.value);
    for (const m of text.matchAll(/[+\-]?[0-9]+(?:\.[0-9]+)?/gu)) {
      const start = m.index!,
        value = m[0],
        from = start + value.length;
      let at = from;
      while (at < text.length && /[ \t\u00A0\u202f]/u.test(text[at])) at++;
      if (!text.startsWith(r.unit, at)) continue;
      const end = at + r.unit.length;
      const n = decimal(value);
      const prior =
        text
          .slice(Math.max(0, start - 20), start)
          .trimEnd()
          .at(-1) ?? "";
      const uncertain =
        n === undefined ||
        numericNeighbor.test(prior) ||
        (/\p{N}/u.test(prior) && /^[0-9]{3}(?:\.|$)/u.test(value)) ||
        atom.test(text[start - 1] ?? "") ||
        /[\p{N}a-z_/²³^·%]/iu.test(text[end] ?? "");
      hit(start, end, uncertain ? "inside" : n === expected ? "literal" : "related");
    }
  } else if (r.value) {
    for (let i = 0; i < text.length;) {
      const start = text.indexOf(r.value, i);
      if (start < 0) break;
      const end = start + r.value.length;
      const inside =
        (atom.test(text[start - 1] ?? "") && atom.test(r.value[0])) ||
        (atom.test(text[end] ?? "") && atom.test(r.value.at(-1)!));
      hit(start, end, inside ? "inside" : "literal");
      i = start + 1;
    }
  }
  return { text, hits, count, suspicious: suspicious.test(text) };
}
export function around(text: string, h: Hit) {
  let from = Math.max(0, h.start - 52),
    to = Math.min(text.length, h.end + 52);
  if (/[\uDC00-\uDFFF]/u.test(text[from] ?? "")) from--;
  if (/[\uDC00-\uDFFF]/u.test(text[to] ?? "")) to++;
  return {
    before: (from ? "…" : "") + text.slice(from, h.start),
    match: text.slice(h.start, h.end),
    after: text.slice(h.end, to) + (to < text.length ? "…" : ""),
  };
}
