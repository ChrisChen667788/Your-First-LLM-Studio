import type { TraceProblem, TraceKind } from "./tool-trace-types";
export type RecheckCall = {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  line: number;
  message: number;
  argsLine?: number;
  endLine?: number;
  resultLine?: number;
  resultMessage?: number;
  session?: string;
  state: "missing" | "returned" | "failed" | "ambiguous" | "conflict";
  result?: unknown;
  duplicates?: number;
};
export type RecheckTrace = {
  kind: TraceKind | "responses" | "lmstudio" | "messages" | "unknown";
  problem?: TraceProblem;
  line: number;
  calls: RecheckCall[];
  final?: string;
  text: boolean;
  unmatched?: number;
  model?: string;
};
export type ReviewSource = {
  trace: RecheckTrace;
  digest: string;
  raw: string;
  // Computed on the original names before any per-review alias translation.
  policyIssue?: "disabled" | "required" | "named" | "undeclared";
};
export type ReviewGrade = {
  verdict: "pass" | "fail" | "unknown";
  critical: boolean;
  paths: string[];
};
export type ReviewPair = Partial<Record<"A" | "B", ReviewSource>>;
export type ReviewGrades = Partial<Record<"A" | "B", ReviewGrade>>;
