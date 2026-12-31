export type Symptom = "revision" | "missing" | "execution";
export type TriageLine = { turn: number; text: string; groupTokens?: number };
export type Requirement = { role: "goal" | "quantity" | "hold"; text: string; turn: number };
export type IntentReview = {
  accepted: Requirement[];
  uncertain: boolean;
  compression: "unknown" | "lost" | "kept";
};
export type CauseReview = {
  result: "unknown" | "confirmed" | "conflict";
  incomplete: boolean;
  observedReply?: boolean;
  missing: string[];
};
export type TriageContext = {
  locale: string;
  demo: boolean;
  branch: "main" | "alternate" | "unknown";
  turn: number;
  step: number;
  symptom: Symptom;
};
export type IntentProps = TriageContext & {
  restored?: Requirement[];
  restoredUncertain?: boolean;
  lines: TriageLine[];
  onReview: (v: IntentReview) => void;
};
export type CauseProps = TriageContext & {
  lines: TriageLine[];
  sessionId: string;
  turnId: string;
  operationId?: string;
  accepted: Requirement[];
  compression: IntentReview["compression"];
  onReview: (v: CauseReview) => void;
};
export type DraftProps = TriageContext & {
  intent: IntentReview;
  evidence: CauseReview;
  originalInput: string;
  revision: string;
  onSource: (turn: number | "query") => void;
};
