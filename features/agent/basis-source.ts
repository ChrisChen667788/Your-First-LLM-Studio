import { parseTable } from "@/features/benchmark/reconcile-table-read";
import { checkDocument, documentLimit } from "./adoption-match-parts";
import { isFormula, revisionTable } from "./revision-diff-table";
import type { SourceEvidence, Target } from "./basis-types";

type Grid = { names: string[]; rows: string[][] };
export type Selection = { key?: string; column?: string; unit?: string; row?: number };
export type SourceRow = {
  key: string;
  object: string;
  field: string;
  value: string;
  unit: string;
  unitName: string;
  row: number;
  conditions: [string, string][];
  complete: boolean;
};
export type Priority = "table" | "notice";
export type Hit = {
  segment: number;
  row: number;
  value: string;
  unit: string;
  complete: boolean;
  match: boolean;
};
export type Finding = {
  evidence: SourceEvidence;
  hits: Hit[];
  omitted: boolean;
  reason:
    | "unverified"
    | "absent"
    | "header"
    | "unit"
    | "conditions"
    | "conflict"
    | "covered"
    | "limit"
    | "priority"
    | "template";
};
const keyName =
  /^(?:id|key|sku|item[ _-]?(?:id|code)|product[ _-]?(?:id|code)|code|编号|編號|品番|識別子|번호|货号|貨號|商品編號|商品编号|상품코드|品目コード)$/iu;
const unitName = /^(?:units?|currency|uom|单位|單位|単位|币种|幣別|通貨|단위|통화)$/iu;
const unitField = /^(?:units?|uom|单位|單位|単位|단위)$/iu;
const currency = /^(?:currency|币种|幣別|通貨|통화)$/iu;
const quantity = /^(?:qty|quantity|count|数量|數量|수량)$/iu;
const amount = /^(?:amount|price|rate|金额|金額|单价|單價|単価|금액)$/iu;
const condition =
  /^(?:scale|multiplier|period|effective(?:[ _-]?(?:date|from|until))?|valid(?:[ _-]?(?:from|until))?|factor|footnote|倍率|倍数|倍數|有效(?:期|时间|時間|日期)|适用范围|適用範圍|脚注|註腳|有効期限|유효기간|각주|배율)$/iu;
const blocked =
  /token|password|secret|authorization|cookie|credential|api[._ -]?key|callback|webhook|url|private[._ -]?key|prompt|content|message|payload|path|密码|密碼|密钥|密鑰|令牌|凭据|憑證|비밀번호|パスワード/iu;
