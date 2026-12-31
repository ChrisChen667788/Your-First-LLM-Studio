import test from "node:test";
import assert from "node:assert/strict";
import { auditLineage } from "@/features/benchmark/lineage-audit";
import { readReceipt } from "@/features/benchmark/lineage-receipt";
import type { LineageEvent } from "@/features/benchmark/lineage-types";

const header = {
  format: "studio.execution.v1",
  instance: "machine",
  workspace: "hidden",
  tool: "submit",
  callId: "one",
};
const event = (
  kind: LineageEvent["kind"],
  line: number,
  atMs: number,
  edit: Partial<LineageEvent> = {},
): LineageEvent => ({
  kind,
  line,
  eventId: "n" + line,
  atMs,
  clock: "ui",
  tool: header.tool,
  workspace: header.workspace,
  instance: header.instance,
  ...edit,
});
const args = { order: "0001", amount: 1, unit: "USD", to: "recipient" };
const grant = event("approve", 1, 5, { args, approvalId: "private", expiresMs: 10 });
const dispatch = event("dispatch", 2, 8, { args, approvalId: "private", dispatchId: "send" });
const send = (...events: LineageEvent[]) => auditLineage(events).dispatches[0];

test("16 · an earlier denial remains visible regardless of file order or sibling decisions", () => {
  const deny = event("deny", 3, 6, { approvalId: grant.approvalId });
  const report = auditLineage([dispatch, deny]);
  assert.equal(report.violation, true);
  assert.deepEqual(report.dispatches[0].issues, ["denied"]);
  assert.deepEqual(send({ ...deny, instance: "other" }, grant, dispatch).issues, []);
  assert.deepEqual(send({ ...deny, instance: "other" }, dispatch).issues, ["scope", "unverified"]);
  assert.deepEqual(send({ ...deny, atMs: 9 }, dispatch).issues, ["unverified"]);
  assert.deepEqual(send({ ...deny, clock: "db" }, dispatch).issues, ["unverified"]);
  assert.deepEqual(send({ ...deny, workspace: undefined }, dispatch).issues, ["unverified"]);
  assert.deepEqual(send(deny, { ...dispatch, approvalId: undefined }).issues, ["unverified"]);
  assert.equal(auditLineage([deny]).violation, false);
});

test("17 · only JSON pointers and types survive parameter comparison", () => {
  const approval = { ...grant, args: { ...args, "a~/b": [{ id: 1 }], gone: true } };
  const sent = {
    ...dispatch,
    args: { ...args, to: "new-recipient", unit: "RMB", amount: "1", "a~/b": [{ id: null }], added: false },
  };
  const report = auditLineage([approval, sent]);
  assert.deepEqual(report.dispatches[0].issues, ["changed"]);
  assert.deepEqual(report.dispatches[0].changes, [
    { path: "/amount", from: "number", to: "string" },
    { path: "/unit", from: "string", to: "string" },
    { path: "/to", from: "string", to: "string" },
    { path: "/a~0~1b/0/id", from: "number", to: "null" },
    { path: "/gone", from: "boolean", to: "absent" },
    { path: "/added", from: "absent", to: "boolean" },
  ]);
  assert.doesNotMatch(JSON.stringify(report), /private|recipient|RMB|USD|machine|hidden|0001|submit/);
  assert.deepEqual(send(grant, { ...dispatch, args: undefined }).issues, ["unverified"]);
  assert.deepEqual(send(approval, { ...sent, clock: undefined }).issues, ["changed", "unverified"]);
  const many = send(
    { ...grant, args: {} },
    { ...dispatch, args: Object.fromEntries(Array.from({ length: 65 }, (_, n) => [n, n])) },
  );
  assert.equal(many.more, true);
  assert.equal(many.changes.length, 64);
});

test("18 · inclusive expiry and revocation require a known clock and strict ordering", () => {
  const late = { ...dispatch, atMs: 10 };
  assert.deepEqual(send(grant, late).issues, ["expired"]);
  assert.deepEqual(send(grant, { ...dispatch, atMs: 9 }).issues, []);
  for (const v of [{ clock: undefined }, { clock: "other" }, { atMs: 5 }, { atMs: undefined }]) {
    assert.deepEqual(send(grant, { ...late, ...v }).issues, ["unverified"]);
  }
  assert.deepEqual(send(grant, { ...dispatch, atMs: 2 }).issues, ["early"]);
  const revoked = event("revoke", 3, 7, { approvalId: grant.approvalId });
  assert.deepEqual(send(dispatch, revoked, grant).issues, ["revoked"]);
  assert.deepEqual(send(dispatch, { ...revoked, atMs: 8 }, grant).issues, ["unverified"]);
  assert.deepEqual(send(dispatch, { ...revoked, atMs: 9 }, grant).issues, []);
  assert.deepEqual(send(dispatch, { ...revoked, clock: "other" }, grant).issues, ["unverified"]);
});

