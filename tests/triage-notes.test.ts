import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { checkpoint, materialize, persist, propose, readNotes, storageName, updateNotes, type Note } from "@/features/agent/triage-notes";
import { activeIntent, asRequirement, demoLines, demoNotes, withdrawIntent } from "@/features/agent/triage-intent";

const lines = demoLines("en", "main");
const ledger = demoNotes("en", "main");
const accepted = activeIntent(ledger).active.map(asRequirement);
const binding = { workspace: "1".repeat(64), session: "2".repeat(64), anchor: "3".repeat(64), version: "4".repeat(64) };
function note(edit: Partial<Note> = {}): Note {
  return {
    ...binding, id: randomUUID(), edit: randomUUID(), turn: 7, step: 1, symptom: "revision",
    demo: true, next: ["compression"], ...checkpoint(lines, { accepted, uncertain: false, compression: "lost" }), ...edit,
  };
}
function raw(...cases: unknown[]) { return JSON.stringify({ schema: 1, cases }); }

test("9.238 41 · persist only source offsets, retain uncertainty after withdrawal and never store prompt text", () => {
  const source = [...lines, { turn: 8, text: "private-address local-file business-record" }];
  const withdrawn = activeIntent(withdrawIntent(ledger, ledger.marks[2].id));
  const saved = note(checkpoint(source, {
    accepted: withdrawn.active.map(asRequirement), uncertain: withdrawn.pending.length > 0, compression: "unknown",
  }));
  const payload = raw(saved);
  assert.doesNotMatch(payload, /tickets|private-address|local-file|business-record|submit|three|two/);
  assert.deepEqual(saved.marks.map(m => m.role), ["goal", "hold"]);
  assert.ok(saved.uncertain);
  assert.deepEqual(materialize(readNotes(payload)[0], binding, source), withdrawn.active.map(asRequirement));
  const repeated = checkpoint([{ turn: 2, text: "ask ask" }], {
    accepted: [{ turn: 2, text: "ask", role: "goal" }], uncertain: false, compression: "unknown",
  });
  assert.deepEqual(repeated, { marks: [], uncertain: true });
});

test("9.238 42–43 · revalidate identity and version, never fill missing turns, keep marks stable when query evidence changes", () => {
  const saved = note();
  for (const key of Object.keys(binding)) assert.equal(materialize(saved, { ...binding, [key]: "a".repeat(64) }, lines), undefined);
  assert.equal(materialize(saved, binding, lines.slice(0, 1)), undefined);
  assert.equal(materialize(saved, binding, lines.map(l => ({ ...l, text: "?" }))), undefined);
  assert.deepEqual(materialize(saved, binding, [...lines].reverse()), accepted);
  const query = note({ symptom: "execution", next: ["query"] });
  const result = updateNotes([saved, query], query, { ...query, closed: "query" });
  assert.equal(result.status, "saved");
  assert.deepEqual(result.notes[1], saved);
  assert.deepEqual(materialize(result.notes[1], binding, lines), accepted);
  assert.equal(updateNotes(result.notes, undefined, note()).status, "duplicate");
  assert.equal(updateNotes(result.notes, undefined, note({ symptom: "missing" })).status, "saved");
  assert.equal(updateNotes(result.notes, undefined, note({ anchor: "b".repeat(64) })).status, "saved");
});

