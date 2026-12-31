import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { freezeScope, makeBudget, outstanding } from "@/features/benchmark/portable-scope";
import { inspectStream, streamStage } from "@/features/benchmark/portable-stream";
import { appendPortable, type ScoredReply } from "@/features/benchmark/portable-review";
import { parseTiming, timingDigest, timingFormat } from "@/features/benchmark/portable-client-clock";
import { attemptProblem, bindWait, waitLimit } from "@/features/benchmark/portable-wait-binding";
import { analyzeWait, waitSummary } from "@/features/benchmark/portable-wait";

const plan = createPortablePlan(
  {
    scenario: "PrivateCase",
    draft: null,
    at: null,
    tasks: [28, 32, 11].map((n, i) => ({
      source: "local",
      prompt: "PrivateQuestion" + n,
      critical: i === 2,
      exact: true,
      fields: [{ key: "PrivateField", type: "number", value: String(n) }],
    })),
  },
  [1, 3],
  "en",
  "PrivateCase",
);
const answer = '{"PrivateField":11}';
const native = (response = answer, done = true) =>
  [
    { done: false, thinking: "PrivateReasoning", response: "" },
    { done, response },
  ]
    .map((v) => JSON.stringify({ model: "PrivateModel", ...v }))
    .join("\n");

function chat(id: string, content = answer, model = "PrivateModel") {
  const choices = [{ index: 0, delta: { content }, finish_reason: "stop" }];
  return "data: " + JSON.stringify({ id, model, choices }) + "\n\ndata: [DONE]\n\n";
}

async function frozen(lines = [3], side: "A" | "B" | "both" = "B", repair = true, rows: ScoredReply[] = []) {
  const budget = makeBudget(plan, lines, side);
  const active = await freezeScope(plan, rows, budget, budget.total, repair ? ["fence"] : []);
  return { plan, active, rows };
}

async function capture(raw: string, request = "req-1", overrides: Record<string, unknown> = {}) {
  const preview = raw ? inspectStream(raw) : undefined;
  const timing = await parseTiming(
    raw,
    JSON.stringify({
      format: timingFormat,
      unit: "ms",
      clock: "client",
      request,
      digest: await timingDigest(raw),
      started: 100,
      sent: 101,
      ended: 120,
      cache: "fresh",
      frames: Array.from({ length: preview?.frames ?? 0 }, (_, i) => ({ seq: i + 1, at: 105 + i })),
      ...overrides,
    }),
  );
  return [preview, timing] as const;
}

