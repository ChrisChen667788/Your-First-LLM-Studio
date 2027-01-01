import { parseTable } from "@/features/benchmark/reconcile-table-read";
import { checkDocument } from "./adoption-match-parts";
import { isFormula } from "./revision-diff-table";
import type { BatchRow, Manifest } from "./batch-types";

export const maxBatchPages = 24;
export const maxBatchRows = 512;
export type Kind = BatchRow["kind"];
type Column = "key" | "group" | "order" | "unit" | "value" | "kind" | "refs";
const names: Record<Column, RegExp> = {
  key: /^(?:id|sku|key|code|product(?:id|code)|item(?:id|code)|货号|貨號|品番|编号|編號|品目コード|商品番号|商品编号|商品編號|상품코드|번호)$/iu,
  group:
    /^(?:group|warehouse|location|site|wh|仓|倉|仓号|倉號|仓库|倉庫|仓名|倉名|分组|分組|그룹|창고|グループ|倉庫名)$/iu,
  order:
    /^(?:order|orderid|orderno|invoice|document|refno|单号|單號|订单号|訂單號|伝票番号|注文番号|주문번호)$/iu,
  unit: /^(?:unit|units|currency|uom|单位|單位|币种|幣別|通貨|単位|단위|통화)$/iu,
  value:
    /^(?:qty|quantity|amount|value|count|weight|数量|數量|金额|金額|数值|數值|重量|値|수량|금액|중량)$/iu,
  kind: /^(?:kind|type|rowtype|行类型|行類型|类型|類型|区分|種別|유형|행종류)$/iu,
  refs: /^(?:refs?|source|sources|references?|citations?|引用|来源|來源|出典|参照|참조|출처)$/iu,
};
const typeNames: Record<Kind, RegExp> = {
  detail: /^(?:detail|item|row|明细|明細|清单|清單|상세|내역)$/iu,
  subtotal: /^(?:subtotal|小计|小計|소계)$/iu,
  total: /^(?:total|grandtotal|总计|總計|合计|合計|総計|총계|합계)$/iu,
  carry:
    /^(?:carry|carryover|broughtforward|carriedforward|结转|結轉|上页结转|上頁結轉|承前页|承前頁|过次页|過次頁|繰越|이월)$/iu,
  separator: /^(?:separator|break|分隔|区切り|구분)$/iu,
  header: /^(?:header|表头|表頭|見出し|머리글)$/iu,
};
const clean = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[._\s-]+/gu, "");
const findKind = (s: string) =>
  (Object.keys(typeNames) as Kind[]).find((k) => typeNames[k].test(clean(s)));
export class BatchKindError extends Error {
  readonly line: number;
  constructor(line: number) {
    super("kind-conflict");
    this.line = line;
  }
}
const part = (s: string) => s.trim();
function sane(v: string) {
  return (
    v.length <= 512 &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(v) &&
    !isFormula(v)
  );
}

function grid(text: string) {
  const normalized = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/gu, "\n")
    .replace(/^\n+|\n+$/gu, "");
  const lines = normalized.split("\n");
  if (
    !normalized.trim() ||
    lines.length > maxBatchRows + 2 ||
    /<(?:tr|td|th|table)\b|(?:col|row)span\s*=/iu.test(normalized)
  )
    throw Error("grid");
  const tsv = lines[0].includes("\t");
  const md = !tsv && lines[0].includes("|") && !lines[0].includes(",");
  if (tsv || md) {
    if (md && /\\\|/u.test(normalized)) throw Error("pipe");
    const split = (v: string) =>
      (md
        ? v
            .trim()
            .replace(/^\||\|$/gu, "")
            .split("|")
        : v.split("\t")
      ).map(part);
    const labels = split(lines[0]);
    const rows = lines
      .slice(1)
      .map((v) => (v.trim() ? split(v) : labels.map(() => "")));
    if (
      md &&
      rows.length &&
      rows[0].length === labels.length &&
      rows[0].every((v) => /^:?-{2,}:?$/u.test(v))
    )
      rows.shift();
    return { labels, rows };
  }
  // Keep blank lines as barriers to a merged warehouse label.
  const parsed = parseTable(normalized);
  if (parsed.format !== "csv") throw Error("grid");
  const labels = parsed.columns.map((c) => c.name);
  const rows: string[][] = [];
  for (const row of parsed.rows) {
    while (rows.length < row.line - 2) rows.push(labels.map(() => ""));
    rows.push(row.cells.map((cell) => cell?.value.trim() ?? ""));
  }
  return { labels, rows };
}

