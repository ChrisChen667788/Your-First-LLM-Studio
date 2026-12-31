import assert from "node:assert/strict";
import test from "node:test";
import { bindReceipt, readReceipt, ReceiptError } from "../features/benchmark/lineage-receipt";
import { reviewSource, reviewLimit } from "../features/benchmark/recheck-review";
import { exampleMessages } from "./fixtures/recheck-sample";

const requestDigest = "a".repeat(64);
const head = {
  format: "studio.execution.v1",
  instance: "node-1",
  workspace: "demo",
  tool: "lookup",
  callId: "x",
  requestDigest,
};
const proposed = { kind: "proposal", eventId: "e-1", index: 0, args: { sku: "0032" } };
const sent = { kind: "dispatch", eventId: "e-2", index: 1, dispatchId: "d" };
const query = { kind: "query", eventId: "read", readOnly: true, rows: [] };
const json = (events: unknown[], patch: Record<string, unknown> = {}) =>
  JSON.stringify({ ...head, ...patch, events });
const lines = (...rows: unknown[]) => rows.map((row) => JSON.stringify(row)).join("\r\n");
const rejects = (reason: ReceiptError["reason"], line?: number, other?: number) => (e: unknown) => {
  assert.ok(e instanceof ReceiptError);
  assert.equal(e.reason, reason);
  if (line !== undefined) assert.equal(e.line, line);
  if (other !== undefined) assert.equal(e.other, other);
  return true;
};

test("03 · single object, BOM and line records retain physical positions including blank lines", () => {
  const one = { ...proposed, args: { text: 'events, "events": [{}, []]', nested: [{ k: "中文" }] } };
  const pretty = JSON.stringify({ ...head, events: [one, sent] }, null, 2);
  const read = readReceipt("\uFEFF" + pretty);
  assert.deepEqual(
    read.events.map((e) => e.line),
    pretty.split("\n").flatMap((line, i) => (line === "    {" ? [i + 1] : [])),
  );
  const fromLines = readReceipt("\uFEFF\r\n" + lines(head, one) + "\r\n\r\n" + JSON.stringify(sent) + "\n");
  assert.deepEqual(
    fromLines.events.map((e) => e.line),
    [3, 5],
  );
  assert.deepEqual(fromLines.events[0].args, one.args);
  assert.equal(fromLines.events[1].instance, head.instance);
});

