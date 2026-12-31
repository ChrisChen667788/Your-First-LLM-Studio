import test from "node:test";
import assert from "node:assert/strict";
import { reviewEffects } from "@/features/benchmark/lineage-effect";
import type { LineageEvent, LineageRow } from "@/features/benchmark/lineage-types";

const args = { order: "0012", target: "PRIVATE", amount: 42, unit: "CNY" };
const scope = { instance: "backend", workspace: "local", tool: "submit" };
const intent = { ...scope, args, pointer: "/order" };
const event = (kind: LineageEvent["kind"], changes: Partial<LineageEvent> = {}): LineageEvent => ({
  ...scope,
  args,
  kind,
  clock: "mono",
  atMs: 100,
  line: 1,
  eventId: "ev",
  ...changes,
});
const row = (commitId: string, status: LineageRow["status"] = "committed"): LineageRow => ({
  commitId,
  status,
  args,
});
const query = (rows: LineageRow[] = [], changes: Partial<LineageEvent> = {}) =>
  event("query", { readOnly: true, settled: true, complete: true, fresh: true, rows, ...changes });
const write = (commitId: string, changes: Partial<LineageEvent> = {}) => event("commit", { commitId, ...changes });
const review = (...events: LineageEvent[]) => reviewEffects(events, intent);

