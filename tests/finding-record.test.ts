import assert from "node:assert/strict";
import test from "node:test";
import { example, examplePolicy } from "@/features/agent/finding-example";
import {
  bookmarkFinding,
  findingBands,
  findingConflict,
  findingRecord,
  findingSources,
  restoreFinding,
  type FindingRecord,
} from "@/features/agent/finding-record";
import {
  discard,
  slot,
  scopeSources,
  changeAvailability,
  revokeSource,
} from "@/features/agent/finding-session";
import { statementExample } from "@/features/agent/statement-paper";
import { resolve } from "@/features/agent/statement-resolve";
import { sourcePages } from "./fixtures/whole-delivery";
import { parseBatch } from "@/features/agent/batch-scope";
import { defaultRules } from "@/features/agent/batch-types";
import { traceMark } from "@/features/agent/finding-facts";
import type { Note } from "@/features/agent/basis-record";
const base = {
  rows: sourcePages.flatMap((t, i) => parseBatch(t, "p" + (i + 1))),
  complete: true,
  excluded: [],
};
const policy = examplePolicy();
const book = (e = example("A", "M5"), p = policy) => bookmarkFinding("work-id", e, p, e.sheet.marks[0].id);
const notes = (finding?: FindingRecord) =>
  [{ id: "one", batch: { statement: { finding } } }] as unknown as Note[];
test("01,41 · a local bookmark stores no source, answer, business value, model or direct offsets", async () => {
  const e = example("A", "M5");
  e.model = "private model";
  const a = await book(e);
  assert.doesNotMatch(
    JSON.stringify(a),
    /private model|甲仓|work-id|合计|更正|演示稿|"start"|"end"|"key"|"raw"|0012，/,
  );
  assert.throws(() => findingRecord.parse({ ...a, raw: "x" }));
  assert.throws(() => findingRecord.parse({ ...a, index: -1 }));
  const r = structuredClone(e);
  r.sheet.marks[0].id = "session-local-replacement";
  r.sheet.regions[0].id = "other-area";
  r.sheet.marks.filter((x) => x.region === "body").forEach((x) => (x.region = "other-area"));
  assert.equal(restoreFinding(a, await book(r)), true);
  for (const mutate of [
    (x: typeof e) => {
      x.raw += "!";
    },
    (x: typeof e) => {
      x.sheet.marks[0].layer = "nested";
    },
    (x: typeof e) => {
      x.sheet.final = "body";
    },
    (x: typeof e) => {
      x.sheet.marks[0].end--;
    },
    (x: typeof e) => {
      x.side = "b";
    },
    (x: typeof e) => {
      x.branch = "F8";
    },
    (x: typeof e) => {
      x.sources[0].text += "?";
    },
    (x: typeof e) => {
      x.model = "alias";
    },
  ]) {
    const changed = structuredClone(e);
    mutate(changed);
    assert.equal(restoreFinding(a, await book(changed)), false);
  }
  assert.equal(restoreFinding(a, await book(e, { ...policy, rule: "blank" })), false);
});
test("42 · mutually exclusive readings cannot merge, changing the source layer invalidates the locator", async () => {
  const x = example("B", "M5");
  const y = structuredClone(x);
  x.sheet.marks[0].use = "quote";
  y.sheet.marks[0].use = "delivery";
  const a = notes(await book(x)),
    b = notes(await book(y));
  assert.deepEqual(findingConflict(a, b), {
    scope: false,
    index: 0,
    side: "a",
    round: "first",
    left: "quote",
    right: "claim",
  });
  assert.equal(findingConflict(a, a), undefined);
  y.sheet.marks[0].layer = "quote";
  assert.deepEqual(findingConflict(a, notes(await book(y))), { scope: true });
  assert.deepEqual(findingConflict(a, notes()), { scope: true });
});
test("43 · revocation cascades through indirect claims but never erases the other answer", () => {
  const left = example("B", "M5"),
    right = example("B", "M5", "b"),
    later = example("A", "M6");
  const redacted = revokeSource(left, "M5");
  assert.deepEqual(redacted.sheet.marks, []);
  assert.equal(
    redacted.sources.some((s) => s.id === "M5"),
    false,
  );
  assert.equal(redacted.sameInput, false);
  const cases = [{ id: "id", label: "one", entries: [left, right, later] }];
  assert.equal(slot(cases[0], left), 0);
  assert.equal(slot(cases[0], { ...left, revision: 9 }), -1);
  assert.deepEqual(discard(cases, "id", "a", "first")[0].entries, [right]);
  assert.deepEqual(discard(cases, "id", "a", "follow")[0].entries, [left, right]);
  assert.equal(right.sheet.marks.length, 2);
});
test("44 · exports must suppress small groups, complements, missing grades and repeated work items", async () => {
  const r = await book();
  const high = notes({ ...r, risk: "unsafe" }),
    other = notes({ ...r, risk: "other" });
  const good = [high, high, high, other, other, other, notes(), notes(), notes(), [], [], []];
  assert.deepEqual(findingBands(good), { deliveryReviews: "3–9", deliveryRisks: "3–9" });
  for (const bad of [
    good.slice(1),
    good.slice(0, -1),
    good.filter((_, i) => i !== 6),
    [...good, notes(r)],
    [[...high, ...high], ...good.slice(2)],
  ]) {
    assert.deepEqual(findingBands(bad), {});
  }
});
test("11,14,27 · delta means a balance after the corresponding event, and late originals never authorize earlier claims", () => {
  const p = statementExample("notice");
  const c = p.claims.find((x) => x.id === "c3")!;
  c.kind = "delta";
  c.qty = "-2";
  const src = findingSources(p, resolve(p, base, defaultRules()));
  assert.equal(src.find((s) => s.id === "c3")?.value, "10");
  assert.equal(src.find((s) => s.id === "c6")?.value, "12");
  const e = example("B", "M5");
  e.sources = scopeSources(src, "M5");
  const m = { ...e.sheet.marks[1], source: "c6" };
  assert.equal(traceMark(e, m).citation, "late");
  assert.notEqual(traceMark(changeAvailability(e, "c6", true), m).support, "yes");
});
