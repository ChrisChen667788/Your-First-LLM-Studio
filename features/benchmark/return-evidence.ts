import { z } from "zod";
import { dispatchManifest } from "./upgrade-planner";
import { buildUpgradePairs, buildUpgradeReport, type UpgradePair } from "./upgrade-report";
import { reportInput, type UpgradeDetail, type UpgradeSession } from "./upgrade-session";
import { receiptSchema, type FirstUseReceipt } from "./first-use";
import { isClippedAnswer } from "./answer-completeness";
import { BENCHMARK_OUTPUT_LIMIT, rescorePersonalAnswer } from "@/lib/agent/benchmark-personal-json";
import type { AgentBenchmarkSample, BenchmarkPersonalCase } from "@/lib/agent/types";

import { returnTaskKey, isPrivateReturnTask } from "./return-material";

export const markerKey = "studio.local-return.v1";
const fingerprint = z.string().regex(/^[a-f0-9]{64}$/);
const first = receiptSchema.refine((r) => r.attempt === "first" && r.seconds.length >= 4);
const runSchema = z
  .strictObject({
    report: fingerprint,
    job: fingerprint,
    log: fingerprint,
    current: fingerprint,
    candidate: fingerprint,
    pack: fingerprint,
    scope: fingerprint.optional(),
  })
  .refine((run) => run.current !== run.candidate);
const count = z.number().int().min(0).max(256);
const coverage = z
  .strictObject({
    privateCommon: count,
    required: count,
    covered: count,
  })
  .refine((r) => r.covered <= r.required);
const pairSchema = z
  .strictObject({
    before: runSchema,
    after: runSchema,
    common: z.number().int().positive().max(256),
    coverage: coverage.optional(),
  })
  .refine(
    ({ before, after, common, coverage }) =>
      before.report !== after.report &&
      before.job !== after.job &&
      before.log !== after.log &&
      before.scope === after.scope &&
      !!before.scope === !!coverage &&
      (coverage ? coverage.privateCommon > 0 && coverage.privateCommon <= common : before.pack === after.pack) &&
      before.candidate !== after.candidate &&
      before.current !== after.candidate,
  );
const markerSchema = z
  .strictObject({
    salt: z.string().uuid(),
    first,
    original: runSchema,
    tasks: z.array(fingerprint).min(1).max(256),
    next: z
      .strictObject({
        report: fingerprint,
        manifest: fingerprint,
        relation: z.enum(["original", "revision"]).optional(),
      })
      .optional(),
    pair: pairSchema.optional(),
  })
  .refine(
    (m) =>
      !m.pair ||
      (m.next?.report === m.pair.after.report &&
        JSON.stringify(m.original) === JSON.stringify(m.pair.before) &&
        m.pair.common <= m.tasks.length),
  );
const linkFields = {
  first,
  pair: pairSchema,
  result: z.enum(["self", "reminded", "assisted"]).nullable(),
  checksum: fingerprint,
};
const consent = z.strictObject({ final: z.literal(true), sample: z.boolean() });
const linkedSchema = z
  .discriminatedUnion("schema", [
    z.strictObject({ schema: z.literal("studio.follow-up.v2"), ...linkFields }),
    z.strictObject({ schema: z.literal("studio.follow-up.v4"), ...linkFields, decision: consent.optional() }),
  ])
  .refine((r) =>
    r.schema === "studio.follow-up.v2"
      ? !r.pair.coverage
      : !!r.pair.coverage && (!r.decision || r.pair.coverage.privateCommon > 0),
  );
export type ReturnMarker = z.infer<typeof markerSchema>;
export type LinkedRecord = z.infer<typeof linkedSchema>;

function digest(value: unknown) {
  return sha256(JSON.stringify(value));
}
async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function readMarker(storage: Storage): ReturnMarker | null {
  const text = storage.getItem(markerKey);
  return text === null ? null : markerSchema.parse(JSON.parse(text));
}

