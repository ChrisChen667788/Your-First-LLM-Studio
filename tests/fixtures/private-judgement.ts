import { randomUUID } from "node:crypto";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { defaultUpgradePolicy } from "@/features/benchmark/upgrade-report";
import type { UpgradeSession } from "@/features/benchmark/upgrade-session";
import { upgradeReportFixture } from "./upgrade-report";
import { sealRetest } from "./retest-history";

export function privatePilotFixture(n = 2) {
  const { log: pilot, baselineId, candidateId } = upgradeReportFixture(n, true);
  const { log: full } = upgradeReportFixture(5, true);
  const cases = full.personalCaseSnapshot!.map((c, i) => ({
    ...c,
    stratum: "main",
    critical: false,
    sourceGroupId: i === 4 ? "source-0" : c.sourceGroupId,
  }));
  const pack = {
    label: "Private tasks",
    scope: { projectId: "project", lineageId: "worksheet" },
    cases,
  };
  const rules = cases
    .slice(0, n)
    .map((c) => ({
      caseId: c.caseId,
      criterion: "Include the total",
      required: "total",
      forbidden: "tomorrow",
    }));
  const plan = rebuildUpgradePlan({
    input: {
      pack,
      baselineId,
      candidateId,
      rounds: 1,
      mode: "stratified",
      seed: "private-test",
      subset: "holdout",
      holdoutPercent: 100,
      budget: { kind: "calls", calls: 10 },
      judgement: { version: 1, rules },
    },
  });
  const createdAt = "2026-12-27T00:00:00.000Z";
  pilot.runId = randomUUID();
  for (const [i, result] of pilot.results.entries())
    for (const row of result.samples)
      row.outputText = i ? "The total is 100" : "No total";
  const session: UpgradeSession = {
    id: randomUUID(),
    createdAt,
    plan,
    settings: {
      changeKind: "model",
      thinkingMode: "standard",
      contextWindow: 4096,
      maxTokens: 128,
    },
    identities: [
      pilot.results[0].modelIdentity!,
      pilot.results[1].modelIdentity!,
    ],
    policy: defaultUpgradePolicy(),
    votes: [],
    revisions: [],
    jobs: {},
  };
  sealRetest(session);
  session.jobs.pilot = {
    status: "completed",
    pilotManifest: plan.manifestDigest,
    runId: pilot.runId,
    pid: 1,
    startedAt: createdAt,
    pilotTotal: n * 2,
  };
  return { session, pilot, rules, pack };
}
