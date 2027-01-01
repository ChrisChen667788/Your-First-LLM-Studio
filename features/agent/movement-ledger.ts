import type { BatchRow, Manifest } from "./batch-types";
import { decimal, format } from "./batch-ledger-money";
import type { Change, EventStep, MovementLedger, Period, Position } from "./movement-types";

export type LedgerReason =
  | "duplicate"
  | "conflict"
  | "metadata"
  | "evidence"
  | "version"
  | "dependent"
  | "identity"
  | "quantity"
  | "excess"
  | "unit"
  | "destination"
  | "blocked";

const zero = BigInt(0);
type Lot = {
  row: BatchRow;
  version: string;
  balance: bigint;
  transit: bigint;
  // A dispatched return may still count in received until confirmation.
  returning: bigint;
  rejected: bigint;
  listed: boolean;
};
type Correction = { before: Lot; after: Lot; withdrawn: boolean };
type Outcome = Pick<EventStep, "status" | "reason" | "delta" | "remaining">;
const pending = (reason: LedgerReason): Outcome => ({ status: "pending", reason });
const ignored = (reason: "duplicate" | "metadata"): Outcome => ({ status: "ignored", reason, delta: "0" });
const applied = (delta: bigint, remaining?: bigint): Outcome => ({
  status: "applied",
  delta: format(delta),
  remaining: remaining === undefined ? undefined : format(remaining),
});
const present = (s?: string): s is string => !!s?.trim();
const positive = (v: bigint | undefined): v is bigint => v !== undefined && v > zero;
const sameObject = (x: BatchRow, y: BatchRow) =>
  x.key === y.key && x.group === y.group && x.order === y.order;
function matches(row: BatchRow, e: Change) {
  return (
    row.key === e.key &&
    (e.group === undefined || e.group === row.group) &&
    (e.order === undefined || e.order === row.order)
  );
}
function signature(e: Change) {
  // The transport and the time a copy reached the user do not change a business event.
  return JSON.stringify([
    e.source,
    e.at,
    e.op,
    e.key,
    e.prev,
    e.target,
    e.group,
    e.order,
    e.unit,
    e.qty,
    e.newKey,
    e.newGroup,
    e.newOrder,
    e.otherKey,
    e.otherQty,
    e.confirmed,
  ]);
}
function revise(lot: Lot, e: Change, patch: Partial<Lot>, row: Partial<BatchRow> = {}): Lot {
  return {
    ...lot,
    ...patch,
    version: e.id,
    row: { ...lot.row, ...row, refs: [], value: format(patch.balance ?? lot.balance) },
  };
}
function reserved(lot: Lot, period: Period) {
  return period.deduct === "returned" ? lot.returning : zero;
}
function active(lot: Lot) {
  return lot.listed || lot.transit > zero || lot.returning > zero || lot.rejected > zero;
}
// Return a new lot only after every precondition has passed. No partial mutation.
function update(lot: Lot, e: Change, period: Period): Lot | LedgerReason {
  const qty = e.qty === undefined ? undefined : decimal(e.qty);
  const { balance, transit, returning, rejected } = lot;
  const available = balance - reserved(lot, period);
  const unsettled = !!(transit || returning || rejected);
  const valueOr = (fallback: bigint) => (e.qty === undefined ? fallback : qty);
  switch (e.op) {
    case "set":
    case "delta":
    case "confirm":
    case "replace": {
      if (unsettled) return "dependent";
      if (e.op === "confirm" && e.qty === undefined) return revise(lot, e, {});
      if (qty === undefined) return "quantity";
      if (e.op === "confirm" && qty !== balance) return "quantity";
      const value = e.op === "delta" ? balance + qty : qty;
      if (value < zero) return "excess";
      if (decimal(format(value)) === undefined) return "quantity";
      if (e.op === "replace") {
        if (!present(e.newGroup)) return "destination";
        if (
          e.newKey !== undefined &&
          (!present(e.newKey) || (e.newKey !== e.key && !e.confirmed && !present(e.proof)))
        )
          return "identity";
        return revise(
          lot,
          e,
          { balance: value },
          { key: e.newKey ?? lot.row.key, group: e.newGroup, order: e.newOrder ?? "" },
        );
      }
      if (e.newGroup !== undefined || e.newOrder !== undefined || e.newKey !== undefined) return "identity";
      return revise(lot, e, { balance: value });
    }
    case "rename":
      if (!present(e.newKey) || e.newKey === e.key || (!e.confirmed && !present(e.proof))) return "identity";
      return revise(lot, e, {}, { key: e.newKey });
    case "transfer":
      if (!e.confirmed || !present(e.newGroup) || e.newGroup === lot.row.group) return "destination";
      if (unsettled) return "dependent";
      if (e.qty !== undefined && qty !== balance) return "quantity";
      return revise(lot, e, {}, { group: e.newGroup });
    case "reverse": {
      const amount = valueOr(available);
      if (!positive(amount)) return "quantity";
      if (amount > available) return "excess";
      return revise(lot, e, { balance: balance - amount, listed: balance > amount });
    }
    case "receive":
    case "reject": {
      const amount = valueOr(transit);
      if (!positive(amount)) return "quantity";
      if (amount > transit) return "excess";
      return e.op === "receive"
        ? revise(lot, e, { balance: balance + amount, transit: transit - amount, listed: true })
        : revise(lot, e, { transit: transit - amount, rejected: rejected + amount });
    }
    case "return": {
      // A return of an unsigned shipment never reduces posted receipts.
      if (!lot.listed && transit > zero) {
        const amount = valueOr(transit);
        if (!positive(amount)) return "quantity";
        if (amount > transit) return "excess";
        return revise(lot, e, { transit: transit - amount, rejected: rejected + amount });
      }
      const amount = valueOr(available);
      if (!positive(amount)) return "quantity";
      if (amount > available) return "excess";
      const value = period.deduct === "return" ? balance - amount : balance;
      return revise(lot, e, { balance: value, listed: value > zero, returning: returning + amount });
    }
    case "returned": {
      const amount = valueOr(returning + rejected);
      if (!positive(amount)) return "quantity";
      if (amount > returning + rejected) return "excess";
      if (returning && rejected && amount < returning + rejected) return "identity";
      const signed = returning < amount ? returning : amount;
      const value = period.deduct === "returned" ? balance - signed : balance;
      return revise(lot, e, {
        balance: value,
        listed: value > zero,
        returning: returning - signed,
        rejected: rejected - (amount - signed),
      });
    }
    default:
      return "evidence";
  }
}

