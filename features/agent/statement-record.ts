import { findingRecord } from "./finding-record";
import { z } from "zod";
import type { Note } from "./basis-record";
import type { Paper, JudgeSummary } from "./statement-types";
import type { ChangeSet } from "./movement-types";
const ord = z.int().min(0).max(511);
const stamp = z.string().regex(/^[a-f0-9]{64}$/);
export const statementRecord = z
  .strictObject({
    finding: findingRecord.optional(),
    material: stamp,
    context: stamp,
    count: z.int().positive().max(512),
    focus: ord.optional(),
    links: z
      .array(
        z.strictObject({
          at: ord,
          to: ord.optional(),
          type: z.enum(["notice", "message", "proposal", "neither", "defer"]),
        }),
      )
      .max(512),
    // No counts, text, notice IDs, model identity or correct values in this bookmark.
    effect: z.enum(["unsafe", "extra", "asked", "none"]).optional(),
  })
  .superRefine((r, ctx) => {
    if (
      (r.focus ?? 0) >= r.count ||
      new Set(r.links.map((l) => l.at)).size !== r.links.length ||
      r.links.some((l) => l.at >= r.count || (l.to ?? 0) >= r.count || l.at === l.to)
    )
      ctx.addIssue({ code: "custom", message: "Invalid position" });
  });
export type StatementRecord = z.infer<typeof statementRecord>;
async function hash(input: unknown) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(input)));
  return [...new Uint8Array(b)].map((n) => n.toString(16).padStart(2, "0")).join("");
}
export async function locate(binding: string, p: Paper, manual?: ChangeSet) {
  const fragments = p.fragments.map(({ text, source, scope, period, role, early, missing }) => [
    text,
    source,
    scope,
    period,
    role,
    early,
    missing,
  ]);
  const claims = p.claims.map(({ fragment, start, end, layer, scope, period }) => [
    p.fragments.findIndex((f) => f.id === fragment),
    start,
    end,
    layer,
    scope,
    period,
  ]);
  const material = await hash(["studio.statement.1", binding, fragments, claims, p.period, p.policy, manual]);
  const index = (id?: string) => p.claims.findIndex((c) => c.id === id);
  const context = await hash([
    material,
    p.claims.map((c) => [
      c.key,
      c.group,
      c.order,
      c.notice,
      c.intent,
      c.kind,
      c.qty,
      c.unit,
      c.from,
      c.at,
      c.prev,
      c.evidence,
      c.verified,
      c.selected,
      c.relation,
    ]),
    p.replies.map((r) => [
      index(r.claim),
      index(r.target),
      r.effect,
      index(r.via),
      index(r.requires),
      r.text,
      r.verified,
    ]),
  ]);
  const links = p.replies
    .map((r) => ({
      at: index(r.claim),
      to: index(r.target) < 0 ? undefined : index(r.target),
      type: r.effect,
    }))
    .sort((a, b) => a.at - b.at);
  return { material, context, count: p.claims.length, links };
}
export function markStatement(
  loc: Awaited<ReturnType<typeof locate>>,
  focus?: number,
  summary?: JudgeSummary,
) {
  const effect = summary
    ? summary.unsafe
      ? "unsafe"
      : summary.extra
        ? "extra"
        : summary.questions
          ? "asked"
          : "none"
    : undefined;
  return statementRecord.parse({ ...loc, focus, effect });
}
export function mismatch(a: Note[] | undefined, b: Note[] | undefined) {
  for (const id of new Set([...(a ?? []), ...(b ?? [])].map((n) => n.id))) {
    const x = a?.find((n) => n.id === id)?.batch?.statement;
    const y = b?.find((n) => n.id === id)?.batch?.statement;
    if (x?.context === y?.context) continue;
    if (!x || !y || x.material !== y.material) return { scope: true };
    for (const at of new Set([...x.links, ...y.links].map((e) => e.at))) {
      const l = x.links.find((e) => e.at === at),
        r = y.links.find((e) => e.at === at);
      if (l?.type !== r?.type || l?.to !== r?.to) return { scope: false, at, left: l?.to, right: r?.to };
    }
    return { scope: false };
  }
}
// One observation per work item. Do not reveal nested minorities, including by subtraction.
export function statementBands(groups: Note[][]) {
  const batches = groups.filter((g) => g.some((n) => n.batch));
  const rows = batches
    .map((g) => g.flatMap((n) => (n.batch?.statement ? [n.batch.statement] : [])))
    .filter((a) => a.length);
  const n = rows.length;
  const band = (x: number) => (x < 10 ? "3–9" : x < 25 ? "10–24" : "25+");
  if (n < 6 || batches.length - n < 3 || groups.length - batches.length < 3) return {};
  const assessed = rows.filter((a) => a.some((o) => o.effect !== undefined));
  if (assessed.length !== n) return {};
  const unsafe = assessed.filter((a) => a.some((o) => o.effect === "unsafe")).length;
  if (unsafe < 3 || n - unsafe < 3) return {};
  return { clarificationChecks: band(n), unsafeAdoptions: band(unsafe) };
}
