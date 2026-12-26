import { readLinked, type LinkedRecord } from "./return-evidence";
import { z } from "zod";
import { receiptSchema, type FirstUseReceipt } from "./first-use";

export const followUpLabels = {
  self: "主动复用",
  reminded: "提醒后复用",
  assisted: "他人代跑",
  declined: "有机会，未复用",
  none: "没有换模机会",
  lost: "未能联系",
} as const;

export type FollowUpResult = keyof typeof followUpLabels;
const outcomes = ["self", "reminded", "assisted", "declined", "none", "lost"] as const;
export const followUpSchema = z.strictObject({
  schema: z.literal("studio.follow-up.v1"),
  first: receiptSchema.refine((row) => row.attempt === "first"),
  result: z.enum(outcomes),
});
export type FollowUp = z.infer<typeof followUpSchema>;

export const minimumOpportunities = 5;
export const impactLabels = {
  changed: "旧错改变了选型",
  confirmed: "旧错印证了原先的选择",
  unrelated: "旧错没有影响选择",
  untested: "这次没复测旧错",
} as const;
export const barrierLabels = {
  find: "找不到上次的报告",
  open: "旧报告无法打开",
  update: "维护题包太麻烦",
  explain: "上次的结论难理解",
  setup: "模型或环境没配好",
  time: "没时间复测",
  interrupted: "复测中断，没能完成",
  abandoned: "开始后主动放弃",
  other: "其他原因",
} as const;
export const feedbackLabels = { ...impactLabels, ...barrierLabels };
export type Feedback = keyof typeof feedbackLabels;
const feedbackSchema = z.enum(Object.keys(feedbackLabels) as Feedback[]);
const annotated = z.strictObject({
  schema: z.literal("studio.follow-up.v3"),
  record: z.unknown(),
  feedback: feedbackSchema,
});

export function feedbackOptions(result: FollowUpResult | "" | null) {
  if (result === "declined") return barrierLabels;
  if (result === "self" || result === "reminded" || result === "assisted") return impactLabels;
  return null;
}

// Preserve v1/v2/v4 exports (and their checksums) unless the participant opts into one fixed category.
export function withFeedback(record: FollowUp | LinkedRecord, feedback?: Feedback | "") {
  if (!feedback) return record;
  const options = feedbackOptions(record.result);
  if (!options || !Object.hasOwn(options, feedback)) throw Error("反馈与复访结果不符。");
  return { schema: "studio.follow-up.v3" as const, record, feedback };
}

export function makeFollowUp(first: FirstUseReceipt, result: FollowUpResult): FollowUp {
  return followUpSchema.parse({ schema: "studio.follow-up.v1", first, result });
}

// Pair an observation with its anonymous initial record. Never
// replace a conflicting result using file order, or count a retest as a return.
export function followUpSummary(raw: unknown[]) {
  const firstById = new Map<string, FirstUseReceipt>();
  const results = new Map<string, FollowUpResult>();
  const totals = { self: 0, reminded: 0, assisted: 0, declined: 0, none: 0, lost: 0 };
  let internal = 0;
  for (const item of raw) {
    const row = followUpSchema.safeParse(item);
    const first = row.success ? row.data.first : receiptSchema.parse(item);
    if (first.attempt !== "first") continue;
    const id = first.participant.toLowerCase();
    const previous = firstById.get(id);
    const normalized = { ...first, participant: id };
    if (previous && JSON.stringify(previous) !== JSON.stringify(normalized))
      throw new Error("同一参与者的首次记录冲突。");
    firstById.set(id, normalized);
    if (!row.success) continue;
    const result = row.data.result;
    if (results.has(id) && results.get(id) !== result) throw new Error("同一参与者的复访结果冲突。");
    results.set(id, result);
  }
  let participants = 0,
    incomplete = 0;
  for (const [id, first] of firstById) {
    const result = results.get(id);
    if (first.kind === "internal") {
      if (result) internal++;
      continue;
    }
    participants++;
    // An interrupted first trial cannot establish *repeat* use. Keep it visible for follow-up.
    if (result && result !== "none" && result !== "lost" && first.seconds.length < 4) incomplete++;
    else if (result) totals[result]++;
  }
  const opportunities = totals.self + totals.reminded + totals.assisted + totals.declined;
  const pending = participants - opportunities - totals.none - totals.lost - incomplete;
  return { participants, pending, internal, opportunities, totals, ...(incomplete && { incomplete }) };
}

type Observation = (LinkedRecord | FollowUp | { first: FirstUseReceipt; result: null }) & {
  feedback?: Feedback;
};
export async function readObservation(raw: unknown): Promise<Observation> {
  const extra = (raw as { schema?: unknown })?.schema === "studio.follow-up.v3" ? annotated.parse(raw) : null;
  const data = extra ? extra.record : raw;
  if (!extra && (data as { schema?: unknown })?.schema === "studio.first-use.v1")
    return { first: receiptSchema.parse(data), result: null };
  const schema = (data as { schema?: unknown })?.schema;
  const record =
    schema === "studio.follow-up.v2" || schema === "studio.follow-up.v4"
      ? await readLinked(data)
      : followUpSchema.parse(data);
  if (!extra) return record;
  withFeedback(record, extra.feedback);
  return { ...record, feedback: extra.feedback };
}

