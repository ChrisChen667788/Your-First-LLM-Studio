import { addColumn, maxRows, roleOf, scan, type Row } from "./locate-engine-read";
import type { LocateCell, LocatePage, LocateRole } from "./locate-engine-types";

const escapeName = (name: string) =>
  /^[A-Za-z_]\w*$/u.test(name) ? "." + name : "[" + JSON.stringify(name) + "]";

// Read tokens, never a parsed object. JSON.parse on the entire document would discard
// duplicate keys, collapse large numbers, and make raw field positions irrecoverable.
export function readJSON(page: LocatePage) {
  const out = scan();
  const raw = page.text;
  const string = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/uy;
  const value = /true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/uy;
  let i = 0;
  let tokens = 0;
  function skip() {
    while (i < raw.length && /[\x20\t\n\r]/u.test(raw[i])) i++;
  }
  function accept(c: string) {
    skip();
    if (raw[i] !== c) return false;
    i++;
    return true;
  }
  function token(pattern: RegExp) {
    pattern.lastIndex = i;
    const m = pattern.exec(raw);
    if (!m) throw Error("token");
    i += m[0].length;
    return m[0];
  }
  function add(row: Row) {
    if (out.rows.length >= maxRows) throw Error("row limit");
    out.rows.push(row);
  }
  function node(depth: number, path: string, schema: string, role: LocateRole) {
    if (depth > 40 || ++tokens > 16000 || schema.length > 1600) throw Error("limit");
    skip();
    const start = i;
    if (accept("[")) {
      let n = 0;
      if (accept("]")) return;
      do {
        const item = path + "[" + n + "]";
        n++;
        const primitive = node(depth + 1, item, schema + "[*]", role);
        if (primitive) add({ ...primitive, heading: item, path: item, role, cells: [], partial: true });
      } while (accept(","));
      if (!accept("]")) throw Error("array");
    } else if (accept("{")) {
      const cells: LocateCell[] = [];
      const keys = new Map<string, number>();
      let duplicate = false;
      const row: Row = { start, end: i, heading: path, path, role, cells };
      let composed = false;
      // Keep previously parsed fields visible on a truncated last row. Mark the
      // whole document incomplete so no bulk confirmation is offered.
      try {
        if (!accept("}")) {
          let comma = i;
          do {
            skip();
            const keyStart = i;
            const name: string = JSON.parse(token(string));
            if (name.length > 400) throw Error("key limit");
            const repeated = keys.get(name);
            if (repeated !== undefined) duplicate = true;
            keys.set(name, out.rows.length);
            if (!accept(":")) throw Error("separator");
            const suffix = escapeName(name);
            const address = path + suffix;
            const label = schema + suffix;
            const primitive = node(depth + 1, address, label, roleOf(name, role));
            if (primitive) {
              const id = JSON.stringify([page.id, label]);
              const col = addColumn(out, page, id, label, name, repeated !== undefined);
              cells.push({
                ...primitive,
                column: col.id,
                path: address,
                text: raw.slice(primitive.start, primitive.end),
              });
              skip();
              const last = raw[i] !== ",";
              out.spans.get(id)!.push({
                start: last && raw[comma] === "," ? comma : keyStart,
                end: last ? i : i + 1,
              });
            } else composed = true;
            if (repeated !== undefined)
              for (let index = repeated; index < out.rows.length; index++) out.rows[index].duplicate = true;
            skip();
            comma = i;
          } while (accept(","));
          if (!accept("}")) throw Error("object");
        }
      } finally {
        row.end = i;
        row.duplicate = duplicate;
        if (cells.length || (!composed && i > start + 1)) add(row);
      }
    } else {
      token(raw[i] === '"' ? string : value);
      return { start, end: i };
    }
  }
  try {
    const root = node(0, "$", "$", page.role ?? "unknown");
    if (root)
      add({ ...root, path: "$", heading: "$", role: page.role ?? "unknown", cells: [], partial: true });
    skip();
    out.truncated = i !== raw.length;
  } catch {
    out.truncated = true;
  }
  return out;
}