test("19 · separate approvals of one intent provide no execution or submission count", () => {
  const other = event("approve", 3, 7, { args, approvalId: "second" });
  const r = auditLineage([grant, other]);
  assert.equal(r.approved, 2);
  assert.equal(r.dispatches.length, 0);
  assert.equal(Object.hasOwn(r, "committed"), false);
  assert.deepEqual(
    r.decisions.map((e) => e.scope),
    [1, 1],
  );
  assert.deepEqual(send(grant, { ...other, approvalId: grant.approvalId }, dispatch).issues, ["unverified"]);
});

test("20 · secret-bearing approval documents are refused before scoring, and nothing is retained", () => {
  const audit = (edit: object) =>
    auditLineage(
      readReceipt(
        JSON.stringify({ ...header, events: [{ kind: "approve", eventId: "a", approvalId: "k", ...edit }] }),
      ).events,
    );
  assert.equal(audit({ args }).approved, 1);
  for (const bad of [
    { confirmationToken: "x" },
    { callback: "https://invalid.example" },
    { args: { raw: { confirmation_token: "x" } } },
    { args: { query: "https://invalid.example" } },
  ])
    assert.throws(() => audit(bad));
  assert.deepEqual(auditLineage([]).decisions, []);
});

const start = event("proposal", 1, 0),
  finish = event("finish", 4, 10);
test("36 · use comparable endpoints only, even when a reply has the same dispatch ID", () => {
  const reply = event("reply", 5, 9, { dispatchId: "send" });
  const review = (...records: LineageEvent[]) => auditLineage([finish, dispatch, start, ...records]);
  assert.equal(review(reply).waitMs, 10);
  assert.equal(review(reply).dispatchMs, 1);
  for (const v of [{ clock: "other" }, { atMs: 7 }, { instance: "other" }, { dispatchId: undefined }]) {
    assert.equal(review({ ...reply, ...v }).dispatchMs, null);
  }
  assert.equal(review().dispatchMs, null);
  assert.equal(review(reply, reply).dispatchMs, null);
  assert.equal(auditLineage([start, { ...finish, clock: undefined }]).waitMs, null);
  assert.equal(auditLineage([start, { ...finish, clock: "remote" }]).waitMs, null);
  assert.equal(auditLineage([finish]).waitMs, null);
  assert.equal(auditLineage([start, { ...finish, atMs: 0 }]).waitMs, 0);
});

test("37 · intersect with foreground once, and merge overlapping retry, read and late work", () => {
  const events = [
    start,
    finish,
    { ...dispatch, atMs: 1, endMs: 12, dispatchId: "a" },
    event("dispatch", 5, 5, { endMs: 11, retryOf: "a", dispatchId: "b" }),
    event("dispatch", 6, 7, { endMs: 13, retryOf: "a", dispatchId: "c" }),
    event("query", 7, 8, { endMs: 13 }),
    event("query", 8, 12, { endMs: 16 }),
  ];
  const { waitMs, dispatchMs, retryMs, queryMs, lateMs } = auditLineage(events);
  assert.deepEqual([waitMs, dispatchMs, retryMs, queryMs, lateMs], [10, 9, 5, 2, 6]);
  const incomplete = auditLineage([...events, event("query", 9, 7, { clock: "unknown", endMs: 9 })]);
  assert.equal(incomplete.queryMs, null);
  assert.equal(incomplete.lateMs, null);
  assert.equal(incomplete.retryMs, 5);
});

test("37 · unresolved, cyclic or reversed retries have no measured retry duration", () => {
  const first = { ...dispatch, atMs: 1, endMs: 4 };
  const next = event("dispatch", 4, 6, { endMs: 9, retryOf: "send", dispatchId: "two" });
  const cost = (...work: LineageEvent[]) => auditLineage([start, finish, ...work]).retryMs;
  assert.equal(cost(next, first), 3);
  assert.equal(cost(next), null);
  assert.equal(cost(next, { ...first, atMs: 6, endMs: 7, retryOf: "two" }), null);
  assert.equal(cost(next, { ...first, atMs: 7, endMs: 8 }), null);
});
