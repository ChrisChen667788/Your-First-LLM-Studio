/** Session-only aggregate handoff. Do not add text, answer keys, model names or work identifiers. */
export type LocateSeed = {
  sample: boolean;
  issue: "status" | "quantity" | "scope" | "other";
  accepted: number;
  pending: number;
  highRisk: number;
  unmatched: number;
  missingAnswers: number;
  changedSource: boolean;
};
export type TrialDigest = {
  sample: boolean;
  issue: LocateSeed["issue"];
  verdict: "keep" | "candidate" | "review" | "insufficient";
  paired: number;
  wins: number;
  losses: number;
  blocked: number;
  pending: number;
};
