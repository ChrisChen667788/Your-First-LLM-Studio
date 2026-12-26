import { hash } from "node:crypto";

type Row = { key: string; group: string; subject: string };
type Ranked = { key: string; rank: string };

// v1 has already shipped. Preserve its byte-for-byte ranking when a user
// changes languages or upgrades. MMMLU keys are their own source groups.
function best(rows: Row[], count: number, seed: string): string[] {
  const top: Ranked[] = [];
  const prefix = "[" + JSON.stringify(seed) + ",";
  for (const { key } of rows) {
    const rank = hash("sha256", prefix + JSON.stringify(key) + "]", "hex").slice(0, 32);
    if (top.length === count && rank >= top[count - 1].rank) continue;
    let lo = 0, hi = top.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (top[mid].rank <= rank) lo = mid + 1;
      else hi = mid;
    }
    top.splice(lo, 0, { key, rank });
    if (top.length > count) top.pop();
  }
  return top.map(entry => entry.key);
}

// Rank eligible subjects separately from questions. Distribute one slot to
// each non-empty subject per pass, even when a small subject runs out.
export function drawKnowledge(pool: Row[], count: number, seed: string, balanced: boolean) {
  if (!balanced) return best(pool, count, seed);
  const buckets = new Map<string, Row[]>();
  for (const row of pool) {
    const bucket = buckets.get(row.subject);
    if (bucket) bucket.push(row);
    else buckets.set(row.subject, [row]);
  }
  const ordered = [...buckets.keys()].map(topic => ({
    topic, rank: hash("sha256", JSON.stringify(["subjects-v1", seed, topic]), "hex"),
  })).sort((a, b) => a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0);
  const slots: string[] = [];
  const sizes = new Map<string, number>();
  for (let pass = 0; slots.length < count; pass++) {
    const previous = slots.length;
    for (const { topic } of ordered) {
      if (pass >= buckets.get(topic)!.length) continue;
      slots.push(topic);
      sizes.set(topic, pass + 1);
      if (slots.length === count) break;
    }
    if (previous === slots.length) throw Error("Insufficient subjects.");
  }
  const ranked = new Map<string, string[]>();
  for (const [topic, size] of sizes) ranked.set(topic, best(buckets.get(topic)!, size, seed).reverse());
  return slots.map(topic => ranked.get(topic)!.pop()!);
}
