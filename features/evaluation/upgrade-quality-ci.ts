import { createHash } from "node:crypto";
import { dispatchManifest } from "@/features/benchmark/upgrade-planner";
import { upgradeAccounting, type ScenarioAccounting } from "@/features/benchmark/upgrade-accounting";
import { buildUpgradePairs, buildUpgradeReport, type UpgradeScenarioReport } from "@/features/benchmark/upgrade-report";
import { reportInput } from "@/features/benchmark/upgrade-session";
import { hasUpgrade, readUpgrade, upgradeId } from "@/features/benchmark/upgrade-store";

type GateStatus = "pass" | "hold";

export type UpgradeQualityReceipt = {
  upgradeId: string;
  manifestVerified: boolean;
  accounting: ScenarioAccounting[];
  status: GateStatus;
  scenarios: Array<
    Pick<UpgradeScenarioReport, "scenario" | "verdict" | "sources" | "pairs" | "scoredPairs" |
      "score" | "interval" | "decidingIds"> &
    Required<Pick<UpgradeScenarioReport, "scope" | "plannedCalls" | "successfulCalls" | "strictPasses">> &
    { status: GateStatus }
  >;
};

export class UpgradeVerificationError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) {
    super(message);
  }
}

// Reuse the report's source-level calculation. A seed or an extra generation
// is another observation of the same task, never a new independent source.
export function verifyUpgradeQuality(value: unknown): UpgradeQualityReceipt {
  let id: string;
  try {
    id = upgradeId(value);
  } catch {
    throw new UpgradeVerificationError(400, "无效的比较记录编号。");
  }
  if (!hasUpgrade(id)) throw new UpgradeVerificationError(404, "找不到这次比较记录。");
  const { session, evaluation } = readUpgrade(id);
  const job = session.jobs.evaluation;
  if (job?.status !== "completed" || !evaluation || (evaluation.runId ?? evaluation.id) !== job.runId) {
    throw new UpgradeVerificationError(409, "请先完成正式评测并确认原答仍可读取。");
  }
  const { plan, settings, policy, identities, votes } = session;
  const manifestVerified = plan.manifestDigest !== undefined;
  if (manifestVerified) {
    const digest = createHash("sha256")
      .update(dispatchManifest(plan, settings, policy, identities.map(item => item.variantKey)))
      .digest("hex");
    if (digest !== plan.manifestDigest) throw new UpgradeVerificationError(409, "冻结清单已变化，请核对原始记录。");
  }
  const input = reportInput(session, evaluation);
  const report = buildUpgradeReport(input, policy, votes);
  const accounting = upgradeAccounting(buildUpgradePairs(input), report);
  const scenarios: UpgradeQualityReceipt["scenarios"] = report.scenarios.map((row, i) => {
    const { scenario, verdict, sources, pairs, scoredPairs, score, interval, decidingIds,
      scope, plannedCalls, successfulCalls, strictPasses } = row;
    if (!scope || plannedCalls === undefined || successfulCalls === undefined || !strictPasses) {
      throw new UpgradeVerificationError(409, "无法核对原始判定范围和分母。");
    }
    const { baseline, candidate } = accounting[i];
    if (plannedCalls !== baseline.planned + candidate.planned ||
        row.calls !== baseline.attempted + candidate.attempted ||
        strictPasses.plannedPerSide !== baseline.rulePlanned || baseline.rulePlanned !== candidate.rulePlanned ||
        strictPasses.baseline !== baseline.strictPassed || strictPasses.candidate !== candidate.strictPassed) {
      throw new UpgradeVerificationError(409, "报告与派发、重试或规则题记录不一致。");
    }
    return {
      scenario, verdict, sources, pairs, scoredPairs, score, interval, decidingIds,
      scope, plannedCalls, successfulCalls, strictPasses,
      status: manifestVerified && scope === "confirmation" && verdict === "replace" ? "pass" : "hold",
    };
  });
  // A pack recommendation is descriptive, even if all of its examples pass.
  // This read-only check must not create a legacy multi-seed approval record.
  const pass = scenarios.length > 0 && scenarios.every(row => row.status === "pass");
  return { upgradeId: id, manifestVerified, accounting, status: pass ? "pass" : "hold", scenarios };
}
