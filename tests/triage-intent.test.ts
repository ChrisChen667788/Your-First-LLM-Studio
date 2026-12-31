import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TriageIntent } from "@/features/agent/TriageIntent";
import {
  activeIntent, asRequirement, confirmIntent, demoLines, demoNotes, markIntent, restoreIntent,
  ticketWords, userLines, withdrawIntent, type IntentNotes,
} from "@/features/agent/triage-intent";
import { checkedVersion, compressionTrend, firstLoss, intentBudget, retention, sampleVersions } from "@/features/agent/triage-intent-compression";

const lines = demoLines("zh-CN", "main");
const notes = demoNotes("zh-CN", "main");
const [goal, three, two, hold] = notes.marks;
const values = (ledger: IntentNotes) => activeIntent(ledger).active.map(m => m.text);
const empty: IntentNotes = { marks: [], choices: {} };

test("9.232 11 · require a unique user source and a literal quote for each mark, even within one sentence", () => {
  assert.deepEqual(userLines([...lines, { turn: 1, role: "tool", text: "prepare" },
    { turn: 3, role: "assistant", text: "prepare" }]), lines);
  assert.deepEqual(userLines([lines[0], ...lines]), [lines[1]]);
  assert.equal(markIntent(empty, lines, { ...hold, text: "确认提交" }, "once"), empty);
  assert.equal(markIntent(empty, lines, { ...hold, turn: 2 }, "once"), empty);
  assert.equal(markIntent(empty, [{ turn: 7, text: hold.text.repeat(2) }], hold, "once"), empty);
  assert.deepEqual(notes.marks.map(m => m.turn), [2, 2, 7, 7]);
  assert.deepEqual(values(restoreIntent(lines, [goal, two, hold].map(asRequirement))), values(notes));
  assert.deepEqual(values(restoreIntent(lines.slice(0, 1), [goal, two, hold])), [goal.text]);
});

test("9.232 12 · a targeted quantity change cannot replace a hold or silently resolve conflicting quantities", () => {
  let old = restoreIntent(lines, [goal, three, hold]);
  assert.equal(markIntent(old, lines, two, "once", hold.id), old);
  const changed = markIntent(old, lines, two, "once", three.id);
  assert.deepEqual(values(changed), [goal.text, two.text, hold.text]);
  assert.deepEqual(values(old), [goal.text, three.text, hold.text]);
  old = markIntent(old, lines, two, "once");
  assert.deepEqual(values(old), [goal.text, hold.text]);
  assert.deepEqual(activeIntent(old).pending, ["quantity"]);
  const chosen = confirmIntent(old, two.id);
  assert.deepEqual(values(chosen), values(changed));
  assert.deepEqual(activeIntent(withdrawIntent(chosen, two.id)).pending, ["quantity"]);
});

test("9.232 13 · a one-task exception leaves the future rule intact, unresolved scope yields two previews", () => {
  const base = markIntent(empty, lines, three, "future");
  const scoped = markIntent(base, lines, two, "once", three.id);
  assert.deepEqual(values(scoped), [two.text]);
  assert.deepEqual(activeIntent(scoped, "future").active.map(m => m.text), [three.text]);
  const unclear = markIntent(base, lines, two, "unknown", three.id);
  assert.deepEqual(activeIntent(unclear, "future").active.map(m => m.text), [three.text]);
  assert.deepEqual(activeIntent(unclear, "preview").active.map(m => m.text), [two.text]);
  const all = markIntent(base, lines, two, "future", three.id);
  assert.deepEqual(activeIntent(all, "future").active.map(m => m.text), [two.text]);
});

test("9.232 14 · withdrawal requires a new choice and never restores old quantities or authorization", () => {
  const revoked = withdrawIntent(notes, two.id);
  assert.deepEqual(values(revoked), [goal.text, hold.text]);
  assert.deepEqual(activeIntent(revoked).pending, ["quantity"]);
  assert.deepEqual(values(confirmIntent(revoked, three.id)), [goal.text, three.text, hold.text]);
  assert.deepEqual(values(confirmIntent(revoked, two.id)), values(notes));
  const withApproval = { ...asRequirement(hold), approved: true };
  const recovered = restoreIntent(lines, [withApproval]);
  assert.deepEqual(activeIntent(recovered).active.map(asRequirement), [asRequirement(hold)]);
  assert.ok(!JSON.stringify(recovered).includes("approved"));
});

test("9.232 15 · shared prefix only, branch-local changes and no auto-choice without a branch", () => {
  assert.deepEqual(demoLines("zh-CN", "alternate"), lines.slice(0, 1));
  assert.deepEqual(values(demoNotes("zh-CN", "alternate")), [goal.text, three.text]);
  assert.deepEqual(values(demoNotes("zh-CN", "unknown")), []);
  assert.deepEqual(values(notes), [goal.text, two.text, hold.text]);
});

test("9.233 16 · originals, semantic coverage and omission require separate evidence", () => {
  const first = sampleVersions("zh-CN", "full")[0];
  const last = sampleVersions("zh-CN", "full").at(-1)!;
  assert.equal(retention(hold, lines, first), "original");
  assert.equal(retention(goal, lines, last), "summary");
  assert.equal(retention(hold, lines, last), "omitted");
  assert.equal(retention(hold, lines, { ...last, reviewed: [] }), "unknown");
  assert.equal(retention(hold, lines, sampleVersions("zh-CN", "counts")[0]), "unknown");
  assert.equal(retention(hold, lines, sampleVersions("zh-CN", "kept").at(-1)!), "original");
});

