import test from "node:test";
import assert from "node:assert/strict";
import {
  InputError,
  inputFormat,
  readHandoverInput,
  sameEffectiveInput,
} from "@/features/benchmark/handover-input";
import { parseHandoverRequest } from "@/features/benchmark/handover-request-parse";
import type { RecheckCall } from "@/features/benchmark/recheck-types";

const scope = {
  requestId: "local-run",
  service: "private-service",
  instance: "worker-9",
  session: "thread",
  atMs: 20,
};
const content = '{"city":"苏州","id":"0012"}';
const target: RecheckCall = {
  name: "lookup",
  args: {},
  message: 2,
  line: 7,
  id: "call-x",
  state: "returned",
  result: JSON.parse(content),
  session: scope.session,
};
const req = parseHandoverRequest(
  JSON.stringify({
    ...scope,
    request: {
      model: "local",
      messages: [
        { role: "user", content: "question" },
        { role: "tool", tool_call_id: target.id, content },
      ],
    },
  }),
);
const hash = "a".repeat(64);
const tool = { role: "tool", callId: target.id };
const rendered = {
  version: "chat-v1",
  text: "q" + content,
  segments: [
    { role: "user", start: 0, end: 1 },
    { ...tool, start: 1, end: 1 + content.length },
  ],
};
const effective = {
  tokenizer: "vocab",
  renderedIds: [99, 301, 11],
  inputIds: [99, 301, 11],
  spans: [
    { message: 1, start: 0, end: 1 },
    { message: 2, start: 1, end: 3 },
  ],
  kept: [{ start: 0, end: 3 }],
};
const window = { unit: "tokens", configured: 4096, loaded: 1024, reserved: 256, input: 3 };
const fixture = {
  format: inputFormat,
  requestId: scope.requestId,
  service: scope.service,
  instance: scope.instance,
  digest: hash,
  startMs: 15,
  endMs: 24,
  session: scope.session,
  received: [
    { role: "user", content: "question" },
    { ...tool, content },
  ],
  rendered,
  effective,
  window,
  events: ["start", "end"],
};
const run = (change: object = {}, call = target) =>
  readHandoverInput(JSON.stringify({ ...fixture, ...change }), req, hash, call);

test("26 · bind each stage to the original request, instance, service, session and time", () => {
  const report = run();
  assert.equal(report.binding, "matched");
  assert.deepEqual([report.receivedTarget, report.renderedTarget, report.target], ["kept", "kept", "kept"]);
  assert.doesNotMatch(
    JSON.stringify(report),
    /local-run|private-service|worker-9|call-x|thread|city|苏州|0012|vocab|chat-v1|301|a{64}/,
  );
  for (const [key, change] of Object.entries({
    digest: { digest: "f".repeat(64) },
    identity: { requestId: "other" },
    scope: { instance: "worker-3" },
    time: { startMs: 21 },
  })) {
    const result = run(change);
    assert.equal(result.binding, key);
    assert.equal(result.received || result.rendered || result.effective, false);
    assert.equal(result.target, "unknown");
    assert.equal(result.available, null);
  }
  assert.equal(run({ session: "other" }).binding, "scope");
  assert.equal(run({ service: "other" }).binding, "scope");
  assert.equal(
    readHandoverInput(JSON.stringify(fixture), { ...req, atMs: undefined }, hash, target).binding,
    "time",
  );
  assert.equal(run({}, { ...target, session: "other" }).target, "unknown");
  assert.equal(run({}, { ...target, result: undefined, state: "missing" }).target, "unknown");
});

test("27 · template metadata without its rendered body and missing versions cannot establish input", () => {
  for (const partial of [
    undefined,
    { ...rendered, version: undefined },
    { ...rendered, text: undefined },
    { ...rendered, segments: undefined },
  ]) {
    const out = run({ rendered: partial });
    assert.equal(out.received, true);
    assert.equal(out.rendered || out.effective, false);
    assert.equal(out.target, "unknown");
    assert.equal(out.renderDelta, undefined);
    assert.equal(out.duplicateTokens, null);
  }
  const empty = run({ received: undefined, rendered: undefined, effective: undefined });
  assert.equal(empty.received, false);
  assert.equal(empty.added, null);
});

