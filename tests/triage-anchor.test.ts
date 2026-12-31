import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import type { AgentTurn } from "@/features/agent/session-model";
import { bind, branchOf, closure, dependents, linesOf, stepId, workspaceKey } from "@/features/agent/triage-anchor";
import { activeIntent, demoLines, demoNotes, ticketWords } from "@/features/agent/triage-intent";
import type { CauseReview, IntentReview } from "@/features/agent/triage-types";

function turn(id: string, extra: Partial<AgentTurn> = {}): AgentTurn {
  return {
    id, targetId: "local", providerLabel: "local", targetLabel: "same name", resolvedModel: "model",
    resolvedBaseUrl: "local", prompt: "same request", response: "same error", toolRuns: [], ...extra,
  };
}
function operation() {
  return { name: "tickets", input: { quantity: 2 }, output: JSON.stringify({ operationId: randomUUID() }) };
}
function replay(source: AgentTurn, includeHistory = true): AgentTurn["replaySource"] {
  return {
    turnId: source.id, targetId: source.targetId, targetLabel: source.targetLabel,
    resolvedModel: source.resolvedModel, response: source.response, includeHistory, targetMode: "original",
  };
}

test("9.230 01 · a later append preserves the original question while a different step or branch cannot claim it", async () => {
  const history = [turn("first"), turn("problem", { toolRuns: [operation(), operation()] })];
  const here = await bind("desk", "session", history, 1, 1);
  assert.ok(here);
  assert.equal(here.workspace, await workspaceKey("desk"));
  assert.deepEqual(await bind("desk", "session", [...history, turn("later")], 1, 1), here);
  for (const other of [
    await bind("other desk", "session", history, 1, 1),
    await bind("desk", "same name, different session", history, 1, 1),
    await bind("desk", "session", [turn("other prefix"), history[1]], 1, 1),
    await bind("desk", "session", history, 1, 0),
    await bind("desk", "session", history, 1, 2),
    await bind("desk", "session", history, 0, 0),
  ]) {
    assert.ok(other);
    assert.notEqual(other.anchor, here.anchor);
    assert.notEqual(other.version, here.version);
  }
  for (const step of [-1, 0.5, 3]) assert.equal(await bind("desk", "session", history, 1, step), undefined);
  assert.equal(await bind("", "session", history, 1, 1), undefined);
  assert.equal(await bind("desk", "", history, 1, 1), undefined);
  assert.equal(await bind("desk", "session", [turn("check", { kind: "check" })], 0, 0), undefined);
});

test("9.230 02 / 9.238 45 · closing one symptom leaves the other two open and contrary evidence only invalidates its own reason", () => {
  const intent: IntentReview = { accepted: [{ role: "goal", turn: 2, text: "tickets" }], uncertain: false, compression: "lost" };
  const evidence: CauseReview = { result: "unknown", incomplete: true, missing: ["response"] };
  assert.equal(closure("revision", intent, evidence), "lost");
  assert.equal(closure("execution", intent, evidence), undefined);
  assert.equal(closure("missing", intent, evidence), undefined);
  const verified: CauseReview = { result: "confirmed", incomplete: false, missing: [] };
  assert.equal(closure("execution", intent, verified), "query");
  assert.equal(closure("missing", intent, verified), "response");
  assert.equal(closure("missing", intent, { ...verified, missing: ["response"] }), undefined);
  const contrary: CauseReview = { ...verified, result: "conflict" };
  assert.equal(closure("execution", intent, contrary), undefined);
  assert.equal(closure("missing", intent, contrary), "response");
  assert.equal(closure("revision", intent, contrary), "lost");
  assert.equal(closure("revision", { ...intent, compression: "kept" }, verified), "kept");
  assert.equal(closure("revision", { ...intent, uncertain: true }, verified), undefined);
  assert.equal(closure("revision", { ...intent, compression: "unknown" }, verified), undefined);
  assert.equal(closure("revision", { ...intent, accepted: [] }, verified), undefined);
});

test("9.230 03 · follow only explicit continuations of the chosen step, excluding parallel work and assistant text", () => {
  const first = turn("first", { prompt: "ask", toolRuns: [operation(), operation()] });
  const turns = [
    first, turn("parallel"), turn("sibling", { resumeSource: { turnId: "first", step: 2 } }),
    turn("next", { resumeSource: { turnId: "first", step: 1 }, toolRuns: [operation()] }),
    turn("unrelated", { replaySource: replay(first), prompt: first.prompt }),
    turn("tail", { resumeSource: { turnId: "next", step: 1 } }),
    turn("bad", { resumeSource: { turnId: "first", step: 9 } }),
  ];
  assert.deepEqual(dependents(turns, 0, 1), [3, 5]);
  assert.deepEqual(dependents(turns, 0, 2), [2]);
  assert.deepEqual(dependents(turns, 0, 0), [2, 3, 5]);
  assert.deepEqual(branchOf(turns, 5), [0, 3, 5]);
  assert.deepEqual(linesOf(turns, branchOf(turns, 5)!).map(l => l.text), ["ask"]);
  const synthetic = [first, turn("check", { kind: "check" }), turn("tool-resume"),
    turn("generated", { displayPrompt: "user-facing alias" }), turns[3], turns[4]];
  const lines = linesOf(synthetic, synthetic.map((_, i) => i));
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, "ask");
  assert.ok(lines[0].groupTokens! > linesOf([{ ...first, toolRuns: [] }], [0])[0].groupTokens!);
  assert.doesNotMatch(JSON.stringify(lines), /same error|operationId|quantity/);
});

