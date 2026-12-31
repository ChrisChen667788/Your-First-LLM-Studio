import { z } from "zod";
import { assign } from "./crossover-decision";
import type { Plan, Week } from "./crossover-types";
import { compareWeek } from "./crossover-math";
const dimension = z.number().finite().min(0).max(1e14);
const range = z.tuple([dimension, dimension]).refine((x) => x[0] <= x[1]);
const receipt = z.strictObject({
  version: z.literal(1),
  binding: z.string().regex(/^[a-f0-9]{64}$/),
  plan: z.enum(["keep", "all", "some"]),
  extra: range.optional(),
  switches: dimension.int().optional(),
  late: dimension.int().optional(),
  categories: z
    .array(z.strictObject({ frequency: range, corrections: range.optional() }))
    .min(1)
    .max(64),
  journalId: z.string().uuid().optional(),
});
export type Receipt = z.infer<typeof receipt>;
// Exclude frequency and days deliberately, so an explicit follow-up can vary only the workload.
export async function receiptKey(w: Week, candidate: string, scope = "") {
  const v = JSON.stringify([
    "workload/1",
    scope,
    candidate,
    w.tasks.map((t) => [t.name, t.baseline, t.required, t.fixed, t.critical, [...t.forbidden].sort()]),
    w.tasks.findIndex((t) => t.id === w.selected),
    !!w.partialOnly,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}
export function snapshot(w: Week, plan: Plan, hash: string): Receipt {
  const h = w.overhead[plan];
  return receipt.parse({
    version: 1,
    binding: hash,
    plan,
    extra: h.incomplete ? undefined : h.extra,
    switches: h.switches,
    late: h.late,
    categories: assign(w, plan, "B").map(({ task, value }) => ({
      frequency: task.frequency,
      corrections:
        value.correction && value.source !== "missing"
          ? [task.frequency[0] * value.correction[0], task.frequency[1] * value.correction[1]]
          : undefined,
    })),
  });
}
export const storage = (hash: string) => "first-llm-studio:workload:1:" + hash;
export function recover(raw: string, hash: string, w: Week) {
  if (raw.length > 16384) throw Error("length");
  const data = receipt.parse(JSON.parse(raw));
  if (
    data.binding !== hash ||
    (w.partialOnly && data.plan === "all") ||
    (!w.partialOnly && w.tasks.length === 1 && data.plan === "some") ||
    data.categories.length !== w.tasks.length ||
    data.categories.some((x) => !x.frequency.every(Number.isSafeInteger))
  )
    throw Error("different");
  return data;
}
export function habits(w: Week, values: Receipt["categories"]) {
  if (values.length !== w.tasks.length) throw Error("categories");
  return compareWeek({
    ...w,
    tasks: w.tasks.map((t, i) => ({
      ...t,
      frequency: values[i].frequency,
      observed: 0,
      days: {},
      coverage: "estimate",
    })),
  });
}
