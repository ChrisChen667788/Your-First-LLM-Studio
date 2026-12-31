import { z } from "zod";

const count = z.int().min(0).max(100000);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const task = z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/);
export const proofSchema = z
  .strictObject({
    kind: z.enum(["statement", "draft", "final"]),
    parts: count,
    conflicts: count,
    corrected: z.boolean(),
    changed: z.boolean(),
    attempts: count,
    order: z
      .array(z.enum(["planned", "other"]))
      .max(32)
      .optional(),
    passed: count,
    failed: count,
    session: z.string().uuid(),
    fill: count.optional(),
    fixes: count.optional(),
    active: z.number().nonnegative().max(604800).optional(),
    missing: count.optional(),
    relation: z.enum(["delivery", "revision", "copy"]),
    event: z.string().uuid(),
    pathConflict: z.boolean(),
    contributors: z
      .array(z.enum(["planned", "other", "joint", "human"]))
      .max(512)
      .optional(),
  })
  .refine(
    (p) =>
      p.passed + p.failed <= p.attempts &&
      p.conflicts <= p.parts &&
      (!p.contributors || p.parts === p.contributors.length),
  );
export const pendingSchema = z.strictObject({
  task,
  day: z.int().min(1).max(7),
  slot: z.int().min(1).max(1e9).optional(),
  id: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,72}$/)
    .optional(),
  salt: z.string().uuid(),
  stamp: digest,
  positions: z.array(z.int().nonnegative().max(1000000)).max(512),
});
export type Pending = z.infer<typeof pendingSchema>;
