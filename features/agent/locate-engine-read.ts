import type { LocateColumn, LocateCell, LocateField, LocatePage, LocateRole } from "./locate-engine-types";

export type Span = { start: number; end: number };
export type Row = Span & {
  heading: string;
  path: string;
  role: LocateRole;
  cells: LocateCell[];
  duplicate?: boolean;
  partial?: boolean;
};
export type Scan = {
  rows: Row[];
  columns: Map<string, LocateColumn>;
  // A column revocation must erase headers and raw values before any further analysis.
  spans: Map<string, Span[]>;
  truncated: boolean;
};
export const scan = (): Scan => ({ rows: [], columns: new Map(), spans: new Map(), truncated: false });
export const maxRows = 1500;
export function roleOf(text: string, fallback?: LocateRole): LocateRole {
  if (
    /样例|示例|演示|範例|範本|樣例|サンプル|例示|예시|예제|\b(example|examples|demo|sample|samples|illustration)\b/iu.test(
      text,
    )
  )
    return "example";
  if (fallback === "example" || fallback === "draft") return fallback;
  if (/初稿|草稿|草案|下書|初案|초안|\b(drafts?|preview)\b/iu.test(text)) return "draft";
  if (
    /定稿|最终交付|正式交付|最終交付|確定稿|納品|최종|\b(final|delivery|deliveries|deliverable)\b/iu.test(
      text,
    )
  )
    return "final";
  return fallback ?? "unknown";
}
const labels: Record<Exclude<LocateField, "ignore">, RegExp> = {
  key: /^(sku|item|code|item[ _-]?id|item[ _-]?code|id|货号|貨號|品番|商品编号|商品編號|物料号|物料號|编号|編號|商品番号|상품코드|품번)$/iu,
  group: /^(group|warehouse|site|store|wh|仓别|倉別|仓|倉|仓库|倉庫|仓名|倉名|창고)$/iu,
  order:
    /^(lot|batch|batch[ _-]?id|order|order[ _-]?id|批次|批号|批號|单号|單號|ロット|注文番号|배치|주문번호)$/iu,
  period: /^(period|version|week|期间|期間|周期|週期|版本|版|버전|기간)$/iu,
  unit: /^(unit|units|uom|单位|單位|単位|단위)$/iu,
  status: /^(status|state|状态|狀態|確認状況|状態|상태)$/iu,
  value: /^(value|qty|quantity|amount|数量|數量|金额|金額|值|値|수량|값)(?:\s*[(（][^()（）]{1,16}[)）])?$/iu,
};
export function suggest(name: string) {
  const n = name.replace(/^\*\*|\*\*$/g, "").trim();
  return (Object.keys(labels) as (keyof typeof labels)[]).find((k) => labels[k].test(n));
}

export function addColumn(
  out: Scan,
  page: LocatePage,
  id: string,
  label: string,
  header: string,
  duplicate: boolean,
) {
  const known = out.columns.get(id);
  if (known) {
    if (duplicate) known.duplicate = true;
    return known;
  }
  if (out.columns.size >= 256) throw Error("column limit");
  const column: LocateColumn = { page: page.id, id, label, suggested: suggest(header), duplicate };
  out.columns.set(id, column);
  out.spans.set(id, []);
  return column;
}

export function lines(text: string) {
  const result: (Span & { text: string })[] = [];
  for (const match of text.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/gu)) {
    if (!match[0]) continue;
    const raw = match[0].replace(/[\r\n]+$/u, "");
    const start = match.index!;
    result.push({ start, end: start + raw.length, text: raw });
  }
  return result;
}

export function readText(p: LocatePage) {
  const out = scan();
  let heading = "";
  for (const l of lines(p.text)) {
    const trimmed = l.text.trim();
    if (!trimmed) continue;
    if (
      /^#{1,6}\s/u.test(trimmed) ||
      /^.{1,48}[:：]$/u.test(trimmed) ||
      /^[【\[].{1,40}[】\]]$/u.test(trimmed)
    ) {
      heading = trimmed.replace(/^#{1,6}\s+/u, "");
      continue;
    }
    // Preserve the entire physical line, including Markdown escapes and indentation.
    // This avoids searching for the first occurrence again after normalization.
    const role = roleOf(trimmed, roleOf(heading, p.role));
    out.rows.push({ start: l.start, end: l.end, heading, role, path: "", cells: [] });
    if (out.rows.length >= maxRows) {
      out.truncated = true;
      break;
    }
  }
  return out;
}
