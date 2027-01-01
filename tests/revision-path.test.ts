import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  affected,
  amend,
  bandReport,
  fingerprint,
  lineage,
  meaningful,
  revoke,
  sheetsSchema,
  type Draft,
  type Mark,
  type Sheet,
} from "@/features/agent/revision-ledger";
import {
  carryMarks,
  comparison,
  conflictFields,
  coverage,
  evolution,
  fieldsFor,
  fullyReviewed,
  type Originals,
} from "@/features/agent/revision-review";

const checked = (index = 0): Mark => ({ index, cause: "checked" });
const inherited = (index = 0): Mark => ({ ...checked(index), carry: true });
const fact = (issue: string, status: "wrong" | "fixed", index = 0): Mark => ({
  index,
  cause: "fact",
  issue,
  status,
});
function story(job = "report") {
  const originals: Originals = new Map();
  const sheet: Sheet = { job, task: "routine", drafts: [] };
  function add(text: string, marks: Mark[], patch: Partial<Draft> = {}) {
    const d: Draft = {
      id: randomUUID(),
      parent: sheet.head,
      kind: "draft",
      sent: false,
      order: "known",
      digest: createHash("sha256").update(text).digest("hex"),
      marks,
      ...patch,
    };
    originals.set(d.id, text);
    sheet.drafts.push(d);
    sheet.head = d.id;
    return d;
  }
  return { originals, sheet, add };
}
const sent = { kind: "sent" as const, sent: true };

test("03–04 · switching to the sibling branch removes the first delivery and its corrections", () => {
  const { originals, sheet, add } = story();
  const issue = randomUUID();
  const root = add("Qty: 21", [fact(issue, "wrong")]);
  const final = add("Qty: 12", [fact(issue, "fixed")], sent);
  const other = add("Qty: 21 (check)", [fact(issue, "wrong")], { parent: root.id, kind: "review" });
  assert.equal(sheetsSchema.safeParse([sheet]).success, true);
  assert.deepEqual(
    lineage(sheet).map((x) => x.id),
    [root.id, other.id],
  );
  const draft = evolution(sheet, originals);
  assert.equal(draft.first, -1);
  assert.equal(draft.after, undefined);
  assert.equal(draft.outcome, "unknown");
  assert.ok(draft.result.every((r) => r.when === "unclear"));
  const selected = { ...sheet, head: final.id };
  assert.deepEqual(conflictFields(sheet, selected), {
    head: true,
    graph: false,
    origin: false,
    review: false,
    cost: false,
  });
  const delivered = evolution(selected, originals);
  assert.deepEqual(
    [delivered.before, delivered.after, delivered.issues, delivered.outcome],
    [1, 0, 1, "revised"],
  );
  assert.deepEqual(coverage([selected], originals).report, { versions: 2, checked: 2, total: 2 });
});

test("10,22 · attribution follows the confirmed error through an intervening style edit", () => {
  const { originals, sheet, add } = story();
  const issue = randomUUID();
  const first = add("21 kg", [fact(issue, "wrong")], { origin: { owner: "planned" } });
  const review = add("**21 kg**", [fact(issue, "wrong")], { kind: "review", origin: { owner: "human" } });
  const published = add("12 kg", [fact(issue, "fixed")], { ...sent, origin: { owner: "human" } });
  const result = evolution(sheet, originals);
  assert.deepEqual([result.original, result.issues, result.before], [1, 1, 1]);
  const corrected = result.result.find((r) => r.at === published.id)!;
  assert.deepEqual([corrected.from, corrected.owner], [first.id, "planned"]);
  const changed = amend(sheet, { ...first, origin: { owner: "other" } });
  assert.equal(evolution(changed, originals).result.find((r) => r.at === published.id)?.owner, "other");
  assert.deepEqual(changed.drafts[1], review);
  assert.equal(conflictFields(sheet, changed).origin, true);
});

