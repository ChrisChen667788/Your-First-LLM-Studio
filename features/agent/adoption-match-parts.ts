import { parseTable } from "@/features/benchmark/reconcile-table-read";

export type Region = {
  start: number;
  end: number;
  text: string;
  kind: "paragraph" | "list" | "heading" | "table";
};
export const documentLimit = 128 * 1024;
export function checkDocument(text: string) {
  if (
    text.length > documentLimit ||
    new TextEncoder().encode(text).length > documentLimit ||
    /[\0\uFFFD\uD800-\uDFFF]/u.test(text)
  )
    throw Error("document");
}
// Keep UTF-16 offsets in the input, including CRLF. A hidden metadata range is
// a hard boundary; no rendered part can bridge it.
export function documentParts(text: string) {
  checkDocument(text);
  const parts: Region[] = [];
  let start = -1,
    end = 0,
    kind: Region["kind"] = "paragraph",
    meta: string | undefined,
    comment = false,
    seen = false;
  function flush() {
    if (start < 0) return;
    if (parts.length >= 512) throw Error("parts");
    parts.push({ start, end, kind, text: text.slice(start, end) });
    start = -1;
  }
  const lines = text.matchAll(/[^\r\n]+/g);
  let last = 0;
  for (const m of lines) {
    const i = m.index!,
      raw = m[0],
      s = raw.trim();
    if (/[\r\n][ \t]*[\r\n]/.test(text.slice(last, i).replaceAll("\r\n", "\n"))) flush();
    last = i + raw.length;
    if (!s) {
      flush();
      continue;
    }
    if (meta) {
      if (s === meta || (meta === "---" && s === "...")) meta = undefined;
      continue;
    }
    if (comment || s.includes("<!--")) {
      flush();
      comment = raw.lastIndexOf("-->") < raw.lastIndexOf("<!--") || (comment && !raw.includes("-->"));
      continue;
    }
    if (!seen && (s === "---" || s === "+++")) {
      seen = true;
      meta = s;
      continue;
    }
    seen = true;
    if (/^(?:<(?:meta|head|script|style|iframe)\b|<\?xml|<!doctype)/iu.test(s)) throw Error("markup");
    const next: Region["kind"] =
      s.includes("|") || s.includes("\t")
        ? "table"
        : /^#{1,6}\s/.test(s)
          ? "heading"
          : /^(?:[-*+•]|\d+[.)])\s/.test(s)
            ? "list"
            : "paragraph";
    if (next !== kind || next === "list" || next === "heading") flush();
    kind = next;
    if (start < 0) start = i;
    end = last;
  }
  flush();
  if (meta || comment) throw Error("metadata");
  // CSV only when the entire region looks tabular. Treat malformed grids
  // as unverified rather than guessing a column alignment.
  for (const part of parts) {
    if (part.kind !== "paragraph") continue;
    const ls = part.text.split(/\r\n?|\n/);
    if (ls.length >= 2 && ls.every((line) => line.includes(",")) && !ls.some((s) => /^\s*[\[{]/u.test(s)))
      part.kind = "table";
  }
  return parts;
}

// The search string and source locations share one normalization pass.
// Keep +/- before numbers. Formatting is removed only at recognized boundaries.
export function mappedText(raw: string) {
  const hidden = new Set<number>();
  for (const m of raw.matchAll(/^[ \t]*(?:#{1,6}|[*•]|-(?![ \t]+[+\-−￥¥€$£₩\p{N}]))[ \t]+/gmu)) {
    for (let i = m.index!; i < m.index! + m[0].length; i++) hidden.add(i);
  }
  for (const m of raw.matchAll(/(\*\*|__)([^*_\r\n]+)\1/g)) {
    const start = m.index!,
      end = start + m[0].length;
    hidden.add(start);
    hidden.add(start + 1);
    hidden.add(end - 2);
    hidden.add(end - 1);
  }
  const positions: number[] = [];
  let result = "",
    space = -1;
  for (let i = 0; i < raw.length; i++) {
    if (hidden.has(i)) continue;
    if (/[ \t\r\n\u00a0\u3000]/.test(raw[i])) {
      if (space < 0 && result) space = i;
      continue;
    }
    if (space >= 0) {
      result += " ";
      positions.push(space);
      space = -1;
    }
    positions.push(i);
    result += raw[i];
  }
  return { result, positions };
}
export function visibleText(raw: string) {
  return mappedText(raw).result;
}
type Grid = { columns: string[]; rows: string[][] };
function parseGrid(raw: string): Grid | undefined {
  const lines = raw.split(/\r\n?|\n/);
  if (lines.length < 2) return;
  let columns: string[], rows: string[][];
  const divider = raw.includes("\t") ? "\t" : raw.includes("|") ? "|" : undefined;
  if (divider) {
    const cells = lines.map((line) => {
      if (divider === "|") line = line.trim().replace(/^\||\|$/g, "");
      return line.split(divider).map(visibleText);
    });
    columns = cells[0];
    rows = cells.slice(
      divider === "|" && cells[1].length === columns.length && cells[1].every((v) => /^:?-{2,}:?$/.test(v))
        ? 2
        : 1,
    );
  } else {
    try {
      const grid = parseTable(raw);
      if (grid.format !== "csv" || grid.columns.some((c) => c.blocked)) return;
      columns = grid.columns.map((c) => visibleText(c.name));
      rows = grid.rows.map((row) => row.cells.map((c) => visibleText(c?.value ?? "")));
    } catch {
      return;
    }
  }
  if (
    columns.length < 2 ||
    columns.length > 64 ||
    !rows.length ||
    rows.length > 512 ||
    columns.some((c) => !c) ||
    new Set(columns).size !== columns.length ||
    rows.some(
      (row) => row.length !== columns.length || row.some((c) => !c) || row.every((c, i) => c === columns[i]),
    ) ||
    /<(?:td|th|table)\b|(?:col|row)span\s*=|\\\|/i.test(raw)
  )
    return;
  return { columns, rows };
}
export type GridDiff = { aligned: boolean; changes: { row: string; column: string; from: string; to: string }[] };
export function alignTable(a: string, b: string): GridDiff {
  const unsafe = { aligned: false, changes: [] };
  const source = parseGrid(a),
    final = parseGrid(b);
  if (
    !source ||
    !final ||
    source.rows.length !== final.rows.length ||
    source.columns.length !== final.columns.length
  )
    return unsafe;
  const map = source.columns.map((c) => final.columns.indexOf(c));
  if (map.includes(-1)) return unsafe;
  // Prefer an explicit key. A stable first column is the fallback for
  // user-supplied tables without an ID heading.
  const explicit = source.columns.findIndex((c) => /^(?:id|key|sku|编号|編號|序号|品番|識別子|번호)$/iu.test(c));
  const index = explicit < 0 ? 0 : explicit;
  const target = new Map(final.rows.map((row) => [row[map[index]], row]));
  if (
    target.size !== final.rows.length ||
    new Set(source.rows.map((row) => row[index])).size !== source.rows.length
  )
    return unsafe;
  const changes: GridDiff["changes"] = [];
  for (const row of source.rows) {
    const other = target.get(row[index]);
    if (!other) return unsafe;
    row.forEach((v, i) => {
      if (v !== other[map[i]])
        changes.push({ row: row[index], column: source.columns[i], from: v, to: other[map[i]] });
    });
  }
  return { aligned: true, changes };
}