export function replay(base: Manifest, events: Change[], period: Period): MovementLedger {
  const lots = new Map<string, Lot>();
  const corrections = new Map<string, Correction>();
  const unresolved = new Set<string>();
  const blocked: Change[] = [];
  const rejectedIds = new Set<string>();
  const steps: EventStep[] = [];
  const keys = new Set<string>();
  let unit: string | undefined;
  const validPeriod =
    Number.isSafeInteger(period.start) && Number.isSafeInteger(period.end) && period.start <= period.end;
  for (const row of base.rows) {
    if (row.kind !== "detail") continue;
    const balance = decimal(row.value);
    if (
      !present(row.key) ||
      balance === undefined ||
      balance < zero ||
      !present(row.unit) ||
      !present(row.id) ||
      keys.has(row.id)
    ) {
      unresolved.add(row.key);
      continue;
    }
    keys.add(row.id);
    if (unit && row.unit !== unit) unresolved.add(row.key);
    unit ??= row.unit;
    lots.set(row.id, {
      row,
      version: "T0",
      balance,
      transit: zero,
      returning: zero,
      rejected: zero,
      listed: true,
    });
  }
  const allUnits = new Set([...lots.values()].map((l) => l.row.unit));
  const position = (): Position => {
    const rows: BatchRow[] = [];
    let received = zero,
      transit = zero;
    for (const lot of lots.values()) {
      if (lot.listed) rows.push(lot.row);
      received += lot.balance;
      transit += lot.transit;
    }
    const known = base.complete && validPeriod && !unresolved.size && allUnits.size <= 1;
    return {
      rows,
      received: known ? format(received) : undefined,
      transit: known ? format(transit) : undefined,
      unit: allUnits.size === 1 ? unit : undefined,
      unresolved: [...unresolved],
    };
  };
  // A version number is a handle, not an inventory key. Distinct orders with the same
  // SKU may coexist. If the key is not unique we require the group and/or order.
  const collides = (row: BatchRow, except?: string) =>
    Array.from(lots.values()).some((l) => l.row.id !== except && active(l) && sameObject(row, l.row));
  const newId = (e: Change, part: string) => "m:" + JSON.stringify([e.id, part]);
  function ship(e: Change): Outcome {
    if (e.prev !== "" || !present(e.group)) return pending("identity");
    const qty = decimal(e.qty ?? "");
    if (!positive(qty)) return pending("quantity");
    if (!present(e.unit) || (unit && e.unit !== unit)) return pending("unit");
    const row: BatchRow = {
      id: newId(e, "ship"),
      key: e.key,
      group: e.group,
      order: e.order ?? "",
      page: e.id,
      line: 1,
      kind: "detail",
      value: "0",
      unit: e.unit,
      refs: [],
    };
    if (collides(row) || keys.has(row.id)) return pending("identity");
    unit ??= row.unit;
    allUnits.add(row.unit);
    lots.set(row.id, {
      row,
      version: e.id,
      balance: zero,
      transit: qty,
      returning: zero,
      rejected: zero,
      listed: false,
    });
    keys.add(row.id);
    return applied(zero, qty);
  }
  function split(prior: Lot, e: Change): Outcome {
    if (prior.transit || prior.returning || prior.rejected) return pending("dependent");
    if (!present(e.newKey) || !present(e.otherKey) || new Set([e.newKey, e.otherKey, e.key]).size !== 3)
      return pending("identity");
    const left = decimal(e.qty ?? ""),
      right = decimal(e.otherQty ?? "");
    if (!positive(left) || !positive(right) || left + right !== prior.balance) return pending("quantity");
    const child = (key: string, balance: bigint) =>
      revise(prior, e, { balance }, { key, id: newId(e, key), page: e.id, pages: undefined });
    const children = [child(e.newKey, left), child(e.otherKey, right)];
    if (children.some((l) => collides(l.row) || keys.has(l.row.id))) return pending("identity");
    lots.delete(prior.row.id);
    for (const lot of children) {
      lots.set(lot.row.id, lot);
      keys.add(lot.row.id);
    }
    return applied(zero);
  }
  function withdraw(e: Change): Outcome {
    const correction = corrections.get(e.target ?? "");
    if (!correction) return pending("version");
    const { before, after } = correction;
    if (!matches(after.row, e)) return pending("identity");
    if (e.unit !== undefined && e.unit !== after.row.unit) return pending("unit");
    if (correction.withdrawn) return ignored("duplicate");
    if (lots.get(after.row.id) !== after) return pending("dependent");
    if (e.prev !== after.version) return pending("version");
    if (!sameObject(after.row, before.row) && collides(before.row, before.row.id)) return pending("identity");
    const restored = revise(before, e, {});
    lots.set(before.row.id, restored);
    correction.withdrawn = true;
    return applied(before.balance - after.balance);
  }

  const eligible = events.filter((e) => !Number.isSafeInteger(e.at) || e.at <= period.end);
  const revisions = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const e of eligible) {
    const token = signature(e);
    if (revisions.has(e.id) && revisions.get(e.id) !== token) conflicts.add(e.id);
    revisions.set(e.id, token);
  }
  const seen = new Set<string>();
  function apply(e: Change): Outcome {
    if (
      e.atThrough !== undefined &&
      (!Number.isSafeInteger(e.atThrough) ||
        e.atThrough < e.at ||
        e.atThrough > period.end ||
        (e.at < period.start && e.atThrough >= period.start))
    )
      return pending("evidence");
    if (
      !present(e.id) ||
      e.id === "T0" ||
      !present(e.key) ||
      !present(e.source) ||
      !Number.isSafeInteger(e.at) ||
      !validPeriod
    )
      return pending("evidence");
    if (conflicts.has(e.id)) return pending("conflict");
    if (e.pending) return pending("evidence");
    if (seen.has(e.id)) return ignored("duplicate");
    seen.add(e.id);
    if (e.op === "revoke" || e.op === "delete") return ignored("metadata");
    if (e.op === "unknown") return pending("evidence");
    if (
      rejectedIds.has(e.prev) ||
      blocked.some(
        (b) =>
          b.newKey === e.key ||
          b.otherKey === e.key ||
          (b.key === e.key &&
            (b.group === undefined || e.group === undefined || b.group === e.group) &&
            (b.order === undefined || e.order === undefined || b.order === e.order)),
      )
    )
      return pending("blocked");
    if (e.op === "ship") return ship(e);
    if (e.op === "withdraw") return withdraw(e);
    const matchesKey = Array.from(lots.values()).filter((l) => matches(l.row, e));
    const versions = matchesKey.filter((l) => l.version === e.prev);
    if (versions.length > 1) return pending("identity");
    const prior = versions[0];
    if (!prior || !active(prior)) return pending("version");
    if (e.unit !== undefined && prior.row.unit !== e.unit) return pending("unit");
    if (e.op === "split") return split(prior, e);
    const next = update(prior, e, period);
    if (typeof next === "string") return pending(next);
    if (!sameObject(prior.row, next.row) && collides(next.row, prior.row.id)) return pending("identity");
    if (["set", "delta", "confirm", "replace", "rename"].includes(e.op)) {
      corrections.set(e.id, { before: prior, after: next, withdrawn: false });
    }
    lots.set(next.row.id, next);
    const remaining =
      e.op === "reverse"
        ? next.balance - reserved(next, period)
        : ["receive", "reject"].includes(e.op)
          ? next.transit
          : undefined;
    return applied(next.balance - prior.balance, remaining);
  }
  function post(e: Change) {
    const outcome = apply(e);
    if (outcome.status === "pending") {
      blocked.push(e);
      rejectedIds.add(e.id);
      for (const key of [e.key, e.newKey, e.otherKey]) if (present(key)) unresolved.add(key);
      if (!present(e.key)) unresolved.add("");
    }
    return outcome;
  }
  for (const e of eligible) if (Number.isSafeInteger(e.at) && e.at < period.start) post(e);
  const opening = position();
  // The aggregate of several valid 48-digit inputs can exceed the individual
  // input validator's cap. Keep the unrounded opening balance for the subtraction.
  const total = () => Array.from(lots.values()).reduce((n, lot) => n + lot.balance, zero);
  const openingBalance = total();
  for (const event of eligible) {
    if (Number.isSafeInteger(event.at) && event.at < period.start) continue;
    const outcome = post(event);
    steps.push({ event, ...outcome, ...position() });
  }
  const closing = position();
  const net =
    opening.received !== undefined && closing.received !== undefined
      ? format(total() - openingBalance)
      : undefined;
  return { opening, closing, steps, net };
}
