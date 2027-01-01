import assert from "node:assert/strict";
import test from "node:test";
import {
  blankLane,
  complete,
  delivery,
  deliveryToken,
  evaluate,
  excerpt,
  inspectLane,
  pieceError,
  rebase,
  removeColumn,
  reviseWork,
  type Lane,
  type Options,
  type Picked,
} from "@/features/agent/excerpt-scope";
import {
  requirements,
  restoreSlot,
  readSlot,
  snapshot,
  updateSlot,
  copyScope,
} from "@/features/agent/excerpt-book";
import { redactColumn } from "@/features/agent/locate-engine";
import { fresh, selected } from "@/features/agent/locate-review";
import { readExport } from "@/features/agent/excerpt-source";

const left = "0012 待核";
const heading = "ID,Group,Qty,Unit,Status",
  right = "0012,甲仓,10,kg,已确认",
  wrong = "0012,乙仓,10,kg,待核";
const body = [heading, wrong, right].join("\n");
const options: Options = {
  issue: "status",
  paired: true,
  relation: "distinct",
  sameTask: true,
  clues: { key: "0012", group: "甲仓" },
};
const alone = { ...options, paired: false, relation: "unknown" as const };
function pick(text = body, model = "B", key = "b", index = 0): Picked {
  const { turns } = readExport(
    JSON.stringify({
      messages: [
        { role: "user", content: "PRIVATE_PROMPT" },
        ...Array.from({ length: index + 1 }, (_, i) => ({
          role: "assistant",
          content: text,
          model,
          id: key + "-" + i,
        })),
      ],
    }),
  );
  return {
    source: { hash: key.repeat(64), turns },
    index,
    model: "",
    alias: "",
    kind: text.includes(",") ? "table" : "body",
    phase: "first",
    adopted: true,
    clipped: false,
    pieces: { answer: excerpt(text, { start: 0, end: text.length }) },
  };
}
function mapped(p = pick()): Lane {
  const l = blankLane(p),
    data = inspectLane(l, "a", options.clues);
  l.mapping = Object.fromEntries(data.result.columns.map((c) => [c.id, c.suggested ?? "ignore"]));
  return l;
}
test("11–14 · authorize only exact disjoint ranges including a separate heading and reason", () => {
  const text = ["PRIVATE", heading, "NOT_SELECTED", right, "过期的解释", "EXCLUDED"].join("\n"),
    p = pick(text);
  const part = (x: string) => excerpt(text, { start: text.indexOf(x), end: text.indexOf(x) + x.length })!;
  p.pieces = { answer: part(right), header: part(heading), reason: part("过期的解释") };
  assert.equal(pieceError(p), undefined);
  assert.equal(delivery(p), heading + "\n" + right);
  assert.equal(complete(p), false);
  assert.equal(pieceError({ ...p, pieces: { ...p.pieces, reason: part("已确认") } }), "overlap");
  assert.equal(pieceError({ ...p, pieces: { header: part(heading) } }), "header");
  assert.equal(pieceError({ ...p, pieces: { answer: { ...part(right), text: "changed" } } }), "invalid");
  assert.equal(excerpt("😀", { start: 0, end: 1 }), undefined);
  assert.equal(excerpt("a".repeat(32001), { start: 0, end: 32001 }), undefined);
});
test("25,31,34–36,46 · exact row only, missing keys and the other warehouse are never inferred", () => {
  const one = evaluate({ a: mapped() }, alone, false);
  assert.deepEqual(one.missing, []);
  assert.equal(one.entire, true);
  const expected = one.bySide.a!.matches;
  assert.deepEqual(
    expected.map((x) => [x.start, x.text]),
    [[body.lastIndexOf(right), right]],
  );
  const other = mapped(pick([heading, wrong].join("\n")));
  const wrongOnly = evaluate({ a: other }, options, false);
  assert.equal(wrongOnly.bySide.a!.matches.length, 0);
  assert.deepEqual(wrongOnly.missing, ["b"]);
  assert.ok(wrongOnly.needs.includes("scope"));
  assert.equal(wrongOnly.matched, false);
  const lost = mapped(pick("ID,Qty,Unit,Status\n0012,10,kg,已确认"));
  const missing = evaluate({ a: lost }, alone, false).bySide.a!;
  assert.ok(missing.missingCol);
  assert.equal(missing.matches.length, 0);
  const twice = mapped(pick(body + "\n" + right));
  assert.ok(evaluate({ a: twice }, alone, false).bySide.a!.unresolved);
  const a = blankLane(pick(left, "A", "a")),
    b = mapped();
  const pair = evaluate({ a, b }, options, false);
  assert.equal(pair.matched, true);
  assert.equal(pair.deliveries, 2);
  assert.equal(pair.seed.missingAnswers, 0);
  b.selection.phase = "later";
  const changed = evaluate({ a, b }, options, false);
  assert.ok(changed.needs.includes("align") && changed.seed.changedSource);
  assert.equal(changed.matched, false);
  b.selection.phase = "first";
  b.selection.source.turns[0].evidence = "r2";
  a.selection.source.turns[0].evidence = "r1";
  assert.ok(evaluate({ a, b }, options, false).needs.includes("align"));
});
test("08–09,37 · copies cannot create another observation or override model conflicts", async () => {
  const a = mapped(),
    b = mapped();
  const repeated = evaluate({ a, b }, options, false);
  assert.equal(repeated.deliveries, 1);
  assert.equal(repeated.matched, false);
  assert.ok(repeated.needs.includes("duplicate"));
  b.selection.source.turns[0].model = "A";
  const conflict = evaluate({ a, b }, { ...options, relation: "copies" }, false);
  assert.equal(conflict.matched, false);
  assert.ok(conflict.needs.includes("model"));
  const p = pick("same", "A", "c"),
    q = pick("same", "B", "d");
  delete p.source.turns[0].identity;
  delete q.source.turns[0].identity;
  assert.equal(await deliveryToken(p), undefined);
  const unknown = evaluate({ a: blankLane(p), b: blankLane(q) }, options, false);
  assert.equal(unknown.same, false);
  assert.equal(unknown.matched, false);
  p.source.turns[0].titleModel = "Other";
  assert.ok(evaluate({ a: blankLane(p) }, alone, false).needs.includes("model"));
});
test("13,29–33 · partial revisions retain independent positions but cannot carry stale proof", () => {
  const p = pick(body + "\n旧解释");
  p.pieces = {
    answer: excerpt(body, { start: 0, end: body.length }),
    reason: excerpt(body + "\n旧解释", { start: body.length + 1, end: body.length + 4 }),
  };
  const a = mapped(p),
    i = inspectLane(a, "a", options.clues).matches[0];
  a.reason = "outdated";
  a.marks[i.id] = "fixed";
  a.work.spots[i.id] = { ...selected(i), checked: { explanation: true, row: true } };
  assert.ok(evaluate({ a }, alone, false).needs.includes("reason"));
  const next = rebase(a, { ...p, pieces: { answer: p.pieces.answer } });
  assert.equal(next.reason, "unknown");
  assert.equal(next.work.spots[i.id].checked?.row, true);
  assert.equal(next.work.spots[i.id].checked?.explanation, false);
  assert.deepEqual(rebase(next, { ...next.selection, index: 1 }).work, fresh());
  assert.deepEqual(rebase(next, { ...p, phase: "later" }).marks, {});
  assert.deepEqual(reviseWork(a, fresh()).marks, {});
  a.marks[i.id] = "forbidden";
  assert.ok(evaluate({ a }, alone, false).needs.includes("risk"));
  a.marks = {};
  a.costs.forbidden = true;
  assert.ok(evaluate({ a }, alone, false).needs.includes("risk"));
});
test("41 · removing a column discards the earlier source and all derived positions on that side", () => {
  const a = mapped(pick(body, "A", "a", 1)),
    check = inspectLane(a, "a", options.clues);
  const group = check.result.columns.find((c) => c.suggested === "group")!;
  const next = removeColumn(a, redactColumn(check.page, group.id).text)!;
  assert.doesNotMatch(JSON.stringify(next), /甲仓|乙仓/);
  assert.equal(complete(next.selection), false);
  assert.equal(copyScope(a, "a"), copyScope(next, "a"));
  assert.deepEqual(next.work, fresh());
  assert.ok(delivery(a.selection).includes("甲仓"));
});
test("42–44 · explicit restore binds file, attempt, exact range and roles; export is allowlisted", async () => {
  const a = mapped(),
    report = evaluate({ a }, alone, false),
    i = report.bySide.a!.matches[0];
  a.work.spots[i.id] = { ...selected(i), source: "PRIVATE", checked: { object: true } };
  a.marks[i.id] = "fixed";
  const current = await snapshot({ a }, alone, report),
    raw = JSON.stringify(current);
  assert.doesNotMatch(raw, /甲仓|0012|PRIVATE|selected-a|已确认/);
  const ok = restoreSlot(readSlot(raw)!, current, { a }, report)!;
  assert.deepEqual(ok.a!.work.spots[i.id], selected(i));
  assert.deepEqual(ok.a!.marks, {});
  const different = await snapshot({ a }, { ...alone, clues: { ...alone.clues, group: "乙仓" } }, report);
  assert.equal(restoreSlot(current, different, { a }, report), undefined);
  const reversed = await snapshot({ a }, { ...alone, clues: { group: "甲仓", key: "0012" } }, report);
  assert.deepEqual(current, reversed);
  const poisoned = { ...current, a: { ...current.a!, yes: [1, 1] } };
  assert.equal(restoreSlot(poisoned, current, { a }, report), undefined);
  assert.throws(() => readSlot(JSON.stringify({ ...current, path: "/private" })));
  const content = requirements(alone, report, true);
  assert.doesNotMatch(content, /甲仓|0012|PRIVATE|selected-a|已确认/);
  assert.equal(JSON.parse(requirements(alone, report, false)).gaps, undefined);
  let stored: string | null = null;
  const storage = {
    getItem: () => stored,
    setItem: (_: string, s: string) => {
      stored = s;
    },
    removeItem: () => {
      stored = null;
    },
  };
  assert.ok(updateSlot(storage, null, current));
  assert.equal(updateSlot(storage, null, different), false);
  assert.equal(stored, raw);
  assert.ok(updateSlot(storage, raw, undefined));
  assert.equal(stored, null);
});