test("Waiting time binds only to frozen sides and lines without adding an answer", async () => {
  const ctx = await frozen(),
    data = await capture(native());
  const before = JSON.stringify(ctx);
  assert.equal(bindWait(ctx, ...data, "A", 3, 23), undefined);
  for (const line of [1, 2, 4]) assert.equal(bindWait(ctx, ...data, "B", line, 23), undefined);
  const r = bindWait(ctx, ...data, "B", 3, 23)!;
  assert.deepEqual(
    [r.critical, r.status, r.protocol, r.pass, r.repaired, r.visibleLine, r.visible, r.input],
    [true, "complete", "ollama", true, false, 2, 106, 23],
  );
  assert.equal(outstanding(plan, ctx.active, ctx.rows).total, 1);
  assert.equal(JSON.stringify(ctx), before);
  assert.doesNotMatch(JSON.stringify(r), /Private|response":|Question|Reasoning/);
  const report = analyzeWait([r], 6, 20);
  assert.equal(report.rows[0].usable, 20);
  assert.equal(report.B.lower, 1);
  const counts = waitSummary(report);
  for (const secret of [r.digest, r.request, r.clock, "Private", "visibleLine", "started"])
    assert.ok(!counts.includes(secret));
});

test("Format repair follows frozen rules and human wait without changing the original result", async () => {
  const fenced = "```json\n" + answer + "\n```";
  const data = await capture(native(fenced), "fenced", { manual: 12 });
  const run = bindWait(await frozen(), ...data, "B", 3, null)!;
  assert.deepEqual([run.complete, run.pass, run.repaired], [true, false, true]);
  const report = analyzeWait([run], 200, 200);
  assert.equal(report.B.passed, 0);
  assert.equal(report.rows[0].usable, undefined);
  assert.equal(report.rows[0].repaired, 32);
  assert.equal(bindWait(await frozen([3], "B", false), ...data, "B", 3, null)?.repaired, false);
  const wrong = await capture(native(answer.replace("11", "15")));
  assert.equal(bindWait(await frozen(), ...wrong, "B", 3, 23)?.repaired, false);
});

test("Blocked, sent timeout and partial responses retain wait and cannot be scored as usable", async () => {
  const ctx = await frozen();
  const block = await capture("", "blocked", { preflight: true, sent: undefined, cache: undefined });
  const timeout = await capture("", "sent");
  const partial = await capture(native(answer, false), "partial");
  const blocked = bindWait(ctx, ...block, "B", 3, null)!;
  const sent = bindWait(ctx, ...timeout, "B", 3, null)!;
  const interrupted = bindWait(ctx, ...partial, "B", 3, null)!;
  assert.deepEqual(
    [blocked.status, blocked.sent, sent.status, sent.sent, interrupted.status, interrupted.issueLine],
    ["blocked", null, "timeout", 101, "interrupted", 2],
  );
  assert.equal(attemptProblem([blocked], sent), undefined);
  assert.equal(bindWait(ctx, partial[0], block[1], "B", 3, null), undefined);
  assert.equal(bindWait(ctx, partial[0], timeout[1], "B", 3, null), undefined);
  assert.equal(bindWait(ctx, undefined, partial[1], "B", 3, null), undefined);
  for (const r of [blocked, sent, interrupted]) {
    const report = analyzeWait([r], 100, 100);
    assert.deepEqual(
      [r.pass, r.complete, report.rows[0].usable, report.rows[0].failed, report.B.upper],
      [false, false, undefined, 20, 0],
    );
  }
});

test("Scored replies accept identical late timing only for their original scope, line, side, model and ID", async () => {
  const original = await frozen([1, 3], "both");
  const data = await capture(chat("resp1"));
  const accepted = streamStage(original, data[0]!, "B", 3)!;
  const rows = appendPortable(plan, [], "B", accepted.stage).rows!;
  assert.equal(rows[0].reply.responseId, "resp1");
  const ctx = { ...original, rows },
    before = JSON.stringify(ctx);
  assert.equal(streamStage(ctx, data[0]!, "B", 3), undefined);
  assert.equal(bindWait(ctx, ...data, "B", 3, 22)?.pass, true);
  assert.equal(bindWait(ctx, ...data, "B", 1, 22), undefined);
  assert.equal(bindWait(ctx, ...data, "A", 3, 22), undefined);
  for (const raw of [chat("resp1", "{}"), chat("resp1", answer, "another"), chat("other")]) {
    const changed = await capture(raw);
    assert.equal(bindWait(ctx, ...changed, "B", 3, 22), undefined);
  }
  const next = await frozen([3], "B", true, rows);
  assert.equal(bindWait(next, ...data, "B", 3, 22), undefined);
  assert.equal(bindWait(next, ...(await capture(chat("resp2"), "req-2")), "B", 3, 22)?.pass, true);
  // The client attachment must still match the exact bytes, even for a
  // second stream with the same number of frames and the same output length.
  await assert.rejects(capture(chat("resp2"), "req-2", { digest: data[1].digest }), { message: "digest" });
  assert.equal(JSON.stringify(ctx), before);
});

test("Repeated log, request and response identity cannot inflate a clean replay", async () => {
  const ctx = await frozen();
  const attempt = async (raw: string, request: string) =>
    bindWait(ctx, ...(await capture(raw, request)), "B", 3, 5)!;
  const raw = chat("resp1");
  const original = await attempt(raw, "req-1");
  const distinct = await attempt(chat("resp2"), "req-2");
  assert.equal(attemptProblem([original], distinct), undefined);
  assert.equal(attemptProblem([original], await attempt(chat("resp2"), "req-1")), "duplicate");
  assert.equal(attemptProblem([original], await attempt(raw + "\n", "req-2")), "duplicate");
  const ollama = await attempt(native(), "native-1");
  assert.equal(attemptProblem([ollama], await attempt(native(), "native-2")), "duplicate");
  assert.equal(attemptProblem(Array(waitLimit).fill(original), distinct), "limit");
  assert.equal(analyzeWait([original, original], 6, 20).B.fresh, 1);
});

test("The queue keeps an in-memory origin through import, and rejects an unchanged file assigned to B", async () => {
  const { timedStream } = await import("@/features/benchmark/portable-client-clock");
  const { addImport, undoImport } = await import("@/features/benchmark/portable-queue");
  const ctx = await frozen([1, 3], "both");
  const raw = native();
  const { preview } = await timedStream(raw);
  const [, timing] = await capture(raw);
  const stage = streamStage(ctx, preview, "A", 3)!.stage;
  const rows = addImport(plan, [], "A", stage, 1, "queue").rows!;
  assert.equal(rows.length, 1);
  assert.equal(streamStage({ ...ctx, rows }, preview, "B", 3), undefined);
  assert.equal(bindWait({ ...ctx, rows }, preview, timing, "B", 3, 12), undefined);
  assert.ok(bindWait({ ...ctx, rows }, preview, timing, "A", 3, 12)?.pass);
  const edited = raw + "\n";
  const [, other] = await capture(edited);
  assert.equal(bindWait(ctx, preview, other, "A", 3, 12), undefined);
  assert.equal(bindWait({ ...ctx, rows }, (await timedStream(edited)).preview, other, "A", 3, 12), undefined);
  assert.ok(!JSON.stringify(rows).includes(timing.digest));
  assert.ok(streamStage({ ...ctx, rows: undoImport(rows) }, preview, "B", 3));
});

test("A late manual attachment cannot remove a recorded model or request identity", async () => {
  const original = await frozen();
  const { stage } = streamStage(original, inspectStream(chat("prior")), "B", 3)!;
  const rows = appendPortable(plan, [], "B", stage).rows!;
  const result = await capture(native());
  assert.equal(bindWait({ ...original, rows }, ...result, "B", 3, null), undefined);
});
