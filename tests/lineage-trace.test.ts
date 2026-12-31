import test from "node:test";
import assert from "node:assert/strict";
import { readLineageTrace } from "../features/benchmark/lineage-trace";

const scope = { requestDigest: "a".repeat(64), instance: "private-host", callId: "private-call" };
const traceId = "a".repeat(32);
const id = (n: number) => n.toString(16).padStart(16, "0");
function attr(values: Record<string, string>) {
  return Object.entries(values).map(([key, stringValue]) => ({ key, value: { stringValue } }));
}
function row(n: number, phase = "other", extra: Record<string, unknown> = {}) {
  return {
    spanId: id(n),
    traceId,
    flags: 1,
    attributes: attr({
      "studio.request_digest": scope.requestDigest,
      "studio.instance": scope.instance,
      "studio.call_id": scope.callId,
      "studio.phase": phase,
      other: "private-argument",
    }),
    ...extra,
  };
}
const doc = (...spans: unknown[]) =>
  JSON.stringify({
    resourceSpans: [{ schemaUrl: "https://example.invalid", scopeSpans: [{ spans }] }],
  });
const read = (...spans: unknown[]) => readLineageTrace(doc(...spans), scope);

test("11 · OTLP subset binds on all three attributes, skips unrelated spans, exposes positions only", () => {
  const raw = doc(row(1, "dispatch"), { ...row(2), attributes: [] });
  const result = readLineageTrace(raw, scope);
  assert.ok(result.bound);
  assert.equal(result.spans.length, 1);
  assert.equal(result.incomplete, false);
  assert.doesNotMatch(JSON.stringify(result), /https|private|aaaa|0000/);
  for (const key of Object.keys(scope)) {
    const mismatch = readLineageTrace(raw, { ...scope, [key]: "different" });
    assert.equal(mismatch.bound, false);
    assert.equal(mismatch.spans.length, 0);
  }
  for (const malformed of [
    "{}",
    "[]",
    doc(),
    doc(row(1, "dispatch", { traceId: "0".repeat(32) })),
    doc(row(1, "dispatch", { flags: "1" })),
    doc(row(1, "dispatch", { attributes: [...row(1).attributes, ...row(1).attributes] })),
    raw.replace('"flags":1', '"flags":1,"flags":1'),
    raw + " ".repeat(131072),
  ])
    assert.throws(() => readLineageTrace(malformed, scope));
});
test("12 · parents precede their children, missing parents and cycles stay unresolved", () => {
  const result = read(
    row(3, "dispatch", { parentSpanId: id(2) }),
    row(1),
    row(2, "other", { parentSpanId: id(1) }),
  );
  assert.deepEqual(
    result.spans.map((r) => [r.position, r.parent]),
    [
      [2, undefined],
      [3, 2],
      [1, 3],
    ],
  );
  assert.equal(result.incomplete, false);
  const missing = read(row(1, "dispatch", { parentSpanId: id(2) }), row(2, "other", { traceId: "b".repeat(32) }));
  assert.ok(missing.incomplete);
  assert.ok(missing.spans[0].missingParent);
  const loop = read(
    row(1, "dispatch", { parentSpanId: id(2) }),
    row(2, "other", { parentSpanId: id(1) }),
    row(3, "other", { parentSpanId: id(1) }),
  );
  assert.equal(loop.spans.filter((r) => r.cycle).length, 2);
  assert.ok(loop.incomplete);
});
test("13 · links cross traces only when named and scoped; timing is never a link", () => {
  const second = "b".repeat(32);
  const out = read(
    row(1, "dispatch", {
      startTimeUnixNano: "99",
      links: [
        { traceId: second, spanId: id(2) },
        { traceId, spanId: id(8) },
      ],
    }),
    row(2, "other", { traceId: second }),
    row(3, "other", { endTimeUnixNano: "99" }),
    row(8, "dispatch", { attributes: [] }),
  );
  assert.deepEqual(out.spans[0].links, [2]);
  assert.equal(out.spans[0].missingLinks, 1);
  assert.ok(out.incomplete);
  assert.equal(out.spans[2].parent, undefined);
});
test("14 · no dispatch differs from a block; absent sampling and dropped data cannot establish success", () => {
  const absent = read(row(1));
  assert.equal(absent.blocked, 0);
  assert.ok(absent.incomplete);
  const denied = read(row(1, "blocked"));
  assert.equal(denied.dispatch, 0);
  assert.equal(denied.blocked, 1);
  assert.equal(denied.incomplete, false);
  for (const extra of [
    { flags: 0 },
    { flags: undefined },
    { droppedLinksCount: 1 },
    { droppedAttributesCount: 1 },
    { droppedEventsCount: 1 },
    { events: [{ droppedAttributesCount: 1 }] },
  ]) {
    const r = read(row(1, "dispatch", extra));
    assert.ok(r.incomplete && r.spans[0].gap);
    assert.ok(!("successRate" in r));
  }
});
test("15/46 · repeated event and span IDs retain both positions on conflict", () => {
  const s = row(1, "dispatch");
  assert.equal(read(s, s).dispatch, 1);
  const diff = read(s, row(1, "blocked"), row(2, "other", { parentSpanId: id(1) }));
  assert.deepEqual(diff.collisions, [["1", "2"]]);
  assert.equal(diff.dispatch, 0);
  assert.equal(diff.blocked, 0);
  assert.equal(diff.spans[0].missingParent, true);
  const event = { name: "private", attributes: attr({ "studio.event_id": "one" }) };
  const events = read(
    row(1, "dispatch", { events: [event] }),
    row(2, "other", { events: [{ name: "ignore" }, { ...event, name: "different" }] }),
  );
  assert.equal(events.conflicts, 1);
  assert.ok(events.incomplete);
  assert.deepEqual(events.collisions, [["1.1", "2.2"]]);
  assert.doesNotMatch(JSON.stringify(events), /private|different|ignore/);
});
