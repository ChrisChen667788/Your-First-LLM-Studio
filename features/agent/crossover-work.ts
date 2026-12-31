import { z } from "zod";
import { readObject } from "@/features/benchmark/portable-service-parser";
import type { Range, Task } from "./crossover-types";

const token = z.string().regex(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}$/);
const label = z
  .string()
  .min(1)
  .max(140)
  .refine((v) => v === v.trim() && !/[\0-\x1f\uFFFD\uD800-\uDFFF]/u.test(v));
const unique = (a: string[]) => new Set(a).size === a.length;
const categoryList = z.array(token).max(64).refine(unique);
const job = z.strictObject({
  id: token,
  task: token,
  kind: z.enum(["original", "copy", "regrade"]),
  attempts: z.array(token).min(1).max(128).refine(unique),
  confirmed: z.string().optional(),
  delivered: z.array(label).max(32).refine(unique),
});
const day = z.strictObject({
  date: z.iso.date(),
  authorized: z.boolean(),
  tracked: categoryList,
  missing: categoryList,
  jobs: z.array(job).max(1024),
});
const week = z.strictObject({
  format: z.literal("studio.workweek.v1"),
  unit: z.literal("week"),
  sample: z.boolean(),
  days: z.array(day).min(1).max(7),
});
export type WorkJob = z.infer<typeof job>;
export type WorkDay = z.infer<typeof day> & { copies: number; sample: boolean };
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error("workweek");
}

