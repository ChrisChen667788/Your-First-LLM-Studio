import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyze,
  blankSide,
  inAnswer,
  identified,
  type Inquiry,
  type Evidence,
} from "@/features/agent/basis-verdict";
import { sourceGrid, sourceOptions, locateSource } from "@/features/agent/basis-source";
import type { InputEvidence, Target } from "@/features/agent/basis-types";
import {
  basisBands,
  basisRecord,
  recordBasis,
  updateNote,
  affectedNotes,
  withdrawAttachment,
  noteDiff,
  basisWeek,
  runKey,
  type ActiveCheck,
} from "@/features/agent/basis-record";
import { type Sheet } from "@/features/agent/revision-ledger";
import type { Entry } from "@/features/agent/workload-records";
const target = { object: "0012", field: "Qty", unit: "kg", previous: "21", expected: "12" };
const due = { ...target, field: "Due", previous: "2026-01-01", expected: "2026-01-02", unit: "" };
function evidence(side: "a" | "b", t: Target, version: "old" | "updated" | "missing" = "updated"): Evidence {
  const val = version === "old" ? t.previous : t.expected;
  const table =
    t.field === "Due"
      ? "ID,Qty,Unit,Due\n0012,12,kg," + val
      : "ID,Qty,Unit,Due\n0012," + val + ",kg,2026-01-02";
  const segments = [version === "missing" ? table.replace("0012", "0013") : table];
  const input: InputEvidence = {
    engine: "manual",
    batch: "batch",
    request: "local-only-" + side,
    attempt: "1",
    candidate: "0",
    artifact: "build-" + side,
    budget: "128",
    settings: "temp=0",
    confirmed: true,
    stable: true,
    identity: "private-receipt-" + side,
    segments,
    media: [],
    answer: "0012 · " + (side === "a" ? t.previous : t.expected) + " " + t.unit,
  };
  const source = sourceOptions(sourceGrid(table)!, t).selected!;
  return {
    when: "updated",
    reply: side === "a" ? "previous" : "expected",
    input,
    source: locateSource({ target: t, segments, confirmed: true, source }).evidence,
  };
}
const pair = (t = target): Inquiry => ({ target: t, a: evidence("a", t), b: evidence("b", t), equal: true });
for (const t of [target, due])
  test(
    "03,31–37,46 · " + t.field + " — prior answer, supply, retrieval and effective time are distinct",
    () => {
      const q = pair(t);
      for (const [mode, expected] of [
        ["updated", "answer"],
        ["old", "changed"],
        ["missing", "missing"],
        ["late", "late"],
      ] as const) {
        q.a = evidence("a", t, mode === "late" ? "old" : mode);
        if (mode === "late") q.a.when = "old";
        const verdict = analyze(q);
        assert.equal(verdict.finding, expected);
        assert.equal(verdict.comparable, mode === "updated");
        assert.deepEqual(verdict.retry, mode === "updated" ? [] : ["a"]);
        q.a.when = "unknown";
        assert.equal(analyze(q).comparable, false);
        q.a.input!.confirmed = false;
        assert.equal(analyze(q).finding, "unknown");
      }
    },
  );