test("9.230 04 / 9.239 46 · repeated errors remain distinct, replay ancestry excludes unrelated middle turns", async () => {
  const first = turn("first");
  const repeated = [turn("prefix"), first, turn("second"), turn("retry", { replaySource: replay(first) })];
  assert.notEqual((await bind("desk", "session", repeated, 1, 0))?.anchor, (await bind("desk", "session", repeated, 2, 0))?.anchor);
  assert.deepEqual(branchOf(repeated, 3), [0, 1, 3]);
  const nested = [...repeated, turn("unrelated"), turn("nested", { replaySource: replay(repeated[3]) })];
  assert.deepEqual(branchOf(nested, 5), [0, 1, 3, 5]);
  assert.deepEqual(branchOf([...nested.slice(0, 5), turn("only", { replaySource: replay(repeated[3], false) })], 5), [1, 5]);
  for (const index of [-1, 1.5, 6]) assert.equal(branchOf(nested, index), undefined);
  assert.deepEqual(branchOf([...repeated.slice(0, 3), turn("retry", { replaySource: replay(first, false) })], 3), [1, 3]);
  assert.deepEqual(linesOf(repeated, branchOf(repeated, 3)!).map(l => l.turn), [1, 2]);
  for (const bad of [
    [repeated[0], repeated[2], repeated[3]],
    [first, first],
    [first, turn("bad", { resumeSource: { turnId: "", step: 1 } })],
    [repeated[3], first],
    [first, { ...repeated[3], prompt: "different" }],
    [first, turn("bad", { resumeSource: { turnId: "missing", step: 1 } })],
    [first, turn("bad", { resumeSource: { turnId: "first", step: 1 } })],
    [first, { ...repeated[3], resumeSource: { turnId: "first", step: 1 } }],
  ]) {
    assert.equal(branchOf(bad, bad.length - 1), undefined);
    assert.equal(await bind("desk", "session", bad, bad.length - 1, 0), undefined);
  }
});

test("9.230 05 · turn seven changes the quantity and adds a hold without rewriting the shared prefix", () => {
  for (const locale of ["en", "zh-CN", "zh-TW", "ja", "ko"]) {
    const words = ticketWords(locale);
    const main = demoLines(locale, "main");
    assert.equal(main[1].turn, 7);
    assert.ok(main[1].text.includes(words.hold) && main[1].text.includes(words.two));
    assert.deepEqual(demoLines(locale, "alternate"), main.slice(0, 1));
    const values = (branch: "main" | "alternate") => activeIntent(demoNotes(locale, branch)).active.map(m => m.text);
    assert.deepEqual(values("main"), [words.goal, words.two, words.hold]);
    assert.deepEqual(values("alternate"), [words.goal, words.three]);
  }
});

test("9.238 42 · changes to the source version invalidate a saved match even at the same anchor", async () => {
  const source = turn("source", { toolRuns: [operation()] });
  const initial = await bind("desk", "session", [source], 0, 1);
  assert.ok(initial);
  assert.equal(stepId(source, 1), JSON.parse(source.toolRuns[0].output).operationId);
  assert.equal(stepId({ ...source, toolRuns: [{ ...operation(), output: "unstructured" }] }, 1), undefined);
  for (const edit of [
    { prompt: "different" }, { response: "edited" }, { targetId: "new" }, { resolvedModel: "other" },
    { toolRuns: [operation()] }, { toolRuns: [{ ...source.toolRuns[0], name: "other tool" }] },
    { displayPrompt: "different displayed prompt" },
    { toolRuns: [{ ...source.toolRuns[0], input: { quantity: 3 } }] },
    { toolRuns: [{ ...source.toolRuns[0], output: JSON.stringify({ operationId: stepId(source, 1), state: "changed" }) }] },
  ]) {
    const changed = await bind("desk", "session", [{ ...source, ...edit }], 0, 1);
    assert.equal(changed?.anchor, initial.anchor);
    assert.notEqual(changed?.version, initial.version);
  }
  assert.notEqual((await bind("desk", "session", [{ ...source, id: "another" }], 0, 1))?.anchor, initial.anchor);
});
