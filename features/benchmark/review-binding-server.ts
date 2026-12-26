import { createHash } from "node:crypto";
import type { UpgradePair, UpgradeVote } from "./upgrade-report";
import { judgePayload, validReviewEvidence } from "./review-calibration";

export function assertReviewBinding(pair: UpgradePair | undefined, vote: UpgradeVote) {
  const binding = vote.check?.binding;
  if (
    !pair ||
    !validReviewEvidence(pair, vote) ||
    (binding && createHash("sha256").update(judgePayload(pair, vote)).digest("hex") !== binding.digest)
  )
    throw Error("答卷、人工评阅或裁判版本不符。 Review or judge binding mismatch.");
}