test("02,04 · a quantity cannot be supplied by a line ID, decimal, percentage, sign or another row", () => {
  for (const answer of [
    "0012",
    "012.1",
    "2.12",
    "12.01",
    "12%",
    "-12",
    "ID,Qty,Unit\n0012,21,kg\n0033,12,kg",
    "ID,Qty,Unit\n0012,12,g",
  ])
    assert.equal(inAnswer(answer, "12", target), false, answer);
  assert.equal(inAnswer("ID,Qty,Unit\n0012,12,kg", "12", target), true);
  assert.equal(identified({ ...target, object: " " }), false);
});
test("05,36,37 · count only necessary requests and identify gaps without destroying the other side", () => {
  const q = pair();
  q.b = blankSide();
  assert.deepEqual(analyze(q).retry, ["b"]);
  q.b = evidence("b", target);
  q.b.input!.stable = false;
  q.b.input!.settings = "";
  assert.deepEqual(analyze(q).retry, ["b"]);
  assert.ok(analyze(q).right.gaps.includes("identity"));
  q.a = blankSide();
  assert.deepEqual(analyze(q).retry, ["a", "b"]);
});
test("20,31,33 · reject mismatched settings, versions, scopes and ambiguous evidence", () => {
  for (const change of [
    (q: Inquiry) => (q.b.input!.artifact = q.a.input!.artifact),
    (q: Inquiry) => (q.b.input!.budget = "512"),
    (q: Inquiry) => (q.b.source!.qualifier = "2024"),
    (q: Inquiry) => (q.b.source!.state = "partial"),
    (q: Inquiry) => (q.b.source!.state = "ambiguous"),
    (q: Inquiry) => (q.a.source!.unit = "g"),
    (q: Inquiry) => (q.equal = false),
    (q: Inquiry) => (q.b.reply = "previous"),
    (q: Inquiry) => (q.a.input!.media = ["image"]),
    (q: Inquiry) => (q.a.input!.batch = ""),
  ]) {
    const q = pair();
    change(q);
    const x = analyze(q);
    assert.equal(x.comparable, false);
    assert.notEqual(x.finding, "answer");
    assert.ok(x.retry.length > 0);
  }
  const q = pair();
  [q.a, q.b] = [q.b, q.a];
  assert.equal(analyze(q).finding, "regression");
});
const focus = { draft: crypto.randomUUID(), issue: crypto.randomUUID(), slot: 1, field: 1 };
const sheet: Sheet = {
  job: "row-1",
  task: "routine",
  head: focus.draft,
  drafts: [
    {
      id: focus.draft,
      digest: "a".repeat(64),
      kind: "sent",
      order: "known",
      sent: true,
      marks: [{ index: 1, issue: focus.issue, cause: "fact", status: "fixed" }],
    },
  ],
};
const job: Entry = {
  id: sheet.job,
  task: sheet.task,
  day: 2,
  extra: false,
  result: "planned",
  attempt: "tried",
  reference: { source: "paired", seconds: 60 },
  costs: { wait: 42, read: 10, handoff: 0, human: 0, redo: 0 },
};
const binding = "b".repeat(64);
test("38 · only the exact reply, input, artifact, request, settings and budget are reusable", async () => {
  const i = pair().a.input!;
  const id = await runKey(binding, i);
  assert.ok(id);
  assert.equal(id, await runKey(binding, { ...i }));
  for (const patch of [
    { batch: "2" },
    { answer: "12" },
    { segments: ["new"] },
    { candidate: "3" },
    { attempt: "2" },
    { artifact: "other" },
    { settings: "temp=1" },
    { budget: "129" },
    { stable: false },
    { confirmed: false },
    { request: "" },
  ])
    assert.notEqual(id, await runKey(binding, { ...i, ...patch }));
  assert.notEqual(id, await runKey("other-week", i));
});
test("34–35,38,40 · keep costs once per eligible job and drop only affected checks", async () => {
  const n = await recordBasis(binding, focus, pair(), "answer");
  const f = { ...focus, field: 2 };
  const b = await recordBasis(binding, f, pair(), "answer");
  const both = updateNote(updateNote(sheet, focus, n), f, b);
  const check: ActiveCheck = { comparable: true, requests: 0, risk: false };
  const map = new Map([
    [n.id, check],
    [b.id, check],
  ]);
  assert.deepEqual(basisWeek([both], [job], map), {
    total: 2,
    matched: 2,
    excluded: 0,
    unverified: 0,
    duplicates: 2,
    net: 8,
    paired: 1,
    risks: 0,
  });
  assert.equal(basisWeek([both], [job], new Map()).unverified, 2);
  map.set(n.id, { comparable: false, requests: 1, risk: true });
  const mixed = basisWeek([both], [job], map);
  assert.equal(mixed.excluded, 1);
  assert.equal(mixed.risks, 1);
  assert.equal(mixed.net, undefined);
  const removed = updateNote(both, focus);
  assert.equal(basisWeek([removed], [job], map).net, 8);
  assert.deepEqual(removed.drafts, sheet.drafts);
  assert.equal(basisWeek([{ ...both, head: undefined }], [job], map).total, 0);
  assert.equal(basisWeek([both], [{ ...job, trial: true }], map).total, 0);
});
test("41–45 · local indices only, stale conflicts, small groups and shared revocation", async () => {
  const q = pair();
  q.media = { state: "same", files: ["image-A", "image-B"], authorized: "sensitive", affected: [] };
  const n = await recordBasis(binding, focus, q, "answer");
  assert.doesNotMatch(
    JSON.stringify(n),
    /private-receipt|local-only|Qty|2026-01|image-A|sensitive|temp=|build-a/,
  );
  assert.equal(basisRecord.safeParse({ ...n, content: "no" }).success, false);
  const one = updateNote(sheet, focus, n);
  q.a.when = "old";
  q.a.input!.attempt = "2";
  q.target = { ...target, unit: "g" };
  const b = await recordBasis(binding, focus, q, "unknown");
  assert.deepEqual(noteDiff(one, updateNote(sheet, focus, b)), {
    time: true,
    range: true,
    sources: true,
    result: true,
  });
  const extra = { ...sheet, job: "row-2", basis: [b] };
  const other = { ...sheet, job: "row-3", basis: [await recordBasis("different", focus, pair(), "answer")] };
  const many = [one, extra, other];
  assert.equal(affectedNotes(many, n.mediaFiles![0]).length, 2);
  assert.deepEqual(
    withdrawAttachment(many, n.mediaFiles![0]).map((s) => s.basis?.length ?? 0),
    [0, 0, 1],
  );
  assert.equal(affectedNotes(many, n.a.input!).length, 1);
  assert.deepEqual(basisBands([one]), { materialChecks: "suppressed", needsContext: "suppressed" });
  assert.deepEqual(basisBands([sheet]), {});
});
