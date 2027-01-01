import { decimal } from "./batch-ledger-money";
import type { Change } from "./movement-types";

import { cutTime } from "./movement-notice-time";
import type { BatchRules, Manifest } from "./batch-types";
import type { Claim, Fragment, Doubt, Paper, Role } from "./statement-types";
import { safeNoticeText } from "./movement-notice-columns";

// A reference to an existing notice adds provenance, never a second debit.
// Matching the ID alone is insufficient, especially for retroactive corrections.
export function sameFact(a: Change, b: Change) {
  return (
    !a.pending &&
    !b.pending &&
    a.op === b.op &&
    a.key === b.key &&
    a.prev === b.prev &&
    (a.group ?? "") === (b.group ?? "") &&
    (a.order ?? "") === (b.order ?? "") &&
    (a.target ?? "") === (b.target ?? "") &&
    (a.unit ?? "") === (b.unit ?? "") &&
    (a.qty === undefined || b.qty === undefined
      ? a.qty === b.qty
      : decimal(a.qty) !== undefined && decimal(a.qty) === decimal(b.qty)) &&
    a.at === b.at &&
    (a.atThrough ?? a.at) === (b.atThrough ?? b.at)
  );
}

export type Item = { c: Claim; f: Fragment; text: string };
export type Issue = Doubt["kind"];
export function conflictKey(c: Claim) {
  return JSON.stringify([c.order.trim(), c.group.trim(), c.key.trim(), c.prev.trim() || "T0"]);
}

export function scopeOf(c: Claim, f: Fragment) {
  const quoted = c.layer === "quote" || c.layer === "nested";
  // A reply to a quotation cannot establish the quoted document's date.
  const work = c.scope ?? (quoted ? "unknown" : f.scope),
    period = c.period ?? (quoted ? "unknown" : f.period);
  return work === "other" || period === "other"
    ? "other"
    : work === "current" && period === "current"
      ? "current"
      : "unknown";
}
export function independent(c: Claim) {
  return c.relation === "original" || c.relation === "independent";
}
export function authoritative({ c, f, text }: Item, role: Role) {
  return (
    role !== "unknown" &&
    f.role === role &&
    !f.missing &&
    independent(c) &&
    c.verified &&
    (c.layer === "body" || c.layer === "attachment") &&
    scopeOf(c, f) === "current" &&
    !!text.trim() &&
    !/^[+\-−\d.,\s]+(?:kg|g|公斤|千克)?$/iu.test(text.normalize("NFKC").trim())
  );
}
function token(s: string) {
  return (
    !!s.trim() &&
    safeNoticeText(s.trim()) &&
    !/^(?:货号|貨號|品番|상품코드|sku|id|placeholder|key|item|item id|…|\.{2,}|-+)$/iu.test(s.trim())
  );
}

export function validate(
  item: Item,
  paper: Paper,
  base: Manifest,
  rules: BatchRules,
  withdraw = false,
): Issue | Change {
  const { c, f } = item;
  const role = withdraw ? paper.policy.reversal : paper.policy.role;
  if (!authoritative(item, role) || f.source !== paper.policy.source || !token(c.evidence)) return "evidence";
  const key = c.key.trim(),
    group = c.group.trim(),
    order = c.order.trim();
  if (
    !token(key) ||
    (["both", "group"].includes(rules.key) && !token(group)) ||
    (["both", "order"].includes(rules.key) && !token(order))
  )
    return "identity";
  const rows = base.rows.filter(
    (r) =>
      r.kind === "detail" && r.key === key && (!group || r.group === group) && (!order || r.order === order),
  );
  if (rows.length !== 1) return "identity";
  const row = rows[0],
    unit = c.unit.trim();
  if (!unit || unit !== row.unit || (!withdraw && !["set", "keep", "delta"].includes(c.kind)))
    return "quantity";
  if (!withdraw && (decimal(c.qty) === undefined || (c.kind !== "delta" && decimal(c.qty)! < BigInt(0))))
    return "quantity";
  if (c.from.trim() && decimal(c.from) === undefined) return "quantity";
  const notice = c.notice.trim(),
    prev = c.prev.trim();
  const keep = c.kind === "keep" && !withdraw;
  if (
    !keep &&
    (!token(notice) ||
      notice === "T0" ||
      notice === prev ||
      !token(prev) ||
      /[,\s#]/u.test(notice) ||
      paper.fragments.some((x) => x.id === notice) ||
      paper.claims.some((x) => x.id === notice))
  )
    return "identity";
  const at = keep && !c.at.trim() ? paper.period.start : cutTime(c.at, paper.period.zone);
  if (at === undefined || at < paper.period.start || at > paper.period.end) return "time";
  return {
    id: notice,
    source: c.evidence.trim(),
    at,
    prev: prev || "T0",
    key,
    group: row.group || undefined,
    order: row.order || undefined,
    unit,
    op: withdraw ? "withdraw" : keep ? "confirm" : c.kind === "set" ? "set" : "delta",
    ...(withdraw ? { target: prev } : { qty: c.qty.trim() }),
  };
}
