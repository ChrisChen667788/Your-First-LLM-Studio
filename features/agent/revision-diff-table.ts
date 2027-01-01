import { parseTable } from "@/features/benchmark/reconcile-table-read";
import type { Delta, DiffOptions } from "./revision-diff";

type Mapping = NonNullable<DiffOptions["tables"]>[number];
type Table = { names: string[]; rows: string[][] };

// Keep original lexemes, including leading zeros, full-width forms and formulas.
// Only the syntax of cell delimiters is consumed here.
export function revisionTable(raw: string): Table | undefined {
  let names: string[], rows: string[][];
  const lines = raw.split(/\r\n?|\n/);
  if (lines.length < 2 || /<(?:td|th|table)\b|(?:col|row)span\s*=|\\\|/i.test(raw)) return;
  if (raw.includes("\t") || (lines.every((line) => line.includes("|")) && !lines[0].includes(","))) {
    const tsv = raw.includes("\t");
    const fields = lines.map((s) =>
      tsv
        ? s.split("\t")
        : s
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((v) => v.trim()),
    );
    names = fields[0].map((v) => v.trim());
    rows = fields.slice(
      !tsv && fields[1].length === names.length && fields[1].every((v) => /^:?-{2,}:?$/.test(v)) ? 2 : 1,
    );
  } else {
    try {
      // Allow plain unit annotations in CSV headings while retaining the
      // existing table reader's column checks. Keep every original label.
      const plain = !lines[0].includes('"') && /[（(][^）)(（]{1,80}[）)]/.test(lines[0]);
      const header = plain ? lines[0].replace(/[（(]([\p{L}\p{N} ]{1,16})[）)]/gu, " $1") : lines[0];
      const table = parseTable(plain ? header + raw.slice(lines[0].length) : raw);
      if (table.format !== "csv" || table.columns.some((c) => c.blocked)) return;
      names = plain ? lines[0].split(",").map((v) => v.trim()) : table.columns.map((c) => c.name);
      rows = table.rows.map((row) => row.cells.map((c) => c?.value ?? ""));
    } catch {
      return;
    }
  }
  if (
    names.length < 2 ||
    names.length > 64 ||
    names.some((n) => !n || n.length > 80) ||
    new Set(names.map((n) => n.normalize("NFKC").toLowerCase())).size !== names.length ||
    !rows.length ||
    rows.length > 512 ||
    rows.some((row) => row.length !== names.length || row.every((v, i) => v === names[i]))
  )
    return;
  return { names, rows };
}

export function isFormula(s?: string) {
  return /^\s*(?:[=@]|[+-][^\p{Number}])/u.test(s ?? "");
}

export function cellFormat(s: string) {
  if (!s.trim()) return "empty";
  if (isFormula(s)) return "formula";
  if (/^[+-]?\p{N}+(?:[./-]\p{N}+){2}$/u.test(s)) return "date";
  if (/^[+-]?[0０]\p{N}+$/u.test(s)) return "code";
  if (/^[+-]?\p{N}+(?:[.,，． \u00a0]\p{N}+)*$/u.test(s)) return "number";
  return "text";
}

const unitHeader = /^(?:units?|currency|uom|单位|單位|単位|币种|幣別|通貨|단위|통화)$/iu;
const measure =
  /^(?:qty|quantity|amount|price|rate|count|数量|數量|金额|金額|单价|單價|単価|수량|금액)$|[（(][^）)(（]{1,80}[）)]$/iu;
