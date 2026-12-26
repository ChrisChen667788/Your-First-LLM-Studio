import { z } from "zod";

export const steps = ["获包", "启动", "导入任务", "首次比较", "找到原答"] as const;
export const issues = [
  "无",
  "依赖缺失",
  "目录或端口",
  "不知如何导入",
  "无法连接模型",
  "看不懂结论",
  "找不到原答",
  "其他",
] as const;
export const insight = ["还没判断", "能指出一条原答", "能说明缺口"] as const;
const fields = {
  schema: z.literal("studio.first-use.v1"),
  participant: z.string().uuid().toLowerCase(),
  kind: z.enum(["internal", "participant"]),
  attempt: z.enum(["first", "retest"]),
  seconds: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(7 * 86400),
    )
    .min(1)
    .max(5),
  blockedAt: z.number().int().min(0).max(4).nullable(),
  problem: z.enum(issues),
  helped: z.boolean(),
  outcome: z.enum(insight),
};
export const trialSchema = z.strictObject({ ...fields, started: z.number().int().nonnegative() });
export const receiptSchema = z
  .strictObject(fields)
  .refine(
    (r) =>
      r.seconds[0] === 0 &&
      r.seconds.every((s, i) => !i || s >= r.seconds[i - 1]) &&
      (r.blockedAt === null ? r.problem === "无" : r.problem !== "无" && r.blockedAt <= r.seconds.length) &&
      (r.outcome !== "能说明缺口" || r.seconds.length >= 4) &&
      (r.outcome !== "能指出一条原答" || r.seconds.length === steps.length),
    "记录的步骤、用时或卡点不符",
  );
export type FirstUseReceipt = z.infer<typeof receiptSchema>;

export function summarizeObservations(raw: unknown[]) {
  const distinct = new Map<string, FirstUseReceipt>();
  for (const item of raw) {
    const row = receiptSchema.parse(item);
    if (row.kind !== "participant") continue;
    const key = row.participant + "/" + row.attempt;
    const previous = distinct.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row))
      throw new Error("同一人的同一轮记录有冲突，请只选最终版本。");
    distinct.set(key, row);
  }
  const first = [...distinct.values()].filter((r) => r.attempt === "first");
  const retests = first.filter((r) => distinct.has(r.participant + "/retest"));
  const counts = steps.map((name, i) => ({ name, count: first.filter((r) => r.blockedAt === i).length }));
  const fixes = counts.filter((row) => first.length >= 3 && row.count >= 2).sort((a, b) => b.count - a.count);
  return {
    participants: first.length,
    retests: retests.length,
    completed: first.filter((r) => r.seconds.length === steps.length).length,
    explained: first.filter((r) => r.outcome !== "还没判断").length,
    helped: first.filter((r) => r.helped).length,
    fixes,
  };
}