test("15 · invalidating a review drops inherited approvals only below its branch", () => {
  const { originals, sheet, add } = story();
  const first = add("A\n\nB", [checked(), checked(1)]);
  const review = add("A\n\nC", [inherited(), checked(1)]);
  const final = add("A\n\nD", [inherited(), checked(1)], sent);
  const sibling = add("A\n\nE", [inherited(), checked(1)], { ...sent, parent: first.id });
  assert.equal(fullyReviewed(sheet, originals, final.id), true);
  const updated = amend(sheet, { ...review, marks: [checked(1)] });
  assert.deepEqual(updated.drafts[2].marks, [checked(1)]);
  assert.equal(fullyReviewed(updated, originals, final.id), false);
  assert.equal(fullyReviewed(updated, originals, sibling.id), true);
  assert.deepEqual(affected(updated, review.id), new Set([review.id, final.id]));
  const right = comparison(sheet, sibling, originals)!;
  assert.deepEqual(carryMarks({ ...sibling, marks: [] }, right, true, new Set([0])), []);
  assert.deepEqual(carryMarks({ ...sibling, marks: [] }, right, true, new Set()), [inherited()]);
  assert.equal(meaningful(right[1], inherited(1)), false);
  assert.equal(fieldsFor(right, false).reuse, 0);
});

test("22–24 · no initial-model blame for an error introduced after publication or an unknown interval", () => {
  const { originals, sheet, add } = story();
  const issue = randomUUID();
  add("12 kg", [checked()], { ...sent, origin: { owner: "planned" } });
  const wrong = add("21 kg", [fact(issue, "wrong")], { kind: "correction", origin: { owner: "human" } });
  const fix = add("12 kg (corrected)", [fact(issue, "fixed")], { kind: "correction", sent: true });
  const confirmed = evolution(sheet, originals);
  assert.deepEqual(
    [confirmed.original, confirmed.before, confirmed.after, confirmed.outcome],
    [0, 0, 1, "after"],
  );
  const skipped = amend(sheet, { ...wrong, order: "gap" });
  const unknown = evolution(skipped, originals);
  assert.equal(unknown.after, undefined);
  assert.equal(unknown.outcome, "unknown");
  assert.ok(unknown.result.every((r) => !r.from && !r.owner && r.when === "unclear"));
  assert.equal(fullyReviewed(skipped, originals, fix.id), false);
});

test("24 · a confirmed regression counts once on the active path, not on its sibling or an unchanged copy", () => {
  const { originals, sheet, add } = story();
  const issue = randomUUID();
  add("Qty 21", [fact(issue, "wrong")]);
  const fixed = add("Qty 12", [fact(issue, "fixed")], sent);
  const sibling = add("Qty 12 / new date", [{ index: 0, cause: "new" }]);
  const back = add("Qty 21 (from old draft)", [fact(issue, "wrong")], {
    parent: fixed.id,
    kind: "correction",
  });
  const repeated = add("Qty 21 (from old draft)", [fact(issue, "wrong")]);
  const stats = evolution(sheet, originals);
  assert.deepEqual([stats.issues, stats.returned, stats.requests, stats.original], [1, 1, 0, 1]);
  assert.deepEqual(
    stats.result.map((r) => r.at),
    [sheet.drafts[0].id, fixed.id, back.id],
  );
  assert.equal(fieldsFor(comparison(sheet, repeated, originals)!, true).requests, 0);
  const chosen = evolution({ ...sheet, head: sibling.id }, originals);
  assert.deepEqual([chosen.returned, chosen.requests], [0, 1]);
});

test("41 · missing an intermediate original does not assert zero later corrections or bypass a conflict", () => {
  const { originals, sheet, add } = story();
  const issue = randomUUID();
  add("Qty 12", [checked()], sent);
  const mid = add("Qty 21", [fact(issue, "wrong")]);
  const end = add("Qty 12 (corrected)", [fact(issue, "fixed")], { kind: "correction", sent: true });
  const absent = new Map(originals);
  absent.delete(mid.id);
  assert.equal(comparison(sheet, end, absent), undefined);
  assert.equal(fullyReviewed(sheet, absent, end.id), false);
  const unavailable = evolution(sheet, absent);
  assert.equal(unavailable.locked, true);
  assert.equal(unavailable.outcome, "unknown");
  assert.equal(unavailable.after, undefined);
  assert.equal(evolution(sheet, originals).after, 1);
});

test("43 · withdrawing an ancestor also severs its indirect citations without deleting the other job", async () => {
  const { sheet, add } = story();
  const root = add("Opening", [checked()]);
  const branch = add("Opening draft", [checked()]);
  const final = add("Opening final", [checked()], sent);
  const sibling = add("Opening B", [checked()], { parent: root.id });
  const letter = story("notice");
  letter.add("Opening final", [checked()], { ...sent, citation: { draft: final.id, line: 0, target: 0 } });
  const before = [sheet, letter.sheet];
  assert.equal(sheetsSchema.safeParse(before).success, true);
  const result = revoke(before, branch.id);
  assert.deepEqual(result[0].drafts, [root, sibling]);
  assert.equal(result[0].head, sibling.id);
  assert.equal(result[1].drafts[0].citation, undefined);
  assert.deepEqual(result[1].drafts[0].marks, [checked()]);
  assert.equal(before[1].drafts[0].citation?.draft, final.id);
  assert.notEqual(
    await fingerprint("scope", sheet.job, "Opening"),
    await fingerprint("scope", letter.sheet.job, "Opening"),
  );
});

