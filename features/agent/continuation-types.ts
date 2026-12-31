import type { TriageContext, TriageLine, IntentReview, CauseReview } from "./triage-types";
export type Criterion = "quantity" | "hold" | "claim";
export type StudyContext = TriageContext & {
  lines: TriageLine[];
  intent: IntentReview;
  evidence: CauseReview;
  sessionId: string;
  turnId: string;
  decision: "reply" | "proposal";
  criteria: Criterion[];
};
export type Message = {
  role: "user" | "assistant" | "system" | "tool" | "document";
  content: string;
  group?: string;
};
export type Expected = {
  quantity?: string;
  hold?: string;
  criteria: Criterion[];
  locale: string;
  knownSuccess?: boolean;
  decision?: "reply" | "proposal";
  quantityField?: string;
};
export type InputPick = { turn: number; position: number; mode: string };
export type InputPair = {
  original: Message[];
  variant: Message[];
  pick: InputPick;
  // verified = supplied historical input evidence. artificial controls remain labelled.
  provenance?: string;
  verified: boolean;
  controlled: boolean;
  blocked: boolean;
  expected: [Expected, Expected];
  artificial: boolean;
};
export type ModelConfig = { model: string; window: number; reserve: number; fingerprint: string };
export type ConfigReview = {
  sides: [ModelConfig, ModelConfig];
  level: "model" | "bundle" | "unknown" | "blocked";
  // True only for an explicit locally supported configuration.
  runnable: boolean;
};
export type Proposal = { name: string; arguments: Record<string, unknown>; kind: "read" | "write" | "unknown" };
export type Answer = {
  text: string;
  proposal?: Proposal;
  reasoning?: string;
  truncated?: boolean;
};
export type Mark = "pass" | "fail" | "unknown" | "clarify";
export type Scores = Record<Criterion, Mark>;
