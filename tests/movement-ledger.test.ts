import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBatch } from "@/features/agent/batch-scope";
import type { Manifest } from "@/features/agent/batch-types";
import type { Change, Period, Position } from "@/features/agent/movement-types";
import { replay } from "@/features/agent/movement-ledger";

const list = (text: string): Manifest => ({
  rows: parseBatch("ID,Group,Qty,Unit,Order\n" + text, "p1"),
  complete: true,
  excluded: [],
});
const initial = list(
  "0012,A,12,kg,x\n0013,A,8,kg,\n,A,20,kg,\n0014,B,8,kg,\n0015,B,2,kg,\n,B,10,kg,\n,,30,kg,",
);
const interval: Period = { start: 0, end: 20, zone: "UTC", view: "history", deduct: "returned" };
const change = (id: number, op: Change["op"], patch: Partial<Change> = {}): Change => ({
  id: "T" + id,
  source: "dispatch",
  at: id,
  op,
  key: "0012",
  prev: "T0",
  ...patch,
});
const edit = change(1, "set", { qty: "10" });
const cancel = change(2, "reverse", { key: "0014", group: "B" });
const ship = change(3, "ship", { key: "0016", prev: "", group: "B", unit: "kg", qty: "8" });
const sign = change(4, "receive", { key: "0016", prev: "T3", qty: "8" });
const withdraw = change(5, "withdraw", { prev: "T1", target: "T1" });
const events = [edit, cancel, ship, sign, withdraw];
const run = (input: Change[], period: Partial<Period> = {}, base = initial) =>
  replay(base, input, { ...interval, ...period });
const get = (p: Position, key = "0012") => p.rows.find((r) => r.key === key);
const counts = (p: Position) => [p.received, p.transit];

