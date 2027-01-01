import { z } from "zod";
import type { Paper, Resolution } from "./statement-types";
import type { Entry, Mark, Policy, Side, Source } from "./finding-types";
import type { Note } from "./basis-record";
import type { ReviewSummary } from "./finding-review";
import { excerpt } from "./statement-paper";

export const findingRecord = z.strictObject({
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  reading: z.string().regex(/^[a-f0-9]{64}$/),
  side: z.enum(["a", "b"]),
  round: z.enum(["first", "follow"]),
  index: z.int().min(0).max(511),
  kind: z.enum(["quote", "claim", "open"]),
  risk: z.enum(["unsafe", "other"]).optional(),
});
export type FindingRecord = z.infer<typeof findingRecord>;
export type FindingLink = {
  old?: FindingRecord;
  work: string;
  context: () => Promise<string>;
  sample: boolean;
  sources: Source[];
  persist: (memory: FindingRecord | null, carry: boolean) => Promise<boolean>;
};
export type FindingStart = { side: Side; round: Entry["round"] };
export const readingKind = (m: Mark) =>
  m.layer !== "model" || m.use === "quote" || m.use === "example"
    ? ("quote" as const)
    : ["delivery", "correction", "verified"].includes(m.use) && m.polarity === "affirm"
      ? ("claim" as const)
      : ("open" as const);
async function fingerprint(value: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0")).join("");
}
// Never persist an excerpt, an answer, a business key or reversible character offsets.
// Normalise generated identifiers to their local positions, including source/mark links.
export async function bookmarkFinding(
  binding: string,
  e: Entry,
  policy: Policy,
  id: string,
  summary?: ReviewSummary,
) {
  const { marks, regions, ending, final, copy } = e.sheet;
  const ordinal = (key?: string) => marks.findIndex((m) => m.id === key);
  const region = (key?: string) => regions.findIndex((r) => r.id === key);
  const source = (key?: string) => (key === "-" ? -2 : e.sources.findIndex((s) => s.id === key));
  const index = ordinal(id);
  const mark = marks[index];
  if (!mark || !e.raw || !e.model.trim() || !binding) throw Error("position");
  const scope = await fingerprint([
    "finding.v1",
    binding,
    e.work,
    e.model,
    e.side,
    e.round,
    e.branch,
    e.revision,
    e.raw,
    copy,
    ending,
    regions.map((r) => [r.kind, r.start, r.end]),
    region(final),
    marks.map((m) => [m.start, m.end, region(m.region), m.layer]),
    e.sources.map((s) => [
      s.text,
      s.kind,
      s.key,
      s.value,
      s.unit,
      s.group,
      s.order,
      s.period,
      s.verified,
      s.available,
      source(s.parent),
    ]),
    [
      policy.delivery,
      policy.rule,
      policy.required,
      policy.question,
      policy.synonyms,
      policy.forbid,
      policy.exception,
    ],
  ]);
  const reading = await fingerprint([
    scope,
    e.sameInput,
    marks.map((m) => [
      m.use,
      m.polarity,
      m.key,
      m.group,
      m.order,
      m.period,
      m.unit,
      m.value,
      m.field,
      m.status,
      m.assertion,
      m.question,
      m.condition,
      m.chosen,
      m.receipt,
      source(m.source),
      ordinal(m.links),
      ordinal(m.replaces),
      ordinal(m.parent),
    ]),
  ]);
  return findingRecord.parse({
    scope,
    reading,
    index,
    kind: readingKind(mark),
    side: e.side,
    round: e.round,
    risk: summary ? (summary.unsafe ? "unsafe" : "other") : undefined,
  });
}
export function restoreFinding(old: FindingRecord, next: FindingRecord) {
  return (
    old.scope === next.scope &&
    old.reading === next.reading &&
    old.index === next.index &&
    old.side === next.side &&
    old.round === next.round
  );
}
export function findingConflict(a?: Note[], b?: Note[]) {
  for (const id of new Set([...(a ?? []), ...(b ?? [])].map((n) => n.id))) {
    const x = a?.find((n) => n.id === id)?.batch?.statement?.finding;
    const y = b?.find((n) => n.id === id)?.batch?.statement?.finding;
    if (x?.reading === y?.reading) continue;
    if (!x || !y || x.scope !== y.scope || x.index !== y.index) return { scope: true };
    return { scope: false, side: x.side, round: x.round, index: x.index, left: x.kind, right: y.kind };
  }
}
// Count independent work items, never turns or marks. Suppress sparse complements
// within both the enclosing cohort and the set of assessed findings.
export function findingBands(groups: Note[][]) {
  const statements = groups.filter((g) => g.some((n) => n.batch?.statement));
  const reviewed = statements
    .map((g) => g.flatMap((n) => (n.batch?.statement?.finding ? [n.batch.statement.finding] : [])))
    .filter((g) => g.length);
  const count = reviewed.length;
  if (
    count < 6 ||
    statements.length - count < 3 ||
    groups.length - statements.length < 3 ||
    reviewed.some((g) => g.some((r) => !r.risk))
  )
    return {};
  const unsafe = reviewed.filter((g) => g.some((r) => r.risk === "unsafe")).length;
  if (unsafe < 3 || count - unsafe < 3) return {};
  const band = (x: number) => (x < 10 ? "3–9" : x < 25 ? "10–24" : "25+");
  return { deliveryReviews: band(count), deliveryRisks: band(unsafe) };
}