test("28 · estimate only for comparable token units, do not infer a missing message", () => {
  for (const unit of ["bytes", "characters", "unknown", undefined]) {
    const x = run({ window: { ...window, unit } });
    assert.equal(x.excess, null);
    assert.equal(x.available, null);
  }
  const full = run({ window: { ...window, input: 900 }, effective: undefined });
  assert.equal(full.window?.configured, 4096);
  assert.equal(full.available, 768);
  assert.equal(full.excess, 132);
  assert.equal(full.target, "unknown");
  assert.equal(full.clipped.length, 0);
  assert.equal(run({ window: { ...window, loaded: undefined } }).available, null);
  assert.equal(run({ window: { ...window, reserved: undefined } }).available, null);
});

test("29 · locate only verified token spans, including partial removal and retained suffixes", () => {
  const cut = (kept: { start: number; end: number }[], inputIds: number[]) =>
    run({
      window: { ...window, input: inputIds.length },
      effective: { ...effective, kept, inputIds },
    });
  const partial = cut(
    [
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ],
    [99, 11],
  );
  assert.equal(partial.target, "partial");
  assert.deepEqual(partial.clipped, [{ message: 2, state: "partial" }]);
  assert.equal(cut([{ start: 0, end: 1 }], [99]).target, "cut");
  assert.equal(cut([{ start: 1, end: 3 }], [301, 11]).target, "kept");
  for (const key of ["inputIds", "tokenizer", "renderedIds", "spans", "kept"]) {
    const unresolved = run({ effective: { ...effective, [key]: undefined } });
    assert.equal(unresolved.target, "unknown");
    assert.deepEqual(unresolved.clipped, []);
  }
  assert.throws(() => cut([{ start: 0, end: 1 }], [301]), { reason: "projection" });
  assert.throws(
    () =>
      cut(
        [
          { start: 1, end: 3 },
          { start: 2, end: 3 },
        ],
        [301, 11, 11],
      ),
    { reason: "order" },
  );
  assert.throws(
    () => run({ effective: { ...effective, spans: [effective.spans[0], { ...effective.spans[1], end: 9 }] } }),
    { reason: "order" },
  );
});

test("30 · a start with no terminal event remains interrupted even for long Chinese tool text", () => {
  const report = run({ events: ["start"], received: [{ ...tool, content: "中文".repeat(14000) }] });
  assert.equal(report.interrupted, true);
  assert.equal(report.receivedTarget, "changed");
  assert.equal(run({ events: ["start", "delta", "error"] }).interrupted, true);
  assert.equal(run({ events: ["start", "delta", "end"] }).interrupted, false);
  assert.throws(() => run({ events: ["start", "end", "end"] }), { reason: "order" });
});

test("32 · effective input comparison requires independent scoped artifacts and rejects opaque copies", () => {
  const a = run();
  const second = { ...req, requestId: "next-run" };
  const other = "b".repeat(64);
  const compare = (change: object = {}) =>
    sameEffectiveInput(
      a,
      readHandoverInput(
        JSON.stringify({
          ...fixture,
          requestId: second.requestId,
          digest: other,
          ...change,
        }),
        second,
        other,
        target,
      ),
    );
  assert.equal(compare(), true);
  assert.equal(compare({ rendered: { ...rendered, text: "p" + content } }), false);
  assert.equal(sameEffectiveInput(a, a), false);
  assert.equal(sameEffectiveInput({ ...a }, a), false);
  for (const change of [
    { rendered: { ...rendered, version: "other" } },
    { effective: { ...effective, tokenizer: "new" } },
    { effective: { ...effective, renderedIds: [101, 301, 11], inputIds: [101, 301, 11] } },
    { window: { ...window, reserved: 300 } },
    { window: { ...window, loaded: 2048 } },
    { window: undefined },
    { received: undefined },
    { events: ["start"] },
    { received: [] },
  ])
    assert.equal(compare(change), false);
});