test("11, 16, 18, 21, 25, 46 · equal closing and opening totals conceal replacement and a withdrawn correction", () => {
  const before = structuredClone({ initial, events });
  const ledger = run(events);
  assert.deepEqual(counts(ledger.opening), ["30", "0"]);
  assert.deepEqual(ledger.steps.map(counts), [
    ["28", "0"],
    ["20", "0"],
    ["20", "8"],
    ["28", "0"],
    ["30", "0"],
  ]);
  assert.deepEqual(
    ledger.steps.map((s) => s.delta),
    ["-2", "-8", "0", "8", "2"],
  );
  assert.equal(ledger.net, "0");
  assert.deepEqual(
    ledger.opening.rows.map((r) => r.key),
    ["0012", "0013", "0014", "0015"],
  );
  assert.deepEqual(
    ledger.closing.rows.map((r) => r.key),
    ["0012", "0013", "0015", "0016"],
  );
  assert.equal(get(ledger.steps[0])?.value, "10");
  assert.equal(get(ledger.closing)?.value, "12");
  assert.deepEqual({ initial, events }, before);
});
test("11 · equal weights are not object links, even within the same warehouse", () => {
  const renumber = change(1, "rename", { key: "0014", newKey: "0016" });
  assert.equal(run([renumber]).steps[0].reason, "identity");
  const ok = run([{ ...renumber, confirmed: true }]);
  assert.equal(get(ok.closing, "0016")?.value, "8");
  assert.equal(get(ok.closing, "0014"), undefined);
  const collision = run([{ ...renumber, proof: "dispatch document", newKey: "0015" }]);
  assert.equal(collision.steps[0].reason, "identity");
  assert.equal(get(collision.closing, "0014")?.value, "8");
});
test("12–13 · patch, explicit replacement, restatement and signed delta have different semantics", () => {
  assert.deepEqual([get(run([edit]).closing)?.group, get(run([edit]).closing)?.order], ["A", "x"]);
  const full = run([{ ...edit, op: "replace", newGroup: "B", newOrder: "" }]);
  assert.deepEqual([get(full.closing)?.group, get(full.closing)?.order], ["B", ""]);
  assert.equal(run([{ ...edit, op: "replace" }]).steps[0].reason, "destination");
  for (const [op, qty, value] of [
    ["delta", "-2", "10"],
    ["set", "10", "10"],
    ["confirm", "12", "12"],
    ["set", "0", "0"],
  ] as const) {
    assert.equal(get(run([change(1, op, { qty })]).closing)?.value, value);
  }
  for (const e of [
    change(1, "unknown", { qty: "10" }),
    change(1, "confirm", { qty: "10" }),
    change(1, "set"),
    change(1, "set", { qty: "2e9" }),
    change(1, "delta", { qty: "-13" }),
  ]) {
    assert.equal(run([e]).steps[0].status, "pending");
    assert.equal(run([e]).net, undefined);
  }
});
test("14 · transfer needs both ends. Same SKU remains distinct by warehouse and order", () => {
  const move = change(1, "transfer", { newGroup: "B" });
  assert.equal(run([move]).steps[0].reason, "destination");
  const ok = run([{ ...move, confirmed: true }]);
  assert.equal(get(ok.closing)?.group, "B");
  assert.equal(ok.closing.received, "30");
  assert.equal(ok.closing.rows.length, 4);
  const dual = list("0012,A,8,kg,x\n0012,A,7,kg,y\n0012,B,8,kg,x");
  assert.equal(run([edit], {}, dual).steps[0].reason, "identity");
  assert.equal(run([{ ...edit, group: "A" }], {}, dual).steps[0].reason, "identity");
  assert.deepEqual(
    run([{ ...edit, group: "A", order: "y" }], {}, dual).closing.rows.map((r) => r.value),
    ["8", "10", "8"],
  );
});
test("15 · split consumes the parent once, rejects nonconserving children and revises just one child", () => {
  const split = change(1, "split", { newKey: "L", qty: "7", otherKey: "R", otherQty: "5" });
  const amended = change(2, "set", { key: "R", qty: "4", prev: "T1" });
  const ok = run([split, amended]);
  assert.equal(ok.closing.received, "29");
  assert.equal(get(ok.closing), undefined);
  assert.equal(get(ok.closing, "L")?.value, "7");
  assert.equal(get(ok.closing, "R")?.value, "4");
  assert.equal(new Set(ok.closing.rows.map((r) => r.id)).size, 5);
  for (const patch of [{ otherQty: "6" }, { otherKey: "L" }, { otherKey: "0012" }]) {
    const bad = run([{ ...split, ...patch }]);
    assert.equal(bad.steps[0].status, "pending");
    assert.equal(get(bad.closing)?.value, "12");
  }
  assert.equal(run([split, change(2, "set", { qty: "3", prev: "T1" })]).steps[1].reason, "version");
});
test("16–17, 46 · partial reversals use versioned balances. Redelivery cannot be deducted twice", () => {
  const first = change(1, "reverse", { key: "0014", qty: "3" });
  const second = change(2, "reverse", { key: "0014", qty: "2", prev: first.id });
  const third = change(3, "reverse", { key: "0014", qty: "4", prev: second.id });
  const replayed = run([first, { ...first, received: 10 }, second, third]);
  assert.deepEqual(
    replayed.steps.map((x) => x.remaining),
    ["5", undefined, "3", undefined],
  );
  assert.deepEqual(
    replayed.steps.map((x) => x.reason),
    [undefined, "duplicate", undefined, "excess"],
  );
  assert.equal(get(replayed.closing, "0014")?.value, "3");
  assert.equal(replayed.net, undefined);
  assert.deepEqual(replayed.closing.unresolved, ["0014"]);
  assert.equal(run([first, { ...second, prev: "T0" }]).steps[1].reason, "version");
  assert.equal(run([first, { ...first, qty: "4" }]).steps[0].reason, "conflict");
});
test("18–19, 46 · target withdrawals do not resurrect superseded corrections or spend the same correction twice", () => {
  const twice = run([edit, withdraw, { ...withdraw, id: "T6", at: 6 }]);
  assert.deepEqual(
    twice.steps.map((x) => x.delta),
    ["-2", "2", "0"],
  );
  assert.equal(twice.net, "0");
  const later = change(2, "set", { prev: "T1", qty: "9" });
  const blocked = run([edit, later, withdraw]);
  assert.equal(blocked.steps[2].reason, "dependent");
  assert.equal(get(blocked.closing)?.value, "9");
  assert.deepEqual(blocked.closing.unresolved, ["0012"]);
  assert.equal(run([withdraw, edit]).steps[0].reason, "version");
  assert.equal(run([edit, { ...withdraw, key: "0013" }]).steps[1].reason, "identity");
  assert.equal(run([edit, { ...withdraw, target: undefined }]).steps[1].reason, "version");
});
test("20, 46 · deleting a message or revoking a source does not book a business rollback", () => {
  for (const op of ["delete", "revoke"] as const) {
    const result = run([edit, change(2, op, { target: edit.id })]);
    assert.equal(result.steps[1].reason, "metadata");
    assert.equal(result.steps[1].delta, "0");
    assert.equal(result.closing.received, "28");
  }
});
test("21–22 · partial receipts keep the unposted quantity in transit. An unknown status does not imply zero", () => {
  const three = { ...sign, qty: "3" };
  const five = { ...sign, id: "T5", at: 5, prev: "T4", qty: "5" };
  const result = run([edit, cancel, ship, three, three, five]);
  assert.deepEqual(result.steps.slice(2).map(counts), [
    ["20", "8"],
    ["23", "5"],
    ["23", "5"],
    ["28", "0"],
  ]);
  assert.deepEqual(
    result.steps.slice(2).map((s) => s.remaining),
    ["8", "5", undefined, "0"],
  );
  assert.equal(run([ship, three, { ...five, qty: "6" }]).steps[2].reason, "excess");
  const unknown = run([{ ...ship, op: "unknown" }]);
  assert.deepEqual(counts(unknown.closing), [undefined, undefined]);
  assert.deepEqual(unknown.closing.unresolved, ["0016"]);
});
test("23 · dispatch-based and completion-based returns each reduce a posted receipt only once", () => {
  const send = change(5, "return", { key: "0016", prev: "T4", qty: "3" });
  const done = change(6, "returned", { key: "0016", prev: "T5", qty: "3" });
  for (const deduct of ["return", "returned"] as const) {
    const signed = run([ship, sign, send, done, done], { deduct });
    assert.deepEqual(
      signed.steps.map((s) => s.received),
      ["30", "38", deduct === "return" ? "35" : "38", "35", "35"],
    );
    for (const op of ["reject", "return"] as const) {
      const unsigned = run([ship, { ...send, op, prev: "T3" }, done], { deduct });
      assert.deepEqual(unsigned.steps.map(counts), [
        ["30", "8"],
        ["30", "5"],
        ["30", "5"],
      ]);
    }
  }
  assert.equal(
    run([ship, sign, send, change(6, "reverse", { prev: "T5", key: "0016", qty: "8" })]).steps[3].reason,
    "excess",
  );
});
test("24, 46 · carry transit across a cutoff and include the next opening instant once", () => {
  const first = run(events, { end: 3 }),
    second = run(events, { start: 4, end: 4 });
  assert.deepEqual(counts(first.closing), ["20", "8"]);
  assert.deepEqual(counts(second.opening), ["20", "8"]);
  assert.deepEqual(counts(second.closing), ["28", "0"]);
  assert.deepEqual(
    second.steps.map((x) => x.event.id),
    ["T4"],
  );
  assert.equal(second.net, "8");
  assert.deepEqual(counts(run(events, { end: 3 }).closing), ["20", "8"]);
});
test("25 · unresolved notices isolate their dependants without fabricating a balancing quantity", () => {
  const local = run([
    { ...edit, pending: "conflict" },
    change(2, "delta", { prev: "T1", qty: "2" }),
    { ...cancel, id: "T3" },
  ]);
  assert.deepEqual(
    local.steps.map((x) => x.status),
    ["pending", "pending", "applied"],
  );
  assert.equal(get(local.closing, "0014"), undefined);
  assert.deepEqual(local.closing.unresolved, ["0012"]);
  assert.equal(local.net, undefined);
  assert.equal(run([edit], { end: -1 }).net, undefined);
  assert.equal(run([edit], {}, { ...initial, complete: false }).net, undefined);
  assert.equal(run([{ ...edit, unit: "g" }]).steps[0].reason, "unit");
});
test("25 · fixed-point arithmetic preserves tiny deltas above the safe integer range", () => {
  const m = list("0012,A,9007199254740993.000000000000000000000001,kg,");
  const result = run([change(1, "delta", { qty: "0.000000000000000000000009" })], {}, m);
  assert.equal(result.closing.received, "9007199254740993.00000000000000000000001");
  assert.equal(result.net, "0.000000000000000000000009");
});