async function material(session: UpgradeSession, salt: string, legacy: boolean) {
  const { scope, cases } = session.plan.input.pack;
  if (!scope || !session.plan.manifestDigest) throw Error();
  if (!legacy) {
    const series = await digest([salt, scope.projectId, scope.lineageId]);
    return { scope: series, pack: await digest([salt, series, cases.map(returnTaskKey)]) };
  }
  // Original v1 markers can establish the original pack only. Never infer private coverage.
  return {
    pack: await digest([
      salt,
      scope.projectId,
      scope.lineageId,
      cases.map((row) => [
        row.caseId,
        row.sourceGroupId,
        row.scenario,
        row.prompt,
        row.jsonRule ?? row.choiceRule ?? null,
      ]),
    ]),
  };
}

function artifact(sample?: AgentBenchmarkSample) {
  const ev = sample?.runtimeEvidence;
  if (
    sample?.dispatched !== true ||
    sample.resumedFromCheckpoint ||
    isClippedAnswer(sample) ||
    (sample.outputTruncated !== false && (sample.outputText?.length ?? 0) >= BENCHMARK_OUTPUT_LIMIT) ||
    !sample.outputText?.trim() ||
    !ev?.actualArtifactRevision?.trim() ||
    !ev.actualModel?.trim() ||
    !!ev.actualAdapterId !== !!ev.actualAdapterDigest?.trim()
  )
    return null;
  return [ev.actualArtifactRevision, ev.actualAdapterDigest ?? null];
}

function judgeable(pair: UpgradePair, original: BenchmarkPersonalCase & { itemId: string }) {
  if (pair.preference) return pair.canVote;
  return [pair.baseline, pair.candidate].every((answer) => {
    const score = answer?.evaluation;
    if (!answer || !score || score.status !== "scored" || typeof answer.passed !== "boolean") return false;
    if (pair.choiceRule) return true; // Already replayed in buildUpgradePairs.
    if (!original.jsonRule || score.configId !== original.itemId) return false;
    const replay = rescorePersonalAnswer(answer, original.jsonRule, score.configId);
    return (
      replay.passed === answer.passed &&
      replay.evaluation?.evaluatorId === score.evaluatorId &&
      replay.evaluation.evaluatorVersion === score.evaluatorVersion
    );
  });
}

async function completed(detail: UpgradeDetail, salt: string, legacy = false) {
  const { session, evaluation: log } = detail;
  const job = session.jobs.evaluation;
  if (
    !log?.ok ||
    !log.id ||
    !log.runId ||
    !session.id ||
    job?.status !== "completed" ||
    job.runId !== log.runId ||
    !session.plan.input.pack.scope ||
    !session.plan.manifestDigest
  )
    return null;
  const frozen = dispatchManifest(
    session.plan,
    session.settings,
    session.policy,
    session.identities.map((t) => t.variantKey),
  );
  if ((await sha256(frozen)) !== session.plan.manifestDigest) return null;
  const snapshots = new Map(log.personalCaseSnapshot?.map((row) => [row.caseId, row]));
  const tasks = new Map<string, { privateTask: boolean; scenario: string }>();
  const measured = new Set<string>();
  const old = new Set(session.plan.input.regressionIds);
  for (const row of session.plan.selected) if (row.regressionId) old.add(row.regressionId);
  const coveredRounds = new Map<string, number>();
  let models: [(string | null)[], (string | null)[]] | null = null;
  for (const p of buildUpgradePairs(reportInput(session, log))) {
    if (!p.baselineVerified || !p.candidateVerified) continue;
    if (!legacy && p.problems.length) continue;
    const original = snapshots.get(p.caseId);
    if (!original || returnTaskKey(p) !== returnTaskKey(original)) continue;
    const current = artifact(p.baseline);
    const candidate = artifact(p.candidate);
    if (!current || !candidate) continue;
    if (models && JSON.stringify(models) !== JSON.stringify([current, candidate])) return null;
    models = [current, candidate];
    const task = legacy ? JSON.stringify([p.sourceGroupId, p.scenario, p.prompt]) : returnTaskKey(p);
    tasks.set(task, { privateTask: !legacy && isPrivateReturnTask(p), scenario: p.scenario });
    measured.add(p.id);
    if (p.regressionId && !p.problems.length && judgeable(p, original))
      coveredRounds.set(p.regressionId, (coveredRounds.get(p.regressionId) ?? 0) + 1);
  }
  if (!models || !tasks.size || tasks.size > 256) return null;
  const [left, right] = models;
  const [report, jobId, logId, current, candidate, pack, ids] = await Promise.all([
    digest(["report", session.id]),
    digest(["job", log.runId]),
    digest(["log", log.id]),
    digest([salt, left]),
    digest([salt, right]),
    material(session, salt, legacy),
    Promise.all([...tasks.keys()].map((row) => digest([salt, row]))),
  ]);
  if (current === candidate) return null;
  const details = [...tasks.values()];
  const required = old.size;
  const covered = [...old].filter((id) => coveredRounds.get(id) === session.plan.rounds).length;
  return {
    run: { report, job: jobId, log: logId, current, candidate, ...pack },
    tasks: ids,
    details,
    measured,
    required,
    covered,
  };
}

