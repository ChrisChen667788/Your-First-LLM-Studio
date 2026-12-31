import type { AppLocale } from "@/lib/i18n";
import type { PersonalJsonRule } from "@/lib/agent/types";
import type { TaskDraft } from "./extraction-draft";

// A worksheet never leaves the page automatically. Only its public projection
// (custom_id + prompt) can be used as a task file.
export type PortableTask = {
  id: string;
  line: number;
  prompt: string;
  draft: TaskDraft;
  rule: PersonalJsonRule;
  expected: string;
};
export type PortablePlan = {
  batch: string;
  locale: AppLocale;
  scenario: string;
  tasks: PortableTask[];
};
export type PortableSide = "A" | "B";
export type ReplyState =
  "complete" | "truncated" | "interrupted" | "tool" | "reasoning" | "empty" | "error" | "invalid";
export type PortableMessage = { role: "user" | "assistant" | "system" | "developer"; content: string };
export type PortableContextData = {
  previous?: string;
  history?: PortableMessage[];
  input?: number;
  cached?: number;
  output?: number;
  reasoning?: number;
  elapsedMs?: number;
  clock?: "request" | "dispatch" | "received";
  load?: "serial" | "parallel";
};
export type PortableReply = {
  source?: number;
  retest?: string;
  association?: "manual" | "matched" | "paired";
  context?: PortableContextData;
  eventIssue?: string;
  differenceAt?: number;
  id: string;
  line: number;
  text: string;
  state: ReplyState;
  mode: "prompt" | "schema" | "json" | "unknown";
  cache: "hit" | "miss" | "unknown";
  responseId?: string;
  runId?: string;
  model?: string;
  template?: string;
  at?: string;
  round: number;
};
export type PortableObservation = {
  side: PortableSide;
  reply: PortableReply;
  verdict: "pass" | "fail" | "pending";
};
export type PortablePair = Record<PortableSide, PortableObservation[]>;
export type PortableStage = { replies: PortableReply[]; unmatched: number; duplicates: number; conflicts: number };
