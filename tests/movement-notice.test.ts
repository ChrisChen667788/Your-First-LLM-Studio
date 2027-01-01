import { test } from "node:test";
import assert from "node:assert/strict";
import { readNotices, exampleForm, noticeExample, type NoticeDraft } from "@/features/agent/movement-notice";
import { cutTime, noticeTime, withinPeriod } from "@/features/agent/movement-notice-time";
import { parseBatch } from "@/features/agent/batch-scope";
import { replay } from "@/features/agent/movement-ledger";
import { APP_LOCALES } from "@/lib/i18n";
import { noticeWords } from "@/features/agent/movement-notice-copy";

const base = {
  complete: true,
  excluded: [],
  rows: parseBatch(
    "ID,Group,Qty,Unit\n0012,甲仓,12,kg\n0013,甲仓,8,kg\n0014,乙仓,8,kg\n0015,乙仓,2,kg",
    "p1",
  ),
};
const read = (patch: Partial<NoticeDraft>) => readNotices({ ...exampleForm(), ...patch }, "en");
const open = (patch: Partial<NoticeDraft> = {}) => {
  const result = read(patch);
  assert.ok(result.set, result.error);
  return result.set;
};
const head = "ID,Source,Op,Key,Prev,Qty,At\n";
test("02 · partial extracts cannot remove a baseline item, full snapshots create no fictitious actions", () => {
  for (const kind of ["full", "partial"] as const) {
    const s = open({ kind, text: "ID,Group,Qty,Unit\n0013,甲仓,8,kg", view: "history" });
    assert.equal(s.snapshot?.rows[0].key, "0013");
    assert.equal(s.complete, kind === "full");
    assert.equal(s.snapshot?.complete, kind === "full");
    assert.deepEqual(s.events, []);
  }
  assert.equal(read({ kind: "full", text: "ID,Group,Qty,Unit\n,,30,kg" }).error, "snapshot");
});
test("03 · normalize explicit offsets, strict Gregorian calendar and date precision", () => {
  const x = cutTime("2026-01-01T00:00Z", ""),
    y = cutTime("2026-01-01T08:00", "+08:00");
  assert.equal(x, Date.UTC(2026, 0, 1));
  assert.equal(x, y);
  assert.equal(x, cutTime("2025-12-31 16:00:00.000-08:00", "Z"));
  for (const raw of [
    "2026-02-29",
    "2026-01-00",
    "2026-02-30",
    "2026-13-10",
    "2026-01-01T24:00Z",
    "2026-01-01T12:00:60Z",
    "2026-01-01T12:00+14:01",
    "2026-01-01T12:00-00:00",
  ])
    assert.equal(noticeTime(raw, "Z"), undefined);
  assert.equal(cutTime("2024-02-29", "Z"), undefined);
  const day = noticeTime("2024-02-29", "+05:30")!;
  assert.equal(day.first, Date.UTC(2024, 1, 28, 18, 30));
  assert.equal(day.last - day.first, 86400000 - 1);
  assert.equal(withinPeriod(day, day.first, day.last), "within");
  assert.equal(withinPeriod(day, day.first + 1, day.last), "uncertain");
  assert.equal(read({ start: "2026-01-07T00:00Z" }).error, "time");
});
test("03, 24 · cutoff includes the exact instant but never rounds an undated time into the period", () => {
  const s = open({
    text:
      head +
      "D,S,set,0012,T0,10,2026-01-06\nN,S,set,0013,T0,7,2026-01-06T00:00Z\nF,S,set,0014,T0,2,2026-01-06T00:00:00.001Z",
  });
  assert.equal(s.events.length, 2);
  assert.match(s.events[0].pending!, /boundary/);
  assert.equal(s.events[1].pending, undefined);
  assert.ok(s.events[0].atThrough);
});
test("04–05, 46 · shared period options do not mutate the source. Actual five-change path is reproducible", () => {
  for (const view of ["closing", "net", "history"] as const) {
    const s = open({ view, deduct: "return" });
    assert.equal(s.period.view, view);
    assert.equal(s.period.deduct, "return");
    const report = replay(base, s.events, s.period);
    assert.deepEqual(
      report.steps.map((x) => [x.received, x.transit]),
      [
        ["28", "0"],
        ["20", "0"],
        ["20", "8"],
        ["28", "0"],
        ["30", "0"],
      ],
    );
    assert.equal(report.net, "0");
  }
  assert.equal(base.rows[0].value, "12");
});
test("06 · late retrospective corrections keep publication, delivery and effective time separate", () => {
  const text =
    "ID,Source,Op,Key,Prev,Qty,At,Published,Received\nN,S,set,0012,T0,10,2026-01-02T00:00Z,2026-01-04T00:00Z,2026-01-10T00:00Z";
  const event = open({ text }).events[0];
  assert.deepEqual(
    [event.at, event.published, event.received],
    [2, 4, 10].map((n) => Date.UTC(2026, 0, n)),
  );
  assert.match(open({ text: text.replace("01-10", "01-03") }).events[0].pending!, /publication/);
});
test("07 · ties stay unresolved with two hypothetical quantities, never silently pick file order", () => {
  const correction = "A,S,set,0012,,10,2026-01-02",
    delta = "B,S,delta,0012,,-2,2026-01-02";
  for (const rows of [
    [correction, delta],
    [delta, correction],
  ]) {
    const s = open({ text: head + rows.join("\n") });
    assert.ok(s.events.every((e) => e.pending && !e.prev));
    assert.equal(s.orderAmbiguous, true);
    assert.equal(replay(base, s.events, s.period).closing.received, undefined);
    assert.deepEqual(
      s.alternatives?.map((events) => replay(base, events, s.period).closing.received),
      ["26", "28"],
    );
  }
});
test("07–08 · a linked revision orders changes without trusting import order. Contradictory ranks stop", () => {
  const lines = ["B,S,delta,0012,A,-2,2026-01-02", "A,S,set,0012,T0,10,2026-01-02"];
  const s = open({ text: head + lines.join("\n") });
  assert.deepEqual(
    s.events.map((e) => e.id),
    ["A", "B"],
  );
  assert.equal(s.orderAmbiguous, false);
  const conflict = open({
    text: head.trim() + ",Sequence,Proof\n" + lines.map((l, i) => l + "," + (i + 1) + ",signed").join("\n"),
  });
  assert.ok(conflict.events.every((e) => e.pending));
});
test("08 · dangling, circular, future and missing withdrawal targets cannot update unrelated rows", () => {
  const s = open({
    text:
      head +
      [
        "A,S,set,0012,B,10,2026-01-02",
        "B,S,set,0012,A,9,2026-01-02",
        "C,S,withdraw,0013,T0,,2026-01-03",
        "D,S,set,0014,X,2,2026-01-03",
        "E,S,set,0015,T0,3,2026-01-04",
      ].join("\n"),
  });
  assert.deepEqual(
    s.events
      .filter((e) => e.pending)
      .map((e) => e.id)
      .sort(),
    ["A", "B", "C", "D"],
  );
  assert.equal(replay(base, s.events, s.period).closing.rows.find((r) => r.key === "0015")?.value, "3");
});
test("09 · exact reissue and same business event with different delivery time count once. Equal values survive", () => {
  const original = noticeExample.split("\n");
  const row = original[1];
  const d = read({
    text: [...original, row, row.slice(0, row.lastIndexOf(",")) + ",2026-01-03T00:00Z"].join("\n"),
  });
  assert.equal(d.copies, 2);
  assert.equal(d.set?.events.length, 5);
  assert.equal(d.set?.events[0].received, Date.UTC(2026, 0, 2));
  assert.equal(d.conflicts.length, 0);
});
test("10 · revisions are unresolved until a specific revision and rationale are present", () => {
  const text =
    head +
    "A,S,set,0012,T0,10,2026-01-02\nA,S,set,0012,T0,11,2026-01-02\nB,S,delta,0012,A,-1,2026-01-03\nC,S,set,0014,T0,10,2026-01-04";
  const d = read({ text });
  assert.equal(d.conflicts[0].versions.length, 2);
  assert.deepEqual(
    d.set?.events.map((e) => !!e.pending),
    [true, true, false],
  );
  const chosen = { id: "A", content: d.conflicts[0].versions[1].content, reason: "" };
  assert.ok(open({ text, choices: [chosen] }).events[0].pending);
  const accepted = open({ text, choices: [{ ...chosen, reason: "signed correction" }] });
  assert.equal(accepted.events[0].choiceReason, "signed correction");
  assert.equal(accepted.events[0].proof, undefined);
  assert.equal(accepted.events[0].qty, "11");
  assert.ok(accepted.events.every((e) => !e.pending));
});
test("10–11 · choosing a revision does not establish the identity of a renamed item", () => {
  const text =
    "ID,Source,Op,Key,Prev,NewKey,At\nA,S,rename,0012,T0,0018,2026-01-02\nA,S,rename,0012,T0,0019,2026-01-02";
  const content = read({ text }).conflicts[0].versions[1].content;
  const s = open({ text, choices: [{ id: "A", content, reason: "later revision" }] });
  assert.equal(s.events[0].choiceReason, "later revision");
  assert.equal(replay(base, s.events, s.period).steps[0].reason, "identity");
});
test("02–10 · malformed and dangerous columns fail closed. Five localized headings remain distinct", () => {
  for (const text of [
    head + "T0,S,set,0012,T0,10,2026-01-02",
    head + "A,S,set,0012,T0,=1,2026-01-02",
    head + "A,S,set,0012,T0,9,bad-time",
    "ID,Source,Op,Key,At,URL\nN,S,set,0012,2026-01-02,link",
    "ID,Source,Op,Key,At,SKU\nN,S,set,0012,2026-01-02,0012",
  ])
    assert.equal(read({ text }).set, undefined);
  assert.equal(new Set(APP_LOCALES.map((l) => noticeWords(l).submit)).size, 5);
});
