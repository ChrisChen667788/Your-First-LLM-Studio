import { parseAdapter } from "./reconcile-adapter";
import { parseTable, guessTableKind, type Table } from "./reconcile-table";
import { readObject } from "./portable-service-parser";
import { sampleFormat, verifyExample, type Example } from "./reconcile-sample";
import type { Material } from "./reconcile-types";

export type Intake = { data?: Material; table?: Table; kind?: "host" | "query"; example?: Example };
export const maxBytes = 2 * 1024 * 1024;
export function guardFile(file: Pick<File, "name" | "size">) {
  if (file.size <= 0 || file.size > maxBytes || !/[.](?:log|txt|csv|json|jsonl|ndjson|sse)$/i.test(file.name))
    throw Error("file");
}
// A workspace write is a host report. A second, read-only inventory can
// corroborate file contents. Neither proves an external transaction count.
function fileObservation(raw: string): Material | undefined {
  let v: Record<string, unknown>;
  try {
    v = readObject(raw);
  } catch {
    return;
  }
  if (typeof v.path !== "string" || !v.path || v.path.length > 4096) return;
  const write =
    v.status === "written" &&
    v.destination === "workspace" &&
    v.verified === true &&
    typeof v.operationId === "string" &&
    v.operationId.length > 0;
  const hash = write ? v.afterHash : v.sha;
  if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return;
  if (
    !write &&
    (!Number.isSafeInteger(v.bytes) ||
      Number(v.bytes) < 0 ||
      Object.keys(v).some((k) => !["path", "sha", "lf", "bytes"].includes(k)))
  )
    return;
  const fileProof = JSON.stringify([v.path, hash]);
  return write
    ? { kind: "host", rows: [{ line: 1, stage: "returned", operationId: v.operationId as string, fileProof }] }
    : { kind: "query", rows: [{ line: 1, stage: "query", fileProof }] };
}
export function decodeMaterial(input: string): Intake {
  if (new TextEncoder().encode(input).length > maxBytes || input.includes("\0")) throw Error("file");
  const raw = input.replace(/^\uFEFF/, "");
  const lines = raw.split(/\r?\n/);
  if (lines.length > 8192 || lines.some((s) => s.length > 262144 || new TextEncoder().encode(s).length > 262144))
    throw Error("file");
  if (raw.includes(sampleFormat)) return { example: verifyExample(raw) };
  const data = fileObservation(raw) ?? parseAdapter(raw);
  if (data) {
    if (!data.rows.length || data.rows.length > 2048) throw Error("format");
    return { data };
  }
  const table = parseTable(raw);
  return { table, kind: guessTableKind(table) };
}
export function readLocal(file: File, signal: AbortSignal) {
  guardFile(file);
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    function stop() {
      reader.abort();
      reject(Error("cancel"));
    }
    if (signal.aborted) {
      stop();
      return;
    }
    signal.addEventListener("abort", stop, { once: true });
    reader.onloadend = () => signal.removeEventListener("abort", stop);
    reader.onerror = () => reject(Error("file"));
    reader.onload = () => {
      try {
        resolve(new TextDecoder("utf-8", { fatal: true }).decode(reader.result as ArrayBuffer));
      } catch {
        reject(Error("format"));
      }
    };
    reader.readAsArrayBuffer(file);
  });
}