/** Explicit projection only. IDs are strings; page/row ordinals never depend on sorting by value. */
export function parseBatch(text: string, page: string): BatchRow[] {
  checkDocument(text);
  if (!page.trim() || page.length > 96) throw Error("page");
  const { labels, rows } = grid(text);
  if (
    labels.length < 2 ||
    labels.length > 64 ||
    new Set(labels.map(clean)).size !== labels.length ||
    labels.some((x) => !x || x.length > 80) ||
    rows.length > maxBatchRows
  )
    throw Error("columns");
  const mapped: Partial<Record<Column, number>> = {};
  labels.forEach((label, index) => {
    const role = (Object.keys(names) as Column[]).find((k) =>
      names[k].test(clean(label)),
    );
    if (role) {
      if (mapped[role] !== undefined) throw Error("duplicate");
      mapped[role] = index;
    }
  });
  if (
    mapped.value === undefined ||
    (mapped.key === undefined &&
      mapped.group === undefined &&
      mapped.kind === undefined)
  )
    throw Error("columns");
  return rows.map((cells, i) => {
    if (cells.length !== labels.length) throw Error("width");
    const cell = (name: Column) => cells[mapped[name] ?? -1] ?? "";
    if (!(Object.keys(mapped) as Column[]).every((field) => sane(cell(field))))
      throw Error("invalid");
    const key = cell("key"),
      group = cell("group"),
      value = cell("value"),
      order = cell("order"),
      unit = cell("unit");
    const explicit = cell("kind");
    const refs = cell("refs")
      .split(/[;\s，、]+/u)
      .filter(Boolean);
    const row = {
      id: page + "r" + (i + 1),
      page,
      line: i + 1,
      key,
      group,
      order,
      unit,
      value,
      refs,
    };
    if (cells.every((v, n) => clean(v) === clean(labels[n])))
      return { ...row, kind: "header" };
    if (!(key || group || value || unit || order || explicit || refs.length))
      return { ...row, kind: "separator" };
    if (explicit) {
      const kind = findKind(explicit);
      if (!kind) throw Error("kind");
      // These roles are removed from the detail ledger. A Kind cell alone must
      // never let a keyed delivery or a quantity disappear from the comparison.
      if (kind === "header" || kind === "separator") {
        const marker = cells.every((v, n) => n === mapped.kind || !v);
        const repeated =
          kind === "header" &&
          cells.every(
            (v, n) => n === mapped.kind || clean(v) === clean(labels[n]),
          );
        if (!marker && !repeated) throw new BatchKindError(row.line);
      }
      if (["carry","total","subtotal"].includes(kind) && (order || (key && findKind(key) !== kind)))
        throw new BatchKindError(row.line);
      return { ...row, kind };
    }
    const tag = findKind(key || group);
    if (tag && ["carry","subtotal","total"].includes(tag) && order) throw new BatchKindError(row.line);
    if (tag === "subtotal" || tag === "total" || tag === "carry")
      return { ...row, kind: tag, key: "", group: key ? group : "" };
    // Label-free summaries require an amount. Blank amounts remain unresolved, never zero.
    const kind =
      !key && !order && value ? (group ? "subtotal" : "total") : "detail";
    return { ...row, kind };
  });
}

