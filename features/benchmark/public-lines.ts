import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import type { PublicShard } from "./public-catalog";

export type Span = readonly [number, number];

// Offsets belong to one immutable shard. Always hash the complete stream,
// including unselected bytes. Only decode the requested records on a warm draw.
async function* readSpans(path: string, shard: PublicShard, spans?: Span[]) {
  const stream = createReadStream(path);
  const hash = createHash("sha256");
  let position = 0;
  let current = 0;
  for await (const chunk of stream) {
    hash.update(chunk);
    const limit = position + chunk.length;
    if (limit > shard.bytes) throw new Error("Shard changed during sampling.");
    if (!spans) yield chunk;
    else {
      while (current < spans.length && spans[current][0] < limit) {
        const [start, end] = spans[current];
        yield chunk.subarray(Math.max(start - position, 0), end - position);
        if (end > limit) break;
        current++;
      }
    }
    position = limit;
  }
  if (position !== shard.bytes || hash.digest("hex") !== shard.sha256 || (spans && current !== spans.length))
    throw new Error("Shard changed during sampling.");
}

// Preserve BOM bytes and exact separator lengths when computing record
// boundaries. A CSV record can occupy several lines and span UTF-8 chunks.
export async function* publicLines(
  path: string,
  shard: PublicShard,
  cursor: { end: number },
  spans?: Span[],
) {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  let pending = "";
  for await (const chunk of readSpans(path, shard, spans)) {
    const text = pending + decoder.decode(chunk, { stream: true });
    const separator = /\r\n?|\n/g;
    let start = 0;
    for (let match; (match = separator.exec(text));) {
      if (match[0] === "\r" && separator.lastIndex === text.length) break;
      const line = text.slice(start, match.index);
      cursor.end += Buffer.byteLength(line) + match[0].length;
      yield line;
      start = separator.lastIndex;
    }
    pending = text.slice(start);
  }
  pending += decoder.decode();
  if (pending) {
    cursor.end += Buffer.byteLength(pending);
    yield pending.replace(/\r$/, "");
  }
}
