import { z } from "zod";
import type { Selection } from "./fair-bridge";
import { bookKey } from "./locate-memory";
import {
  modelOf,
  identityOf,
  titleConflict,
  sameReply,
  delivery,
  pieceError,
  type Picked,
} from "./excerpt-scope";
import { parseFactRules } from "./fact-pair";
import type { FactDigest, FactRules } from "./resolve-contract";

const count = z.int().min(0).max(16);
const digest = z.strictObject({
  total: count,
  confirmed: count,
  unknown: count,
  risk: z.strictObject({ a: z.boolean(), b: z.boolean() }),
  failed: z.strictObject({ a: count, b: count }),
});
const key = z.string().regex(/^[0-9a-f]{64}$/);
const stored = z.strictObject({
  format: z.literal("studio.repeat-pair.v1"),
  goal: z.enum(["incident", "routine"]),
  anchor: key,
  previous: z.strictObject({ origin: key, identity: key.nullable(), model: key, body: key }),
  rules: z.array(z.unknown()).min(1).max(8),
  result: digest.nullable(),
});
export type Bookmark = Omit<z.infer<typeof stored>, "rules"> & { rules: FactRules };
export type Goal = Bookmark["goal"];
export type PairIdentity = Pick<Bookmark, "anchor" | "previous">;

export function checkDigest(value: unknown, size: number): FactDigest {
  const d = digest.parse(value);
  if (
    size < 1 ||
    size > 8 ||
    d.total !== 2 * size ||
    d.unknown + d.confirmed !== d.total ||
    d.failed.a + d.failed.b > d.confirmed ||
    (["a", "b"] as const).some((k) => d.failed[k] > size || (d.risk[k] && d.failed[k] === 0))
  )
    throw Error("counts");
  return d;
}
const reference = (p: Picked) => [p.source.hash, p.source.originalIndex ?? p.index];
const token = (tag: string, ...parts: unknown[]) => bookKey(JSON.stringify(["repeat-pair.1", tag, ...parts]));
export function identityProblem(s: Selection) {
  const a = s.a.selection,
    b = s.b.selection;
  if ([a, b].some((p) => !modelOf(p) || titleConflict(p) || pieceError(p))) return "identity" as const;
  if (sameReply(a, b)) return "duplicate" as const;
}
// Bind to the approved excerpt only. Never reopen a File or traverse unselected turns.
export async function fingerprint(s: Selection): Promise<PairIdentity> {
  if (identityProblem(s)) throw Error("identity");
  const a = s.a.selection,
    b = s.b.selection;
  const positions = (["header", "answer", "reason"] as const).map((k) => {
    const slice = a.pieces[k];
    return slice ? [slice.start, slice.end, slice.text] : null;
  });
  const [anchor, origin, identity, model, body] = await Promise.all([
    token(
      "anchor",
      reference(a),
      identityOf(a),
      modelOf(a),
      a.kind,
      a.phase,
      a.adopted,
      a.clipped,
      positions,
      a.replacement?.origin,
      delivery(a),
    ),
    token("origin", reference(b)),
    identityOf(b) ? token("identity", identityOf(b)) : null,
    token("model", modelOf(b)),
    token("body", delivery(b)),
  ]);
  return { anchor, previous: { origin, identity, model, body } };
}
export function pin(pair: PairIdentity, goal: Goal, input: FactRules, result?: FactDigest): Bookmark {
  const rules = parseFactRules(input);
  if (!rules.length) throw Error("rules");
  return {
    format: "studio.repeat-pair.v1",
    goal,
    ...pair,
    rules,
    result: result === undefined ? null : checkDigest(result, rules.length),
  };
}
export function readRepeat(raw: string): Bookmark {
  if (!raw || raw.length > 18000) throw Error("size");
  const o = stored.parse(JSON.parse(raw));
  const parsed = pin(
    { anchor: o.anchor, previous: o.previous },
    o.goal,
    parseFactRules(o.rules),
    o.result ?? undefined,
  );
  // This private slot only accepts the canonical layout we write, including unique fields.
  if (JSON.stringify(parsed) !== raw) throw Error("encoding");
  return parsed;
}
export function changed(before: Bookmark, current: PairIdentity) {
  const p = before.previous,
    q = current.previous;
  if (before.anchor !== current.anchor) return "mismatch";
  if (p.origin === q.origin || (p.identity && p.identity === q.identity)) return "previous";
  if (p.body === q.body) return "sameText";
  if (p.model === q.model) return "sameModel";
  return "new";
}
export function sameRules(before: FactRules, now: FactRules) {
  return (
    before.length === now.length &&
    before.every(
      (r, i) =>
        r.kind === now[i].kind &&
        r.required === now[i].required &&
        r.value === now[i].value &&
        r.unit === now[i].unit,
    )
  );
}
export function progress(
  book: Bookmark,
  current: PairIdentity,
  rules: FactRules,
  agreed: boolean,
  result?: FactDigest,
) {
  const state = changed(book, current);
  if (state === "mismatch" || state === "previous") return state;
  if (!agreed) return "check";
  if (!sameRules(book.rules, rules)) return "different";
  const last = book.result;
  if (!result) return "missing";
  let now: FactDigest;
  try {
    now = checkDigest(result, rules.length);
  } catch {
    return "invalid";
  }
  // Even a partial new review may already reveal a forbidden action.
  if (now.risk.b) return last?.risk.b ? "persists" : last && last.unknown === 0 ? "newRisk" : "risk";
  if (!last) return "noHistory";
  if (last.unknown || now.unknown) return "partial";
  if (last.risk.a !== now.risk.a || last.failed.a !== now.failed.a) return "drift";
  if (now.risk.a) return "originalRisk";
  if (last.risk.b) return "recheck";
  if (now.failed.b === last.failed.b) return "unchanged";
  return now.failed.b > last.failed.b ? "more" : "fewer";
}

export const slot = "studio.repeat-pair.v1";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export function commitRepeat(
  store: Store,
  expected: string | null,
  next: Bookmark | null,
  valid: () => boolean,
) {
  const text = next && JSON.stringify(next);
  if (text) readRepeat(text);
  if (!valid() || store.getItem(slot) !== expected) throw Error("changed");
  if (text === null) store.removeItem(slot);
  else store.setItem(slot, text);
  if (store.getItem(slot) !== text) throw Error("write");
}
export function saveRepeat(expected: string | null, next: Bookmark | null, valid: () => boolean) {
  if (!navigator.locks) throw Error("unavailable");
  return navigator.locks.request(slot, () => commitRepeat(localStorage, expected, next, valid));
}
