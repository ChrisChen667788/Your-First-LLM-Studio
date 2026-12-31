import { isRecord, readObject } from "./portable-service-parser";

type CellType = "text" | "number" | "boolean" | "empty" | "nested";
export type ColumnType = CellType | "mixed";
type Cell = { type: CellType; value: string };
export type TableRow = { line: number; cells: (Cell | undefined)[] };
export type Table = {
  format: "json" | "jsonl" | "csv";
  columns: { name: string; type: ColumnType; blocked: boolean; envelope?: boolean }[];
  rows: TableRow[];
  versioned: boolean;
};
export class TableError extends Error {
  constructor(
    readonly reason: "format" | "header" | "limit",
    readonly line = 1,
  ) {
    super(reason);
  }
}

const maxBytes = 128 * 1024,
  maxRow = 32 * 1024;
function checkRow(raw: string, line: number) {
  if (raw.length > maxRow || new TextEncoder().encode(raw).length > maxRow) throw new TableError("limit", line);
}
function blocked(name: string) {
  const key = name.normalize("NFKC").replace(/[-_. ]/g, "");
  return (
    /^(?:sk-|gh[pousr]_|xox[baprs]-|github_pat_)/i.test(name) ||
    !/^[\p{L}\p{N}_. -]{1,80}$/u.test(name) ||
    /token|authorization|apikey|secret|password|cookie|credential|callback|webhook|redirect|^auth|privatekey|raw|message|content|prompt|body|payload|url|uri$|path|constructor|prototype|^proto$|密码|密碼|密钥|密鑰|令牌|凭据|憑證|비밀번호|パスワード/i.test(
      key,
    )
  );
}
function column(name: string): Table["columns"][number] {
  return { name, type: "empty", blocked: blocked(name) };
}

