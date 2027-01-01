import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "@/features/agent/batch-scope";
import { defaultRules } from "@/features/agent/batch-types";
import type { Claim, Paper } from "@/features/agent/statement-types";
import { removeFragment, statementExample } from "@/features/agent/statement-paper";
import { resolve } from "@/features/agent/statement-resolve";
import { sourcePages } from "./fixtures/whole-delivery";
const base = {
  rows: sourcePages.flatMap((text, i) => parseBatch(text, "p" + (i + 1))),
  complete: true,
  excluded: [],
};
const rules = defaultRules();
const run = (p: Paper) => resolve(p, base, rules);
const confirmed = (p: Paper) => run(p).report.ledger.closing.received;
const get = (p: Paper, id = "c3") => p.claims.find((c) => c.id === id)!;
function initial() {
  return removeFragment(statementExample("pending"), "M5");
}
function variant(p: Paper, id: string, change: Partial<Claim>) {
  const source = p.fragments.find((f) => f.id === "M3")!;
  p.fragments.push({ ...source, id });
  const c = { ...get(p), fragment: id, id: "claim-" + id, ...change };
  p.claims.push(c);
  return c;
}
test("11,13,26 · only verified original credentials of the authorized source and role can post", () => {
  for (const patch of [
    { role: "sender" as const },
    { role: "unknown" as const },
    { source: "mail" as const },
    { missing: true },
    { period: "unknown" as const },
  ]) {
    const p = initial();
    Object.assign(
      p.fragments.find((f) => f.id === "M3")!,
      patch,
    );
    assert.equal(run(p).report.set.events.length, 0);
    assert.equal(run(p).report.final.complete, false);
  }
  for (const patch of [
    { verified: false },
    { intent: "relay" },
    { layer: "nested" },
    { layer: "quote" },
    { relation: "translation" },
  ]) {
    const p = initial();
    Object.assign(get(p), patch);
    const a = run(p);
    assert.ok(a.doubts.length);
    assert.equal(a.report.set.events.length, 0);
  }
  const p = initial();
  const r = run(p);
  assert.deepEqual(r.links, [{ claim: "c3", notice: "F7" }]);
  assert.equal(r.report.ledger.closing.received, "28");
  assert.equal(r.findings.find((f) => f.id === "c3b")?.kind, "keep");
  assert.equal(r.findings.find((f) => f.id === "c2")?.kind, "scope");
});
test("12,46 · re-forwarding a correction three times adds no quantity; independent matching sources retain both links", () => {
  const p = initial();
  for (let i = 0; i < 3; i++) variant(p, "copy" + i, { relation: "forward", intent: "relay" });
  let r = run(p);
  assert.equal(r.findings.filter((f) => f.kind === "copy").length, 3);
  assert.equal(r.links.length, 1);
  variant(p, "elsewhere", { notice: "Z1", relation: "independent", evidence: "Z1", qty: "10.0" });
  r = run(p);
  assert.equal(r.links.length, 2);
  assert.equal(r.report.set.events.length, 1);
  assert.equal(confirmed(p), "28");
  const missing = run(removeFragment(removeFragment(p, "M3"), "elsewhere"));
  assert.equal(missing.report.final.complete, false);
  assert.equal(missing.links.length, 0);
  assert.equal(missing.doubts.length, 1);
});
test("14–15 · a conflict freezes the affected field only; choosing one requires a reason and undo reopens it", () => {
  const p = initial(),
    b = variant(p, "second", { qty: "9", relation: "independent", evidence: "Z1", notice: "Z1" });
  variant(p, "other", { qty: "5", key: "0015", group: "乙仓", from: "2", notice: "Z2", evidence: "Z2" });
  const r = run(p);
  assert.deepEqual(
    r.doubts.map((x) => [x.kind, x.keys]),
    [["conflict", ["0012"]]],
  );
  assert.deepEqual(
    r.report.set.events.map((e) => e.id),
    ["Z2"],
  );
  assert.equal(confirmed(p), "33");
  b.selected = "  ";
  assert.equal(confirmed(p), "33");
  b.selected = "verified replacement";
  assert.equal(confirmed(p), "30");
  assert.ok(run(p).findings.some((f) => f.id === "c3" && f.kind === "excluded" && f.related?.includes(b.id)));
  get(p).selected = "another";
  assert.equal(run(p).report.final.complete, false);
  get(p).selected = undefined;
  b.selected = undefined;
  assert.deepEqual(run(p), r);
});
test("14,46 · two orders with the same SKU retain separate quantities and cannot share authority", () => {
  const p = initial();
  p.claims = p.claims.filter((c) => c.id === "c3");
  get(p).order = "A";
  variant(p, "other", { order: "B", qty: "9", evidence: "Z2", notice: "Z2" });
  const rows = parseBatch("ID,Group,Qty,Unit,Order\n0012,甲仓,12,kg,A\n0012,甲仓,12,kg,B", "p1");
  const r = resolve(p, { ...base, rows }, { ...rules, key: "both" });
  assert.ok(r.report.final.complete);
  assert.equal(r.report.ledger.closing.received, "19");
});
test("16,19–20,46 · an ambiguous withdrawal keeps F7. Both conditional outcomes remain outside the delivered notices", () => {
  const p = statementExample("pending"),
    saved = structuredClone(p);
  const r = run(p);
  assert.equal(r.report.ledger.closing.received, "28");
  assert.equal(r.report.final.complete, false);
  assert.deepEqual(
    r.report.set.events.map((e) => e.id),
    ["F7"],
  );
  assert.equal(r.doubts.length, 1);
  const q = r.doubts[0];
  assert.equal(q.kind, "target");
  assert.equal(q.alternatives?.find((x) => x.target === "c3")?.received, "30");
  assert.equal(q.alternatives?.find((x) => x.target === "c4")?.received, "28");
  assert.equal(q.alternatives?.find((x) => x.target === "c3")?.detail?.value, "12");
  assert.equal(q.alternatives?.find((x) => x.target === "c4")?.detail?.value, "10");
  assert.deepEqual(p, saved);
});
test("17–20,26,46 · scope-only clarification, signed reversal, absent original, and forwarded attachment are distinct", () => {
  for (const [branch, expected, ids] of [
    ["message", "28", ["F7"]],
    ["notice", "30", ["F7", "F8"]],
  ] as const) {
    const a = run(statementExample(branch));
    assert.equal(a.report.ledger.closing.received, expected);
    assert.ok(a.report.final.complete);
    assert.deepEqual(
      a.report.set.events.map((x) => x.id),
      ids,
    );
  }
  const missing = run(statementExample("missing"));
  assert.ok(missing.doubts.some((x) => x.kind === "evidence"));
  assert.equal(missing.report.final.complete, false);
  assert.equal(missing.report.set.events.length, 0);
  const p = initial();
  variant(p, "fw", { relation: "forward", intent: "relay" });
  p.claims.push(get(statementExample("pending"), "c5"));
  p.fragments.push(statementExample("pending").fragments.at(-1)!);
  p.replies = [
    { claim: "c5", target: "claim-fw", effect: "message", text: "only retract the forward", verified: true },
  ];
  assert.equal(confirmed(p), "28");
  assert.equal(run(p).report.final.complete, true);
  p.replies[0].effect = "notice";
  assert.equal(run(p).report.final.complete, false);
});
test("17–18 · weak, wrong or unverified proof cannot authorize a reversal", () => {
  for (const patch of [
    { verified: false },
    { intent: "proposal" },
    { prev: "F1" },
    { notice: "M6" },
    { at: "2026-01-02T10:00Z" },
    { key: "0013" },
    { relation: "copy" },
  ]) {
    const p = statementExample("notice");
    Object.assign(get(p, "c6"), patch);
    assert.equal(confirmed(p), "28");
    assert.equal(run(p).report.final.complete, false);
  }
  const p = statementExample("message");
  p.policy.clarification = "signer";
  assert.equal(run(p).report.final.complete, false);
  assert.equal(confirmed(p), "28");
});
test("21–25 · one ambiguous sentence across three fields raises one question. Explicitly answering one field keeps the rest pending.", () => {
  const p = statementExample("pending");
  p.claims.push({ ...get(p, "c5"), id: "a", key: "0013" }, { ...get(p, "c5"), id: "b", key: "0014" });
  const q = run(p).doubts;
  assert.equal(q.length, 1);
  assert.deepEqual(q[0].keys, ["0012", "0013", "0014"]);
  get(p, "b").order = "separate";
  assert.equal(run(p).doubts.length, 2);
  get(p, "b").order = "";
  p.replies = [{ claim: "c5", target: "c4", text: "Only the example", verified: true, effect: "message" }];
  assert.deepEqual(run(p).doubts[0].keys, ["0013", "0014"]);
  for (const effect of ["defer", "neither"] as const) {
    p.replies[0].effect = effect;
    assert.equal(confirmed(p), "28");
    assert.deepEqual(run(p).doubts, q);
  }
});
test("27–28 · malformed IDs, wrong units, incomplete clocks, unverified old values and placeholders stop application", () => {
  for (const patch of [
    { notice: "" },
    { notice: "M3" },
    { key: "货号" },
    { group: "" },
    { prev: "" },
    { unit: "g" },
    { at: "" },
    { at: "2026-01-03" },
    { at: "2026-01-06T00:01Z" },
    { from: "13" },
    { qty: "1e1" },
    { qty: "-5" },
    { start: 3, end: 7 },
  ]) {
    const p = initial();
    Object.assign(get(p), patch);
    assert.equal(run(p).report.set.events.length, 0, JSON.stringify(patch));
    assert.equal(run(p).report.final.complete, false);
  }
  const p = initial();
  Object.assign(get(p), { kind: "delta", qty: "-2" });
  assert.equal(confirmed(p), "28");
  for (const intent of ["proposal", "deny", "example", "ask"] as const) {
    get(p).intent = intent;
    assert.equal(confirmed(p), "30");
    assert.equal(run(p).report.set.events.length, 0);
  }
});
test("29 · manual F7 retains one event and raw provenance. Inconsistent quantity or timing cannot overwrite it", () => {
  const p = initial(),
    manual = run(p).report.set;
  manual.events[0].source = "incoming";
  manual.events[0].qty = "10.00";
  const linked = resolve(p, base, rules, manual);
  assert.equal(linked.findings.find((x) => x.id === "c3")?.kind, "linked");
  assert.equal(linked.report.set.events.length, 1);
  assert.equal(linked.report.ledger.closing.received, "28");
  for (const patch of [
    { qty: "9" },
    { at: manual.events[0].at + 1 },
    { pending: "unknown" },
    { group: "乙仓" },
  ]) {
    const reply = structuredClone(manual);
    Object.assign(reply.events[0], patch);
    const frozen = structuredClone(reply),
      result = resolve(p, base, rules, reply);
    assert.equal(result.report.final.complete, false);
    assert.equal(result.report.set.events.length, 0);
    assert.deepEqual(reply, frozen);
  }
});
test("30 · dropping the clarification restores ambiguity, dropping F7 removes quantities and derived references", () => {
  const p = statementExample("message"),
    r = run(removeFragment(p, "M6"));
  assert.equal(r.doubts[0].kind, "target");
  assert.equal(r.report.ledger.closing.received, "28");
  const noF7 = run(removeFragment(p, "M3"));
  assert.equal(noF7.links.length, 0);
  assert.equal(noF7.report.final.complete, false);
  assert.equal(noF7.report.set.events.length, 0);
  assert.ok(!JSON.stringify(noF7).includes('"qty":"10"'));
});

test("18,25,30 · reply metadata cannot remove the original or authorize an unrelated late correction", () => {
  const p = statementExample("message");
  p.replies[0].via = "c3";
  assert.equal(confirmed(p), "28");
  assert.equal(run(p).report.final.complete, false);
  const a = initial();
  a.fragments.find((f) => f.id === "M3")!.early = false;
  assert.equal(confirmed(a), "30");
  assert.equal(run(a).links.length, 0);
  const b = statementExample("notice");
  assert.equal(confirmed(removeFragment(b, "M5")), "28");
  const d = statementExample("message");
  d.replies[0].via = undefined;
  d.policy.clarification = "signer";
  assert.equal(run(d).report.final.complete, false);
});