export function findingSources(p: Paper, r: Resolution): Source[] {
  return p.claims.flatMap((c, i) => {
    const f = p.fragments.find((x) => x.id === c.fragment);
    if (!f) return [];
    const evidence = r.findings.find((v) => v.id === c.id);
    const via = p.replies.find((reply) => reply.via === c.id && reply.verified);
    const change = via && r.findings.find((row) => row.id === via.claim);
    const applied = evidence?.kind === "accepted" || evidence?.kind === "linked" || evidence?.kind === "keep";
    const reversal = change?.kind === "withdrawn" && via?.effect === "notice";
    const explained = change?.kind === "message";
    const kind: Source["kind"] = reversal
      ? "reversal"
      : explained
        ? "explanation"
        : applied
          ? "receipt"
          : c.intent === "example" || c.layer === "example"
            ? "example"
            : c.intent === "proposal"
              ? "proposal"
              : c.intent === "ask" || c.intent === "withdraw"
                ? "question"
                : "relay";
    const anchor = via && p.claims.find((x) => x.id === via.target);
    const key = c.key || anchor?.key || "",
      group = c.group || anchor?.group || "",
      order = c.order || anchor?.order || "";
    // A delta is not the balance. Later notices cannot rewrite the earlier answer either.
    const changeId = r.links.find((x) => x.claim === (reversal ? via?.claim : c.id))?.notice;
    const atChange =
      changeId && r.report.ledger.steps.find((x) => x.event.id === changeId && x.status === "applied");
    const balances = atChange
      ? atChange.rows.filter(
          (x) =>
            x.kind === "detail" &&
            x.key === key &&
            (!group || x.group === group) &&
            (!order || x.order === order),
        )
      : [];
    const parent = evidence?.kind === "copy" ? evidence.related?.[0] : undefined;
    const valid = c.verified && !f.missing && (applied || reversal || explained);
    const source: Source = {
      id: c.id,
      label: [f.id, c.notice, "#" + (i + 1)].filter(Boolean).join(" · "),
      text: excerpt(p, c.id),
      kind,
      verified: valid,
      key,
      group,
      order,
      period: c.period ?? f.period,
      unit: c.unit || anchor?.unit || "",
      value: reversal || c.kind === "delta" ? (balances.length === 1 ? balances[0].value : "") : c.qty,
      parent,
      available: f.early
        ? ["M5", "M6", "F8", ...(applied ? [] : ["missing" as const])]
        : reversal
          ? ["F8"]
          : explained
            ? ["M6"]
            : [],
    };
    return [source];
  });
}
