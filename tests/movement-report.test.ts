import assert from "node:assert/strict";
import test from "node:test";
import { parseBatch } from "@/features/agent/batch-scope";
import { defaultRules, type Manifest } from "@/features/agent/batch-types";
import {
  changeLines,
  affectedGroups,
  citationState,
  locator,
  movementReport,
  scopeTotals,
} from "@/features/agent/movement-report";
import {
  movementMemory,
  bookmark,
  compareChanges,
  movementBands,
  resumeAt,
} from "@/features/agent/movement-progress";
import type { Note } from "@/features/agent/basis-record";
import { readNotices, exampleForm } from "@/features/agent/movement-notice";
import { sourcePages } from "./fixtures/whole-delivery";
const base: Manifest = {
  rows: sourcePages.flatMap((text, i) => parseBatch(text, "p" + (i + 1))),
  excluded: [],
  complete: true,
};
const rules = defaultRules();
const set = () => readNotices(exampleForm(), "en").set!;
const full = "ID,Group,Qty,Unit\n0012,甲仓,12,kg\n0013,甲仓,8,kg\n0016,乙仓,8,kg\n0015,乙仓,2,kg";
function snapshot(text: string, complete = true, kg = false) {
  const d = exampleForm();
  d.kind = complete ? "full" : "partial";
  d.text = text;
  d.complete = complete;
  return movementReport(base, rules, readNotices(d, "en").set!, kg);
}
test("26–30,46 · equal warehouse totals do not certify unchanged identities", () => {
  const r = movementReport(base, rules, set());
  assert.deepEqual(
    r.ledger.steps.map((x) => [x.received, x.transit]),
    [
      ["28", "0"],
      ["20", "0"],
      ["20", "8"],
      ["28", "0"],
      ["30", "0"],
    ],
  );
  assert.equal(r.ledger.net, "0");
  assert.ok(r.final.complete);
  assert.deepEqual(
    r.lines.map((x) => x.kind),
    ["restored", "same", "removed", "same", "added"],
  );
  assert.deepEqual(r.lines[0].events, ["T1", "T5"]);
  assert.deepEqual(affectedGroups(r.lines), ["甲仓", "乙仓"]);
  for (const [group, qty] of [
    ["甲仓", "20"],
    ["乙仓", "10"],
  ]) {
    assert.equal(scopeTotals(r.ledger.opening.rows, group, "kg"), qty);
    assert.equal(scopeTotals(r.ledger.closing.rows, group, "kg"), qty);
  }
  assert.equal(citationState(r, r.lines[1]), "retain");
  assert.equal(citationState(r, r.lines[2]), "stale");
  assert.equal(citationState(r, r.lines[4], "p2r1"), "mismatch");
  const id = locator(r, r.lines[4]);
  assert.ok(id && id !== "p2r1");
  assert.equal(citationState(r, r.lines[4], id), "confirmed");
  assert.equal(citationState(r, r.lines[2], "T2"), "confirmed");
  assert.equal(citationState(r, r.lines[2]), "stale");
});
test("02,04,26 · two snapshots show membership changes but no invented intermediate reversal", () => {
  const r = snapshot(full);
  assert.equal(r.final.complete, true);
  assert.equal(r.ledger.steps.length, 0);
  assert.equal(r.ledger.net, "0");
  assert.deepEqual(
    r.lines.map((x) => x.kind),
    ["same", "same", "removed", "same", "added"],
  );
  const p = snapshot(full, false);
  assert.equal(p.ledger.net, undefined);
  assert.equal(citationState(p, p.lines[0]), "pending");
  assert.equal(p.final.complete, false);
  assert.equal(p.lines[2].kind, "pending");
  assert.equal(locator(p, p.lines[2]), undefined);
  assert.equal(snapshot(full + "\n,,29,kg").final.complete, false);
});
test("27–28 · numeric formatting does not trigger work. A unit change requires explicit authority", () => {
  const txt = full.replace("0016", "0014").replace("12,kg", "12.000,kg");
  const r = snapshot(txt);
  assert.equal(r.lines[0].kind, "display");
  assert.deepEqual(affectedGroups(r.lines), []);
  const grams = txt.replace("0014,乙仓,8,kg", "0014,乙仓,8000,g");
  const pending = snapshot(grams);
  assert.equal(pending.final.complete, false);
  assert.equal(pending.lines[2].kind, "pending");
  const approved = snapshot(grams, true, true);
  assert.equal(approved.final.complete, true);
  assert.equal(approved.lines[2].kind, "converted");
  assert.equal(approved.ledger.net, "0");
  assert.equal(approved.final.rows[2].unit, "kg");
  assert.equal(snapshot(grams.replace("8000,g", "8000,lb"), true, true).final.complete, false);
  const one = snapshot(txt.replace("12.000", "11.99"));
  assert.deepEqual(affectedGroups(one.lines), ["甲仓"]);
  assert.equal(one.ledger.net, "-0.01");
});
test("30 · key collisions stay unresolved. Cross-period movement uses only in-period notices", () => {
  const duplicate = snapshot(full + "\n0012,甲仓,12,kg");
  assert.equal(duplicate.final.complete, false);
  const x = set();
  x.period.start = x.events[3].at;
  const r = movementReport(base, rules, x);
  assert.deepEqual(
    r.ledger.steps.map((s) => s.event.id),
    ["T4", "T5"],
  );
  assert.deepEqual([r.ledger.opening.received, r.ledger.opening.transit, r.ledger.net], ["20", "8", "10"]);
  const issue = changeLines(r.ledger.opening.rows, r.ledger.closing.rows, rules, r.ledger, true, false);
  assert.equal(issue.find((i) => i.key === "0016")?.kind, "added");
});
test("41–43 · bookmarks have no raw business data or saved decision and never reconnect across a rule change", async () => {
  const x = set();
  const first = await bookmark("local", "rules", x, false, 4);
  assert.equal(first.path[4].parent, 0);
  assert.deepEqual(resumeAt(first, await bookmark("local", "rules", x, false)), { index: 4 });
  for (const key of [
    await bookmark("other", "rules", x, false),
    await bookmark("local", "other", x, false),
    await bookmark("local", "rules", x, true),
  ])
    assert.equal(resumeAt(first, key), undefined);
  assert.doesNotMatch(JSON.stringify(first), /甲仓|乙仓|"001[2-6]"|T[1-5]|2026-|qty|answer|decision/);
  assert.equal(movementMemory.safeParse({ ...first, focus: 9 }).success, false);
  assert.equal(movementMemory.safeParse({ ...first, extra: "private" }).success, false);
  const asNote = (movement: typeof first) => [{ id: "a", batch: { movement } } as Note];
  const second = structuredClone(x);
  second.events[4].op = "set";
  second.events[4].qty = "9";
  const newer = await bookmark("local", "rules", second, false);
  const diff = compareChanges(asNote(first), asNote(newer));
  assert.deepEqual([diff?.index, diff?.left?.action, diff?.right?.action], [4, "withdraw", "edit"]);
  const origin = structuredClone(x);
  origin.events[0].qty = "11";
  assert.deepEqual(
    compareChanges(asNote(first), asNote(await bookmark("local", "rules", origin, false)))?.affected,
    [0, 4],
  );
  assert.equal(resumeAt(first, newer), undefined);
  assert.equal(resumeAt(undefined, newer), undefined);
});
test("44 · privacy hides small nested complements", () => {
  const group = [{ batch: { movement: {} } } as Note],
    other = [{ batch: {} } as Note];
  for (const rows of [
    [group, group, other, other, other, [], [], []],
    [group, group, group, other, other, [], [], []],
    [group, group, group, other, other, other, [], []],
  ])
    assert.deepEqual(movementBands(rows), {});
  assert.deepEqual(movementBands([group, group, group, other, other, other, [], [], []]), {
    changeReviews: "3–9",
  });
});
