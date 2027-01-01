import { lines, type Row } from "./locate-engine-read";
import { readTable } from "./locate-engine-table";
import { readJSON } from "./locate-engine-json";

type Change = { left?: number; right?: number; kind: "same" | "missing" | "conflict" };
const normalize = (s: string) => s.replace(/\r\n?/gu, "\n");
const foldedText =
  /(?:…|\.{3}|<details\b|\[(?:folded|collapsed|truncated|省略|折叠|摺疊|省略済み|생략)\]|show more|显示更多|顯示更多|もっと見る|더 보기)/iu;

// Alignment is for inspection only. Bound the matrix on large or adversarial
// inputs; fall back to in-order matching, never to guessed missing text.
function anchors(a: string[], b: string[]) {
  const out: [number, number][] = [];
  if ((a.length + 1) * (b.length + 1) <= 1_000_000) {
    const stride = b.length + 1;
    const cells = new Uint16Array((a.length + 1) * stride);
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--) {
        const k = i * stride + j;
        cells[k] = a[i] === b[j] ? 1 + cells[k + stride + 1] : Math.max(cells[k + stride], cells[k + 1]);
      }
    for (let i = 0, j = 0; i < a.length && j < b.length;) {
      const k = i * stride + j;
      if (a[i] === b[j]) out.push([i++, j++]);
      else if (cells[k + stride] >= cells[k + 1]) i++;
      else j++;
    }
  } else {
    const list = new Map<string, number[]>();
    for (let j = b.length - 1; j >= 0; j--) {
      const seen = list.get(b[j]) ?? [];
      seen.push(j);
      list.set(b[j], seen);
    }
    let prev = -1;
    a.forEach((value, i) => {
      const ids = list.get(value);
      while (ids?.length && ids[ids.length - 1] <= prev) ids.pop();
      if (ids?.length) {
        prev = ids.pop()!;
        out.push([i, prev]);
      }
    });
  }
  return out;
}
export function compareCopies(left: string, right: string) {
  const l = normalize(left),
    r = normalize(right),
    a = l ? l.split("\n") : [],
    b = r ? r.split("\n") : [];
  const rows: Change[] = [];
  let i = 0,
    j = 0;
  for (const [x, y] of [...anchors(a, b), [a.length, b.length]]) {
    while (i < x && j < y) rows.push({ left: ++i, right: ++j, kind: "conflict" });
    while (i < x) rows.push({ left: ++i, kind: "missing" });
    while (j < y) rows.push({ right: ++j, kind: "missing" });
    if (i < a.length && j < b.length) rows.push({ kind: "same", left: ++i, right: ++j });
  }
  const breaks = (s: string) => s.match(/\r\n?|\n/gu)?.join("|") ?? "";
  const compact = (s: string) => s.replace(/\n/gu, "");
  const lineBreaks = breaks(left) !== breaks(right) || (l !== r && compact(l) === compact(r));
  const folded = foldedText.test(l) || foldedText.test(r);
  const leftPart = !!l && l !== r && r.includes(l),
    rightPart = !!r && l !== r && l.includes(r);
  const kind =
    !l || !r
      ? "missing"
      : left === right
        ? "same"
        : l === r || compact(l) === compact(r)
          ? "newline"
          : leftPart || rightPart || rows.every((row) => row.kind !== "conflict")
            ? "partial"
            : "conflict";
  return {
    kind,
    rows,
    folded,
    lineBreaks,
    leftMissingStart: leftPart ? !r.startsWith(l) : !!rows.length && !rows[0].left,
    leftMissingEnd: leftPart ? !r.endsWith(l) : !!rows.length && !rows.at(-1)?.left,
    rightMissingStart: rightPart ? !l.startsWith(r) : !!rows.length && !rows[0].right,
    rightMissingEnd: rightPart ? !l.endsWith(r) : !!rows.length && !rows.at(-1)?.right,
  } as const;
}

type Source = { model?: string; identity?: string; evidence?: string; kind?: string };
export function sameSource(a: Source, b: Source, confirmed: boolean) {
  if (!confirmed) return false;
  if ((a.model && b.model && a.model !== b.model) || (a.evidence && b.evidence && a.evidence !== b.evidence))
    return false;
  return !(a.kind && a.kind === b.kind && a.identity && b.identity && a.identity !== b.identity);
}

