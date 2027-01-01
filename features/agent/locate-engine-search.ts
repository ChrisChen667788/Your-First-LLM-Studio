import { qualifiers } from "./finding-editor-map";
import { readJSON } from "./locate-engine-json";
import { readTable } from "./locate-engine-table";
import { readText, scan, suggest, type Row, type Scan } from "./locate-engine-read";
import type {
  LocateCell,
  LocateClues,
  LocateField,
  LocateItem,
  LocatePage,
  LocateReason,
  LocateResult,
} from "./locate-engine-types";

function inspect(p: LocatePage) {
  if (p.text.length > 128000) return { ...scan(), truncated: true };
  try {
    return p.kind === "json" ? readJSON(p) : p.kind === "table" ? readTable(p) : readText(p);
  } catch {
    // Excessive columns or a malformed page must never fall back to an unscoped search.
    return { ...scan(), truncated: true };
  }
}
// Only used for detecting safe layout differences. Never remove negation, quotes,
// slashes, signs or numbers. In particular 1 2, 12 and 0012 remain distinct.
function layout(text: string) {
  return text
    .trim()
    .replace(/^(?:[*•]\s+|[-+]\s+(?=[^\p{N}\s.]))/u, "")
    .replace(/[ \t]+/gu, " ");
}
const projection = (s: string) =>
  layout(s)
    .replace(/\\([|_*~`])/gu, "$1")
    .replace(/\*\*|__/gu, "");
// A historical value may be compared for presentation, never used to select the
// target. Use only lexical anchors here. Opaque IDs match independently below.
function lexical(s: string) {
  return projection(s)
    .toLowerCase()
    .replace(/\p{N}+(?:[.,，．]\p{N}+)*/gu, " ")
    .split(/[\s,.，。；;:：!?！？、/|]+/u)
    .filter((t) => /\p{L}/u.test(t) && !/^(?:kg|g|ml|mg|mm|l|km|m|cm|公斤|件|个|個|吨|噸|元|개)$/iu.test(t))
    .slice(0, 32);
}
function mention(s: string, v: string) {
  if (!v.trim()) return false;
  let at = s.indexOf(v);
  while (at >= 0) {
    const left = /^[a-z0-9]/iu.test(v) && /[a-z0-9_]/iu.test(s.charAt(at - 1));
    const right = /[a-z0-9]$/iu.test(v) && /[a-z0-9_]/iu.test(s.charAt(at + v.length));
    if (!left && !right) return true;
    at = s.indexOf(v, at + 1);
  }
  return false;
}
function fieldValue(s: string, json: boolean): string | undefined {
  if (json && s.startsWith('"')) return JSON.parse(s);
  return json && s === "null" ? undefined : s;
}
function status(v: string) {
  if (
    qualifiers(v).negative ||
    /待核|待定|待确认|待確認|保留|尚未|未定|확인중|보류|대기|\b(?:pending|unconfirmed|provisional|unverified|false)\b/iu.test(
      v,
    )
  )
    return "pending";
  if (/已确认|已確認|已提交|已採用|已采用|確定|확정|승인|\b(?:confirmed|approved|submitted|true)\b/iu.test(v))
    return "confirmed";
  return "";
}
function difference(previous: string, next: string) {
  const a = qualifiers(previous),
    b = qualifiers(next);
  return (
    a.negative !== b.negative ||
    a.conditional !== b.conditional ||
    (!!status(previous) && status(previous) !== status(next))
  );
}

function qualifierPositions(text: string) {
  const words = projection(text)
    .replace(/\s+/gu, " ")
    .replace(/\p{N}+/gu, "#");
  return Array.from(
    words.matchAll(
      /尚未|未|不再|不|待核|已确认|已確認|若|否则|否則|如果|\b(?:never|not|if|unless|otherwise|pending|confirmed)\b|다면|아직|않|경우|하지|안\s|なら|ない|ません|場合/giu,
    ),
    (m) => [m[0].toLowerCase(), m.index],
  );
}
const dimensions = ["key", "group", "order", "period", "unit"] as const;
function score(p: LocatePage, row: Row, s: Scan, clue: LocateClues): LocateItem {
  const text = p.text.slice(row.start, row.end);
  const matched = new Set<LocateReason>();
  const conflicts = new Set<LocateReason>();
  const fields: LocateItem["fields"] = {};
  const mappings = new Map<LocateField, LocateCell[]>();
  const json = p.kind === "json",
    structured = json || p.kind === "table";
  let confirmed = true;
  let duplicate = !!row.duplicate;
  let newField = false;
  for (const cell of row.cells) {
    const column = s.columns.get(cell.column)!;
    const manual = p.mapping?.[cell.column];
    const field = manual ?? column.suggested;
    if (!manual) confirmed = false;
    if (column.duplicate) duplicate = true;
    if (!field) newField = true;
    if (field && field !== "ignore") {
      const list = mappings.get(field) ?? [];
      list.push(cell);
      mappings.set(field, list);
    }
  }
  for (const [name, cells] of mappings) {
    if (cells.length === 1) fields[name] = cells[0].text;
    else duplicate = true;
  }
  if (duplicate) conflicts.add("duplicate");
  if (newField) conflicts.add("new");
  if (s.truncated || p.truncated) conflicts.add("truncated");
  if (row.partial) conflicts.add("partial");
  if (structured) {
    if (!row.cells.length || !confirmed) conflicts.add("mapping");
    else matched.add("mapping");
  }
  const plain = projection(text);
  for (const k of dimensions) {
    const wanted = clue[k];
    if (wanted === undefined || (!wanted.trim() && k !== "order")) continue;
    const observed = fields[k];
    if (observed !== undefined) {
      if (fieldValue(observed, json) === wanted) matched.add(k);
      else conflicts.add(k);
    } else if (!structured || !row.cells.length) {
      if (mention(plain, wanted)) matched.add(k);
      else conflicts.add(k);
    } else {
      conflicts.add("missing");
      conflicts.add(k);
    }
  }
  if (clue.field?.trim()) {
    const wanted = clue.field.trim();
    const mapped = suggest(wanted);
    const found = structured
      ? row.cells.some((c) => {
          const col = s.columns.get(c.column)!;
          if (p.mapping?.[col.id] === "ignore") return false;
          return (
            [col.label, c.path].includes(wanted) ||
            (!!mapped && (p.mapping?.[col.id] ?? col.suggested) === mapped)
          );
        })
      : mention(plain, wanted);
    if (found) matched.add("field");
    else {
      conflicts.add("field");
      if (structured) conflicts.add("missing");
    }
  }
  const phrase = clue.phrase?.trim() ?? "";
  const terms = lexical(phrase);
  if (!structured && terms.length) {
    // A split sentence is a suggestion for each half, not two independent errors.
    const line = plain.toLowerCase();
    const words = lexical(text);
    const hits = terms.filter((t) => line.includes(t) || words.some((w) => w.length >= 2 && t.includes(w)));
    if (hits.length) matched.add("phrase");
    if (hits.length !== terms.length || hits.some((t) => !line.includes(t))) conflicts.add("partial");
  }
  const old = clue.qualifier || phrase;
  const state = fields.status === undefined ? "" : (fieldValue(fields.status, json) ?? "");
  if (structured && fields.status !== undefined && !state.trim()) conflicts.add("status");
  const scope = structured && row.cells.length ? state : text;
  if (old) {
    const same =
      !!clue.qualifier &&
      (scope.includes(clue.qualifier) ||
        (!!status(clue.qualifier) && status(clue.qualifier) === status(scope)));
    const moved =
      !structured &&
      !!phrase &&
      JSON.stringify(qualifierPositions(phrase)) !== JSON.stringify(qualifierPositions(scope));
    if (difference(old, scope) || (clue.qualifier && !same) || moved) conflicts.add("qualifier");
    else if (same) matched.add("qualifier");
    if (status(old) && status(old) !== status(scope)) conflicts.add("status");
  }
  if (structured && row.cells.length && (!fields.unit || !fieldValue(fields.unit, json)?.trim()))
    conflicts.add("unit");
  if (row.role === "final") matched.add("role");
  else if (row.role !== "unknown" || structured) conflicts.add("role");
  if (status(scope) === "confirmed" && status(old) !== "confirmed") conflicts.add("status");
  const otherCode =
    clue.key &&
    /^\d+$/u.test(clue.key) &&
    Array.from(plain.matchAll(/\d+/gu)).some((part) => part[0].length === clue.key?.length);
  const extra =
    clue.key && (!matched.has("phrase") || otherCode)
      ? !matched.has("key") ||
        ["group", "order", "period"].some(
          (k) => conflicts.has(k as LocateReason) && fields[k as LocateField] !== undefined,
        )
      : !["group", "order", "field", "phrase"].some((k) => matched.has(k as LocateReason));
  if (extra) conflicts.add("new");
  const formatOnly =
    !structured &&
    !extra &&
    !!phrase &&
    !conflicts.size &&
    layout(phrase) === layout(text) &&
    text !== clue.phrase;
  if (formatOnly) matched.add("format");
  const batch =
    structured &&
    !extra &&
    row.role === "final" &&
    p.role === "final" &&
    !!fields.key &&
    !!fieldValue(fields.key, json)?.trim() &&
    !!fields.unit &&
    (fields.value !== undefined || fields.status !== undefined) &&
    (!clue.key || matched.has("key")) &&
    ![...conflicts].some((k) => k !== "status" && k !== "qualifier");
  return {
    id: JSON.stringify([p.id, row.start, row.end]),
    page: p.id,
    start: row.start,
    end: row.end,
    text,
    heading: row.heading,
    path: row.path,
    role: row.role,
    matched: [...matched],
    conflicts: [...conflicts],
    risk: 0,
    formatOnly,
    extra,
    batch,
    fields,
    cells: row.cells,
  };
}

export function locate(pages: LocatePage[], clues: LocateClues): LocateResult {
  const result: LocateResult = { columns: [], items: [], truncated: false, ambiguous: false };
  const seen = new Set<string>();
  const identities = new Map<string, LocateItem[]>();
  for (const page of pages) {
    if (seen.has(page.id) || result.items.length >= 3000) {
      result.truncated = true;
      continue;
    }
    seen.add(page.id);
    const data = inspect(page);
    result.truncated ||= data.truncated || !!page.truncated;
    result.columns.push(...data.columns.values());
    for (const row of data.rows) {
      if (result.items.length >= 3000) {
        result.truncated = true;
        break;
      }
      const item = score(page, row, data, clues);
      if (!item.extra && item.cells.length && item.fields.key !== undefined) {
        const key = JSON.stringify(
          dimensions.slice(0, 4).map((k) => {
            const v = item.fields[k];
            return v === undefined ? null : [fieldValue(v, page.kind === "json")];
          }),
        );
        const list = identities.get(key) ?? [];
        list.push(item);
        identities.set(key, list);
      }
      result.items.push(item);
    }
  }
  for (const list of identities.values())
    if (list.length > 1) {
      for (const item of list) {
        if (!item.conflicts.includes("duplicate")) item.conflicts.push("duplicate");
        item.batch = false;
      }
    }
  const candidates = result.items.filter((i) => !i.extra);
  result.ambiguous = candidates.length > 1 || candidates.some((x) => x.conflicts.includes("duplicate"));
  for (const item of result.items) {
    if (result.truncated || (result.ambiguous && !clues.group && !clues.order)) item.batch = false;
    const issues = item.conflicts;
    item.risk = item.formatOnly
      ? 0
      : (issues.includes("status") ? 8 : 0) +
        (issues.includes("qualifier") ? 5 : 0) +
        (issues.includes("duplicate") ? 4 : 0) +
        (issues.some((c) => c === "missing" || c === "unit" || c === "partial" || c === "truncated")
          ? 3
          : 0) +
        (issues.length ? 1 : 0);
  }
  const rank = (i: LocateItem) => (i.extra ? 2 : i.role === "draft" || i.role === "example" ? 1 : 0);
  result.items.sort((a, b) => rank(a) - rank(b) || b.risk - a.risk || b.matched.length - a.matched.length);
  return result;
}

export function redactColumn<T extends LocatePage>(page: T, column: string): T {
  const data = inspect(page);
  const col = data.columns.get(column);
  const clear = { ...page, text: "", mapping: undefined, truncated: true };
  if (!col || data.truncated || page.truncated) return clear;
  const spans = [...data.columns.values()]
    .filter(
      (c) =>
        c.id === column || (c.duplicate && c.label.trim().toLowerCase() === col.label.trim().toLowerCase()),
    )
    .flatMap((c) => data.spans.get(c.id) ?? [])
    .sort((a, b) => a.start - b.start);
  if (!spans.length) return clear;
  let text = "",
    at = 0;
  for (const s of spans) {
    if (s.start > at) text += page.text.slice(at, s.start);
    at = Math.max(at, s.end);
  }
  text += page.text.slice(at);
  const next = { ...page, text, mapping: undefined };
  // For example, overlapping duplicate JSON keys may have shared delimiters.
  // When removal cannot be proven complete, clear the page rather than expose it.
  const checked = inspect(next);
  if (checked.truncated) return clear;
  if (
    page.kind === "json" &&
    [...checked.columns.values()].some(
      (c) =>
        c.label === col.label || c.label.startsWith(col.label + ".") || c.label.startsWith(col.label + "["),
    )
  )
    return clear;
  return next;
}
