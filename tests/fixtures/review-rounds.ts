import { randomUUID } from "node:crypto";
import { buildUpgradePairs, defaultUpgradePolicy, type UpgradeVote } from "@/features/benchmark/upgrade-report";
import { scoreFrozenFixture, upgradeReportFixture } from "./upgrade-report";

export function reviewRounds(blind: boolean) {
  const input = upgradeReportFixture(blind ? 8 : 4, blind, blind ? 1 : 3);
  const { cases, baselineId, candidateId, log, runs } = input;
  const id = randomUUID(),
    createdAt = "2026-12-26T10:00:00Z";
  const examples = [
    ["The meeting moved from Monday to Friday.", "周会从周一改至周五。", "周会改至周五。"],
    ["The new terms have not been approved.", "新条款已获批准。", "新条款尚未获批。"],
    ["The quote excludes shipping.", "报价不含运费。", "运费另计。"],
    ["Units are priced in euros.", "单价以欧元计。", "标价单位为欧元。"],
    ["The archive is read only.", "归档仅可读取。", "该归档为只读。"],
    ["The next review is in June.", "下次评审在六月。", "六月将再次评审。"],
    ["The draft is due at noon.", "中午前交初稿。", "初稿中午到期。"],
    ["Leave the signed copy here.", "请把签字件留在这里。", "签署后的文件请留在此处。"],
  ];
  for (const [i, c] of cases.entries()) {
    c.critical = i === 0;
    const snapshot = { ...log.personalCaseSnapshot![i], critical: c.critical };
    log.personalCaseSnapshot![i] = snapshot;
    c.prompt = snapshot.prompt = blind
      ? examples[i][0]
      : ["Extract the last confirmed amount", "Check the refund", "Exclude delivery", "Use the invoice total"][
          i
        ];
    if (blind) {
      c.language = {
        input: "en",
        answer: i === 7 ? "zh-Hant" : "zh-Hans",
        rubric: "translation",
        weight: 1,
        format: "plain",
      };
      c.holdout = i >= 4;
      log.results[0].samples[i].outputText = examples[i][1];
      log.results[1].samples[i].outputText = examples[i][2];
    }
  }
  if (!blind) {
    log.results[0].samples[0].passed = false;
    log.results[1].samples[1].passed = false;
    log.results[1].samples[4].latencyMs = 3400;
    log.results[1].samples.pop();
    scoreFrozenFixture(input);
  }
  const rows = cases.map((c) => ({
    ...c,
    partition: c.holdout ? "holdout" : "development",
    source: c.sourceGroupId,
  }));
  const pairs = buildUpgradePairs(input);
  const votes: UpgradeVote[] = blind
    ? [
        {
          pairId: pairs[1].id,
          choice: "skip",
          reason: "",
          check: {
            left: "candidate",
            baseline: "unknown",
            candidate: "unknown",
            evidence: { quote: "", reviewerLanguage: "en", unavailable: "Verify the signed document" },
          },
        },
      ]
    : [];
  const session = {
    id,
    createdAt,
    settings: { changeKind: "model", thinkingMode: "standard", contextWindow: 4096, maxTokens: 128 },
    jobs: { evaluation: { status: "completed", runId: id, startedAt: createdAt, pid: 1 } },
    policy: defaultUpgradePolicy(),
    plan: {
      baselineId,
      candidateId,
      seed: "seed",
      rounds: runs,
      totalCalls: 2 * runs * rows.length,
      sourceCount: rows.length,
      mode: "stratified",
      population: rows,
      selected: rows,
      input: { pack: { label: "fixture", cases: rows }, mode: "stratified" },
    },
    identities: log.results.map((g) => g.modelIdentity),
    revisions: [],
    votes,
  };
  return { session, evaluation: log, pilot: null, progress: null };
}
