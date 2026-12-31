import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";

export const serviceBytes = 8 * 1024 * 1024;
export const serviceRows = 8192;
export class ServiceFault extends Error {
  constructor(
    readonly issue: "length" | "format" | "unit" | "profile" | "file",
    readonly line?: number,
  ) {
    super(issue);
  }
}

export type ServiceObject = Record<string, unknown>;
export function isRecord(value: unknown): value is ServiceObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function checkSize(raw: string) {
  if (raw.length > serviceBytes || new TextEncoder().encode(raw).length > serviceBytes)
    throw new ServiceFault("length");
}

// Detailed benchmarks routinely exceed the task editor's 1024-node limit.
// Check decoded keys, including escaped duplicates, before projecting metadata.
function count(value: unknown, depth = 0): number {
  if (depth > 24) throw new ServiceFault("length");
  let fields = 0;
  if (Array.isArray(value)) {
    for (const item of value) fields += count(item, depth + 1);
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) fields += 1 + count(item, depth + 1);
  }
  return fields;
}

export function readObject(raw: string, line?: number): ServiceObject {
  try {
    const value: unknown = JSON.parse(raw);
    if (isRecord(value) && count(value) === countJsonMembers(raw, true)) return value;
  } catch (error) {
    if (error instanceof ServiceFault) throw error;
    // Never include parser excerpts, filenames or raw exception text in errors.
  }
  throw new ServiceFault("format", line);
}