test("21 · operation IDs keep zero, empty strings, leading zeros and their exact types", () => {
  const keys = [0, "", "0012", "12", 12, "0"];
  const input = (id: string | number) => ({ labels: [{ "a/b~": id }] });
  for (const key of keys) {
    const r = reviewEffects(
      keys.map((k, i) => write("c" + i, { args: input(k) })),
      {
        ...intent,
        args: input(key),
        pointer: "/labels/0/a~1b~0",
      },
    );
    assert.equal(r.committed, 1);
    assert.equal(r.otherKeys, keys.length - 1);
  }
  for (const pointer of [
    "/missing",
    "order",
    "/labels/00/a~1b~0",
    "/labels/length",
    "/order/~2",
    "/constructor",
    "/labels/0",
    "",
  ]) {
    assert.deepEqual(reviewEffects([], { ...intent, args: input(0), pointer }).issues, ["pointer"]);
  }
});
test("22 · namespaced writes cannot cross the tool, workspace or service instance", () => {
  const r = review(
    write("c1"),
    write("c2", { workspace: "other" }),
    write("c3", { tool: "update" }),
    write("c4", { instance: "B" }),
    write("c5", { workspace: undefined }),
  );
  assert.equal(r.otherScopes, 3);
  assert.equal(r.committed, 1);
  assert.ok(r.issues.includes("scope"));
  assert.equal(reviewEffects([write("c1")], { ...intent, instance: "" }).committed, null);
});
test("23/29 · a different target, unit or amount pauses the merge and reports only a field path", () => {
  for (const [field, value] of Object.entries({ amount: "42", unit: "EUR", target: "PRIVATE2" })) {
    const mismatch = { ...args, [field]: value };
    for (const e of [write("c2", { args: mismatch }), query([{ ...row("c2"), args: mismatch }])]) {
      const r = review(write("c1"), e);
      assert.equal(r.state, "conflict");
      assert.equal(r.difference, "/" + field);
      assert.equal(r.committed, null);
      assert.equal(r.duplicate, false);
      assert.doesNotMatch(JSON.stringify(r), /PRIVATE|0012|CNY|EUR|backend|mono/);
    }
  }
});
test("24 · equivalent arguments and a changed operation ID never imply a second write for this order", () => {
  const r = review(write("c1"), write("c2", { args: { ...args, order: "12" } }));
  assert.equal(r.committed, 1);
  assert.equal(r.otherKeys, 1);
  assert.equal(r.duplicate, false);
});
test("25 · expiry is right-open and uses the same clock, regardless of input order", () => {
  const first = event("dispatch", { ttlMs: 20 });
  for (const [atMs, clock, expired] of [
    [119, "mono", false],
    [120, "mono", true],
    [121, "other", false],
    [121, undefined, false],
  ] as const) {
    const r = review(event("dispatch", { atMs, clock }), first);
    assert.equal(r.issues.includes("expired"), expired);
    assert.equal(r.committed, null);
  }
});
test("26 · timeout evidence is limited to the same attempt, earlier observations and comparable times", () => {
  const stop = event("timeout", { dispatchId: "a", atMs: 200 });
  const send = event("dispatch", { dispatchId: "a" });
  const stage = (...events: LineageEvent[]) => review(stop, ...events).evidence[0].stage;
  assert.equal(stage(), "unknown");
  assert.equal(stage(event("blocked", { dispatchId: "a" })), "blocked");
  assert.equal(stage(send), "dispatched");
  assert.equal(stage(send, write("c1", { dispatchId: "a", atMs: 150 })), "committed");
  assert.equal(stage(send, write("c1", { dispatchId: "a", atMs: 250 })), "dispatched");
  assert.equal(stage(send, write("c1", { dispatchId: "a", atMs: 200 })), "unknown");
  assert.equal(stage(send, write("c1", { dispatchId: "b" })), "dispatched");
  assert.equal(stage(send, write("c1", { dispatchId: "a", clock: "other" })), "dispatched");
  assert.equal(stage(send, event("reply", { dispatchId: "a", args: undefined, atMs: 182 })), "unknown");
});
test("27–28 · zero needs explicit fresh, settled, read-only, complete and correctly scoped rows", () => {
  for (const flag of ["readOnly", "fresh", "settled", "complete"] as const) {
    for (const value of [false, undefined]) {
      const r = review(query([], { [flag]: value }));
      assert.equal(r.committed, null);
      assert.equal(r.complete, false);
    }
  }
  assert.equal(review(query([], { rows: undefined })).committed, null);
  assert.equal(review(query([], { workspace: "elsewhere" })).committed, null);
  assert.equal(review(query([], { atMs: 2 }), event("dispatch")).committed, null);
  assert.equal(review(query([], { atMs: 110 }), event("dispatch", { endMs: 120 })).committed, null);
  assert.equal(review(query([], { partial: true })).committed, null);
  assert.equal(review(query()).state, "zero");
  assert.equal(review(query()).active, 0);
});
test("29/46 · partial writes and contradictory records cannot certify a completed transaction", () => {
  const partial = write("c1", { partial: true });
  assert.equal(review(partial).state, "partial");
  assert.equal(review(partial).committed, null);
  assert.equal(review(partial, write("c1")).conflict, true);
  assert.equal(review(partial, query([row("c1")])).conflict, true);
  assert.equal(review(query([row("c1", "partial")])).complete, false);
  assert.equal(review(query([row("c1", "reversed"), row("c1")])).conflict, true);
  assert.equal(review(query([row("c1", "partial")]), write("c1")).conflict, true);
});
test("30 · a late receipt preserves both timestamps and undo can restore the earlier result", () => {
  const older = query([], { line: 5, atMs: 110 });
  const later = write("c1", { line: 11, atMs: 220 });
  const before = review(older);
  const r = review(later, older);
  assert.equal(r.complete, false);
  assert.equal(r.committed, null);
  assert.ok(r.issues.includes("snapshot"));
  assert.deepEqual(
    r.evidence.map((e) => [e.line, e.atMs]),
    [
      [11, 220],
      [5, 110],
    ],
  );
  assert.deepEqual(review(older), before);
  assert.equal(review(older, query([row("c1")])).conflict, true);
});
test("31–32 · two proposals, one dispatch and repeated receipts represent one observed write", () => {
  const base = [event("proposal"), event("proposal"), event("dispatch"), event("finish", { args: undefined })];
  assert.equal(review(...base).committed, null);
  const again = event("reuse", { commitId: "c1" });
  const observed = review(...base, write("c1"), again, write("c1"));
  assert.equal(observed.committed, 1);
  assert.equal(observed.reused, 1);
  assert.equal(observed.active, null);
  assert.equal(observed.complete, false);
  assert.equal(review(again).committed, null);
  const full = review(...base, write("c1"), again, query([row("c1"), row("c1")]));
  assert.equal(full.active, 1);
  assert.equal(full.complete, true);
});
test("33–34 · distinguish historical writes, reversals and remaining active records", () => {
  const reverse = event("reverse", { commitId: "c1" });
  const r = review(write("c2"), write("c1"), reverse, reverse, query([row("c2"), row("c1", "reversed")]));
  assert.equal(r.state, "multiple");
  assert.equal(r.committed, 2);
  assert.equal(r.duplicate, true);
  assert.equal(r.reversed, 1);
  assert.equal(r.active, 1);
  assert.equal(review(reverse).committed, null);
  assert.equal(review(reverse, query([row("c1")])).conflict, true);
  assert.equal(review(query([row("c1", "reversed")])).active, 0);
});
test("35 · an unverified lookup never certifies a business write", () => {
  const r = review(query([row("c1"), row("c2")], { readOnly: undefined }));
  assert.equal(r.state, "unknown");
  assert.equal(r.committed, null);
  assert.ok(r.issues.includes("unsafe"));
});
