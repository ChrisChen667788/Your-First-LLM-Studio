import type { Range } from "./crossover-types";
import type { Timing } from "./workload-time";
export type Category = {
  id: string;
  name: string;
  planned: string;
  original: string;
  frequency: Range;
  fixed: boolean;
  critical: boolean;
  parts: number;
  labels?: string[];
};
export type Reason = "privacy" | "unavailable" | "wait" | "habit" | "quality" | "unknown";
export type Route = "direct" | "fallback" | "bypass" | "mixed" | "human" | "unfinished" | "unknown";
export type Job = {
  id: string;
  task: string;
  day: number; // 1..7
  extra: boolean; // unplanned
  result: "planned" | "other" | "human" | "unfinished" | "unknown";
  attempt: "tried" | "skipped" | "mixed" | "unknown";
  eligibility?: "yes" | "no" | "unknown";
  reason?: Reason;
  secondary?: Reason;
  recurrence?: "once" | "repeat" | "unknown";
  outage?: string;
  before?: { stage?: "draft" | "check" | "final"; privacy?: boolean; gap?: number; difficulty?: "easy" | "hard" }; // registered before outcome only
  reuse?: "full" | "part" | "none";
  human?: "edit" | "rewrite" | "restart";
  takeover?: { start?: number; delivered?: number }; // relative seconds, never billed directly
  late?: boolean;
  risk?: boolean; // actual positive/negative if known
  reference?: { source: "paired" | "estimate"; seconds: number };
  costs: Partial<Record<"wait" | "read" | "handoff" | "human" | "redo", number>>; // manual seconds, explicit zeros; timing overrides wait & read
  timing?: Timing;
  remaining?: number; // trusted remaining upper bound seconds (unfinished)
  redoWeek?: number; // 0 or 1 relative
  trial?: boolean; // observation period, separate
};
export function route(j: Job): Route {
  if (j.result === "human" || j.result === "unfinished" || j.result === "unknown") return j.result;
  if (j.attempt === "mixed") return "mixed";
  if (j.result === "planned") return j.attempt === "tried" ? "direct" : "unknown";
  return j.attempt === "skipped" ? "bypass" : j.attempt === "tried" ? "fallback" : "unknown";
}
