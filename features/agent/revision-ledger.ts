import { basisRecord, slotKey, basisBands } from "./basis-record";
import { z } from "zod";
import { checkDocument } from "./adoption-match-parts";
import type { Entry } from "./workload-records";
import { diffOptionsSchema, type Delta } from "./revision-diff";
import { originSchema } from "./revision-origin";
import { costSchema } from "./revision-cost";

export const kinds = ["draft", "review", "sent", "correction"] as const;
export const causes = [
  "checked",
  "fact",
  "new",
  "style",
  "format",
  "source",
  "cut",
  "omitted",
  "open",
] as const;
export const inputs = ["table", "instructions", "document", "chat"] as const;
const id = z.uuid();
const slot = z.int().nonnegative().max(8191);
const markSchema = z
  .strictObject({
    index: slot,
    cause: z.enum(causes),
    // A separate human decision is required to identify the same requirement.
    issue: id.optional(),
    status: z.enum(["fixed", "wrong"]).optional(),
    carry: z.literal(true).optional(),
    extra: z.array(z.enum(causes)).max(6).optional(),
  })
  .superRefine((m, ctx) => {
    const error = m.cause === "fact" || m.cause === "omitted";
    if (
      error !== !!m.issue ||
      error !== !!m.status ||
      (m.carry && m.cause !== "checked") ||
      (m.extra &&
        (new Set([m.cause, ...m.extra]).size !== 1 + m.extra.length ||
          m.extra.some((x) => !["style", "format", "source", "new"].includes(x))))
    )
      ctx.addIssue({ code: "custom", message: "reason" });
  });
const draftSchema = z.strictObject({
  id,
  parent: id.optional(),
  kind: z.enum(kinds),
  sent: z.boolean(),
  order: z.enum(["known", "gap", "unknown"]),
  digest: z.string().regex(/^[0-9a-f]{64}$/),
  marks: z.array(markSchema).max(8192),
  options: diffOptionsSchema.optional(),
  origin: originSchema.optional(),
  // The receiving job keeps no source content, costs or outcome.
  citation: z.strictObject({ draft: id, line: slot, target: slot }).optional(),
});
const recordSchema = z.strictObject({
  job: z.string().regex(/^[a-zA-Z0-9_-]{1,72}$/),
  task: z.string().regex(/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,95}$/),
  head: id.optional(),
  drafts: z.array(draftSchema).max(40),
  cost: costSchema.optional(),
  basis: z.array(basisRecord).max(512).optional(),
});
export type Sheet = z.infer<typeof recordSchema>;
export type Draft = z.infer<typeof draftSchema>;
export type Mark = z.infer<typeof markSchema>;
export type Cause = Mark["cause"];
export const sheetsSchema = z
  .array(recordSchema)
  .max(512)
  .superRefine((sheets, ctx) => {
    const bad = () => ctx.addIssue({ code: "custom", message: "draft graph" });
    const tickets = new Set<string>();
    const jobs = new Set<string>(),
      nodes = new Map<string, string>();
    for (const s of sheets) {
      if (jobs.has(s.job) || !!s.head !== !!s.drafts.length) bad();
      jobs.add(s.job);
      for (const d of s.drafts) {
        if (
          nodes.has(d.id) ||
          (d.parent && nodes.get(d.parent) !== s.job) ||
          d.marks.length !== new Set(d.marks.map((x) => x.index)).size ||
          (d.kind === "sent" && !d.sent) ||
          (d.kind !== "sent" && d.kind !== "correction" && d.sent)
        )
          bad();
        const decisions = new Map<string, Mark["status"]>();
        for (const m of d.marks)
          if (m.issue) {
            if (decisions.has(m.issue) && decisions.get(m.issue) !== m.status) bad();
            decisions.set(m.issue, m.status);
          }
        nodes.set(d.id, s.job);
      }
      if (s.head && nodes.get(s.head) !== s.job) bad();
      const focused = new Set<string>();
      for (const n of s.basis ?? []) {
        const d = s.drafts.find((x) => x.id === n.draft);
        if (
          tickets.has(n.id) ||
          focused.has(slotKey(n)) ||
          !d?.marks.some((m) => m.index === n.slot && m.issue === n.issue && m.cause === "fact")
        )
          bad();
        tickets.add(n.id);
        focused.add(slotKey(n));
      }
    }
    for (const s of sheets)
      for (const d of s.drafts)
        if (d.citation && (!nodes.has(d.citation.draft) || nodes.get(d.citation.draft) === s.job)) bad();
  });