function csv(table: Table, raw: string) {
  let line = 1,
    start = 1,
    offset = 0,
    quoted = false,
    closed = false,
    field = "",
    fields: string[] = [];
  for (let i = 0; i <= raw.length; ++i) {
    const c = raw[i],
      newline = c === "\n" || c === "\r";
    if (quoted) {
      if (c === undefined) throw new TableError("format", start);
      if (c === '"') {
        if (raw[i + 1] === '"') {
          field += '"';
          ++i;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += c;
        if (newline) {
          ++line;
          if (c === "\r" && raw[i + 1] === "\n") field += raw[++i];
        }
      }
    } else if (c === '"' && !field && !closed) quoted = true;
    else if (newline || c === undefined || c === ",") {
      if (fields.length >= 64) throw new TableError("limit", start);
      fields.push(field);
      field = "";
      closed = false;
      if (c === ",") continue;
      checkRow(raw.slice(offset, i), start);
      if (i > offset) {
        if (!table.columns.length) {
          const names = fields.map((s) => s.trim());
          const distinct = new Set(names.map((s) => s.normalize("NFKC").toLowerCase()));
          if (names.length < 2 || names.includes("") || distinct.size !== names.length)
            throw new TableError("header", start);
          table.columns = names.map(column);
        } else {
          if (fields.length !== table.columns.length) throw new TableError("format", start);
          if (table.rows.length >= 512) throw new TableError("limit", start);
          const cells = fields.map((value, i): Cell | undefined =>
            table.columns[i].blocked ? undefined : { type: value ? "text" : "empty", value },
          );
          table.rows.push({ line: start, cells });
        }
      }
      if (c === "\r" && raw[i + 1] === "\n") ++i;
      offset = i + 1;
      fields = [];
      start = ++line;
    } else if (c === '"' || closed) throw new TableError("format", start);
    else field += c;
  }
  if (!table.columns.length) throw new TableError("header");
}

// Validate the original syntax and decoded keys before replacing numeric tokens
// with offsets. This keeps long IDs, decimal amounts and nanoseconds lossless
// even in browsers without JSON.parse reviver context.
function jsonRows(table: Table, raw: string, line: number, single: boolean, paths: Map<string, string>) {
  const parsed = readObject(`{"root":${raw}}`);
  if (Object.keys(parsed).length !== 1) throw new TableError("format", line);
  const root = parsed.root;
  const lists =
    isRecord(root) && !single
      ? ["events", "rows", "records", "data"].filter((k) => Array.isArray(root[k]))
      : [];
  if (lists.length > 1) throw new TableError("format", line);
  const list = lists[0];
  let depth = 0,
    array = false,
    key = "",
    rowStart = 0;
  const numbers: string[] = [],
    positions: number[] = [];
  const tokens = raw.replace(
    /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[[\]{}]|\r\n?|\n/gu,
    (s: string, i: number) => {
      if (s[0] === '"') {
        if (depth === 1 && list) key = JSON.parse(s);
      } else if (s === "{" || s === "[") {
        if (s === "[" && ((depth === 1 && list && key === list) || depth === 0)) array = true;
        if (s === "{" && (array ? depth === (list ? 2 : 1) : depth === 0 && !list)) {
          rowStart = i;
          positions.push(line);
        }
        depth++;
      } else if (s === "}" || s === "]") {
        depth--;
        if (s === "}" && (array ? depth === (list ? 2 : 1) : depth === 0 && !list))
          checkRow(raw.slice(rowStart, i + 1), positions[positions.length - 1]);
        if (s === "]" && depth === (list ? 1 : 0)) array = false;
      } else if (/^[\r\n]/.test(s)) line++;
      else return String(numbers.push(s) - 1);
      return s;
    },
  );
  const source = JSON.parse(tokens);
  const rows: unknown[] = list ? source[list] : Array.isArray(source) && !single ? source : [source];
  if (rows.length + table.rows.length > 512) throw new TableError("limit");
  if (rows.length !== positions.length) throw new TableError("format");
  const versioned = (obj: unknown) =>
    isRecord(obj) && Object.keys(obj).some((k) => /^(?:format|version|schema_?version)$/i.test(k));
  table.versioned ||= versioned(root);
  // Scope and explicit simulation flags on an envelope apply to every event.
  // Never inherit a request, operation ID or record identity this way.
  const envelope = list
    ? Object.fromEntries(
        Object.entries(source).filter(([name]) =>
          /^(?:service(?:_?(?:name|id))?|mock|simulated|cached|origin)$/i.test(name),
        ),
      )
    : {};
  for (const [n, row] of rows.entries()) {
    if (!isRecord(row)) throw new TableError("format", positions[n]);
    table.versioned ||= versioned(row);
    const cells: TableRow["cells"] = [];
    function add(obj: Record<string, unknown>, parents: string[] = [], outer = false) {
      for (const [key, v] of Object.entries(obj)) {
        const path = [...parents, key];
        const name = path.join(".");
        const original = JSON.stringify(path);
        if (paths.has(name) && paths.get(name) !== original) throw new TableError("header", positions[n]);
        paths.set(name, original);
        let idx = table.columns.findIndex((c) => c.name === name);
        if (idx < 0) {
          if (table.columns.length >= 64) throw new TableError("limit", positions[n]);
          idx = table.columns.push({ ...column(name), envelope: outer }) - 1;
        }
        if (table.columns[idx].blocked) continue;
        if (isRecord(v) && path.length < 4) add(v, path, outer);
        const type: CellType =
          v === null || v === ""
            ? "empty"
            : typeof v === "string"
              ? "text"
              : typeof v === "number"
                ? "number"
                : typeof v === "boolean"
                  ? "boolean"
                  : "nested";
        const value =
          type === "nested" || type === "empty" ? "" : typeof v === "number" ? numbers[v] : String(v);
        if (/[\uD800-\uDFFF]/u.test(value)) throw new TableError("format", positions[n]);
        if (cells[idx] && (cells[idx]?.type !== type || cells[idx]?.value !== value || type === "nested"))
          throw new TableError("header", positions[n]);
        cells[idx] = { type, value };
      }
    }
    add(envelope, [], true);
    add(row);
    table.rows.push({ line: positions[n], cells });
  }
}

export function parseTable(text: string): Table {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes) throw new TableError("limit");
  const raw = text.replace(/^\uFEFF/, "");
  if (!raw.trim() || /[\0\uFFFD\uD800-\uDFFF]/u.test(raw)) throw new TableError("format");
  const table: Table = { format: "csv", columns: [], rows: [], versioned: false };
  if (!/^\s*[[{]/u.test(raw)) csv(table, raw);
  else {
    const paths = new Map<string, string>();
    let valid = true;
    try {
      JSON.parse(raw);
    } catch {
      valid = false;
    }
    table.format = valid ? "json" : "jsonl";
    let line = 1;
    try {
      if (valid) jsonRows(table, raw, 1, false, paths);
      else
        for (const s of raw.split(/\r\n?|\n/)) {
          if (s.trim()) jsonRows(table, s, line, true, paths);
          line++;
        }
    } catch (e) {
      if (e instanceof TableError) throw e;
      throw new TableError("format", line);
    }
  }
  for (const row of table.rows)
    row.cells.forEach((cell, i) => {
      if (!cell || cell.type === "empty") return;
      const col = table.columns[i];
      col.type = col.type === "empty" || col.type === cell.type ? cell.type : "mixed";
    });
  return table;
}
