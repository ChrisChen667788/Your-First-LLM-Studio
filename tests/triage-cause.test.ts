import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TriageCause } from "@/features/agent/TriageCause";
import type { CauseProps } from "@/features/agent/triage-types";
import { demoLines, ticketWords } from "@/features/agent/triage-intent";
import { causeDemo, causeExample, queryExample } from "@/features/agent/triage-cause-demo";
import { explain, inspectCause, readCause, revisionQuote } from "@/features/agent/triage-cause";
import { inspectBudget, inspectEdit, inspectInput, inspectQuery, inspectReply } from "@/features/agent/triage-cause-run";
import { readAttachment } from "@/features/agent/triage-cause-import";

const scope: CauseProps = {
  locale: "en", demo: false, branch: "main", sessionId: "SESSION_ID", turnId: "TURN_ID",
  operationId: "OPERATION_ID", step: 1, turn: 7, symptom: "revision", compression: "unknown",
  lines: demoLines("en", "main"), accepted: [{ role: "quantity", turn: 7, text: "two" }],
  onReview() {},
};
const run = causeDemo("en");
const quote = revisionQuote(scope.lines, scope.accepted);
const body = run.request!.body;
const inspect = (flag?: boolean, complete = true) =>
  inspectInput({ complete, body: { ...body, parallel_tool_calls: flag } }, "r7", quote);
const asJSON = JSON.stringify;
test("06–08 · request rules out pre-send loss only, an identical reply cannot resolve later trimming", () => {
  const report = inspectCause(run, quote);
  const decision = explain(report, scope, "unknown", []);
  assert.equal(decision.status.send, "excluded");
  assert.equal(decision.status.instruction, "possible");
  assert.equal(decision.status.trim, "possible");
  assert.equal(decision.status.compression, "possible");
  assert.equal(decision.missing[0], "compression");
  assert.equal(report.preview.revision, "present");
  assert.equal(report.render.revision, "unknown");
  assert.equal(inspectInput({ complete: true, body: { request_id: "r7",
    messages: [{ role: "assistant", content: quote }] } }, "r7", quote).revision, "absent");
  assert.equal(revisionQuote(scope.lines, []), undefined);
});

test("09–10 · unavailable checks fall back and stop; compaction loss and unknown execution coexist", () => {
  const data = inspectCause(undefined);
  const lost = { ...scope, compression: "lost" as const };
  const blocked = explain(data, lost, "unknown", ["request", "render", "query"]);
  assert.deepEqual(blocked.missing, ["engine", "host"]);
  assert.equal(blocked.status.compression, "observed");
  assert.equal(blocked.status.host, "possible");
  assert.equal(explain(data, lost, "confirmed", []).status.host, "excluded");
  assert.deepEqual(explain(data, lost, "unknown", ["request", "render", "query", "engine", "host"]).missing, []);
  const missing = explain(data, { ...lost, symptom: "missing" }, "confirmed", ["response", "budget"]);
  assert.equal(missing.review.incomplete, true);
});

test("21 · four parallel-call states come from the relevant complete request only", () => {
  assert.deepEqual([inspect(false), inspect(true), inspect(), inspect(undefined, false)].map(r => r.parallel),
    ["off", "on", "omitted", "unknown"]);
  assert.equal(inspectInput(undefined, "r7").parallel, "unknown");
  assert.equal(inspectInput({ complete: false, body: { request_id: "r7", messages: [
    { role: "assistant", tool_calls: ["a", "b"].map(id => ({ id, function: { name: "call", arguments: "{}" } })) },
  ] } }, "r7").parallel, "unknown");
  assert.throws(() => inspectInput(run.request, "r8"));
});

test("22 · two assistant versions require one matching explicit reference in a known request", () => {
  const data = run.edit!;
  assert.equal(inspectEdit(data).used, "after");
  const version = { role: "assistant", content: "two", versionId: "v2" };
  const next = (...messages: unknown[]) => inspectEdit({ ...data, next: {
    request_id: "r9", messages, cacheHit: true, atMs: 12345,
  } }).used;
  assert.equal(next({ ...version, versionId: undefined }), "unknown");
  assert.equal(next({ ...version, versionId: "v1" }), "conflict");
  assert.equal(next(version, version), "unknown");
  assert.equal(next({ ...version, versionId: "v1", content: "three" }), "before");
});

