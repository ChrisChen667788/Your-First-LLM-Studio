import test from "node:test";
import assert from "node:assert/strict";
import { emptyBook, revise, eraseRange, unpack } from "@/features/agent/workload-book";
import { blankJob, merge, visibleRows } from "@/features/agent/workload-records";
import {
  separate,
  review,
  target,
  lookup,
  matches,
  bookmark,
  detach,
  type Review,
} from "@/features/agent/adoption-review";
import { lesson } from "@/features/agent/adoption-copy";
import { route, type Category } from "@/features/agent/workload-types";
import { impact } from "@/features/agent/adoption-impact";

const categories: Category[] = [
  {
    id: "routine",
    name: "personal-kind",
    original: "A",
    planned: "B",
    critical: false,
    parts: 2,
    fixed: false,
    frequency: [2, 2],
  },
];
const book = emptyBook("f".repeat(64));
const s = lesson("zh-CN");
function testJob(): Review {
  return {
    session: crypto.randomUUID(),
    target: { task: "routine", slot: 1, day: 1 },
    sources: s.sources,
    text: s.text,
    credits: [{ part: 0, owner: "planned", sources: ["sample0"] }],
    trail: [],
    decision: { relation: "delivery", result: "planned", attempt: "tried" },
  };
}
test("01,04,21 · previews never write or reuse the wrong slot or assignment", () => {
  const v = testJob();
  assert.equal(lookup(book, v.target, categories).prior, undefined);
  const x = review(book, categories, v);
  assert.equal(book.history.length, 0);
  assert.throws(() => review(x.book, categories, v));
  assert.throws(() => lookup(x.book, { ...v.target, task: "other" }, categories));
  assert.throws(() => lookup(x.book, { ...target(x.row), day: 2 }, categories));
  assert.throws(() => review(book, categories, { ...v, decision: { relation: "delivery" } }));
  assert.equal(review(x.book, categories, { ...v, target: { task: "routine", day: 2 } }).row.extra, true);
});
test("05,20–23,30,46 · one combined report, a separate note, no work created for the copy or incomplete reply", () => {
  const v = testJob();
  v.credits.push({ part: 1, owner: "other", sources: ["sample2"] }, { part: 2, owner: "human", sources: [] });
  v.decision.attempt = "mixed";
  assert.throws(() => review(book, categories, v));
  v.decision.connected = true;
  const a = review(book, categories, v);
  assert.equal(route(a.row), "mixed");
  assert.deepEqual(a.proof.contributors, ["planned", "other", "human"]);
  assert.equal(a.proof.attempts, 2);
  const b = review(a.book, categories, {
    ...testJob(),
    session: v.session,
    target: { ...v.target, slot: 2 },
    text: s.intro,
  });
  assert.equal(visibleRows(b.book.history).length, 2);
  assert.equal(detach(b.book, categories, v.session, true).next.history.length, 0);
  assert.equal(detach(b.book, categories, a.proof.event).next.history[0].row.id, b.row.id);
  for (const part of [
    [...v.credits, v.credits[0]],
    [{ ...v.credits[0], part: 3 }],
    [{ ...v.credits[0], sources: ["sample3"] }],
    [{ ...v.credits[0], sources: ["unknown"] }],
  ]) {
    assert.throws(() => review(book, categories, { ...testJob(), credits: part }));
  }
});
test("23,27,29,32 · event provenance, user order and switchback confirmation matter more than close text or upstream grade", () => {
  const v = testJob();
  v.credits = [{ part: 1, sources: ["sample2"], owner: "other" }];
  v.decision = { ...v.decision, result: "other", connected: true };
  v.sources = v.sources.map((x, i) => ({
    ...x,
    event: i < 2 ? "original" : "alternate",
    grade: i < 2 ? "pass" : "fail",
  }));
  assert.throws(() => review(book, categories, v));
  v.trail = [
    { id: "sample2", side: "other" },
    { id: "sample0", side: "planned" },
  ];
  assert.throws(() => review(book, categories, v));
  v.trail.reverse();
  v.trail.unshift({ id: "sample1", side: "planned" });
  const a = review(book, categories, v);
  assert.equal(route(a.row), "fallback");
  assert.equal(a.proof.attempts, 2);
  assert.equal(a.proof.failed, 1);
  assert.equal(a.proof.passed, 1);
  v.sources[1].text += "!";
  assert.throws(() => review(book, categories, v));
});
test("03,25,33,43 · self report without a final never infers a duration, grade or active-time saving", () => {
  const v = testJob();
  v.sources = [];
  v.text = "";
  v.credits = [];
  v.decision = { relation: "delivery", result: "human", human: "rewrite" };
  const a = review(book, categories, v);
  assert.equal(a.proof.kind, "statement");
  assert.equal(a.proof.passed, 0);
  assert.equal(a.proof.active, undefined);
  assert.deepEqual(a.row.costs, {});
  assert.equal(a.row.human, "rewrite");
  assert.equal(a.row.attempt, "unknown");
});
test("24,31,34,35 · keep notes unless explicitly amended, count later correction once, preserve subsequent independent changes", () => {
  const manual = revise(
    book,
    { ...blankJob("x", "routine"), costs: { read: 3, wait: 10 }, attempt: "skipped", result: "other" },
    categories,
  );
  const v = testJob();
  v.target.id = "x";
  v.decision = { ...v.decision, relation: "revision", redo: 30, next: true };
  const keep = review(manual, categories, v);
  assert.equal(keep.proof.pathConflict, true);
  assert.equal(route(keep.row), "bypass");
  assert.equal(keep.row.costs.read, 3);
  v.decision.override = true;
  const a = review(manual, categories, v);
  assert.equal(route(a.row), "direct");
  assert.deepEqual(a.row.costs, { redo: 30 });
  assert.equal(a.row.redoWeek, 1);
  const copy = review(a.book, categories, { ...v, decision: { ...v.decision, relation: "copy", redo: 900 } });
  assert.equal(copy.book.history.length, a.book.history.length);
  assert.equal(copy.row.costs.redo, 30);
  assert.equal(visibleRows(copy.book.history).length, 1);
  const after = revise(a.book, { ...a.row, human: "edit", costs: { ...a.row.costs, human: 9 } }, categories);
  const undone = detach(after, categories, a.proof.event);
  const row = visibleRows(undone.next.history)[0];
  assert.ok(undone.later.has("x"));
  assert.equal(row.human, "edit");
  assert.deepEqual(row.costs, { read: 3, wait: 10, human: 9 });
  assert.equal(row.proof, undefined);
  assert.equal(route(row), "bypass");
  assert.equal(impact(undone.next, categories).rows[0].kind, "manual");
});
// The fixture contains SKU 007. Match it even inside free text, but do not
// mistake an internal UUID or the salted bookmark digest for a source row.
function containsReviewMaterial(raw: string) {
  const visible = JSON.stringify(JSON.parse(raw), (key, value) => {
    if (typeof value !== "string") return value;
    if (
      ["id", "event", "salt", "session"].includes(key) &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value)
    )
      return "[uuid]";
    if (key === "stamp" && /^[a-f0-9]{64}$/.test(value)) return "[stamp]";
    return value;
  });
  return /sample0|周报|数量|个人|本周|personal-kind|007|备注/.test(visible);
}
test("44 · a random UUID may include 007 but a leaked source value must still fail", () => {
  const id = "764e129b-f64e-4fa5-b391-233fa0070556";
  assert.equal(containsReviewMaterial(JSON.stringify({ id, stamp: "0".repeat(63) + "7" })), false);
  for (const row of [{ id: "007" }, { id, note: "item007" }, { id, text: s.table }, { stamp: "007" }])
    assert.equal(containsReviewMaterial(JSON.stringify(row)), true);
});
test("41–42,44 · bind a pending review to the original range and version, disallow imported evidence and remove linked material", async () => {
  const v = testJob(),
    p = await bookmark(v.target, v.text, v.sources, v.credits);
  assert.ok(await matches(p, v.target, v.text, v.sources, v.credits));
  assert.equal(await matches(p, v.target, v.text + "!", v.sources, v.credits), false);
  assert.equal(await matches(p, v.target, v.text, v.sources, []), false);
  assert.equal(await matches(p, { ...v.target, day: 2 }, v.text, v.sources, v.credits), false);
  const a = review(book, categories, v);
  const raw = JSON.stringify({ ...a.book, pending: p, preference: "lm" });
  assert.equal(containsReviewMaterial(raw), false);
  const data = unpack(raw, book.binding, categories);
  assert.throws(() => unpack(raw.replace('"lm"', '"private.txt"'), book.binding, categories));
  assert.throws(() =>
    merge(
      JSON.stringify({ format: "studio.work.events.v1", sample: false, binding: book.binding, jobs: [a.row] }),
      book.binding,
      false,
      [],
      categories,
    ),
  );
  assert.equal(eraseRange(data, 1, 7).next.pending, undefined);
  assert.equal(eraseRange(data, 1, 7).next.preference, undefined);
  assert.equal(eraseRange(data, 2, 7).next.pending?.stamp, p.stamp);
});