test("44 · secondary new requirements count toward the same bands as the per-job report", () => {
  const sheets = ["alpha", "beta", "gamma"].map((job) => {
    const { originals, sheet, add } = story(job);
    add("private draft", [checked()]);
    add("private delivered", [{ index: 0, cause: "style", extra: ["new"] }], sent);
    assert.equal(evolution(sheet, originals).requests, 1);
    return sheet;
  });
  const report = bandReport(sheets, false);
  assert.equal(report.revisions, "3–9");
  assert.doesNotMatch(JSON.stringify(report), /private|gamma|alpha|beta|digest|issue|drafts/);
});

test("46 · two deliveries, one source error, one new date and no rework for a reordered copy", () => {
  const { sheet, add, originals } = story();
  const note = story("bulletin");
  const opener = "本周发货安排",
    lead = opener + "\n\n";
  const problem = randomUUID();
  const options = { tables: [{ from: 1, to: 1, key: 0, columns: [0, 1, 2, 3] }] };
  const first = add(
    lead + "ID,Qty,Unit,Due\n0012,21,kg,2026-01-01",
    [checked(0), fact(problem, "wrong", 1)],
    { origin: { owner: "planned" } },
  );
  add(
    lead + "ID,Qty,Unit,Due\n0012,12,kg,2026-01-01",
    [inherited(0), inherited(1), fact(problem, "fixed", 2), inherited(3), inherited(4)],
    { ...sent, options },
  );
  const correction = add(
    lead + "ID,Qty,Unit,Due\n0012,12,kg,2026-01-02",
    [inherited(0), inherited(1), inherited(2), inherited(3), { index: 4, cause: "new" }],
    { kind: "correction", sent: true, options },
  );
  const copy = add(
    lead + "Due,Unit,Qty,ID\n2026-01-02,kg,12,0012",
    Array.from({ length: 5 }, (_, i) => inherited(i)),
    { options: { tables: [{ from: 1, to: 1, key: 0, columns: [3, 2, 1, 0] }] } },
  );
  note.add(lead + "另发短讯", [checked(0), checked(1)], {
    ...sent,
    citation: { draft: first.id, line: 0, target: 0 },
  });
  const restored = sheetsSchema.parse(JSON.parse(JSON.stringify([sheet, note.sheet])));
  const fresh = new Map([...originals, ...note.originals]);
  assert.equal(fullyReviewed(restored[0], fresh, copy.id), true);
  const changed = fieldsFor(
    comparison(sheet, correction, fresh)!.filter((d) => d.table),
    true,
  );
  assert.equal(changed.reuse, 3);
  assert.deepEqual(
    changed.changed.map((d) => d.name),
    ["Due"],
  );
  assert.equal(fieldsFor(comparison(sheet, copy, fresh)!, true).requests, 0);
  const report = evolution(restored[0], fresh);
  assert.deepEqual(
    [report.original, report.issues, report.before, report.after, report.requests, report.returned],
    [1, 1, 1, 0, 1, 0],
  );
  assert.equal(evolution(restored[1], fresh).issues, 0);
  assert.deepEqual(Object.keys(coverage(restored, fresh)).sort(), ["bulletin", "report"]);
  const remaining = revoke(restored, copy.id);
  assert.equal(remaining[0].head, correction.id);
  assert.equal(evolution(remaining[0], fresh).requests, 1);
  assert.deepEqual(remaining[1], restored[1]);
});