const pageLimit = 32000;
function leaf(path: string, parent: string): string {
  const suffix = path.slice(parent.length);
  return suffix.startsWith(".") ? suffix.slice(1) : JSON.parse(suffix.slice(1, -1));
}
export function objectChoices(raw: string) {
  if (raw.length > pageLimit || !/^\s*[\[{]/u.test(raw)) return [];
  const scan = readJSON({ id: "selected", kind: "json", text: raw });
  if (scan.truncated) return [];
  return scan.rows
    .filter((r) => r.cells.length && !r.duplicate && !r.partial)
    .map((row) => ({
      path: row.path,
      start: row.start,
      end: row.end,
      fields: row.cells.map((cell) => ({
        name: leaf(cell.path, row.path),
        value: cell.text,
        start: cell.start,
        end: cell.end,
      })),
    }));
}
// Copy literal tokens so null, false, zero and integers beyond Number.MAX_SAFE_INTEGER
// remain intact. Neither parent objects nor unselected siblings are serialized.
export function selectFields(raw: string, index: number, picks: number[]) {
  const item = objectChoices(raw)[index],
    chosen = new Set(picks);
  if (
    !item ||
    !picks.length ||
    chosen.size !== picks.length ||
    picks.some((n) => !Number.isInteger(n) || !item.fields[n])
  )
    return;
  const out = item.fields.flatMap((field, n) =>
    chosen.has(n) ? [JSON.stringify(field.name) + ":" + field.value] : [],
  );
  return "{" + out.join(",") + "}";
}

const marker =
  /^(?:(?:sub[ -]?)?total|grand total|合计|合計|小计|小計|总计|總計|累计|累計|소계|합계|총계|계)(?:[:：\s]|$)/iu;
const rowId = /^(?:row[ _-]?(?:id|key|no)|line[ _-]?(?:id|no)|行号|行號|行编号|行編號|行番号|행번호)$/iu;
const esc = (s: string) => (/[",\n\r]|^\s|\s$/u.test(s) ? '"' + s.replace(/"/gu, '""') + '"' : s);
const csv = (row: string[]) => row.map(esc).join(",");
function table(text: string) {
  if (!text.trim() || text.length > pageLimit || /^\s*[\[{]/u.test(text)) return;
  try {
    const result = readTable({ kind: "table", text, id: "source" });
    if (result.truncated || !result.rows.length || result.rows.some((r) => r.partial || !r.cells.length))
      return;
    const all = result.rows.map((r: Row) => {
      const columns = r.cells.map((c) => result.columns.get(c.column)!);
      const keys = columns.map((c) =>
        rowId.test(c.label) ? "line" : (c.suggested ?? "label:" + c.label.toLowerCase()),
      );
      if (new Set(keys).size !== keys.length || columns.some((c) => !c.label || c.duplicate)) return;
      const fields = new Map(r.cells.map((c, i) => [keys[i], c.text]));
      if (!fields.get("key") || r.cells.some((c) => marker.test(c.text))) return;
      const labels = columns.map((c) => c.label);
      return { fields, labels, keys, start: r.start, end: r.end, values: r.cells.map((c) => c.text) };
    });
    if (all.some((r) => !r)) return;
    return all.filter((r) => !!r);
  } catch {
    return;
  }
}
export function rowChoices(raw: string) {
  return (
    table(raw)?.map((r, n) => ({
      line: n + 1,
      start: r.start,
      end: r.end,
      text: csv(r.labels) + "\n" + csv(r.values),
    })) ?? []
  );
}
type Detail = NonNullable<ReturnType<typeof table>>[number];
// The authorized paste must be exactly one simple table. If it also contains
// comments, footers, extra headers or other pages, do not drop them by accident.
function exactTable(text: string, rows: Detail[]) {
  const block = lines(text).filter((l) => l.text.trim());
  const first = rows[0];
  if (!first || !block[0] || !rows.every((r) => JSON.stringify(r.labels) === JSON.stringify(first.labels)))
    return false;
  const separator = block[1] && /^\s*\|?[\s|:-]+\|?\s*$/u.test(block[1].text) && block[1].text.includes("--");
  const data = block.slice(separator ? 2 : 1);
  return (
    data.length === rows.length &&
    data.every((line, n) => rows[n].start >= line.start && rows[n].end === line.end)
  );
}
export function restoreWarehouse(paste: string, copy: string, confirmed: boolean) {
  if (!confirmed) return;
  const left = table(paste),
    right = table(copy);
  if (
    !left ||
    !right ||
    !exactTable(paste, left) ||
    left.some((r) => r.fields.has("group")) ||
    right.some((r) => !r.fields.get("group"))
  )
    return;
  const cols = left[0].keys;
  // Support reordering, not treating a changed header as the original column.
  if (!right.every((r) => JSON.stringify(r.labels) === JSON.stringify(right[0].labels))) return;
  const idKeys = cols.filter((k) => ["key", "line", "order", "period"].includes(k));
  const key = (r: Detail) => JSON.stringify(idKeys.map((k) => r.fields.get(k)));
  const identity = (r: Detail) => idKeys.every((k) => !!r.fields.get(k));
  if (!left.every(identity) || !right.every(identity)) return;
  const candidates = new Map<string, Detail[]>();
  right.forEach((r) => {
    const id = key(r);
    const group = candidates.get(id) ?? [];
    group.push(r);
    candidates.set(id, group);
  });
  if (new Set(left.map(key)).size !== left.length) return;
  const groupIndex = right[0].keys.indexOf("group");
  const output = [csv([...left[0].labels, right[0].labels[groupIndex]])];
  const origin: { start: number; end: number }[] = [];
  for (const row of left) {
    const matches = candidates.get(key(row));
    if (matches?.length !== 1) return;
    const source = matches[0];
    if (
      !cols.every((k, i) => {
        const j = source.keys.indexOf(k);
        return (
          j >= 0 &&
          source.fields.get(k) === row.values[i] &&
          source.labels[j].toLowerCase() === row.labels[i].toLowerCase()
        );
      })
    )
      return;
    output.push(csv([...row.values, source.fields.get("group")!]));
    origin.push({ start: source.start, end: source.end });
  }
  const text = output.join("\n");
  return text.length <= pageLimit ? { text, origin } : undefined;
}
