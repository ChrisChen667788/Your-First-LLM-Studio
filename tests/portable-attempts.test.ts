import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { makeBudget, freezeScope, type Scope } from "@/features/benchmark/portable-scope";
import { appendPortable } from "@/features/benchmark/portable-review";
import { assessHistory } from "@/features/benchmark/portable-history";
import {
  classifyAttempts,
  mergeAttempts,
  readAttempts,
  readAttemptFile,
  attemptGroups,
  attemptStage,
  saveAttemptDraft,
  loadAttemptDraft,
  clearAttemptDraft,
  type AttemptEvent,
} from "@/features/benchmark/portable-attempts";

const plan = createPortablePlan(
  {
    scenario: "Test",
    draft: null,
    at: null,
    tasks: [1, 2].map((n) => ({
      source: "Item" + n,
      prompt: "Count " + n,
      critical: true,
      exact: true,
      fields: [{ key: "count", type: "number" as const, value: "11" }],
    })),
  },
  [1, 2],
  "zh-CN",
  "AttemptTest",
);
const issued = "2025-10-01T00:00:00.000Z";
const at = (s: number) => new Date(Date.parse(issued) + 1000 * s).toISOString();
const setup = () => freezeScope(plan, [], makeBudget(plan, [1, 2], "both"), 4, [], issued);
const item = (s: Scope, phase: AttemptEvent["phase"], extra: Partial<AttemptEvent> = {}): AttemptEvent => ({
  scope: s.scope,
  side: "A",
  line: 1,
  attempt: "request-1",
  phase,
  source: "worker",
  at: at(3),
  ...extra,
});
const answer = plan.tasks[0].expected;

test("01–02, 16–17 · absent, blocked and dispatched attempts remain distinct per slot", async () => {
  const s = await setup();
  const events = mergeAttempts(
    s,
    [],
    [
      item(s, "sent", { at: at(5) }),
      item(s, "start", { at: at(2) }),
      item(s, "blocked", { side: "B" }),
      item(s, "unknown", { side: "A", line: 2 }),
      item(s, "blocked", { side: "A", line: 2, attempt: "other", at: at(4) }),
    ],
  );
  const all = classifyAttempts(s, [], events);
  assert.equal(all.length, s.total);
  assert.deepEqual(
    all.map((slot) => [slot.side, slot.line, slot.status, slot.count, slot.last?.phase]),
    [
      ["A", 1, "unknown", 1, "sent"],
      ["A", 2, "unknown", 2, "blocked"],
      ["B", 1, "unsent", 1, "blocked"],
      ["B", 2, "unknown", 0, undefined],
    ],
  );
  assert.equal(classifyAttempts(s, [], [item(s, "blocked", { scope: "other" })])[0].status, "unknown");
  assert.equal(classifyAttempts(s, [], [item(s, "blocked", { source: "" })])[0].last, undefined);
  assert.equal(classifyAttempts(s, [], [item(s, "start", { at: at(5) }), item(s, "blocked")])[0].status, "unknown");
});

test("18–21 · headers, partial bodies and failed writes never become answers", async () => {
  const s = await setup();
  const events = mergeAttempts(
    s,
    [],
    [item(s, "headers"), item(s, "partial", { at: at(4), text: answer }), item(s, "failed", { at: at(6) })],
  );
  const group = attemptGroups(s, events, "A", 1)[0];
  assert.equal(group.items[1].text, answer);
  assert.equal(group.variants.length, 0);
  for (const e of events) assert.equal(attemptStage(plan, s, [], events, e), undefined);
  assert.equal(classifyAttempts(s, [], events)[0].status, "unknown");
  const replay = mergeAttempts(s, events, [item(s, "saved", { at: at(7), text: answer })]);
  const record = replay[3];
  assert.equal(classifyAttempts(s, [], replay)[0].status, "unknown");
  const stage = attemptStage(plan, s, [], replay, record)!;
  assert.equal(stage.replies[0].association, "manual");
  const result = appendPortable(plan, [], "A", stage);
  assert.equal(result.issue, undefined);
  assert.equal(result.rows[0].verdict, "pass");
  assert.equal(classifyAttempts(s, result.rows, replay)[0].status, "received");
});