// Only after explicit consent. Never persist names, prompts, paths, endpoints or answers.
export async function rememberComparison(storage: Storage, receipt: FirstUseReceipt, detail: UpgradeDetail) {
  const salt = crypto.randomUUID();
  const source = await completed(detail, salt);
  if (!source || !source.details.some((task) => task.privateTask) || !first.safeParse(receipt).success)
    throw Error("请选择已完成的首次评测，至少需要一道有来源组的个人任务和两份可核对的实测回答。");
  if (storage.getItem(markerKey) !== null) throw Error("已有首次记录，请先清除。");
  const marker = markerSchema.parse({ salt, first: receipt, original: source.run, tasks: source.tasks });
  storage.setItem(markerKey, JSON.stringify(marker));
  return marker;
}

// A fresh plan can only be linked through the reuse action on the original report.
// Reserving this link does not count as inference and never dispatches a request.
export async function linkComparison(storage: Storage, prior: UpgradeSession, next: UpgradeSession) {
  const text = storage.getItem(markerKey);
  if (!text) return false;
  const marker = markerSchema.parse(JSON.parse(text));
  const { original } = marker;
  const { reuseOf, supplementOf } = next.plan.input;
  if (
    marker.pair ||
    prior.jobs.evaluation?.status !== "completed" ||
    prior.id === next.id ||
    supplementOf ||
    (reuseOf && (reuseOf.id !== prior.id || reuseOf.runId !== prior.jobs.evaluation?.runId)) ||
    next.jobs.evaluation ||
    !next.plan.manifestDigest ||
    (await digest(["report", prior.id])) !== original.report ||
    (await digest(["job", prior.jobs.evaluation?.runId])) !== original.job ||
    !next.plan.input.pack.scope ||
    !prior.plan.input.pack.scope
  )
    return false;
  if (!prior.plan.manifestDigest || !next.id) return false;
  const previous = await material(prior, marker.salt, !original.scope);
  const upcoming = await material(next, marker.salt, !original.scope);
  if (
    previous.pack !== original.pack ||
    previous.scope !== original.scope ||
    upcoming.scope !== original.scope ||
    (!original.scope && upcoming.pack !== original.pack)
  )
    return false;
  const pending = {
    ...(original.scope && { relation: upcoming.pack === original.pack ? "original" : "revision" }),
    report: await digest(["report", next.id]),
    manifest: await digest([marker.salt, next.plan.manifestDigest]),
  };
  if (storage.getItem(markerKey) !== text) return false;
  storage.setItem(markerKey, JSON.stringify({ ...marker, next: pending }));
  return true;
}