export type PageDraft = {
  label: string;
  number: string;
  text: string;
  copy?: string;
  first?: string;
  last?: string;
  omit?: string[];
  kinds?: Record<string, Kind>;
  fill?: Record<string, number>;
};
export const newPage = (number: number, label = "1"): PageDraft => ({
  label,
  number: String(number),
  text: "",
});
export const ref = (n: number) => "p" + (n + 1);
export type Prepared = {
  page: string;
  rows: BatchRow[];
  included: BatchRow[];
  excluded: BatchRow[];
  fills: Map<string, number>;
  mismatch: boolean;
  gap: boolean;
  gapRange?: string;
  copy?: ReturnType<typeof compareTranscript>;
  invalidCopy: boolean;
};
const data = (row: BatchRow) =>
  row.kind === "detail" || row.kind === "subtotal" || row.kind === "total";
const signature = (r: BatchRow) =>
  JSON.stringify([r.kind, r.key, r.group, r.order, r.unit, r.value]);
export function compareTranscript(rows: BatchRow[], copy: BatchRow[]) {
  const amounts = new Map<string, number>();
  for (const x of copy.filter(data))
    amounts.set(signature(x), (amounts.get(signature(x)) ?? 0) + 1);
  const covered: string[] = [],
    missing: string[] = [],
    totals: string[] = [],
    missedTotals: string[] = [];
  for (const r of rows.filter(data)) {
    const key = signature(r);
    const remaining = amounts.get(key) ?? 0;
    if (remaining) amounts.set(key, remaining - 1);
    (r.kind === "detail"
      ? remaining
        ? covered
        : missing
      : remaining
        ? totals
        : missedTotals
    ).push(r.id);
  }
  return {
    covered,
    missing,
    totals,
    missedTotals,
    extra: [...amounts.values()].reduce((a, b) => a + b, 0),
  };
}
function validNumber(v: string) {
  return /^[1-9]\d{0,4}$/u.test(v);
}
export function preparePage(
  d: PageDraft,
  i: number,
  prior: PageDraft[],
): Prepared {
  const page = ref(i);
  const label = d.label.trim();
  if (!label || label.length > 64 || !sane(label) || !validNumber(d.number))
    throw Error("page");
  const last = prior
    .slice(0, i)
    .reverse()
    .find((x) => x.label.trim() === label);
  const nextPage = Number(last?.number ?? 0) + 1;
  const gap = Number(d.number) !== nextPage;
  const gapRange =
    Number(d.number) > nextPage
      ? [nextPage, Number(d.number) - 1]
          .filter((n, i) => !i || n !== nextPage)
          .join("–")
      : undefined;
  const mismatch = !!last && Number(d.number) <= Number(last.number);
  const items = parseBatch(d.text, page);
  const start = d.first ?? "",
    end = d.last ?? "";
  const first = start === "" ? 1 : Number(start),
    final = end === "" ? items.length : Number(end);
  if (
    (start && !validNumber(start)) ||
    (end && !validNumber(end)) ||
    ((start || end) && (first > final || final > items.length))
  )
    throw Error("range");
  const excluded = new Set(d.omit);
  const rows = items.map((r) => ({ ...r, kind: d.kinds?.[r.id] ?? r.kind }));
  const selected = (r: BatchRow) =>
    r.line >= first && r.line <= final && !excluded.has(r.id);
  const fills = new Map<string, number>();
  for (const [index, r] of rows.entries()) {
    if (!selected(r) || r.kind !== "detail" || !r.group) continue;
    let count = 0;
    for (let n = index + 1; n < rows.length; n++) {
      const next = rows[n];
      if (!selected(next) || next.kind !== "detail" || next.group || !next.key)
        break;
      count++;
    }
    if (count > 0) fills.set(r.id, count);
  }
  for (const r of rows) {
    const n = d.fill?.[r.id];
    if (!n || n > (fills.get(r.id) ?? 0) || n < 1 || !Number.isInteger(n))
      continue;
    for (let j = 0; j < n; j++) rows[r.line + j].group = r.group;
  }
  const included = rows.filter((r) => data(r) && selected(r));
  const skipped = rows.filter((r) => data(r) && !selected(r));
  let copy: Prepared["copy"],
    invalidCopy = false;
  if (d.copy?.trim()) {
    try {
      copy = compareTranscript(rows, parseBatch(d.copy, page));
    } catch {
      invalidCopy = true;
    }
  }
  return {
    page,
    rows,
    included,
    excluded: skipped,
    fills,
    mismatch,
    gap,
    gapRange,
    copy,
    invalidCopy,
  };
}

