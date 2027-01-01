import type { ChoicePairProps, FairContext, FairAttempt } from "@/features/agent/fair-workflow";
export const key = (n: number) => n.toString(16).padStart(64, "0");
export function attempt(ordinal = 1): FairAttempt {
  return {
    ordinal,
    branches: 1,
    visible: 1,
    status: "success",
    edited: false,
    selected: true,
    clarifications: 0,
  };
}
export function pair(n = 1, mode: FairContext["mode"] = "first", gain = true): ChoicePairProps {
  const token = key(n * 3 + ["first", "equal", "delivery"].indexOf(mode));
  return {
    locale: "en",
    context: {
      caseToken: key(n),
      token,
      baselineToken: key(999),
      candidateToken: key(998),
      sample: false,
      limit: mode === "equal" ? 2 : mode === "first" ? 1 : 0,
      mode,
      comparability: mode === "delivery" ? "unknown" : "same",
      deliveryEligible: mode === "delivery",
      complete: { a: true, b: true },
      attempts: { a: [attempt()], b: [attempt()] },
      risk: { a: false, b: false },
    },
    blind: {
      token,
      outcome: { a: gain ? "fail" : "pass", b: "pass" },
      risk: { a: false, b: false },
      verified: mode !== "delivery",
      deliveryVerified: mode === "delivery",
      disagreement: false,
    },
    effort: {
      token,
      elapsedMs: { a: 12455, b: 32455 },
      humanMs: { a: 7, b: 3 },
      interactions: { a: 1, b: 1 },
      overLimit: { a: false, b: false },
      complete: { a: true, b: true },
    },
  };
}