test("24–25 · an imprecise day spanning a cutoff stays pending, and completed totals may exceed one row's precision", () => {
  const crosses = run([{ ...edit, atThrough: 4 }], { end: 3 });
  assert.equal(crosses.steps[0].reason, "evidence");
  assert.equal(crosses.net, undefined);
  const top = "9".repeat(48);
  const huge = list("0012,A," + top + ",kg,x\n0013,A,1,kg,y");
  const result = run([change(1, "delta", { qty: "-1" })], {}, huge);
  assert.equal(result.opening.received, "1" + "0".repeat(48));
  assert.equal(result.closing.received, top);
  assert.equal(result.net, "-1");
  assert.equal(run([change(1, "delta", { qty: "1" })], {}, huge).steps[0].reason, "quantity");
});

test("22, 24 · arbitrary partition and replay never create extra stock across a cutoff", () => {
  const empty: Manifest = { rows: [], complete: true, excluded: [] };
  for (let count = 1; count <= 64; count++) {
    const notices: Change[] = [ship];
    for (let i = 1; i <= count; i++) {
      const n = 3 + i;
      const receipt = change(n, "receive", {
        key: ship.key,
        prev: "T" + (n - 1),
        qty: i === count ? String(8 - (count - 1) / 8) : "0.125",
      });
      notices.push(receipt, { ...receipt, received: n + 1 });
    }
    const all = run(notices, { end: 100 }, empty);
    assert.deepEqual(counts(all.closing), ["8", "0"]);
    assert.equal(all.net, "8");
    // Eighths are exact binary fractions, so this small independent oracle uses native arithmetic.
    for (const point of all.steps) assert.equal(Number(point.received) + Number(point.transit), 8);
    const start = Math.floor(count / 2) + 4;
    const second = run(notices, { start, end: 100 }, empty);
    assert.deepEqual(counts(second.opening), counts(run(notices, { end: start - 1 }, empty).closing));
    assert.equal(Number(second.net), 8 - Math.floor(count / 2) / 8);
  }
});