export type Join = { left: BatchRow; right: BatchRow; combined: BatchRow };
export function joinAcross(
  a: Prepared | undefined,
  b: Prepared | undefined,
  docs: PageDraft[],
  i: number,
): Join | undefined {
  if (
    !a ||
    !b ||
    b.gap ||
    a.mismatch ||
    b.mismatch ||
    !docs[i] ||
    !docs[i + 1] ||
    docs[i].label.trim() !== docs[i + 1].label.trim()
  )
    return;
  const left = a.rows.at(-1),
    right = b.rows.find((r) => r.kind !== "header");
  if (
    !left ||
    !right ||
    left.kind !== "detail" ||
    right.kind !== "detail" ||
    !a.included.includes(left) ||
    !b.included.includes(right)
  )
    return;
  if (
    ["key", "group", "order", "unit", "value"].some((k) => {
      const x = left[k as keyof BatchRow],
        y = right[k as keyof BatchRow];
      return x && y && x !== y;
    })
  )
    return;
  // Combining two already complete equal records would silently erase a legitimate repeat.
  if (
    (!left.key && !right.key) ||
    (left.key && left.value && right.key && right.value)
  )
    return;
  const combined: BatchRow = {
    ...left,
    key: left.key || right.key,
    group: left.group || right.group,
    order: left.order || right.order,
    unit: left.unit || right.unit,
    value: left.value || right.value,
    refs: [...new Set([...left.refs, ...right.refs])],
    pages: [left.page, right.page],
  };
  if (!combined.value || !combined.key) return;
  return { left, right, combined };
}
export function assemble(
  docs: PageDraft[],
  join: number[],
  confirmed: boolean,
) {
  const pages = docs.map((d, i) => {
    try {
      return preparePage(d, i, docs);
    } catch {
      return undefined;
    }
  });
  const possible = pages
    .slice(1)
    .map((p, i) => joinAcross(pages[i], p, docs, i));
  const used = new Map<string, BatchRow | null>();
  let conflict = false;
  for (const i of join) {
    const x = possible[i];
    if (!x || used.has(x.left.id) || used.has(x.right.id)) {
      conflict = true;
      continue;
    }
    used.set(x.left.id, x.combined);
    used.set(x.right.id, null);
  }
  const rows = pages
    .flatMap((p) => p?.included ?? [])
    .flatMap((r) => (used.has(r.id) ? (used.get(r.id) ?? []) : r));
  const excluded = pages.flatMap((p) => p?.excluded ?? []);
  const tooLarge =
    docs.length > maxBatchPages ||
    pages.reduce((n, p) => n + (p?.rows.length ?? 0), 0) > maxBatchRows;
  const invalid =
    tooLarge ||
    !docs.length ||
    conflict ||
    pages.some((p) => !p || p.mismatch || p.invalidCopy);
  const details = rows.filter((r) => r.kind === "detail");
  const unresolved = details.some((row) => !row.key || !row.value);
  const manifest: Manifest = {
    pageIndex: docs.map((d, i) => ({
      page: ref(i),
      table: d.label.trim(),
      number: Number(d.number),
    })),
    rows,
    excluded,
    complete:
      confirmed && !invalid && !unresolved && !pages.some((p) => p?.gap),
  };
  return {
    pages,
    possible,
    manifest,
    conflict,
    invalid,
    unresolved,
    tooLarge,
    count: details.length,
  };
}