export async function confirmReturn(storage: Storage, detail: UpgradeDetail) {
  const text = storage.getItem(markerKey);
  if (!text) return null;
  const marker = markerSchema.parse(JSON.parse(text));
  if (
    marker.pair ||
    !marker.next ||
    !detail.evaluation ||
    marker.next.report !== (await digest(["report", detail.session.id])) ||
    marker.next.manifest !== (await digest([marker.salt, detail.session.plan.manifestDigest]))
  )
    return marker;
  const target = await completed(detail, marker.salt, !marker.original.scope);
  if (!target) return marker;
  const pair = pairSchema.safeParse(compare(marker, target));
  if (!pair.success) return marker;
  if (storage.getItem(markerKey) !== text) return readMarker(storage);
  const result = { ...marker, pair: pair.data };
  storage.setItem(markerKey, JSON.stringify(result));
  return result;
}

function compare(marker: ReturnMarker, target: NonNullable<Awaited<ReturnType<typeof completed>>>) {
  const firstTasks = new Set(marker.tasks);
  const common = target.tasks.filter((id) => firstTasks.has(id)).length;
  const privateCommon = target.tasks.filter((id, i) => firstTasks.has(id) && target.details[i].privateTask).length;
  const coverage = { privateCommon, required: target.required, covered: target.covered };
  return { before: marker.original, after: target.run, common, ...(marker.original.scope && { coverage }) };
}

const personal = z.strictObject({
  choice: z.tuple([z.number().int().min(0).max(4), z.number().int().min(0).max(4)]),
  recommendation: z.string(),
  pairId: z.string().optional(),
});

export type ReturnDecision = { index: number; scenario: string; choice: number; pairId?: string };

// Match PersonalDecision's log + scenario key in the report's actual display order.
// Keep these local identifiers out of both the marker and the exported file.
export async function verifiedDecisions(storage: Storage, marker: ReturnMarker, detail: UpgradeDetail) {
  const decisions: ReturnDecision[] = [];
  const { session, evaluation } = detail;
  if (
    !evaluation ||
    !marker.pair?.coverage?.privateCommon ||
    marker.pair.after.report !== (await digest(["report", session.id])) ||
    marker.next?.manifest !== (await digest([marker.salt, session.plan.manifestDigest]))
  )
    return decisions;
  const parent = session.plan.input.reuseOf;
  if (
    !parent ||
    marker.original.report !== (await digest(["report", parent.id])) ||
    marker.original.job !== (await digest(["job", parent.runId]))
  )
    return decisions;
  const target = await completed(detail, marker.salt);
  // Parse both snapshots through the same schema before comparing. In-memory
  // manifest fields need not be in the same order as a deserialized receipt.
  if (!target) return decisions;
  const checked = pairSchema.safeParse(compare(marker, target));
  if (!checked.success || JSON.stringify(checked.data) !== JSON.stringify(marker.pair)) return decisions;
  const common = new Set(marker.tasks);
  const eligible = new Set(
    target.details.filter((t, i) => t.privateTask && common.has(target.tasks[i])).map((t) => t.scenario),
  );
  const report = buildUpgradeReport(reportInput(session, evaluation), session.policy, session.votes);
  for (const [index, scene] of report.scenarios.entries()) {
    if (!eligible.has(scene.scenario)) continue;
    const text = storage.getItem("personal-decision.v1." + evaluation.id + ":" + index);
    if (!text) continue;
    try {
      const { choice, pairId } = personal.parse(JSON.parse(text));
      if (![1, 2, 4].includes(choice[0])) continue;
      if (
        pairId !== undefined &&
        (!target.measured.has(pairId) || !scene.rows.some((row) => row.pairId === pairId))
      )
        continue;
      decisions.push({ index, scenario: scene.scenario, choice: choice[0], ...(pairId && { pairId }) });
    } catch {
      /* A corrupt choice cannot authorize a different scenario. */
    }
  }
  return decisions;
}