const sample =
  /^(?:\s*(?:#+\s*|<\|?|\[)?(?:system|assistant|developer|example|sample|template|few[- ]?shot|reference answer|示例|样例|範例|範本|范例|模板|例文|예시|템플릿|系统|系統|システム|시스템)(?:[ \t:：>|\]]|$)|\s*<\|(?:im_start|start_header_id)\|>(?:system|assistant|developer))/imu;
const label = (s: string) =>
  s
    .replace(/\s*[（(][^）)(（]{1,32}[）)]$/u, "")
    .trim()
    .toLowerCase();
const annotation = (s: string) => s.match(/[（(]([^）)(（]{1,32})[）)]$/u)?.[1]?.trim() ?? "";
function matches(name: string, field: string) {
  const left = label(name),
    right = label(field);
  return (
    !!left && (left === right || [quantity, unitField, currency].some((r) => r.test(left) && r.test(right)))
  );
}
function eligible(name: string) {
  return !!name && !blocked.test(name) && !isFormula(name);
}
function usable(value: string) {
  return (
    !!value.trim() &&
    value.length <= 512 &&
    !/[\r\n\u0000-\u001f\u202a-\u202e\u2066-\u2069]/u.test(value) &&
    !isFormula(value)
  );
}
function unique(names: string[], matches: (x: string) => boolean) {
  const found = names.filter(matches);
  return found.length === 1 ? found[0] : undefined;
}

// Only recognize anchored label/value records on a single line. A model
// example, a repeated number or an adjacent fragment cannot supply the field.
function labelled(line: string): Grid | undefined {
  const values = line.split(/[;,；，]/u);
  if (values.length < 2 || values.length > 64) return;
  const names: string[] = [],
    row: string[] = [];
  for (const value of values) {
    const parts = value.match(/^\s*([\p{L}\p{N}_. -]{1,80})\s*[:=：]\s*(.{1,512}?)\s*$/u);
    if (!parts || !eligible(parts[1].trim())) return;
    names.push(parts[1].trim());
    row.push(parts[2]);
  }
  if (new Set(names.map((x) => x.toLowerCase())).size !== names.length) return;
  return { names, rows: [row] };
}

export function sourceGrid(raw: string): Grid | undefined {
  checkDocument(raw);
  let end = raw.length;
  while (end && (raw[end - 1] === "\n" || raw[end - 1] === "\r")) end--;
  const text = raw.slice(0, end).replace(/^\uFEFF/, "");
  if (!text.trim() || sample.test(text)) return;
  if (!/[\r\n]/u.test(text)) return labelled(text);
  const grid = revisionTable(text);
  if (grid) return grid;
  // Blocked columns may coexist with the requested business fields. The
  // existing reader drops their values; also remove the corresponding labels.
  try {
    const t = parseTable(text);
    if (t.format !== "csv" || !t.rows.length || !t.columns.some((c) => c.blocked)) return;
    const indices = t.columns.flatMap((v, i) => (v.blocked || !eligible(v.name) ? [] : [i]));
    if (indices.length < 2) return;
    return {
      names: indices.map((i) => t.columns[i].name),
      rows: t.rows.map((row) => indices.map((i) => row.cells[i]?.value ?? "")),
    };
  } catch {
    return;
  }
}

export function sourceOptions(grid: Grid, target: Target, pick: Selection = {}) {
  const names = grid.names.filter(eligible);
  const keys = names.filter((n) => keyName.test(n));
  // A detected stable identifier always outranks free-text names.
  const allowedKeys = keys.length
    ? keys
    : names.filter((n) => !matches(n, target.field) && !unitName.test(n) && !condition.test(n));
  const key =
    pick.key === undefined ? unique(allowedKeys, () => true) : allowedKeys.find((x) => x === pick.key);
  const fields = names.filter((n) => matches(n, target.field) && (n !== key || keyName.test(n)));
  const column =
    pick.column === undefined ? unique(fields, () => true) : fields.find((n) => n === pick.column);
  const inline = annotation(column ?? "");
  const measure =
    !!column &&
    !unitName.test(column) &&
    (!!target.unit || quantity.test(label(column)) || amount.test(label(column)) || !!inline);
  const units = measure ? names.filter((n) => unitName.test(n) && n !== column && n !== key) : [];
  const unit = pick.unit === undefined ? unique(units, () => true) : units.find((n) => n === pick.unit);
  const objects = key
    ? grid.rows.flatMap((r, i) => (r[grid.names.indexOf(key)] === target.object ? [i] : []))
    : [];
  const row = pick.row ?? (objects.length === 1 ? objects[0] : undefined);
  if (!key || !column || row === undefined || !objects.includes(row))
    return { allowedKeys, key, fields, column, units, unit, objects };
  const cells = grid.rows[row];
  const value = cells[grid.names.indexOf(column)];
  const actualUnit = unit ? cells[grid.names.indexOf(unit)] : "";
  const resolved = measure ? actualUnit || inline : "";
  const conditions = grid.names
    .flatMap((n, i): [string, string][] => (condition.test(n) && n !== column ? [[n, cells[i]]] : []))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (!usable(target.object) || !usable(value))
    return { allowedKeys, key, fields, column, units, unit, objects };
  const selected: SourceRow = {
    key,
    object: target.object,
    field: column,
    value,
    unit: resolved,
    unitName: measure ? (unit ?? "") : "",
    row,
    conditions,
    complete:
      (!measure || usable(resolved)) &&
      (!measure || !units.length || (!!unit && usable(actualUnit))) &&
      (!inline || !actualUnit || inline === actualUnit) &&
      conditions.every(([, v]) => usable(v)),
  };
  return { allowedKeys, key, fields, column, units, unit, objects, selected };
}

function contextOf(row: SourceRow, qualifier: string) {
  return JSON.stringify([row.object, row.key, row.field, row.unitName, row.unit, row.conditions, qualifier]);
}
function projection(row: SourceRow) {
  return [row.row, row.key, row.object, row.field, row.value, row.unitName, row.unit, row.conditions];
}
function blocks(text: string) {
  // Parse a single complete table where possible. If text surrounds a
  // table, split only at physical boundaries, never between messages.
  const whole = sourceGrid(text);
  if (whole) return [whole];
  const out: Grid[] = [];
  let lines: string[] = [];
  function flush() {
    if (lines.length > 1) {
      const grid = sourceGrid(lines.join("\n"));
      if (grid) out.push(grid);
    }
    lines = [];
  }
  for (const line of text.split(/\r\n?|\n/u)) {
    const record = labelled(line);
    if (record) {
      flush();
      out.push(record);
    } else if (/[,|\t]/u.test(line)) lines.push(line);
    else flush();
  }
  flush();
  return out;
}

type Review = {
  source: SourceRow;
  notice?: SourceRow;
  priority?: Priority;
  qualifier?: string;
  segments: string[];
  confirmed: boolean;
  target: Target;
};
export function locateSource({
  source,
  notice,
  priority,
  qualifier = "",
  segments,
  confirmed,
  target,
}: Review): Finding {
  const selected = notice && priority === "notice" ? notice : source;
  const footnote = qualifier.trim();
  const context = contextOf(selected, footnote);
  const authorized = JSON.stringify([
    projection(source),
    notice ? projection(notice) : null,
    notice ? (priority ?? null) : null,
    footnote,
  ]);
  const hits: Hit[] = [];
  let omitted = false;
  function result(state: SourceEvidence["state"], reason: Finding["reason"]): Finding {
    const values = new Set(hits.map((x) => x.value));
    const order =
      values.size > 1
        ? "mixed"
        : !values.size
          ? "unknown"
          : values.has(target.expected)
            ? "updated"
            : values.has(target.previous)
              ? "old"
              : "unknown";
    return {
      evidence: {
        state,
        order,
        object: selected.object,
        field: target.field,
        value: selected.value,
        unit: selected.unit,
        qualifier: footnote,
        context,
        authorized,
      },
      hits,
      omitted,
      reason,
    };
  }
  if (notice && !priority) return result("ambiguous", "priority");
  if (
    !target.object ||
    !target.field ||
    selected.object !== target.object ||
    !matches(selected.field, target.field)
  )
    return result("unknown", "unverified");
  if (segments.length > 512) return result("unknown", "limit");
  let foundKey = false,
    recognized = false,
    usedBytes = 0,
    unsafe = false;
  for (const [segment, text] of segments.entries()) {
    usedBytes += new TextEncoder().encode(text).length;
    if (usedBytes > documentLimit) return result("unknown", "limit");
    if (!text.trim()) continue;
    // A token count or length-only diagnostic never establishes row absence.
    if (
      /^(?:(?:input[_ ]?(?:length|tokens)|prompt[_ ]?tokens|context[_ ]?length|输入长度|輸入長度)\s*[:=：]?\s*)?\d+(?:\s*(?:tokens?|bytes?|字符))?$/iu.test(
        text.trim(),
      )
    )
      continue;
    if (sample.test(text)) {
      omitted = true;
      continue;
    }
    let groups: Grid[];
    try {
      groups = blocks(text);
    } catch {
      return result("unknown", "limit");
    }
    // Unstructured prose cannot establish that a table was supplied without its target row.
    if (groups.length || text.includes(target.object)) recognized = true;
    // Presence elsewhere (e.g. a partial row in a split chunk) is a
    // reason to be conservative, never a join key by itself.
    if (text.includes(target.object)) foundKey = true;
    let local = false;
    for (const grid of groups) {
      const mapped = sourceOptions(grid, target, {
        key: selected.key,
        column: selected.field,
        unit: selected.unitName || undefined,
      });
      if (!mapped.objects.length) continue;
      if (!mapped.column) {
        unsafe = true;
        continue;
      }
      for (const i of mapped.objects) {
        if (hits.length >= 512) return result("unknown", "limit");
        const row = sourceOptions(grid, target, {
          key: selected.key,
          column: selected.field,
          unit: selected.unitName || undefined,
          row: i,
        }).selected;
        if (!row) {
          unsafe = true;
          continue;
        }
        local = true;
        const complete =
          row.complete &&
          selected.complete &&
          row.unit === selected.unit &&
          contextOf(row, footnote) === context &&
          (!footnote || text.split(/\r\n?|\n/u).some((v) => v.trim() === footnote));
        hits.push({
          segment,
          row: i,
          value: row.value,
          unit: row.unit,
          complete,
          match: complete && row.value === selected.value,
        });
      }
    }
    if (text.includes(target.object) && !local) unsafe = true;
  }
  if (!confirmed || !recognized) return result("unknown", omitted ? "template" : "unverified");
  if (!selected.complete || (target.unit && selected.unit !== target.unit)) return result("partial", "unit");
  if (!hits.length)
    return foundKey
      ? result("partial", "header")
      : omitted
        ? result("unknown", "template")
        : result("missing", "absent");
  if (new Set(hits.map((x) => x.value)).size > 1 || hits.some((x) => x.value !== selected.value))
    return result("ambiguous", "conflict");
  if (unsafe || hits.some((x) => !x.complete)) return result("partial", "conditions");
  return result("full", "covered");
}