test("9.238 44 · non-overlapping reviews merge by role, two new quantities conflict and cancel preserves both originals", () => {
  const base = note({ closed: "lost" });
  const here: Note = { ...base, next: ["query"], marks: base.marks.filter(m => m.role !== "goal") };
  const there: Note = { ...base, next: ["host"], marks: base.marks.filter(m => m.role !== "quantity"), uncertain: true };
  const before = raw(base, here, there);
  const plan = propose(base, here, there)!;
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.merged.next, ["query", "host"]);
  assert.deepEqual(plan.merged.marks.map(m => m.role), ["hold"]);
  assert.ok(plan.merged.uncertain);
  const quantity = base.marks.find(m => m.role === "quantity")!;
  const left = { ...here, marks: [{ ...quantity, begin: 0 }] };
  const right = { ...there, marks: [{ ...quantity, begin: 1 }] };
  const conflict = propose(base, left, right)!;
  assert.deepEqual(conflict.conflicts, ["quantity"]);
  assert.equal(conflict.merged.closed, undefined);
  assert.equal(raw(base, here, there), before);
  assert.equal(propose(base, here, { ...there, version: "b".repeat(64) }), undefined);
  assert.equal(propose(base, here, { ...there, symptom: "execution" }), undefined);
});

test("9.238 45 · reopening and deleting one case do not disturb another, stale windows cannot resurrect it", () => {
  const other = note({ symptom: "missing", closed: "response" });
  const saved = note({ closed: "lost" });
  const open = updateNotes([other, saved], saved, { ...saved, closed: undefined });
  assert.equal(open.status, "saved");
  assert.equal(open.notes[0].closed, undefined);
  assert.notEqual(open.notes[0].edit, saved.edit);
  assert.equal(updateNotes(open.notes, saved, undefined).status, "other");
  const removed = updateNotes(open.notes, open.notes[0], undefined);
  assert.equal(removed.status, "saved");
  assert.deepEqual(removed.notes, [other]);
  assert.equal(updateNotes(removed.notes, saved, saved).status, "deleted");
});

test("9.239 46 · unknown metadata, duplicate identities, malformed offsets and unrecognized versions fail closed", () => {
  const saved = note();
  assert.deepEqual(readNotes(null), []);
  for (const bad of [
    "{", " ".repeat(262145), raw(saved, saved), raw({ ...saved, original: "not allowed" }),
    raw({ ...saved, marks: [{ ...saved.marks[0], text: "not allowed" }] }),
    raw({ ...saved, marks: [{ ...saved.marks[0], begin: 4, end: 4 }] }),
    raw({ ...saved, next: ["query", "query"] }), raw({ ...saved, next: ["other"] }),
    JSON.stringify({ schema: 2, cases: [saved] }), JSON.stringify({ schema: 1, cases: [], extra: "field" }),
  ]) assert.throws(() => readNotes(bad));
});

test("9.238 44–45 · browser lock covers read, compare and write, including simultaneous saves and stale deletion", async t => {
  let payload: string | null = null;
  let locked = false;
  let writes = 0;
  let queue = Promise.resolve();
  function install(key: string, value: unknown) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  install("navigator", { locks: { request(name: string, fn: () => unknown) {
    assert.equal(name, storageName);
    const task = queue.then(() => {
      assert.equal(locked, false);
      locked = true;
      try { return fn(); } finally { locked = false; }
    });
    queue = task.then(() => undefined, () => undefined);
    return task;
  } } });
  install("localStorage", {
    getItem(key: string) { assert.equal(key, storageName); assert.ok(locked); return payload; },
    setItem(key: string, value: string) { assert.equal(key, storageName); assert.ok(locked); writes++; payload = value; },
  });
  const created = await persist(undefined, note());
  assert.equal(created.status, "saved");
  const base = created.notes[0];
  const [first, second] = await Promise.all([
    persist(base, { ...base, next: ["query"] }), persist(base, { ...base, next: ["host"] }),
  ]);
  assert.equal(first.status, "saved");
  assert.equal(second.status, "other");
  assert.equal(second.remote.edit, first.notes[0].edit);
  assert.equal(writes, 2);
  const [deleted, stale] = await Promise.all([persist(second.remote), persist(base, base)]);
  assert.equal(deleted.status, "saved");
  assert.equal(stale.status, "deleted");
  assert.deepEqual(readNotes(payload), []);
  payload = raw({ ...base, unknown: true });
  await assert.rejects(persist(undefined, note()));
  assert.equal(writes, 3);
  assert.equal(payload, raw({ ...base, unknown: true }));
});