// An id names one delivery, not a prompt hash or a generation. Copies can
// corroborate a source but cannot turn a later grade into an earlier delivery.
export function readWorkWeek(text: string, tasks: Task[]): WorkDay[] {
  requireValid(text.length <= 2097152 && new TextEncoder().encode(text).length <= 2097152);
  const data = week.parse(readObject(text.replace(/^\uFEFF/, "")));
  const ids = new Set(tasks.map((t) => t.id));
  const stamps = data.days.map((d) => Date.parse(d.date));
  requireValid(new Set(stamps).size === stamps.length && Math.max(...stamps) - Math.min(...stamps) < 7 * 86400000);
  const works = new Set<string>(),
    attempts = new Set<string>();
  return data.days
    .map((d) => {
      requireValid(d.authorized || !(d.tracked.length + d.missing.length + d.jobs.length));
      requireValid([...d.tracked, ...d.missing].every((t) => ids.has(t)) && unique([...d.tracked, ...d.missing]));
      const originals = new Map<string, WorkJob>();
      const signature = (r: WorkJob) =>
        JSON.stringify([r.task, r.attempts, r.confirmed, r.delivered.slice().sort()]);
      for (const r of d.jobs) {
        requireValid(
          d.tracked.includes(r.task) &&
            (!r.confirmed ? r.confirmed === undefined : r.confirmed === r.attempts.at(-1)),
        );
        if (r.kind !== "original") continue;
        const seen = originals.get(r.id);
        if (seen) {
          requireValid(signature(seen) === signature(r));
          continue;
        }
        requireValid(!works.has(r.id) && r.attempts.every((a) => !attempts.has(a)));
        originals.set(r.id, r);
        works.add(r.id);
        r.attempts.forEach((a) => attempts.add(a));
      }
      for (const r of d.jobs) {
        if (r.kind === "original") continue;
        const source = originals.get(r.id);
        requireValid(
          source && source.task === r.task && JSON.stringify(source.attempts) === JSON.stringify(r.attempts),
        );
        if (r.kind === "copy") requireValid(signature(source) === signature(r));
      }
      return { ...d, sample: data.sample, jobs: [...originals.values()], copies: d.jobs.length - originals.size };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function assessJob(job: WorkJob, required: string[]) {
  const missing = required.filter((v) => !job.delivered.includes(v));
  return { missing, complete: !!job.confirmed && missing.length === 0 };
}
export function dayCount(day: WorkDay, id: string) {
  if (!day.authorized) return "private";
  if (day.missing.includes(id)) return "missing";
  if (!day.tracked.includes(id)) return "untracked";
  return day.jobs.filter((j) => j.task === id).length;
}
export function tally(days: WorkDay[], selected: string[], id: string) {
  requireValid(selected.length && unique(selected));
  const counts: Record<string, number> = {};
  for (const date of selected) {
    const d = days.find((d) => d.date === date);
    requireValid(d?.authorized);
    const n = dayCount(d, id);
    if (typeof n === "number") counts[date] = n;
  }
  return {
    observed: Object.values(counts).reduce((a, b) => a + b, 0),
    days: counts,
    gap: Object.keys(counts).length !== selected.length,
  };
}

export function weeklyRange(low: string, high: string, observed = 0): Range | undefined {
  if (!/^\d{1,8}$/.test(low) || !/^\d{1,8}$/.test(high) || Number(low) > Number(high)) return;
  return [observed + Number(low), observed + Number(high)];
}
export type WorkDraft = {
  task: Task;
  low: string;
  high: string;
  required: string;
  covered: boolean;
};
export function toDraft(task: Task): WorkDraft {
  const [low, high] = task.frequency.map((n) => String(n - task.observed));
  return { task, low, high, required: task.required.join("\n"), covered: task.coverage !== "missing" };
}
export function workDrafts(drafts: WorkDraft[], days: WorkDay[], selected: string[]): WorkDraft[] {
  return drafts.map((d) => {
    const { observed, days: counts, gap } = tally(days, selected, d.task.id);
    if (days[0]?.sample)
      return {
        ...d,
        low: String(observed),
        high: String(observed),
        task: { ...d.task, days: {}, observed: 0, coverage: gap ? ("missing" as const) : ("estimate" as const) },
        covered: !gap,
      };
    const task: Task = { ...d.task, observed, days: counts, coverage: gap ? "missing" : "observed" };
    return { ...d, low: "0", high: "0", task, covered: !gap };
  });
}
export function validateWork(drafts: WorkDraft[], days: WorkDay[] = []) {
  const names = drafts.map((d) => d.task.name.trim().normalize("NFC").toLowerCase());
  const errors = drafts.map((d, i) => {
    const { task } = d;
    const required = d.required
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    const name = task.name.trim(),
      baseline = task.baseline.trim();
    const frequency = weeklyRange(d.low, d.high, task.observed);
    return {
      name: !label.safeParse(name).success || names.indexOf(names[i]) !== i,
      baseline: !baseline || /[\0-\x1f]/.test(baseline),
      frequency: !frequency,
      required:
        !required.length ||
        required.length > 32 ||
        !required.every((s) => label.safeParse(s).success) ||
        !unique(required),
    };
  });
  const tasks = drafts.map((d): Task => {
    const { task } = d;
    const frequency = weeklyRange(d.low, d.high, task.observed) ?? task.frequency;
    const coverage = !d.covered
      ? "missing"
      : task.coverage === "observed" && frequency[1] === task.observed
        ? "observed"
        : "estimate";
    const required = d.required
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    const next: Task = {
      ...task,
      name: task.name.trim(),
      baseline: task.baseline.trim(),
      required,
      frequency,
      coverage,
    };
    if (days.length) {
      delete next.recordedMissing;
      const absent = new Set<string>();
      for (const day of days) {
        if (!day.authorized || day.sample) continue;
        for (const job of day.jobs) {
          if (job.task !== task.id) continue;
          const gaps = job.confirmed ? assessJob(job, required).missing : required;
          gaps.forEach((k) => absent.add(k));
        }
      }
      if (absent.size) next.recordedMissing = Array.from(absent);
    }
    return next;
  });
  return {
    tasks,
    errors,
    valid:
      tasks.length > 0 && unique(tasks.map((x) => x.id)) && errors.every((r) => !Object.values(r).some(Boolean)),
  };
}
export function workExample(tasks: Task[]) {
  const sample = tasks.find((t) => !t.incident) ?? tasks[0];
  return JSON.stringify(
    {
      format: "studio.workweek.v1",
      unit: "week",
      sample: true,
      days: [
        {
          date: "2026-01-05",
          authorized: true,
          tracked: tasks.map((t) => t.id),
          missing: [],
          jobs: [
            {
              id: "job1",
              task: sample.id,
              kind: "original",
              attempts: ["draft1", "edit1", "edit2"],
              confirmed: "edit2",
              delivered: ["BODY"],
            },
          ],
        },
      ],
    },
    null,
    2,
  );
}