test("15,38 · proposals do not hide open, excluded, amended or explicitly unconfirmed fields", () => {
  const { sheet, originals, add } = story();
  const text = "ID 0012\n\nQty 12\n\nUnit kg\n\nDue Friday";
  add(text, [checked(), checked(1), checked(2), checked(3)]);
  const draft = add(
    text,
    [
      { index: 0, cause: "open" },
      { ...checked(1), extra: ["new"] },
    ],
    sent,
  );
  const items = comparison(sheet, draft, originals)!;
  assert.equal(fieldsFor(items, true).reuse, 4);
  assert.deepEqual(fieldsFor(items, true, []).changed, items);
  const applied = carryMarks(draft, items, true, new Set([2]));
  assert.deepEqual(applied, [...draft.marks, inherited(3)]);
  assert.deepEqual(fieldsFor(items, true, applied), { changed: items.slice(0, 3), reuse: 1, requests: 2 });
  assert.deepEqual(carryMarks({ ...draft, marks: applied }, items, true, new Set([2])), applied);
  const accepted = [checked(), checked(1), checked(2), inherited(3)];
  assert.deepEqual(fieldsFor(items, true, accepted), { changed: [], reuse: 4, requests: 0 });
  assert.deepEqual(fieldsFor(items, false, accepted), { changed: items, reuse: 0, requests: 2 });
});

test("22,37 · a newly discovered error in a verbatim delivery is not success or proof of authorship", () => {
  const { sheet, originals, add } = story();
  const issue = randomUUID();
  add("21 kg", [checked()], { origin: { owner: "planned" } });
  const copy = add("21 kg", [fact(issue, "wrong")], { ...sent, origin: { owner: "human" } });
  const stats = evolution(sheet, originals);
  assert.notEqual(stats.outcome, "direct");
  assert.deepEqual(
    [stats.issues, stats.original, stats.returned, stats.before, stats.after],
    [1, 0, 0, 0, 0],
  );
  assert.equal(stats.result[0].from, undefined);
  assert.equal(stats.result[0].owner, undefined);
  const items = comparison(sheet, copy, originals)!;
  assert.deepEqual(fieldsFor(items, true, copy.marks), { changed: items, reuse: 0, requests: 2 });
  add("12 kg", [fact(issue, "fixed")], { kind: "correction", sent: true, origin: { owner: "other" } });
  const repaired = evolution(sheet, originals);
  assert.equal(repaired.after, 1);
  assert.equal(repaired.result[1].from, undefined);
  assert.equal(repaired.result[1].owner, undefined);
});

test("17,38 · a warm comparison invalidates both raw inputs and the selected field map", () => {
  const { sheet, originals, add } = story();
  const previous = add("ID,Qty\n0012,12", [checked()]);
  const next = add("Qty,ID\n12,0012", [inherited(), inherited(1)], {
    ...sent,
    options: { tables: [{ from: 0, to: 0, key: 0, columns: [1, 0] }] },
  });
  const initial = comparison(sheet, next, originals)!;
  assert.equal(fieldsFor(initial, true, next.marks).requests, 0);
  assert.equal(comparison(sheet, { ...next, marks: [] }, originals), initial);
  originals.set(previous.id, "ID,Qty\n0012,21");
  const sourceChange = comparison(sheet, next, originals)!;
  assert.equal(fieldsFor(sourceChange, true, next.marks).changed[0].before, "21");
  assert.equal(fullyReviewed(sheet, originals, next.id), false);
  originals.set(next.id, "Qty,ID\n13,0012");
  const targetChange = comparison(sheet, next, originals)!;
  assert.equal(fieldsFor(targetChange, true, next.marks).changed[0].after, "13");
  const unmapped = comparison(sheet, { ...next, options: undefined }, originals)!;
  assert.deepEqual(
    unmapped.map((x) => x.kind),
    ["uncertain"],
  );
  assert.equal(fieldsFor(unmapped, true, next.marks).reuse, 0);
  assert.equal(initial[1].before, "12");
});

test("41,43 · a cached delivery requires every authorized ancestor, even outside its immediate pair", () => {
  const { sheet, originals, add } = story();
  const root = add("12 kg", [checked()]);
  add("12 kg", [inherited()]);
  const final = add("12 kg", [inherited()], sent);
  assert.equal(fullyReviewed(sheet, originals, final.id), true);
  const warmed = comparison(sheet, final, originals)!;
  assert.equal(fieldsFor(warmed, true, final.marks).reuse, 1);
  originals.delete(root.id);
  assert.equal(comparison(sheet, final, originals), undefined);
  assert.equal(fullyReviewed(sheet, originals, final.id), false);
  assert.equal(evolution(sheet, originals).locked, true);
  assert.deepEqual(coverage([sheet], originals).report, { versions: 3, checked: 0, total: 3 });
  assert.deepEqual(revoke([sheet], root.id), []);
  assert.equal(comparison(sheet, final, new Map()), undefined);
});
