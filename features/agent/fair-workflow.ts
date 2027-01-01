// Cross-panel data contract. All tokens are opaque local references, not proof of identity.
export type FairSide = "a" | "b";
export type FairSides<T> = Record<FairSide, T>;
export type FairAttempt = {
  ordinal?: number; // Request initiation order, shared by branches
  branches: number;
  visible: number;
  status: "success" | "failed" | "late" | "rejected" | "unknown";
  startMs?: number;
  endMs?: number;
  deliveredMs?: number;
  clarifications: number;
  edited: boolean;
  selected: boolean;
};
export type FairContext = {
  token: string; // SHA-256 of this pair and comparison scope
  caseToken: string; // SHA-256 of original case for deduplication
  baselineToken?: string;
  candidateToken?: string; // SHA-256 of candidate model when known
  sample: boolean;
  mode: "first" | "equal" | "delivery";
  limit: number; // 0 for uncapped delivery
  deliveryEligible?: boolean;
  comparability: "same" | "different" | "unknown";
  complete: FairSides<boolean>; // attempt coverage
  attempts: FairSides<FairAttempt[]>;
  factsChanged?: boolean;
  checkedFailures?: FairSides<number>;
  risk: FairSides<boolean>; // upstream risk, cannot be erased by a downstream stage
};
export type BlindDigest = {
  token: string; // FairContext.token
  outcome: FairSides<"pass" | "fail" | "unknown">;
  risk: FairSides<boolean>;
  disagreement: boolean;
  verified: boolean;
  deliveryVerified?: boolean; // Reviewed deliverable only, never model attribution
};
export type EffortDigest = {
  token: string; // FairContext.token
  complete: FairSides<boolean>;
  elapsedMs: FairSides<number | null>;
  humanMs: FairSides<number | null>;
  interactions: FairSides<number | null>;
  fields?: FairSides<string[]>;
  overLimit: FairSides<boolean | null>;
};
export type BlindPairProps = {
  onModal?: (open: boolean) => void;
  onIdentify?: () => void;
  recognized?: boolean;
  locale: string;
  context: FairContext;
  answers: FairSides<string>;
  models?: FairSides<string>;
  onResult: (digest: BlindDigest | undefined) => void;
};
export type EffortPairProps = {
  locale: string;
  context: FairContext;
  blind?: BlindDigest;
  onResult: (digest: EffortDigest | undefined) => void;
};
export type ChoicePairProps = {
  onStatus?: (value: string) => void;
  locale: string;
  context: FairContext;
  blind?: BlindDigest;
  effort?: EffortDigest;
};