test("03 · reject partial rows, mixed sources, duplicate keys and invalid event-specific fields", () => {
  const pair = lines(head, proposed);
  assert.throws(() => readReceipt(pair + '\n\n{"kind":'), rejects("invalid", 4));
  assert.throws(() => readReceipt(lines(head, proposed, query)), rejects("invalid", 3));
  assert.throws(() => readReceipt(lines(head, proposed, head)), rejects("invalid", 3));
  assert.throws(() => readReceipt(pair.replace('"index":0', '"index":0,"index":1')), rejects("invalid", 2));
  assert.throws(() => readReceipt(json([proposed], { format: "studio.status.v1" })), rejects("invalid"));
  assert.deepEqual(readReceipt(json([query], { format: "studio.status.v1" })).events[0].rows, []);
  for (const invalid of [
    { kind: "approve" },
    { kind: "deny" },
    { kind: "revoke" },
    { kind: "dispatch" },
    { kind: "commit" },
    { kind: "reverse" },
    { kind: "reuse" },
    { kind: "reply", readOnly: true },
    { kind: "finish", atMs: 12, endMs: 11 },
    { kind: "proposal", endMs: 1 },
    { kind: "proposal", index: -1 },
    { kind: "reply", atMs: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert.throws(() => readReceipt(lines(head, { ...invalid, eventId: "id" })), rejects("invalid", 2));
});

test("03/46 · enforce byte and row boundaries for both receipt formats", () => {
  const utf8 = json([{ ...proposed, args: { sku: "中文" } }]);
  const padded = utf8 + " ".repeat(reviewLimit - Buffer.byteLength(utf8));
  assert.equal(readReceipt(padded).events.length, 1);
  assert.throws(() => readReceipt(padded + " "), rejects("limit"));
  const rows = Array.from({ length: 512 }, (_, i) => ({ ...proposed, index: i }));
  assert.equal(readReceipt(json(rows)).events.length, 512);
  assert.equal(readReceipt(lines(head, ...rows)).events.length, 512);
  for (const raw of [json([...rows, proposed]), lines(head, ...rows, proposed)])
    assert.throws(() => readReceipt(raw), rejects("limit"));
});

test("04 · source, request, tool, call and namespace all matter; a partial association stays manual", async () => {
  const { instance, workspace } = head;
  const source = {
    ...(await reviewSource(JSON.stringify({ ...exampleMessages(), instance, workspace }))),
    requestDigest,
  };
  const receipt = (patch: Record<string, unknown> = {}) =>
    readReceipt(json([proposed], { sourceDigest: source.digest, ...patch }));
  assert.equal(bindReceipt(receipt(), source, 0), true);
  for (const patch of [
    { sourceDigest: "b".repeat(64) },
    { requestDigest: "b".repeat(64) },
    { tool: "reserve" },
    { callId: "y" },
    { instance: "node-2" },
    { workspace: "other" },
  ])
    assert.throws(() => bindReceipt(receipt(patch), source, 0), rejects("scope"));
  for (const index of [-1, 1, 99]) assert.throws(() => bindReceipt(receipt(), source, index), rejects("scope"));
  for (const patch of [{ sourceDigest: undefined }, { requestDigest: undefined }])
    assert.equal(bindReceipt(receipt(patch), source, 0), false);
  const unscoped = { ...(await reviewSource(JSON.stringify(exampleMessages()))), requestDigest };
  assert.equal(bindReceipt(receipt({ sourceDigest: unscoped.digest }), unscoped, 0), false);
  const first = source.trace.calls[0];
  for (const state of ["ambiguous", "conflict"] as const)
    assert.throws(
      () => bindReceipt(receipt(), { ...source, trace: { ...source.trace, calls: [{ ...first, state }] } }, 0),
      rejects("scope"),
    );
  assert.equal(bindReceipt(receipt(), { ...source, trace: { ...source.trace, calls: [first, first] } }, 0), false);
  assert.equal(
    bindReceipt(receipt(), { ...source, trace: { ...source.trace, calls: [{ ...first, id: undefined }] } }, 0),
    false,
  );
});

test("07/15 · only identical indexed fragments of one request collapse and both coordinates survive", () => {
  const copy = readReceipt(lines(head, proposed, sent, { ...proposed }, sent));
  assert.equal(copy.events.length, 2);
  assert.equal(copy.copies, 2);
  assert.deepEqual(copy.positions, [
    [2, 4],
    [3, 5],
  ]);
  const differentIndex = { ...proposed, index: 1 };
  assert.equal(readReceipt(lines(head, proposed, differentIndex)).events.length, 2);
  const noIndex = { ...proposed, index: undefined };
  for (const raw of [
    lines(head, proposed, sent, { ...proposed, args: { sku: 32 } }),
    lines(head, proposed, sent, { ...proposed, kind: "timeout" }),
    lines(head, noIndex, sent, noIndex),
    lines({ ...head, requestDigest: undefined }, proposed, sent, proposed),
  ])
    assert.throws(() => readReceipt(raw), rejects("conflict", 2, 4));
});

test("10 · duplicate dispatch identifiers are compared within a tool, workspace and service instance", () => {
  const second = { ...sent, eventId: "e-3" };
  assert.throws(() => readReceipt(lines(head, sent, second)), rejects("conflict", 2, 3));
  for (const patch of [{ instance: "node-2" }, { workspace: "other" }, { tool: "other" }]) {
    const receipt = readReceipt(lines(head, sent, { ...sent, ...patch }));
    assert.deepEqual(
      receipt.events.map((e) => e.line),
      [2, 3],
    );
    assert.equal(receipt.copies, 0);
  }
});

test("20 · no live authorization, callbacks or local paths in nested arguments or status rows", () => {
  const approval = { kind: "approve", eventId: "e", approvalId: "a" };
  const summary = readReceipt(lines(head, { ...approval, args: { items: [{ amount: 0, unit: "CNY" }] } }));
  assert.equal(summary.events[0].approvalId, "a");
  for (const value of [
    { approval_token: "placeholder" },
    { callback: "redacted" },
    { webHook: "redacted" },
    { apiKey: "redacted" },
    { authorization: "redacted" },
    { input: "https://example.invalid/test" },
    { input: "Bearer placeholder" },
    { input: "/tmp/synthetic" },
    { input: "C:\\demo\\example" },
  ]) {
    const args = { items: [value] };
    assert.throws(() => readReceipt(lines(head, { ...approval, args })), rejects("invalid", 2));
    assert.throws(
      () =>
        readReceipt(
          lines(
            { ...head, format: "studio.status.v1" },
            { ...query, rows: [{ args, commitId: "one", status: "committed" }] },
          ),
        ),
      rejects("invalid", 2),
    );
  }
  assert.throws(() => readReceipt(lines({ ...head, auth: "demo" }, approval)), rejects("invalid", 1));
  assert.throws(() => readReceipt(lines(head, { ...approval, execute: true })), rejects("invalid", 2));
});
test("03 · escaped events key, invalid primitive or nested duplicate members point to their original row", () => {
  const before = JSON.stringify({ ...head, permission: "events", events: [proposed] }, null, 2)
    .replace('"events": [', '"\\u0065vents": [')
    .replace(/\s*\]\n\}$/, ",\n");
  const line = before.split("\n").length;
  for (const bad of [
    "null",
    '"abc"',
    "1",
    "[]",
    "true",
    '{"kind":"proposal","eventId":"a","\\u0065ventId":"b"}',
  ]) {
    const raw = before + bad + ",\n" + JSON.stringify(sent) + "\n]}";
    assert.throws(() => readReceipt(raw), rejects("invalid", line));
    assert.throws(() => readReceipt(raw.replaceAll("\n", "\r")), rejects("invalid", line));
  }
});

test("07/15 · rounded decimals cannot masquerade as identical fragments or valid timestamps", () => {
  const base = { ...proposed, args: { amount: 123, quoted: "123.00000000000000000001" } };
  const repeated = lines(head, base, base);
  const raw = JSON.stringify({ ...head, events: [base, base] }, null, 2);
  const altered = raw.replace('"amount": 123', '"amount": 123.00000000000000000001');
  const position = raw.split("\n").findIndex((s) => s === "    {") + 1;
  assert.throws(() => readReceipt(altered), rejects("invalid", position));
  assert.throws(
    () => readReceipt(repeated.replace('"amount":123', '"amount":123.00000000000000000001')),
    rejects("invalid", 2),
  );
  assert.throws(() => readReceipt(repeated.replace('"index":0', '"index":1e-900')), rejects("invalid", 2));
  assert.equal(readReceipt(repeated.replace('"amount":123', '"amount":1.23e2')).copies, 1);
});

test("20 · changed field names and values both reject paths and callback URLs without blocking plain business keys", () => {
  for (const address of [
    "/tmp/synthetic",
    "../example",
    "https:example.invalid",
    "https://example.invalid",
    "file:example",
    "C:\\demo",
  ]) {
    for (const args of [{ [address]: true }, { input: address }])
      assert.throws(() => readReceipt(json([{ ...proposed, args }])), rejects("invalid"));
  }
  for (const key of ["approvalCode", "redirectURI", "auth_uri_key", "__proto__"])
    assert.throws(() => readReceipt(json([{ ...proposed, args: { [key]: "example" } }])), rejects("invalid"));
  const args = { security: "test", price: 1.25 };
  assert.deepEqual(readReceipt(json([{ ...proposed, args }])).events[0].args, args);
});

test("04 · self-contained call history may supply the request digest only without a separate request", async () => {
  const { instance, workspace } = head;
  const source = await reviewSource(JSON.stringify({ ...exampleMessages(), instance, workspace }));
  const receipt = readReceipt(json([proposed], { sourceDigest: source.digest, requestDigest: source.digest }));
  assert.ok(bindReceipt(receipt, source, 0));
  assert.throws(() => bindReceipt(receipt, { ...source, requestDigest }, 0), rejects("scope"));
});