test("23 · reasoning included in output never charges twice; incomplete counters stay bounded", () => {
  const budget = inspectBudget({ window: 100, input: 80, limit: 40, output: 15, reasoning: 12 });
  assert.deepEqual([budget.contextLeft, budget.limitLeft, budget.first], [5, 25, "window"]);
  assert.equal(inspectBudget({ window: 100, input: 80, limit: 20 }).first, "both");
  assert.equal(inspectBudget({ window: 100, input: 80, limit: 10 }).first, "limit");
  assert.equal(inspectBudget({ input: 1, limit: 40, output: 4 }).first, "unknown");
  assert.equal(inspectBudget({ output: 5, reasoning: 6 }).first, "invalid");
  assert.equal(inspectBudget({ limit: 10, reasoning: 7 }).upperBound, true);
  assert.equal(inspectBudget({ window: 10, input: 12 }).contextLeft, undefined);
});

test("24 · raw native records are previews, scoped records reject mixed IDs and drills", () => {
  const preview = readAttachment("request", asJSON({ messages: body.messages }), scope, quote);
  assert.equal(preview.preview?.request.revision, "present");
  const example = causeExample("en");
  const real = readCause(example, scope);
  const report = inspectCause(real, quote);
  assert.equal(report.preview.template, "2.0");
  assert.equal(report.render.revision, "absent");
  assert.equal(explain(report, scope, "unknown", []).status.instruction, "excluded");
  for (const overrides of [{ branch: "alternate" }, { step: 3 }, { turnId: "other" }, { sessionId: "other" },
    { origin: "drill" }, { requestId: "other" }]) {
    assert.throws(() => readCause(asJSON({ ...real, ...overrides }), scope));
  }
  assert.throws(() => readCause(example.replace('"step": 1', '"step": 1, "step": 1'), scope));
});

test("25 · local failure and outer completion keep excerpts, never hidden reasoning or a complete answer", () => {
  const reply = causeDemo("en", true).reply!;
  const failure = inspectReply(reply, "r7");
  assert.equal(failure.conflict, true);
  assert.equal(failure.incomplete, true);
  assert.deepEqual(failure.errors, ["output[0]"]);
  assert.match(failure.fragments[0], /three/);
  const safe = inspectReply({ ...reply, output: [
    { type: "reasoning", content: [{ type: "output_text", text: "private thought" }] },
    { type: "message", role: "assistant", content: [{ type: "output_text", text: "Bearer private-value", error: "private-error" }] },
  ] }, "r7");
  assert.doesNotMatch(asJSON(safe), /private|Bearer/);
  assert.equal(safe.conflict, true);
  assert.throws(() => inspectReply({ ...reply, output: [{ status: "failed", request_id: "wrong" }] }, "r7"));
  assert.equal(inspectReply({ ...reply, output: [{ type: "message", role: "assistant", status: "completed",
    content: [{ type: "output_text", text: "done" }] }] }, "r7").incomplete, false);
});

test("10 · independent query checks identity, coverage, mock origin and distinct active rows", () => {
  assert.equal(inspectQuery(queryExample, scope.operationId), "confirmed");
  assert.throws(() => inspectQuery(queryExample, undefined));
  assert.throws(() => inspectQuery(queryExample, "different"));
  assert.equal(inspectQuery(queryExample.replace("true", "false"), scope.operationId), "unknown");
  const row = { operationId: scope.operationId, recordId: "r1", status: "active", queriedAt: "2026-12-30T10:00:00Z",
    filtered: true, complete: true, consistent: true };
  assert.equal(inspectQuery(asJSON([row, row]), scope.operationId), "confirmed");
  assert.equal(inspectQuery(asJSON([row, { ...row, recordId: "r2" }]), scope.operationId), "conflict");
  assert.equal(inspectQuery(asJSON([row, { ...row, status: "reversed" }]), scope.operationId), "conflict");
  assert.throws(() => inspectQuery(asJSON([{ ...row, simulated: true }]), scope.operationId));
});

test("five languages expose the same triage controls without reflecting real IDs", () => {
  const summaries = new Set<string>();
  for (const locale of ["en", "zh-CN", "zh-TW", "ja", "ko"]) {
    const lines = demoLines(locale, "main");
    const html = renderToStaticMarkup(createElement(TriageCause, {
      ...scope, demo: true, locale, lines, accepted: [{ role: "quantity", turn: 7, text: ticketWords(locale).two }],
    }));
    assert.match(html, /data-triage-query-demo/);
    assert.match(html, /data-cause="send" data-status="excluded"/);
    assert.doesNotMatch(html, /SESSION_ID|TURN_ID|OPERATION_ID/);
    summaries.add(html.match(/data-cause-explanations[^>]*><summary>([^<]+)/)?.[1] ?? "");
  }
  assert.equal(summaries.size, 5);
});
