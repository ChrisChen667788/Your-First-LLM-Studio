import { createHash, randomUUID } from "node:crypto";
import { dispatchManifest, rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture, scoreFrozenFixture } from "./upgrade-report";

export function sealRetest(session: UpgradeSession) {
  session.plan.manifestDigest = createHash("sha256").update(
    dispatchManifest(session.plan, session.settings, session.policy, session.identities.map(row => row.variantKey)),
  ).digest("hex");
}

export function retestFixture(size = 6, blind = false, rounds = 2, oldRounds = rounds) {
  function comparison(count: number, prior?: UpgradeSession) {
    const input = upgradeReportFixture(size, blind, count);
    const { log, baselineId, candidateId } = input;
    log.id = randomUUID();
    log.runId = randomUUID();
    for (const [i, sample] of log.results[1].samples.entries()) {
      const index = Math.floor(i / count);
      sample.passed = prior ? index !== 1 && index !== 2 && !(index === 4 && i % count === 0)
        : index !== 0 && index !== 2;
    }
    scoreFrozenFixture(input);
    const scope = { projectId: "invoices", lineageId: "monthly" };
    const cases = log.personalCaseSnapshot!.map((row, index) => ({
      ...input.cases[index], ...row, stratum: "samples", critical: true,
    }));
    const plan = rebuildUpgradePlan({ input: {
      pack: { label: "Invoices", scope, cases }, baselineId, candidateId, rounds: count,
      mode: "stratified", seed: "fixture", holdoutPercent: 0, subset: "all",
      ...(prior ? { reuseOf: { id: prior.id, runId: prior.jobs.evaluation!.runId } } : {}),
      budget: { kind: "calls", calls: size * count * 2 },
    } }, prior ? cases.map((item, i) => ({ id: String(i), active: true, item, scope })) : []);
    const createdAt = "2026-12-27T00:00:00.000Z";
    const session: UpgradeSession = {
      id: randomUUID(), createdAt, plan,
      settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
      jobs: { evaluation: { status: "completed", runId: log.runId, startedAt: createdAt, pid: 1 } },
      policy: defaultUpgradePolicy(), identities: [log.results[0].modelIdentity!, log.results[1].modelIdentity!],
      revisions: [], votes: [],
    };
    sealRetest(session);
    return { session, log };
  }
  const prior = comparison(oldRounds);
  return { prior, next: comparison(rounds, prior.session) };
}
