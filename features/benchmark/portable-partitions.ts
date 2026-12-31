import { batchBytes, batchLines } from "./personal-json-batch";
import { personalJsonLimit, readLocalDocument, type LocalNode } from "./personal-json-document";

export const partitionLimits = { files: 8, bytes: 4 * 1024 * 1024, rows: 2048 };
export type PartitionFault = "size" | "line" | "json" | "encoding" | "id" | "batch" | "group" | "read";
type Location = { file: number; line: number; start: number; end: number };
export class PartitionError extends Error {
  constructor(
    readonly code: PartitionFault,
    readonly location?: Location,
  ) {
    super(code);
  }
}
type Entry = { raw: string; bytes: number; location: Location; keys: string[]; sensitive: boolean };
export type RequestGroup = { id: string; rows: Entry[]; copies: number; bytes: number };
export type Partition = { groups: RequestGroup[]; bytes: number; rows: number };

const label = (tag?: LocalNode) =>
  tag?.kind === "string" &&
  tag.value &&
  tag.value.length <= 256 &&
  tag.value.trim() === tag.value &&
  !/[\p{Cc}\p{Cf}]/u.test(tag.value)
    ? tag.value
    : undefined;
const credentials =
  /^(?:authentication|authorization|proxy[-_]?authorization|cookie|set[-_]?cookie|password|secret|x[-_]?api[-_]?key|api[-_]?key|access[-_]?token|bearer|refresh[-_]?token|token)$/i;
function sensitive(node: LocalNode): boolean {
  if (node.kind === "string" && /^\s*Bearer\s+\S+/i.test(node.value)) return true;
  for (const [key, item] of node.children) if (credentials.test(key) || sensitive(item)) return true;
  return false;
}

// Byte offsets are relative to the original file. Delimiters and a leading
// UTF-8 BOM are not payload. Do not normalize JSON tokens when saving a part.
export async function readPartitionFiles(files: readonly Blob[], current = () => true) {
  if (
    !files.length ||
    files.length > partitionLimits.files ||
    files.reduce((total, f) => total + f.size, 0) > partitionLimits.bytes
  )
    throw new PartitionError("size");
  const groups = new Map<string, Map<string, Entry>>();
  const copies = new Map<string, number>();
  const tags = new Map<string, string>();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let count = 0;
  for (const [index, file] of files.entries()) {
    if (!current()) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let start = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191 ? 3 : 0;
    if (start === bytes.length) throw new PartitionError("json", { file: index + 1, line: 1, start, end: start });
    let line = 0;
    while (start < bytes.length) {
      if (!current()) return;
      if (++count > partitionLimits.rows) throw new PartitionError("size");
      let end = start;
      while (end < bytes.length && bytes[end] !== 13 && bytes[end] !== 10) end++;
      const location = { file: index + 1, line: ++line, start, end };
      const fail = (code: PartitionFault): never => {
        throw new PartitionError(code, location);
      };
      if (end - start > batchBytes) fail("line");
      let raw: string;
      try {
        raw = decoder.decode(bytes.subarray(start, end));
      } catch {
        return fail("encoding");
      }
      if (raw.length > personalJsonLimit) fail("line");
      const root = readLocalDocument(raw).root;
      if (root?.kind !== "object") return fail("json");
      const keys = root.children;
      const id = label(keys.get("custom_id") ?? keys.get("request_id"));
      if (!id || ["custom_id", "request_id"].some((k) => keys.has(k) && label(keys.get(k)) !== id)) return fail("id");
      for (const k of ["batch", "batch_id", "scope", "side", "round"]) {
        const item = keys.get(k);
        if (!item) continue;
        const name = k === "batch_id" ? "batch" : k;
        const value =
          k === "round"
            ? item.kind === "number" && /^[1-9]\d{0,3}$/.test(item.token)
              ? item.token
              : undefined
            : label(item);
        if (
          !value ||
          (name === "side" && value !== "A" && value !== "B") ||
          (tags.has(name) && tags.get(name) !== value)
        )
          return fail("batch");
        tags.set(name, value);
      }
      const byRow = groups.get(id) ?? new Map<string, Entry>();
      if (byRow.has(raw)) copies.set(id, (copies.get(id) ?? 0) + 1);
      else byRow.set(raw, { raw, bytes: end - start, location, keys: [...keys.keys()], sensitive: sensitive(root) });
      groups.set(id, byRow);
      start = end + (bytes[end] === 13 && bytes[end + 1] === 10 ? 2 : 1);
      if (count % 64 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  if (!current()) return;
  return [...groups.keys()].sort().map((id) => {
    const entries = groups.get(id)!;
    const rows = [...entries.keys()].sort().map((key) => entries.get(key)!);
    return { id, rows, copies: copies.get(id) ?? 0, bytes: rows.reduce((sum, r) => sum + r.bytes, rows.length - 1) };
  });
}

// A request, its failed attempts and all replies are one indivisible unit.
export function planPartitions(groups: readonly RequestGroup[], maxLines = batchLines, maxBytes = batchBytes) {
  if (
    !Number.isSafeInteger(maxLines) ||
    !Number.isSafeInteger(maxBytes) ||
    maxLines < 1 ||
    maxLines > batchLines ||
    maxBytes < 1 ||
    maxBytes > batchBytes
  )
    throw new PartitionError("size");
  const parts: Partition[] = [];
  for (const group of groups) {
    if (group.rows.length > maxLines || group.bytes > maxBytes)
      throw new PartitionError("group", group.rows[0].location);
    let part = parts.at(-1);
    if (!part || part.rows + group.rows.length > maxLines || part.bytes + group.bytes + 1 > maxBytes) {
      part = { groups: [], bytes: 0, rows: 0 };
      parts.push(part);
    }
    part.bytes += group.bytes + (part.groups.length ? 1 : 0);
    part.rows += group.rows.length;
    part.groups.push(group);
  }
  return parts;
}

// Preview and download use one projection. Removing a field such as "error"
// could recast a failed reply as a success, so select whole request groups.
export function partitionCopy(part: Partition, selected: ReadonlySet<string>) {
  const rows = part.groups.filter((g) => selected.has(g.id)).flatMap((g) => g.rows);
  const blocked = rows.some((r) => r.sensitive);
  return {
    rows: rows.length,
    fields: [...new Set(rows.flatMap((r) => r.keys))].sort(),
    blocked,
    text: blocked || !rows.length ? undefined : rows.map((r) => r.raw).join("\n"),
  };
}