test("33 · adjacent record changes are distinct from an unobserved middle stage", () => {
  const inserted = run({ received: [{ role: "system", content: "instruction" }, ...fixture.received] });
  assert.equal(inserted.added, 1);
  assert.equal(inserted.removed, 0);
  assert.deepEqual(inserted.renderDelta, { added: 0, removed: 1, different: 1 });
  assert.equal(inserted.different, 0);
  assert.equal(run({ received: [{ role: "user", content: "injected" }, fixture.received[1]] }).different, 1);
  const removed = run({ received: fixture.received.slice(0, 1) });
  assert.equal(removed.removed, 1);
  assert.equal(removed.receivedTarget, "missing");
  assert.equal(removed.renderedTarget, "kept");
  const gap = run({ received: undefined });
  assert.equal(gap.added, null);
  assert.equal(gap.renderDelta, undefined);
  const unknown = run({ received: [{ role: "tool", name: "lookup", content }] });
  assert.equal(unknown.receivedTarget, "unknown");
});

test("40 · duplicate tool cost needs identical retained tokens and complete same-clock wait records", () => {
  const segments = Array.from({ length: 3 }, (_, i) => ({
    ...tool,
    start: i * content.length,
    end: (i + 1) * content.length,
  }));
  const ids = [5, 6, 5, 6, 5, 6];
  const spans = Array.from({ length: 3 }, (_, i) => ({ message: i + 1, start: i * 2, end: (i + 1) * 2 }));
  const original = { ...effective, inputIds: ids, renderedIds: ids, spans, kept: [{ start: 0, end: 6 }] };
  const duplicates = {
    rendered: { version: "v1", text: content.repeat(3), segments },
    effective: original,
    window: undefined,
  };
  const waits = [
    { message: 2, clock: "local", startMs: 20, endMs: 35 },
    { message: 3, clock: "local", startMs: 30, endMs: 55 },
  ];
  const report = run({ ...duplicates, waits });
  assert.equal(report.duplicateTokens, 4);
  assert.equal(run({ ...duplicates, waits }, { ...target, id: "other" }).waitMs, null);
  assert.equal(run({ ...duplicates, waits }, { ...target, session: "other" }).duplicateTokens, null);
  assert.equal(report.waitMs, 35);
  assert.equal(run({ ...duplicates, waits: [waits[0]] }).waitMs, null);
  assert.equal(run({ ...duplicates, waits: [waits[0], { ...waits[1], clock: "remote" }] }).waitMs, null);
  assert.equal(run({ ...duplicates, effective: undefined }).duplicateTokens, null);
  assert.equal(
    run({ ...duplicates, effective: { ...original, inputIds: [5, 6], kept: [{ start: 0, end: 2 }] } })
      .duplicateTokens,
    null,
  );
  const diff = [5, 6, 5, 9, 5, 6];
  assert.equal(
    run({ ...duplicates, effective: { ...original, inputIds: diff, renderedIds: diff } }).duplicateTokens,
    null,
  );
  assert.equal(run().waitMs, null);
});

test("46 · reject unknown keys, duplicate members, lossy token spelling and broken UTF-16 spans", () => {
  const raw = JSON.stringify(fixture);
  for (const damaged of [
    raw.replace("{", '{"digest":"abc",'),
    raw.replace("301", "301.0000000000000000001"),
    raw.replace("studio.handover-input.v1", "studio.handover-input.v2"),
    raw.replace('{"role":"tool"', '{"secret":"private","role":"tool"'),
    raw + " ".repeat(131073),
  ]) {
    assert.throws(() => readHandoverInput(damaged, req, hash, target), InputError);
  }
  assert.throws(() => run({ rendered: { ...rendered, text: "🚆" + content } }), { reason: "order" });
  assert.throws(() => run({ window: { ...window, input: 5 } }), { reason: "projection" });
});