function inlineUnit(header?: string, value?: string) {
  if (header === undefined || value === undefined) return;
  return (
    header.match(/[（(]([^）)(（]{1,80})[）)]$/u)?.[1] ??
    value.match(
      /^[+-]?[\p{N}.,，． \t]+(kg|g|mg|km|cm|m|mm|ml|l|t|USD|EUR|GBP|JPY|KRW|CNY|元|千元|万元|萬元|円|원|個|个|本|㎏|克|吨|噸|公斤|件|台|%|％)$/iu,
    )?.[1]
  );
}
const counts = (rows: string[][], key: number) => {
  const n = new Map<string, number>();
  for (const row of rows) n.set(row[key], (n.get(row[key]) ?? 0) + 1);
  return n;
};
export function mappedCells(prev: Table, next: Table, map: Mapping, scope: boolean): Delta[] {
  const { from, to, columns, key } = map;
  const target = columns[key];
  if (columns.length !== prev.names.length || columns.some((i) => i >= next.names.length) || !(target >= 0))
    throw Error("mapping");
  const left = counts(prev.rows, key),
    right = counts(next.rows, target);
  const positions = new Map(next.rows.map((row, i) => [row[target], i]));
  const result: Delta[] = [];
  const base = { beforeParts: [from], afterParts: [to], table: { from, to } };
  const valid = (value: string) =>
    !!value.trim() && !isFormula(value) && (left.get(value) ?? 0) <= 1 && (right.get(value) ?? 0) <= 1;
  function detached(table: Table, r: number, old: boolean, unique: boolean) {
    const value = table.rows[r].join(" · ");
    result.push({
      ...base,
      id: `r${from}.${to}.${old ? 0 : 1}.${r}`,
      kind: unique ? (old ? "removed" : "added") : "uncertain",
      safe: false,
      ...(old
        ? { before: value, beforeRow: r, afterParts: [] }
        : { after: value, afterRow: r, beforeParts: [] }),
    });
  }
  const fields = [
    ...columns.map((to, i) => [i, to]),
    ...next.names.flatMap((_, j) => (columns.includes(j) ? [] : [[-1, j]])),
  ];
  const unitFields = fields.filter(
    ([a, b]) => unitHeader.test(prev.names[a]) || unitHeader.test(next.names[b]),
  );
  for (const [i, row] of prev.rows.entries()) {
    const object = row[key],
      j = positions.get(object);
    if (!valid(object) || j === undefined) {
      detached(prev, i, true, valid(object));
      continue;
    }
    const other = next.rows[j];
    const unitChanged = unitFields.some(([a, b]) => row[a] !== other[b] || prev.names[a] !== next.names[b]);
    for (const [a, b] of fields) {
      if (result.length >= 512) return [];
      const before = row[a],
        after = other[b],
        oldName = prev.names[a],
        name = next.names[b];
      const renamed = oldName !== name;
      const fromUnit = inlineUnit(oldName, before),
        toUnit = inlineUnit(name, after);
      const inline = fromUnit !== toUnit && a >= 0 && b >= 0;
      const unit =
        inline ||
        (unitChanged &&
          (unitHeader.test(name) ||
            unitHeader.test(oldName) ||
            (a !== key &&
              (measure.test(name) ||
                measure.test(oldName) ||
                cellFormat(before ?? "") === "number" ||
                cellFormat(after ?? "") === "number"))));
      const kind = a < 0 ? "added" : b < 0 ? "removed" : before !== after ? "changed" : "same";
      const safe = kind === "same" && scope && !renamed && !unit && !!before.trim() && !isFormula(before);
      result.push({
        ...base,
        id: `c${from}.${to}.${i}.${j}.${a}.${b}`,
        kind,
        safe,
        before,
        after,
        beforeParts: a < 0 ? [] : base.beforeParts,
        afterParts: b < 0 ? [] : base.afterParts,
        beforeRow: i,
        afterRow: j,
        beforeColumn: a < 0 ? undefined : a,
        afterColumn: b < 0 ? undefined : b,
        oldName,
        name,
        object,
        moved: i !== j || a !== b,
        unit,
        renamed,
        unitValues: unit
          ? [...(inline ? [[fromUnit, toUnit]] : []), ...unitFields.map(([x, y]) => [row[x], other[y]])]
          : undefined,
      });
    }
  }
  for (const [j, row] of next.rows.entries()) {
    const value = row[target];
    if (!valid(value) || !left.has(value)) detached(next, j, false, valid(value));
  }
  if (result.length > 512) return [];
  return result;
}