test("19,22 · a new request can start a separate draft without being charged to this delivery", () => {
  const v = testJob();
  v.credits.push({ part: 2, owner: "human", sources: [], reason: "new" });
  v.decision.split = true;
  assert.equal(separate(v).next, s.note);
  const a = review(book, categories, v);
  assert.equal(a.proof.parts, 1);
  assert.deepEqual(a.proof.contributors, ["planned"]);
  assert.equal(a.book.history.length, 1);
  assert.equal(a.proof.changed, false);
  assert.equal(a.row.costs.redo, undefined);
});

test("rollback keeps later timing edits without reviving incompatible waiting costs, and vice versa", () => {
  const v = testJob();
  v.target.id = "x";
  v.decision.override = true;
  const original = { ...blankJob("x", "routine"), result: "other" as const, attempt: "skipped" as const };
  const timeline = { timing: { readable: 3, opened: 4 }, costs: {} };
  const totals = { costs: { wait: 0, read: 9 } };
  for (const [before, after] of [
    [timeline, totals],
    [totals, timeline],
  ] as const) {
    const manual = revise(book, { ...original, ...before }, categories);
    const a = review(manual, categories, v);
    const changed = revise(a.book, { ...a.row, ...after }, categories);
    const rollback = detach(changed, categories, a.proof.event);
    const row = visibleRows(rollback.next.history)[0];
    assert.deepEqual(row.costs, after.costs);
    assert.deepEqual(row.timing, "timing" in after ? after.timing : undefined);
    assert.equal(row.result, original.result);
    assert.equal(row.proof, undefined);
  }
});