// Keep the reported reason independent of the observed second run. An operator
// may export the run before collecting a response, or never receive a response.
export async function returnSummary(raw: unknown[]) {
  const proofs = new Map<string, LinkedRecord>();
  const claimed = new Map<string, string>();
  const files = [];
  const answers = new Map<string, FollowUpResult>();
  const feedback = new Map<string, Feedback>();
  for (const entry of raw) {
    const row = await readObservation(entry);
    const id = row.first.participant;
    files.push(row.first);
    if (row.result) {
      files.push(makeFollowUp(row.first, row.result));
      answers.set(id, row.result);
    }
    if (row.feedback && row.first.kind === "participant" && row.first.seconds.length >= 4) {
      if (feedback.has(id) && feedback.get(id) !== row.feedback) throw Error("同一参与者的反馈有冲突。");
      feedback.set(id, row.feedback);
    }
    if ("pair" in row) {
      const previous = proofs.get(id);
      if (previous && JSON.stringify(previous.pair) !== JSON.stringify(row.pair))
        throw Error("同一编号有不同的第二次评测。");
      if (
        previous?.schema === "studio.follow-up.v4" &&
        row.schema === previous.schema &&
        JSON.stringify(previous.decision) !== JSON.stringify(row.decision)
      )
        throw Error("同一参与者的选择授权有冲突，请只保留最终文件。");
      for (const key of [
        row.pair.before.report,
        row.pair.after.report,
        row.pair.before.job,
        row.pair.after.job,
        row.pair.before.log,
        row.pair.after.log,
      ]) {
        if (claimed.has(key) && claimed.get(key) !== id) throw Error("同一份报告对应多个参与者。");
        claimed.set(key, id);
      }
      proofs.set(id, row);
    }
  }
  const summary = followUpSummary(files);
  let linked = 0,
    linkedSelf = 0,
    strict = 0,
    noFailures = 0,
    withSample = 0,
    incompleteCoverage = 0,
    withoutDecision = 0,
    unknownOrigin = 0;
  for (const [id, row] of proofs) {
    const answer = answers.get(id);
    if (answer === "declined" || answer === "none" || answer === "lost")
      throw Error("同一编号的自报情况与运行记录有冲突。");
    if (row.first.kind === "internal") {
      if (!answer) summary.internal++;
      continue;
    }
    linked++;
    if (answer === "self") {
      linkedSelf++;
      // Only the participant's own second opportunity counts. A valid old
      // receipt still supports two runs but cannot establish a final decision.
      if (row.schema === "studio.follow-up.v4" && row.pair.coverage) {
        const { required, covered } = row.pair.coverage;
        if (covered < required) incompleteCoverage++;
        else if (!row.decision) withoutDecision++;
        else {
          strict++;
          if (!required) noFailures++;
          if (row.decision.sample) withSample++;
        }
      }
    }
    if (!answer) unknownOrigin++;
  }
  const reasons: Partial<Record<Feedback, number>> = {};
  for (const reason of feedback.values()) reasons[reason] = (reasons[reason] ?? 0) + 1;
  return {
    ...summary,
    reasons,
    linked,
    linkedSelf,
    strict,
    noFailures,
    withSample,
    incompleteCoverage,
    withoutDecision,
    // A missing/legacy receipt is not evidence that a person abandoned a run.
    unknownEvidence: summary.totals.self - strict - incompleteCoverage - withoutDecision,
    unknownOrigin,
    pending: summary.pending - unknownOrigin,
    opportunities: summary.opportunities + unknownOrigin,
  };
}

// Anonymous files prove neither identity nor an actual opportunity. Only the reviewer
// who checked the current batch can unlock this descriptive, self-reported measure.
export function reuseDecision(summary: Awaited<ReturnType<typeof returnSummary>>, confirmed: boolean, en = false) {
  const { opportunities, totals, unknownOrigin } = summary;
  const remaining = Math.max(0, minimumOpportunities - opportunities);
  if (remaining || !confirmed) return { remaining, rate: null, action: null };
  const belowHalf = 2 * totals.self < opportunities;
  let action: string;
  if (belowHalf && 2 * (totals.self + unknownOrigin) >= opportunities)
    action = en
      ? "Check missing responses first. They could change the conclusion."
      : "先核对未说明的复用方式，这些回答可能改变判断。";
  else if (belowHalf)
    action = en
      ? "Less than half returned on their own. Check task editing and report clarity."
      : "主动复用不足一半。优先检查维护题包和理解结论时遇到的困难。";
  else if (summary.strict < totals.self)
    action = en
      ? "Review incomplete retests and unlinked decisions separately. Results describe this batch only."
      : "分别核对未完成的复测和未关联的决定。结果仅描述本次复访。";
  else
    action = en
      ? "Check which failures affected the choice. Results describe this batch only."
      : "继续观察哪些旧错改变了选择。结果仅描述本次复访。";
  return { remaining, rate: totals.self / opportunities, strictRate: summary.strict / opportunities, action };
}
