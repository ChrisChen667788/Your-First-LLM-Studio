export const sampleLimit = 2_000_000_000;
export const maxLog = 256 * 1024;
export const maxDuration = 120_000;
export const outputLimit = 48;
export const contextLimit = 1024;
export const keepAlive = "2m";

export type Preparation = "directory" | "device" | "artifact";
export type Residency = "absent" | "resident";
export const captureIssues = [
  "cancelled",
  "blocked",
  "changed",
  "interrupted",
  "timeout",
  "busy",
  "expired",
  "disabled",
  "pressure",
  "occupied",
] as const;
export type CaptureIssue = (typeof captureIssues)[number];
export type PostSample = {
  state: Residency | "unknown" | "changed";
  context: number | null;
  shared: boolean | null;
  age: number;
};
export type CaptureEvent =
  | { stage: "directory" | "artifact"; ms: number }
  | { stage: "device"; ms: number; resident: Residency; context?: number | null; session?: string }
  | { stage: "sent" | "headers" | "end" }
  | { stage: "verified"; template?: string | null; beforeAge?: number; post?: PostSample }
  | { stage: "chunk"; data: string }
  | { stage: "error"; issue: CaptureIssue };
