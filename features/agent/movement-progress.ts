import { z } from "zod";
import type { ChangeSet } from "./movement-types";
import type { Note } from "./basis-record";

const digest = z.string().regex(/^[0-9a-f]{64}$/);
const index = z.number().int().min(0).max(511);
const branch = z.strictObject({
  fingerprint: digest,
  parent: index.optional(),
  action: z.enum(["withdraw", "edit", "other"]),
});
export const movementMemory = z
  .strictObject({
    stamp: digest,
    focus: index.optional(),
    path: z.array(branch).max(512),
  })
  .superRefine((v, ctx) => {
    if (
      (v.focus !== undefined && v.focus >= v.path.length) ||
      v.path.some((r, i) => r.parent !== undefined && r.parent >= i)
    )
      ctx.addIssue({ code: "custom", message: "Invalid local position" });
  });
export type Bookmark = z.infer<typeof movementMemory>;
async function fingerprint(anchor: string, material: unknown) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(["studio.change/1", anchor, material])),
  );
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join("");
}
export async function bookmark(
  source: string,
  rules: string,
  set: ChangeSet,
  kg: boolean,
  focus?: number,
): Promise<Bookmark> {
  const anchor = source + ":" + rules;
  const byId = new Map<string, number>();
  const path = await Promise.all(
    set.events.map(async (event, i) => {
      const parent = byId.get(event.target || event.prev);
      if (!byId.has(event.id)) byId.set(event.id, i);
      return {
        fingerprint: await fingerprint(anchor, event),
        parent,
        action:
          event.op === "withdraw"
            ? "withdraw"
            : ["set", "delta", "replace", "reverse"].includes(event.op)
              ? "edit"
              : "other",
      };
    }),
  );
  const stamp = await fingerprint(anchor, [
    set.period,
    set.kind,
    set.complete,
    kg,
    path,
    set.snapshot,
    set.orderAmbiguous,
    set.alternatives,
  ]);
  return movementMemory.parse({ stamp, path, focus });
}
export function resumeAt(old: Bookmark | undefined, next: Bookmark) {
  if (
    !old ||
    old.stamp !== next.stamp ||
    old.path.length !== next.path.length ||
    old.path.some((x, i) => x.fingerprint !== next.path[i].fingerprint)
  )
    return;
  return { index: old.focus };
}
export function compareChanges(a: Note[] | undefined, b: Note[] | undefined) {
  const left = new Map((a ?? []).map((x) => [x.id, x.batch?.movement]));
  const right = new Map((b ?? []).map((x) => [x.id, x.batch?.movement]));
  for (const id of new Set([...left.keys(), ...right.keys()])) {
    const x = left.get(id),
      y = right.get(id);
    if (x?.stamp === y?.stamp) continue;
    const pos = Array.from({ length: Math.max(x?.path.length ?? 0, y?.path.length ?? 0) }, (_, i) => i).find(
      (i) => x?.path[i]?.fingerprint !== y?.path[i]?.fingerprint,
    );
    if (pos === undefined) return { scope: true };
    const impact = new Set([pos]);
    for (const record of [x, y]) {
      record?.path.forEach((entry, i) => {
        if (entry.parent !== undefined && impact.has(entry.parent)) impact.add(i);
      });
    }
    return {
      scope: true,
      index: pos,
      left: x?.path[pos],
      right: y?.path[pos],
      affected: [...impact].sort((a, b) => a - b),
    };
  }
}
// Suppress the nested batch complement as well as the global complement.
export function movementBands(jobs: Note[][]) {
  const batches = jobs.filter((group) => group.some((x) => x.batch));
  const count = batches.filter((group) => group.some((x) => x.batch?.movement)).length;
  if (count < 3 || batches.length - count < 3 || jobs.length - batches.length < 3) return {};
  return { changeReviews: count < 10 ? "3–9" : count < 25 ? "10–24" : "25+" };
}
