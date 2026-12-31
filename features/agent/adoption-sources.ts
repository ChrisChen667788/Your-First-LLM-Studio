import type { Source } from "./adoption-types";
import { readChat, readOllama, visible, type Parsed, type Draft } from "./adoption-sources-chat";
import { readPrompt, readBatch, readColumns } from "./adoption-sources-batch";
import { readObject, isRecord, type ServiceObject } from "@/features/benchmark/portable-service-parser";
export { isPreference } from "./adoption-sources-preference";
export type Choice = Source & Pick<Draft, "stop" | "edit">;
export type Preview = { kind: Source["origin"]; rows: Choice[]; hidden: number; thoughts: number; tools: number };
export async function sourceDigest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, "0")).join("");
}
async function parse(raw: string): Promise<Parsed> {
  if (/^(?:\{|\[\s*\{)/.test(raw)) {
    let items: ServiceObject[];
    try {
      const obj = readObject('{"items":' + raw + "}");
      const list = Array.isArray(obj.items) ? obj.items : [obj.items];
      if (Object.keys(obj).length !== 1 || !list.length || !list.every(isRecord)) throw Error("input");
      items = list;
    } catch {
      items = raw
        .split(/\r?\n/)
        .filter((s) => s.trim())
        .map((s) => readObject(s));
    }
    const root = items[0];
    if ("done" in root) return readOllama(items);
    if ("results" in root || "testIdx" in root) return readPrompt(items);
    if ("custom_id" in root || "request_id" in root)
      return readBatch(items.map((v) => JSON.stringify(v)).join("\n"));
    throw Error("input");
  }
  if (/(^|,)"?testIdx"?(?:,|$)/.test(raw.split("\n", 1)[0])) return readColumns(raw);
  return readChat(raw);
}
export async function readSources(input: string): Promise<Preview> {
  if (input.length > 1048576) throw Error("limit");
  const raw = input.replace(/^\uFEFF/, "").trim();
  if (
    !raw ||
    raw.includes("\0") ||
    raw.includes("\uFFFD") ||
    new TextEncoder().encode(raw).length > 1048576 ||
    raw.split("\n").length > 8192
  )
    throw Error("limit");
  const d = await parse(raw);
  if (d.rows.length > 512) throw Error("limit");
  const report: Preview = {
    kind: d.kind,
    rows: [],
    hidden: d.hidden ?? 0,
    thoughts: d.thoughts ?? 0,
    tools: d.tools ?? 0,
  };
  const document = await sourceDigest(raw);
  for (const [i, r] of d.rows.entries()) {
    const stripped = visible(r.text);
    report.hidden += stripped.hidden;
    report.thoughts += stripped.thoughts;
    report.tools += stripped.tools;
    if (!stripped.text && r.complete) continue;
    report.rows.push({
      ...r,
      text: stripped.text,
      complete: r.complete && !!stripped.text,
      event: r.event ? await sourceDigest(r.event) : undefined,
      id: await sourceDigest(document + "#" + i),
    });
  }
  return report;
}
export type Overlap = "conflict" | "prefix" | "copy" | "new";
export function overlap(row: Source, existing: Source[]): Overlap {
  if (existing.some((e) => e.id === row.id || (row.event && row.event === e.event))) return "conflict";
  if (existing.some((e) => e.text === row.text)) return "copy";
  const shared = (a: string, b: string) => Math.min(a.length, b.length) >= 8 && a.slice(0, 8) === b.slice(0, 8);
  return existing.some((e) => shared(e.text, row.text)) ? "prefix" : "new";
}
