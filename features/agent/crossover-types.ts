// Times in seconds. A frequency represents opportunities per week, not model calls.
export type Range = [number, number];
export type Plan = "keep" | "all" | "some";
export type Side = "A" | "B" | "C";
export type Risk = "proposal" | "executed" | "unresolved" | "unsupported";
export type Task = {
  id: string;
  name: string;
  baseline: string;
  required: string[];
  frequency: Range;
  observed: number;
  days: Record<string, number>; // observed counts by selected day
  coverage: "observed" | "estimate" | "missing";
  fixed: boolean; // cannot leave current model
  critical: boolean; // requires verified evidence even if rarely used
  forbidden: Risk[];
  incident?: boolean;
  recordedMissing?: string[];
};
export type Performance = {
  wait?: Range; // per job, incremental switching excluded
  review?: Range; // personal active effort
  correction?: Range; // 0..1 incidence of minor errors
  risks: Risk[];
  missing: string[]; // required deliverables not met
  delivered: "yes" | "late" | "unknown"; // full job on time
  source: "record" | "estimate" | "missing" | "sample";
  count: number; // sample composition only
};
export type Match = {
  id: string; // Task.id
  a: Performance;
  b: Performance;
  cause: "context" | "model" | "unknown" | "none";
};
export type Overhead = {
  extra?: Range; // additional non-overlapping foreground waits per week
  switches?: number;
  space: "measured" | "estimate" | "unknown" | "insufficient";
  source: "record" | "estimate" | "missing" | "sample";
  late?: number;
  incomplete?: boolean;
};
export type Week = {
  partialOnly?: boolean; // C is only under consideration for the selected category
  tasks: Task[];
  matches: Match[];
  selected: string; // category for partial replacement
  overhead: Record<Plan, Overhead>;
  setup: number; // one-time seconds
  weeks: number;
  minimum: number; // total minimum net seconds over the horizon
  maxReviews: number; // weekly
};
export type WorkProps = {
  locale: string;
  tasks: Task[];
  locked: boolean;
  onChange: (tasks: Task[], valid: boolean) => void;
};
export type TimelineProps = {
  allowSample?: boolean;
  locale: string;
  tasks: Task[];
  selected: string;
  candidate?: string;
  onChange: (result: Overhead | undefined) => void; // only for partial replacement
};