// The checksum detects accidental edits. It does not identify a person or certify an external test.
async function serializeLinked(
  marker: Pick<ReturnMarker, "first" | "pair">,
  result: LinkedRecord["result"],
  decision?: z.infer<typeof consent>,
) {
  const pair = pairSchema.parse(marker.pair);
  const data = {
    schema: pair.coverage ? "studio.follow-up.v4" : "studio.follow-up.v2",
    first: first.parse(marker.first),
    pair,
    result,
    ...(decision && { decision: consent.parse(decision) }),
  };
  return linkedSchema.parse({ ...data, checksum: await digest(data) });
}
// Recheck the selected report, choice and consent at export time. No decision is
// carried over when annotating someone else's imported receipt.
export async function linkedRecord(
  marker: Pick<ReturnMarker, "first" | "pair">,
  result: LinkedRecord["result"],
  approval?: { storage: Storage; detail: UpgradeDetail; selected: ReturnDecision },
) {
  if (!approval) return serializeLinked(marker, result);
  const { storage, detail, selected } = approval;
  const snapshot = storage.getItem(markerKey);
  const saved = readMarker(storage);
  const revoked = new Error("复用记录或个人选择已变更，请重新确认。");
  if (
    !saved ||
    saved.first.participant !== marker.first.participant ||
    JSON.stringify(saved.pair) !== JSON.stringify(marker.pair)
  )
    throw revoked;
  const choices = await verifiedDecisions(storage, saved, detail);
  const choice = choices.find(
    (c) =>
      c.index === selected.index &&
      c.scenario === selected.scenario &&
      c.choice === selected.choice &&
      c.pairId === selected.pairId,
  );
  if (!choice) throw revoked;
  const key = "personal-decision.v1." + detail.evaluation!.id + ":" + choice.index;
  const text = storage.getItem(key);
  const record = await serializeLinked(saved, result, { final: true, sample: !!choice.pairId });
  if (storage.getItem(markerKey) !== snapshot || storage.getItem(key) !== text) throw revoked;
  return record;
}
export async function readLinked(raw: unknown) {
  const record = linkedSchema.parse(raw);
  const { checksum, ...rest } = record;
  if (checksum !== (await digest(rest))) throw Error("复访文件已更改，请重新导出。");
  return record;
}

// Read-only. Do not reserve a follow-up, modify storage, or imply that a
// participant returned voluntarily just because an answer log is present.
export async function inspectReturnReport(detail?: UpgradeDetail | null, marker?: ReturnMarker | null) {
  if (!detail) return "open";
  const {session, evaluation} = detail;
  const id = await digest(["report", session.id]);
  if (marker) {
    if (marker.original.report === id) return marker.next ? "reopen" : "reuse";
    if (!marker.next) return "unlinked";
    if (marker.next.report !== id) return "different";
    if (marker.next.manifest !== await digest([marker.salt, session.plan.manifestDigest])) return "modified";
  }
  if (!evaluation || session.jobs.evaluation?.status !== "completed") return "finish";
  if (!session.plan.input.pack.scope || !session.plan.manifestDigest) return "unscoped";
  const target = await completed(detail, marker?.salt ?? crypto.randomUUID(), !!marker && !marker.original.scope);
  if (!target) return "unverified";
  if (!marker) return target.details.some(t => t.privateTask) ? "eligible" : "personal";
  if ([marker.original.candidate, marker.original.current].includes(target.run.candidate)) return "unchanged";
  const comparison = compare(marker, target);
  if (!comparison.common) return "disjoint";
  if (comparison.coverage && !comparison.coverage.privateCommon) return "personal";
  const pair = pairSchema.safeParse(comparison);
  if (!pair.success) return "different";
  if (!marker.pair) return "recheck";
  if (JSON.stringify(pair.data) !== JSON.stringify(marker.pair)) return "modified";
  if (!pair.data.coverage) return "legacy";
  return pair.data.coverage.covered < pair.data.coverage.required ? "missing" : "linked";
}
