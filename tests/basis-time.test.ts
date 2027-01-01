import test from "node:test";
import assert from "node:assert/strict";
import { laborFor, begin, finish, manualSlot, slot, limit } from "@/features/agent/basis-time";
test("39 · overlapping searches, checks and waits consume the union, with human time first", () => {
  const rows = [
    manualSlot("review", "6", "10")!,
    manualSlot("wait", "8", "13")!,
    manualSlot("search", "0", "8")!,
  ];
  const stats = { search: 8, review: 4, record: 0, active: 10, wait: 3, overlap: 4 };
  assert.deepEqual(laborFor(rows), stats);
  assert.deepEqual(laborFor([...rows].reverse()), stats);
  assert.deepEqual(laborFor([...rows, rows[0]]), { ...stats, overlap: 8 });
});
test("39 · exact milliseconds, duplicate intervals and partial overlaps do not count again", () => {
  const slotA = manualSlot("record", " 1,001 ", "1.872")!;
  const slotB = manualSlot("wait", "1", "2")!;
  const slotC = manualSlot("search", "1.52", "1.75")!;
  assert.deepEqual(laborFor([slotA, slotB, slotC, slotB]), {
    search: 0.23,
    review: 0,
    record: 0.871,
    active: 0.871,
    wait: 0.129,
    overlap: 2.101,
  });
});
test("39 · no evidence, invalid offsets, excessive precision and size limits are not free labor", () => {
  assert.equal(laborFor([]), undefined);
  for (const bad of ["", "-1", "e4", "NaN", "Infinity", "1.0001", "1:30", "86401"]) {
    assert.equal(manualSlot("record", bad, "86400"), undefined);
    assert.equal(manualSlot("review", "0", bad), undefined);
  }
  assert.equal(slot("wait", 6, 6), undefined);
  assert.equal(laborFor([{ kind: "search", start: 5, end: 3 }]), undefined);
  const spans = Array.from({ length: limit }, () => slot("review", 1, 3)!);
  assert.equal(laborFor(spans)?.active, 0.002);
  assert.equal(laborFor([...spans, spans[0]]), undefined);
  assert.equal(begin(spans, "record", 3), undefined);
});
test("39 · pausing, continuing and categorizing work exclude the gap, including after a manual log", () => {
  const search = slot("search", 0, 1000)!;
  const a = begin([search], "review", 5432)!;
  const review = finish(9432, a)!;
  const b = begin([search, review], "record", 19432, a.origin)!;
  const record = finish(20432, b)!;
  assert.deepEqual([review.start, review.end, record.start, record.end], [1000, 5000, 15000, 16000]);
  assert.equal(laborFor([search, review, record])?.active, 6);
  assert.equal(finish(5432, a), undefined);
  assert.equal(finish(5431, a), undefined);
  assert.equal(finish(86405433, a), undefined);
  assert.equal(begin([search], "search", 86405433, a.origin), undefined);
});