test("rollback never assigns a previous task's proof to a reclassified job", () => {
  const cs = [...categories, { ...categories[0], id: "second" }];
  const first = review(book, cs, testJob());
  const later = review(first.book, cs, { ...testJob(), target: target(first.row) });
  const changed = revise(later.book, { ...later.row, task: "second", proof: undefined }, cs);
  const row = visibleRows(detach(changed, cs, later.proof.event).next.history)[0];
  assert.equal(row.task, "second");
  assert.equal(row.proof, undefined);
});

test("rollback keeps an unrelated pending review and clears only a linked pending review", async () => {
  const v = testJob();
  const first = review(book, categories, v);
  const pending = await bookmark({ ...v.target, slot: 2 }, v.text, v.sources, v.credits);
  const unrelated = detach({ ...first.book, pending }, categories, first.proof.event);
  assert.deepEqual(unrelated.next.pending, pending);
  const linked = await bookmark(target(first.row), v.text, v.sources, v.credits);
  assert.equal(detach({ ...first.book, pending: linked }, categories, first.proof.event).next.pending, undefined);
});

test("an alias for an earlier request cannot manufacture a final switchback", () => {
  const v = testJob();
  v.sources = v.sources.map((x, i) => ({ ...x, event: i < 2 ? "first" : "second" }));
  v.decision = { ...v.decision, result: "other", connected: true };
  v.credits = [{ part: 0, sources: ["sample1"], owner: "other" }];
  v.trail = [
    { id: "sample0", side: "other" },
    { id: "sample2", side: "planned" },
    { id: "sample1", side: "other" },
  ];
  assert.throws(() => review(book, categories, v));
});

test("a partial checkpoint can gain a final, sources or more parts without replacing any saved material", async () => {
  const v = testJob();
  const partial = await bookmark(v.target, "", v.sources, []);
  const finalOnly = await bookmark(v.target, v.text, [], []);
  const complete = await bookmark(v.target, v.text, v.sources, v.credits);
  const extended = [...v.credits, { part: 1, owner: "human" as const, sources: [] }];
  const edited = v.sources.map((s) => ({ ...s, text: s.text + "!" }));
  assert.ok(await matches(partial, v.target, v.text, v.sources, extended));
  assert.ok(await matches(finalOnly, v.target, v.text, v.sources, extended));
  assert.ok(await matches(complete, v.target, v.text, v.sources, extended));
  assert.equal(await matches(complete, v.target, v.text, v.sources, extended.slice(1)), false);
  assert.equal(await matches(complete, v.target, v.text, edited, extended), false);
  assert.equal(await matches(partial, v.target, v.text, edited, extended), false);
  assert.equal(await matches(finalOnly, v.target, v.text + "!", v.sources, extended), false);
  assert.equal(await matches(complete, v.target, v.text + "!", v.sources, extended), false);
});

