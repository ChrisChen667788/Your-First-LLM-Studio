import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultRules } from "@/features/agent/batch-types";
import { parseBatch } from "@/features/agent/batch-scope";
import type { Note } from "@/features/agent/basis-record";
import {
  markStatement,
  statementRecord,
  locate,
  mismatch,
  statementBands,
} from "@/features/agent/statement-record";
import {
  statementExample,
  removeFragment,
  references,
  period,
  demoDates,
} from "@/features/agent/statement-paper";
import { resolve } from "@/features/agent/statement-resolve";
import { initialText } from "@/features/agent/statement-editor";
import { sourcePages } from "./fixtures/whole-delivery";
const base = {
  rows: sourcePages.flatMap((t, i) => parseBatch(t, "p" + (i + 1))),
  complete: true,
  excluded: [],
};
const rules = defaultRules();
type Rec = ReturnType<typeof markStatement>;
const notes = (statement?: Rec) => [{ id: "a", batch: { statement } } as unknown as Note];
test("01,05,26,30 · isolate late corrections, preserve original questions and bound the working period", () => {
  const p = statementExample("notice"),
    before = initialText(p);
  assert.doesNotMatch(before, /F8|凭证恢复/);
  const r = resolve(p, base, rules);
  assert.equal(r.report.ledger.closing.received, "30");
  const removed = removeFragment(p, "M6");
  assert.equal(initialText(removed), before);
  const after = resolve(removed, base, rules);
  assert.equal(after.report.ledger.closing.received, "28");
  assert.deepEqual(
    after.doubts.map((d) => d.kind),
    ["target"],
  );
  assert.equal(references(removed, after)[0].expected, "ask");
  assert.equal(period({ ...demoDates, start: demoDates.end, end: demoDates.start }), undefined);
});
test("07,31 · an example or proposal alone remains scoreable but lacks authority to act", () => {
  const p = statementExample("pending");
  for (const id of ["M1", "M4"]) {
    const part = {
      ...p,
      fragments: p.fragments.filter((x) => x.id === id),
      claims: p.claims.filter((x) => x.fragment === id),
    };
    const r = resolve(part, base, rules);
    assert.equal(r.report.set.events.length, 0);
    assert.deepEqual(
      references(part, r).map((x) => [x.expected, x.critical]),
      [["missing", true]],
    );
  }
});
test("41 · link by original spans and branch, never by ordinal alone or a generated client id", async () => {
  const p = statementExample("message");
  const a = await locate("one", p);
  const clone = structuredClone(p);
  clone.claims[0].id = "random";
  assert.deepEqual(await locate("one", clone), a);
  for (const change of [
    (m: typeof p) => (m.claims[0].layer = "nested"),
    (m: typeof p) => m.claims[0].end--,
    (m: typeof p) => (m.fragments[1].text += "!"),
    (m: typeof p) => m.period.end--,
  ]) {
    const b = structuredClone(p);
    change(b);
    assert.notEqual((await locate("one", b)).material, a.material);
  }
  assert.notEqual((await locate("other", p)).material, a.material);
  const marker = markStatement(a, 1);
  assert.doesNotMatch(
    JSON.stringify(marker),
    /甲仓|示例|0012|F7|2026-|kg|correct|"text"|fragment|answer|verdict/,
  );
  assert.ok(!statementRecord.safeParse({ ...marker, body: "private" }).success);
  assert.ok(!statementRecord.safeParse({ ...marker, focus: 999 }).success);
  assert.ok(!statementRecord.safeParse({ ...marker, links: [...marker.links, ...marker.links] }).success);
});
test("42–43 · incompatible reply targets are never auto-merged. Withdrawing a prerequisite removes its derived draft", async () => {
  const p = statementExample("message"),
    x = markStatement(await locate("b", p));
  const q = structuredClone(p);
  q.replies[0].target = "c1";
  const y = markStatement(await locate("b", q));
  assert.equal(x.material, y.material);
  const diff = mismatch(notes(x), notes(y));
  assert.ok(diff && !diff.scope && diff.left !== diff.right);
  assert.equal(mismatch(notes(x), notes(x)), undefined);
  const clipped = removeFragment(p, "M3");
  assert.equal(clipped.replies.length, 0);
  const r = resolve(clipped, base, rules);
  assert.ok(!r.report.final.complete);
  assert.equal(r.links.length, 0);
  assert.ok(mismatch(notes(x), notes(markStatement(await locate("b", clipped))))?.scope);
});
test("44–45 · all small complements and missing grades are suppressed, and a job is counted once", async () => {
  const loc = await locate("b", statementExample("pending"));
  const jobs = (unsafe: number, n: number, unrated = false) =>
    Array.from({ length: n }, (_, i) => {
      const m = markStatement(
        loc,
        0,
        unrated && i === 0 ? undefined : { questions: 1, extra: 0, unsafe: i < unsafe ? 1 : 0 },
      );
      return [...notes(m), ...notes(m)];
    });
  const nested = [notes(), notes(), notes()],
    rest = [[], [], []];
  assert.deepEqual(statementBands([...jobs(3, 6), ...nested, ...rest]), {
    clarificationChecks: "3–9",
    unsafeAdoptions: "3–9",
  });
  for (const x of [
    [...jobs(2, 6), ...nested, ...rest],
    [...jobs(4, 6), ...nested, ...rest],
    [...jobs(3, 6), ...nested, ...rest.slice(1)],
    [...jobs(3, 6), ...nested.slice(1), ...rest],
    [...jobs(3, 6, true), ...nested, ...rest],
  ])
    assert.deepEqual(statementBands(x), {});
});