export function sheetFor(sheets: Sheet[] | undefined, job: Entry): Sheet {
  return (
    sheets?.find((s) => s.job === job.id && s.task === job.task) ?? {
      job: job.id,
      task: job.task,
      drafts: [],
    }
  );
}
export function prune(sheets: Sheet[] | undefined, jobs: Entry[]) {
  if (!sheets) return;
  const keep = sheets.filter((s) => jobs.some((j) => j.id === s.job && j.task === s.task && !j.trial));
  const allowed = new Set(keep.flatMap((s) => s.drafts.map((d) => d.id)));
  return keep.length
    ? keep.map((s) => ({
        ...s,
        drafts: s.drafts.map((d) =>
          d.citation && !allowed.has(d.citation.draft) ? { ...d, citation: undefined } : d,
        ),
      }))
    : undefined;
}
export function replaceSheet(sheets: Sheet[] | undefined, value: Sheet) {
  const all = (sheets ?? []).filter((s) => s.job !== value.job);
  if (value.drafts.length || value.cost) all.push(value);
  return all;
}
export function lineage(sheet: Sheet, head = sheet.head) {
  const path: Draft[] = [];
  const map = new Map(sheet.drafts.map((d) => [d.id, d]));
  while (head) {
    const node = map.get(head);
    if (!node || path.length >= sheet.drafts.length) throw Error("branch");
    path.unshift(node);
    head = node.parent;
  }
  return path;
}
export function affected(sheet: Sheet, draft: string) {
  const selected = new Set([draft]);
  for (const d of sheet.drafts) if (d.parent && selected.has(d.parent)) selected.add(d.id);
  return selected;
}
export function revoke(sheets: Sheet[], draft: string) {
  const removed = new Set(sheets.flatMap((s) => [...affected(s, draft)]));
  return sheets
    .map((s) => {
      const keep = s.drafts.filter((d) => !removed.has(d.id));
      const cited = keep.some((d) => d.citation && removed.has(d.citation.draft));
      if (!cited && keep.length === s.drafts.length) return s;
      const head =
        lineage(s)
          .filter((d) => !removed.has(d.id))
          .at(-1)?.id ?? keep.at(-1)?.id;
      return {
        ...s,
        head,
        drafts: keep.map((d) =>
          d.citation && removed.has(d.citation.draft) ? { ...d, citation: undefined } : d,
        ),
        basis: s.basis?.filter((n) => !removed.has(n.draft)),
        cost: keep.length === s.drafts.length ? s.cost : undefined,
      };
    })
    .filter((s) => s.drafts.length || s.cost);
}
export function amend(sheet: Sheet, next: Draft) {
  const old = sheet.drafts.find((x) => x.id === next.id);
  if (!old) throw Error("draft");
  const downstream = affected(sheet, next.id);
  const changed =
    JSON.stringify(old.marks) !== JSON.stringify(next.marks) ||
    JSON.stringify(old.options) !== JSON.stringify(next.options) ||
    old.order !== next.order;
  return {
    ...sheet,
    basis: sheet.basis?.filter((n) => {
      if (!downstream.has(n.draft)) return true;
      if (
        old.order !== next.order ||
        JSON.stringify(old.origin) !== JSON.stringify(next.origin) ||
        JSON.stringify(old.options) !== JSON.stringify(next.options)
      )
        return false;
      const relevant = (draft: Draft) =>
        draft.marks.filter(
          (m) => m.issue === n.issue || (n.draft === draft.id && [n.field, n.slot].includes(m.index)),
        );
      return JSON.stringify(relevant(old)) === JSON.stringify(relevant(next));
    }),
    drafts: sheet.drafts.map((d) =>
      d.id === next.id
        ? next
        : changed && downstream.has(d.id)
          ? { ...d, marks: d.marks.filter((m) => !m.carry) }
          : d,
    ),
  };
}
export async function fingerprint(binding: string, job: string, text: string) {
  checkDocument(text);
  if (!text.trim()) throw Error("empty");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(["draft/1", binding, job, text])),
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export function meaningful(delta: Delta, mark: Mark | undefined) {
  if (!mark || mark.cause === "open") return false;
  if (mark.carry && (!delta.safe || delta.kind !== "same")) return false;
  if (delta.kind === "removed") return mark.cause === "cut" || mark.cause === "omitted";
  return mark.cause !== "cut" && mark.cause !== "omitted";
}
export function bandReport(sheets: Sheet[], sample: boolean) {
  const bucket = (n: number) => (n < 3 ? "suppressed" : n < 10 ? "3–9" : n < 25 ? "10–24" : "25+");
  const active = sheets.filter((s) => s.head);
  const paths = active.map((s) => lineage(s));
  return {
    format: "studio.review.bands.v1",
    ...basisBands(active),
    sample,
    limits: ["selected-only", "not-independent", "no-attribution"],
    work: bucket(active.length),
    multiple: bucket(paths.filter((p) => p.length > 1).length),
    revisions: bucket(
      paths.filter((p) => p.some((d) => d.marks.some((m) => m.cause === "new" || m.extra?.includes("new"))))
        .length,
    ),
    corrections: bucket(
      paths.filter((p) => p.some((d) => d.marks.some((m) => m.cause === "fact" || m.cause === "omitted")))
        .length,
    ),
  };
}
