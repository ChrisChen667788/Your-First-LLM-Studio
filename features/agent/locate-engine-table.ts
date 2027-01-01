import { addColumn, lines, maxRows, roleOf, scan, suggest, type Span } from "./locate-engine-read";
import type { LocatePage } from "./locate-engine-types";

type Part = Span & { text: string };
type RecordLine = Span & { cells: Part[]; partial: boolean };
function delimiter(line: string) {
  const s = line.trim();
  if (s.includes("\t")) return "\t";
  if (s.startsWith("|") || (!s.includes(",") && s.includes("|"))) return "|";
  if (s.includes(",")) return ",";
  if (s.includes("，")) return "，";
}
// CSV may contain quoted newlines. Markdown may escape its own vertical separators.
// Offsets always refer to the source page, including quoted CSV delimiters.
function record(raw: string, rows: Part[], i: number, delim: string) {
  const bar = delim === "|";
  let first = rows[i].start;
  if (bar) {
    first += rows[i].text.length - rows[i].text.trimStart().length;
    if (raw[first] === "|") first++;
  }
  let start = first;
  const cells: Part[] = [];
  let quote = false;
  let closed = false;
  let partial = false;
  function push(end: number) {
    const value = raw.slice(start, end);
    const trimmed = value.trim();
    const a = trimmed ? start + value.indexOf(trimmed) : end;
    const b = a + trimmed.length;
    const text = bar
      ? trimmed.replace(/\\([\\|])/gu, "$1")
      : trimmed.startsWith('"') && trimmed.endsWith('"')
        ? trimmed.slice(1, -1).replace(/""/gu, '"')
        : trimmed;
    cells.push({ start: a, end: b, text });
    closed = false;
    start = end + 1;
  }
  for (let j = first; j < rows[i].end; j++) {
    if (bar && raw[j] === "\\") {
      j++;
      continue;
    }
    if (!bar && raw[j] === '"') {
      if (quote && raw[j + 1] === '"') {
        j++;
        continue;
      }
      if (!quote && (closed || raw.slice(start, j).trim() !== "")) {
        partial = true;
        closed = true;
        continue;
      }
      if (quote) closed = true;
      quote = !quote;
    } else if (!quote && raw[j] === delim) push(j);
    else if (closed && !/\s/u.test(raw[j])) partial = true;
    if (quote && j === rows[i].end - 1 && i + 1 < rows.length) {
      i++;
      while (!rows[i].text && i + 1 < rows.length) i++;
    }
  }
  const end = rows[i].end;
  if (!bar || raw.slice(start, end).trim()) push(end);
  const data: RecordLine = { start: first, end, cells, partial: partial || quote };
  return { i, data };
}
const norm = (v: string) => v.toLowerCase().replace(/\s+/gu, " ").trim();
const same = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => norm(v) === norm(b[i]));
const subtotal =
  /^(?:合计|合計|总计|總計|小计|小計|累计|累計|계|총계|소계|(?:sub[ -]?)?total|grand total)(?:[:：\s]|$)/iu;
const separator = (r?: RecordLine) =>
  r && r.cells.length && r.cells.every((v) => /^:?-{2,}:?$/u.test(v.text));
const values = (r: RecordLine) => r.cells.map((c) => c.text);
function isHeader(r: RecordLine) {
  const cells = values(r);
  return !!cells.filter((v) => suggest(v)).length && !cells.some((v) => /^\d+(?:[.]\d+)?$/u.test(v));
}

export function readTable(p: LocatePage) {
  const out = scan(),
    ls = lines(p.text);
  let section = 0,
    heading = "";
  let block: RecordLine[] = [];
  let sep = "";
  function flush() {
    if (!block.length) return;
    const records = block;
    block = [];
    const first = records[0];
    const second = records[1];
    const headers: RecordLine[] = [];
    const levels = records.slice(0, 5).findIndex((x) => separator(x));
    if (levels > 0) headers.push(...records.slice(0, levels));
    else if (
      second &&
      first.cells.some((c) => !c.text) &&
      isHeader(second) &&
      first.cells.length === second.cells.length
    )
      headers.push(first, second);
    else if (
      isHeader(first) ||
      (second &&
        first.cells.every((v) => v.text && /[\p{L}]/u.test(v.text) && !/[\p{N}]/u.test(v.text)) &&
        second.cells.some((v) => /^\d/u.test(v.text)))
    )
      headers.push(first);
    section++;
    const width = first.cells.length;
    if (!width || width > 128 || headers.some((r) => r.cells.length !== width || r.partial)) {
      out.truncated = true;
      return;
    }
    const labels = Array.from({ length: width }, (_, i) =>
      headers
        .map((h) => h.cells[i].text)
        .filter(Boolean)
        .join(" / "),
    );
    const leaf = Array.from({ length: width }, (_, i) => headers.at(-1)?.cells[i].text ?? "");
    const columns = headers.length
      ? labels.map((name, i) => {
          const duplicate = labels.some((x, j) => i !== j && norm(name) === norm(x));
          const id = JSON.stringify([p.id, section, i, name]);
          const column = addColumn(out, p, id, name, leaf[i], duplicate || !name);
          for (const h of headers) out.spans.get(id)!.push({ start: h.cells[i].start, end: h.cells[i].end });
          return column;
        })
      : [];
    let group = section;
    for (const r of records.slice(headers.length)) {
      if (separator(r)) continue;
      const data = values(r);
      if (headers.length && headers.some((h) => same(values(h), data))) {
        group++;
        r.cells.forEach((c, i) => out.spans.get(columns[i].id)!.push({ start: c.start, end: c.end }));
        continue;
      }
      if (r.partial || r.cells.length !== width) out.truncated = true;
      const cells = r.cells.flatMap((c, i) => {
        const col = columns[i];
        if (!col) return [];
        out.spans.get(col.id)!.push({ start: c.start, end: c.end });
        return [{ ...c, column: col.id, path: col.label }];
      });
      // A note containing "total" is not evidence that the entire row is a footer.
      const keyIndex = columns.findIndex((c) => (p.mapping?.[c.id] ?? c.suggested) === "key");
      const key = data[keyIndex];
      if (!data.some(Boolean) || (key ? subtotal.test(key) : data.some((s) => subtotal.test(s)))) continue;
      const role = roleOf(heading, p.role);
      out.rows.push({
        start: r.start,
        end: r.end,
        heading,
        path: String(group),
        role,
        cells,
        partial: r.partial || !columns.length || r.cells.length !== width,
      });
      if (out.rows.length >= maxRows) {
        out.truncated = true;
        break;
      }
    }
  }
  for (let i = 0; i < ls.length; i++) {
    const line = ls[i];
    if (!line.text.trim()) {
      flush();
      sep = "";
      heading = "";
      continue;
    }
    const d = delimiter(line.text);
    if (!d || /^#{1,6}\s/u.test(line.text.trim())) {
      flush();
      sep = "";
      heading = line.text.trim().replace(/^#{1,6}\s+/u, "");
      continue;
    }
    if (d !== sep) {
      flush();
      sep = d;
    }
    const read = record(p.text, ls, i, sep);
    i = read.i;
    if (
      block.length &&
      isHeader(read.data) &&
      !same(values(block[0]), values(read.data)) &&
      block.length > 1 &&
      !separator(read.data)
    ) {
      flush();
    }
    block.push(read.data);
    if (out.rows.length >= maxRows || block.length > maxRows) {
      out.truncated = true;
      break;
    }
  }
  flush();
  return out;
}