test("withdrawal keeps a later explicit choice even if it confirmed the exact same delivery path", () => {
  const manual = revise(
    book,
    {
      ...blankJob("x", "routine"),
      result: "other",
      attempt: "skipped",
      human: "edit",
      costs: { read: 5 },
    },
    categories,
  );
  for (const initial of [book, manual]) {
    const a = testJob();
    if (initial.history.length) a.target.id = "x";
    a.decision = { ...a.decision, override: true, human: "rewrite" };
    const first = review(initial, categories, a);
    const second = review(first.book, categories, {
      ...testJob(),
      target: target(first.row),
      decision: a.decision,
    });
    const stored = unpack(JSON.stringify(second.book), book.binding, categories);
    const undone = detach(stored, categories, first.proof.event);
    const row = visibleRows(undone.next.history)[0];
    assert.equal(row.proof?.event, second.proof.event);
    assert.equal(route(row), "direct");
    assert.equal(row.human, "rewrite");
    assert.deepEqual(row.costs, {});
    const restored = detach(undone.next, categories, second.proof.event).next;
    assert.deepEqual(restored.history, initial.history);
  }
});

test("rollback preserves a later manual correction and an explicitly repeated rework total", () => {
  const manual = revise(
    book,
    { ...blankJob("x", "routine"), result: "other", attempt: "skipped", costs: { redo: 10 }, redoWeek: 0 },
    categories,
  );
  const a = testJob();
  a.target.id = "x";
  a.decision = { ...a.decision, relation: "revision", override: true, redo: 30, next: true };
  const first = review(manual, categories, a);
  const extra = revise(first.book, { ...first.row, costs: { ...first.row.costs, human: 7 } }, categories);
  const second = review(extra, categories, { ...a, session: crypto.randomUUID() });
  const changed = revise(second.book, { ...second.row, result: "human", human: "edit" }, categories);
  const row = visibleRows(detach(changed, categories, first.proof.event).next.history)[0];
  assert.deepEqual(row.costs, { human: 7, redo: 30 });
  assert.equal(row.redoWeek, 1);
  assert.equal(row.result, "human");
  assert.equal(row.human, "edit");
});

test("rollback keeps later human time and drops only an incompatible recovered takeover interval", () => {
  const manual = revise(
    book,
    {
      ...blankJob("x", "routine"),
      result: "other",
      attempt: "skipped",
      costs: { human: 1 },
      takeover: { start: 0, delivered: 2 },
    },
    categories,
  );
  const a = testJob();
  a.target.id = "x";
  a.decision.override = true;
  const first = review(manual, categories, a);
  for (const human of [10, 2]) {
    const edited = revise(first.book, { ...first.row, costs: { human } }, categories);
    const row = visibleRows(detach(edited, categories, first.proof.event).next.history)[0];
    assert.equal(row.costs.human, human);
    assert.deepEqual(row.takeover, human === 10 ? undefined : manual.history[0].row.takeover);
  }
});

test("withdrawal never assumes permission to override a restored note or invents intent for legacy snapshots", () => {
  const manual = revise(
    book,
    { ...blankJob("x", "routine"), result: "other", attempt: "skipped", costs: { wait: 2 } },
    categories,
  );
  const v = testJob();
  v.target.id = "x";
  v.decision.override = true;
  const a = review(manual, categories, v);
  v.decision.override = false;
  const b = review(a.book, categories, v);
  const legacy = unpack(
    JSON.stringify(b.book, (key, value) => (key === "confirmed" ? undefined : value)),
    book.binding,
    categories,
  );
  assert.equal(legacy.history[2].confirmed, undefined);
  for (const source of [b.book, legacy]) {
    const restored = detach(source, categories, a.proof.event).next;
    const row = visibleRows(restored.history)[0];
    assert.equal(route(row), "bypass");
    assert.equal(row.costs.wait, 2);
    assert.equal(row.proof?.pathConflict, true);
    assert.equal(impact(restored, categories).rows[0].conflict, true);
  }
  assert.throws(() =>
    unpack(
      JSON.stringify({ ...manual, history: [{ ...manual.history[0], confirmed: b.book.history[2].confirmed }] }),
      book.binding,
      categories,
    ),
  );
});
