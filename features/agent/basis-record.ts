import { findingBands } from "./finding-record";
import { statementBands } from "./statement-record";
import { movementBands } from "./movement-progress";
import { batchRecord, batchBands, scopeDelta } from "./batch-record";
import { z } from "zod";
import { analyze, findings, needs, sides, versions, type Focus, type Inquiry } from "./basis-verdict";
import type { InputEvidence, Labor } from "./basis-types";
import type { Sheet } from "./revision-ledger";
import type { Entry } from "./workload-records";
import { jobCost } from "./workload-accounts";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const slot = z.int().nonnegative().max(8191);
const receipt = z.strictObject({
  when: z.enum(versions),
  input: digest.optional(),
  source: digest.optional(),
  run: digest.optional(),
  needs: z
    .array(z.enum(needs))
    .max(needs.length)
    .refine((x) => x.length === new Set(x).size),
});
export const basisRecord = z.strictObject({
  id: z.uuid(),
  draft: z.uuid(),
  issue: z.uuid(),
  slot,
  field: slot,
  target: digest,
  batch: batchRecord.optional(),
  a: receipt,
  b: receipt,
  media: digest.optional(),
  mediaFiles: z.array(digest).max(128).optional(),
  finding: z.enum(findings),
  review: z.enum(["unknown", "missing", "changed", "answer", "other"]),
});
export type Note = z.infer<typeof basisRecord>;
export function slotKey(x: Focus) {
  return JSON.stringify([x.draft, x.issue, x.slot, x.field]);
}
export function inFocus(n: Note, x: Focus) {
  return slotKey(x) === slotKey(n);
}
export async function seal(binding: string, kind: string, body: unknown) {
  const value = new TextEncoder().encode(JSON.stringify(["studio.basis.1", binding, kind, body]));
  const digest = await crypto.subtle.digest("SHA-256", value);
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}
// Only exact runs can satisfy more than one issue. A display label, media identifier or question alone is insufficient.
export async function runKey(binding: string, i?: InputEvidence) {
  if (
    !i ||
    !i.confirmed ||
    !i.stable ||
    ![
      i.identity,
      i.budget,
      i.settings,
      i.artifact,
      i.batch,
      i.request,
      i.attempt,
      i.candidate,
      i.answer,
    ].every((x) => !!x.trim())
  )
    return;
  return seal(binding, "run", [
    i.engine,
    i.batch,
    i.request,
    i.attempt,
    i.candidate,
    i.identity,
    i.segments,
    i.artifact,
    i.settings,
    i.budget,
    i.answer,
    i.media,
  ]);
}
export async function recordBasis(binding: string, focus: Focus, q: Inquiry, review: Note["review"]) {
  const v = analyze(q);
  const pairs = await Promise.all(
    sides.map(async (k) => {
      const x = q[k];
      return {
        when: x.when,
        needs: v[k === "a" ? "left" : "right"].gaps,
        input: x.input ? await seal(binding, "input", x.input) : undefined,
        run: await runKey(binding, x.input),
        source: x.source ? await seal(binding, "selection", x.source.authorized) : undefined,
      };
    }),
  );
  return basisRecord.parse({
    id: crypto.randomUUID(),
    draft: focus.draft,
    issue: focus.issue,
    slot: focus.slot,
    field: focus.field,
    target: await seal(binding, "target", q.target),
    a: pairs[0],
    b: pairs[1],
    mediaFiles: q.media?.files
      ? await Promise.all(q.media.files.map((h) => seal(binding, "image", h)))
      : undefined,
    media: q.media ? await seal(binding, "media", q.media.authorized) : undefined,
    finding: v.finding,
    review,
  });
}
export function updateNote(s: Sheet, focus: Focus, next?: Note): Sheet {
  const keep = (s.basis ?? []).filter((n) => !inFocus(n, focus));
  if (next) keep.push(next);
  return { ...s, basis: keep.length ? keep : undefined };
}
export function attachments(n: Note) {
  return [
    ...new Set(
      [n.a.input, n.b.input, n.a.source, n.b.source, n.media, ...(n.mediaFiles ?? [])].filter(
        (v): v is string => !!v,
      ),
    ),
  ];
}
export function affectedNotes(sheets: Sheet[], digest: string) {
  return sheets.flatMap(
    (s) =>
      s.basis?.filter((n) => attachments(n).includes(digest)).map((note) => ({ job: s.job, note })) ?? [],
  );
}
export function withdrawAttachment(sheets: Sheet[], digest: string) {
  return sheets.map((s) => {
    const keep = s.basis?.filter((n) => !attachments(n).includes(digest));
    return s.basis?.length === keep?.length ? s : { ...s, basis: keep?.length ? keep : undefined };
  });
}
export function forBranch(s: Sheet) {
  const path = new Set<string>();
  let id = s.head;
  while (id && !path.has(id)) {
    path.add(id);
    id = s.drafts.find((d) => d.id === id)?.parent;
  }
  return (s.basis ?? []).filter((n) => path.has(n.draft));
}
export function noteDiff(a: Sheet | undefined, b: Sheet | undefined) {
  const diff = (selector: (n: Note) => unknown) =>
    JSON.stringify(a?.basis?.map(selector) ?? []) !== JSON.stringify(b?.basis?.map(selector) ?? []);
  return {
    ...(scopeDelta(a?.basis ?? [], b?.basis ?? []) ? { batch: true } : {}),
    time: diff((n) => [n.a.when, n.b.when]),
    range: diff((n) => [slotKey(n), n.target]),
    sources: diff((n) => [n.a.input, n.b.input, n.a.source, n.b.source, n.media]),
    result: diff((n) => [n.review, n.finding]),
  };
}
export function basisBands(sheets: Sheet[]) {
  const rows = sheets.map(forBranch).filter((xs) => xs.length);
  if (!rows.length) return {};
  const bucket = (n: number) => (n < 3 ? "suppressed" : n < 10 ? "3–9" : n < 25 ? "10–24" : "25+");
  return {
    ...batchBands(sheets.map(forBranch)),
    ...movementBands(sheets.map(forBranch)),
    ...statementBands(sheets.map(forBranch)),
    ...findingBands(sheets.map(forBranch)),
    materialChecks: bucket(rows.length),
    needsContext: bucket(
      rows.filter((xs) =>
        xs.some((n) => n.finding === "missing" || n.finding === "changed" || n.finding === "context"),
      ).length,
    ),
  };
}
export type ActiveCheck = { comparable: boolean; requests: number; risk: boolean; labor?: Labor };
// Keep decision eligibility in memory only. On reopen an index is a reminder, never proof.
export function basisWeek(sheets: Sheet[], jobs: Entry[], verified: ReadonlyMap<string, ActiveCheck>) {
  let total = 0,
    matched = 0,
    net = 0,
    paired = 0,
    risks = 0,
    unverified = 0,
    duplicates = 0;
  const keys = new Set<string>();
  for (const sheet of sheets) {
    const job = jobs.find((j) => j.id === sheet.job && !j.trial && j.task === sheet.task);
    if (!job) continue;
    const checks = forBranch(sheet);
    if (!checks.length) continue;
    let admitted = true;
    const charged = new Set<string>();
    for (const n of checks) {
      const key = slotKey(n);
      if (charged.has(key)) continue;
      charged.add(key);
      total++;
      const proof = verified.get(n.id);
      if (!proof) unverified++;
      if (proof?.comparable) matched++;
      else admitted = false;
      if (proof?.risk) risks++;
      if (!proof) continue;
      for (const k of sides) {
        const run = n[k].run;
        if (!run || n[k].needs.length) continue;
        const key = JSON.stringify([sheet.job, sheet.task, k, run, n.media]);
        if (keys.has(key)) duplicates++;
        keys.add(key);
      }
    }
    // Work time belongs to the job. Mixed evidence can never receive partial or double credit.
    const value = jobCost(job).net;
    if (admitted && value !== undefined) {
      net += value;
      paired++;
    }
  }
  return {
    total,
    matched,
    excluded: total - matched,
    paired,
    net: paired ? Math.round(net * 1000) / 1000 : undefined,
    risks,
    unverified,
    duplicates,
  };
}