test("9.233 17 · stale summary can document an earlier quantity without changing the live one", () => {
  const last = sampleVersions("zh-CN", "full").at(-1)!;
  assert.equal(retention(three, lines, last), "summary");
  assert.equal(retention(two, lines, last), "omitted");
  assert.ok(last.summary?.includes(three.text));
  assert.deepEqual(values(notes), [goal.text, two.text, hold.text]);
});

test("9.233 18 · only neighboring versions of the same source pinpoint a loss, independent of input order", () => {
  const complete = sampleVersions("zh-CN", "full");
  const gap = sampleVersions("zh-CN", "gap");
  assert.deepEqual(firstLoss(hold, lines, [...complete].reverse()), { from: 1, to: 2, exact: true });
  assert.deepEqual(firstLoss(hold, lines, gap), { from: 0, to: 2, exact: false });
  assert.equal(firstLoss(hold, lines, [complete[1], { ...complete[2], series: "other" }]), undefined);
  assert.equal(firstLoss(hold, lines, [...complete, complete[1]]), undefined);
  assert.equal(firstLoss(hold, lines, sampleVersions("zh-CN", "counts")), undefined);
});

test("9.233 19 · pause after two comparable non-shrinking compactions, reset if units or continuity change", () => {
  const complete = sampleVersions("zh-CN", "full");
  const trend = compressionTrend(complete);
  assert.deepEqual(trend.steps.map(s => s.delta), [-164, 0, 4]);
  assert.ok(trend.stop);
  assert.ok(!compressionTrend(sampleVersions("zh-CN", "gap")).stop);
  assert.ok(!compressionTrend(complete.map(v => v.version === 2 ? { ...v, method: "bytes" } : v)).stop);
  assert.ok(!compressionTrend([...complete, { ...complete[3], version: 4, length: 220 }]).stop);
});

test("9.233 · local annotations check source, same-turn consistency and gaps without assuming a full record", () => {
  const input = { version: "0", method: "counter", from: "2", to: "7", length: "123", summary: "", annotations: {} };
  const before = checkedVersion({ ...input, annotations: { [hold.id]: "original" } }, notes.marks, lines)!;
  assert.equal(retention(hold, lines, before), "original");
  assert.equal(retention(two, lines, before), "original");
  assert.equal(retention(goal, lines, before), "unknown");
  assert.equal(checkedVersion({ ...input, annotations: { [hold.id]: "original", [two.id]: "omitted" } }, notes.marks, lines), undefined);
  assert.equal(checkedVersion({ ...input, annotations: { [goal.id]: "summary" } }, notes.marks, lines), undefined);
  assert.equal(checkedVersion({ ...input, from: "8" }, notes.marks, lines), undefined);
  const after = checkedVersion({ ...input, version: "2", summary: three.text,
    annotations: { [three.id]: "summary", [hold.id]: "omitted" } }, notes.marks, lines)!;
  assert.equal(retention(three, lines, after), "summary");
  assert.equal(retention(two, lines, after), "unknown");
  assert.deepEqual(firstLoss(hold, lines, [before, after]), { from: 0, to: 2, exact: false });
});

test("9.233 20 · reserve plus entire linked groups, charged once, holds stay pinned even over budget", () => {
  const active = activeIntent(notes).active;
  const pinned = active.map(m => m.id);
  const budget = intentBudget(lines, active, pinned, 256, 96);
  assert.deepEqual(budget, { groups: [{ turn: 2, cost: 72 }, { turn: 7, cost: 96 }], total: 264, overflow: 8 });
  assert.equal(intentBudget(lines, active, [], 192, 96).overflow, 0);
  assert.equal(intentBudget(lines, active, [], 128, 96).overflow, 64);
  assert.equal(intentBudget(lines, active, pinned, 256, -10).total, undefined);
  assert.equal(intentBudget(lines.slice(0, 1), active, [], 256, 96).overflow, undefined);
});

test("five-language UI shows the chosen quotation, prior source and hold, with unresolved branch gated", () => {
  for (const locale of ["zh-CN", "zh-TW", "en", "ja", "ko"]) {
    const render = (branch: "main" | "unknown" | "alternate", extra = {}) => renderToStaticMarkup(React.createElement(
      TriageIntent, { locale, lines: demoLines(locale, branch), branch, demo: true, turn: 7, step: 1,
        symptom: "revision", onReview() {}, ...extra },
    ));
    const words = ticketWords(locale);
    const main = render("main");
    for (const word of Object.values(words)) assert.ok(main.includes(word));
    assert.match(main, /data-intent-stale/);
    assert.match(main, /data-intent-loss="exact"/);
    assert.match(main, /data-intent-stalled/);
    assert.match(main, /data-intent-current="hold"/);
    assert.doesNotMatch(render("unknown"), /data-intent-current=/);
    assert.ok(render("alternate").includes(words.three));
    assert.doesNotMatch(render("alternate"), /data-intent-current="hold"/);
    assert.doesNotMatch(render("main", { restored: [], restoredUncertain: true }), /data-intent-current=/);
  }
});