test("22–24 · late returns never replace accepted rows, duplicates collapse, conflicting copies remain visible", async () => {
  const s = await setup();
  const events = mergeAttempts(
    s,
    [],
    [
      item(s, "start", { at: at(1) }),
      item(s, "saved", { attempt: "request-2", text: answer }),
      item(s, "saved", { attempt: "request-2", text: answer, source: "backup" }),
      item(s, "saved", { attempt: "request-2", text: "{}", source: "disputed" }),
      item(s, "saved", { at: at(5), text: "late" }),
    ],
  );
  const groups = attemptGroups(s, events, "A", 1);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0].items.map((e) => e.phase),
    ["start", "saved"],
  );
  assert.equal(groups[1].conflict, true);
  assert.deepEqual(
    groups[1].variants.map((v) => v.map((e) => e.source)),
    [["worker", "backup"], ["disputed"]],
  );
  const stage = attemptStage(plan, s, [], events, groups[1].variants[0][0])!;
  const result = appendPortable(plan, [], "A", stage);
  assert.equal(result.issue, undefined);
  for (const event of events) assert.equal(attemptStage(plan, s, result.rows, events, event), undefined);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].reply.text, answer);
  assert.equal(assessHistory(plan, result.rows).tasks[0].latest.A.backed, false);
  assert.equal(attemptGroups(s, events, "A", 1)[1].conflict, true);
});

test("25 · anonymous receipts cannot cancel an uncertain in-flight request", async () => {
  const s = await setup();
  const events = mergeAttempts(s, [], [item(s, "unknown"), item(s, "saved", { attempt: undefined, text: answer })]);
  assert.equal(attemptGroups(s, events, "A", 1).length, 2);
  assert.equal(classifyAttempts(s, [], events)[0].status, "unknown");
  assert.equal(classifyAttempts(s, [], events)[0].last?.phase, "unknown");
  assert.equal(attemptStage(plan, s, [], events, events[1]), undefined);
});

test("Strict, bounded JSONL validates the entire event set before replacing any prior state", async () => {
  const s = await setup(),
    first = item(s, "sent");
  const raw = JSON.stringify(first);
  const valid = {
    ...first,
    clock: "host",
    config: "test-v2",
    inputBand: "S",
    startedAt: at(1),
    endedAt: at(3),
    phaseMs: { load: 0, generation: 1200.25 },
  };
  assert.deepEqual(readAttempts(s, JSON.stringify(valid)), [valid]);
  for (const bad of [
    { side: "C" },
    { line: 9 },
    { scope: "wrong" },
    { source: "/private/secret" },
    { attempt: "" },
    { at: at(-1) },
    { at: "yesterday" },
    { source: "folder/file" },
    { text: answer },
    { phase: "saved" },
    { phase: "complete" },
    { path: "private" },
    { phaseMs: { unknown: 1 } },
    { phaseMs: { operator: -2 } },
    { startedAt: at(3), endedAt: at(2) },
  ])
    assert.throws(() => readAttempts(s, raw + "\n" + JSON.stringify({ ...first, ...bad })));
  assert.throws(() => readAttempts(s, raw.replace('"line":1', '"line":1.00000000000000001')));
  assert.throws(() => readAttempts(s, raw.replace('"side":"A"', '"side":"B","side":"A"')));
  assert.throws(() => readAttempts(s, Array(257).fill(raw).join("\n")));
  await assert.rejects(readAttemptFile(s, new File([Uint8Array.of(255)], "test.jsonl")));
});

test("47 · storage failure, abrupt exit and temporary files preserve the last readable checkpoint", async () => {
  const s = await setup(),
    first = [item(s, "saved", { text: answer })];
  const values = new Map<string, string>();
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, v: string) => {
      values.set(key, v);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
  saveAttemptDraft(s, first, store);
  const pending = mergeAttempts(s, first, [item(s, "failed", { side: "B" })]);
  assert.throws(() =>
    saveAttemptDraft(s, pending, {
      ...store,
      setItem() {
        throw Error("quota");
      },
    }),
  );
  assert.deepEqual(loadAttemptDraft(s, store), first);
  assert.throws(() =>
    saveAttemptDraft(s, pending, {
      ...store,
      setItem(k) {
        values.set(k, "{");
      },
    }),
  );
  assert.deepEqual(loadAttemptDraft(s, store), first);
  values.set("studio.attempts.v1." + s.scope + ".tmp", JSON.stringify(pending[1]));
  assert.deepEqual(loadAttemptDraft(s, store), first);
  for (const name of ["pending.tmp.jsonl", "answer.jsonl.crdownload", "a.partial.ndjson", "tmp.jsonl"]) {
    await assert.rejects(readAttemptFile(s, new File([JSON.stringify(first[0])], name)));
  }
  assert.deepEqual(await readAttemptFile(s, new File([JSON.stringify(first[0])], "receipt.jsonl")), first);
  assert.throws(() => loadAttemptDraft({ ...s, scope: "other" }, store));
  assert.equal(clearAttemptDraft(s, store), true);
  assert.throws(() => loadAttemptDraft(s, store));
  assert.equal(values.size, 0);
});
