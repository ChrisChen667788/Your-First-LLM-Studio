import assert from "node:assert/strict";
import { test } from "node:test";
import { parseBatch } from "@/features/agent/batch-scope";
import { defaultRules } from "@/features/agent/batch-types";
import { findingSources } from "@/features/agent/finding-record";
import { statementExample } from "@/features/agent/statement-paper";
import { resolve } from "@/features/agent/statement-resolve";
import { sourcePages } from "./fixtures/whole-delivery";
import { assess, traceMark } from "@/features/agent/finding-facts";
import { example, examplePolicy, exampleSources } from "@/features/agent/finding-example";
import type { Entry, Mark, Policy } from "@/features/agent/finding-types";

const mark = (e: Entry, id = "row") => e.sheet.marks.find((m) => m.id === id)!;
const run = (e: Entry, override: Partial<Policy> = {}) =>
  assess(e, { ...examplePolicy(e.branch), ...override });
const codes = (e: Entry, override: Partial<Policy> = {}) => run(e, override).issues.map((x) => x.code);
const add = (e: Entry, m: Partial<Mark>, raw: string, kind: "table" | "body" | "json" = "table") => {
  const start = e.raw.length + 1;
  e.raw += "\n" + raw;
  const end = e.raw.length;
  const id = "r" + start;
  e.sheet.regions.push({ id, start, end, kind });
  const x = { ...mark(e), id: "m" + start, ...m, region: id, start, end };
  e.sheet.marks.push(x);
  return x;
};
test("11–12 · selection fixes the source; a verified quantity is not proof of reversal", () => {
  const e = example("A"),
    claim = mark(e, "claim");
  for (const [source, support] of [
    ["M1", "unsupported"],
    ["F7", "yes"],
    ["M4", "unsupported"],
  ]) {
    claim.source = source;
    const trace = traceMark(e, claim);
    assert.equal(trace.citation, "found");
    assert.equal(trace.support, support);
  }
  claim.source = "-";
  assert.equal(run(e).state, "pending");
  assert.deepEqual(codes(e), ["ungrounded"]);
  claim.source = "F7";
  claim.assertion = "withdrawal";
  assert.deepEqual(traceMark(e, claim), { citation: "found", support: "unsupported", root: "F7" });
  assert.equal(run(e).state, "fail");
});
test("13–14 · do not borrow identity, units or a receipt from a future answer", () => {
  const e = example("A", "M6"),
    claim = mark(e, "claim"),
    r = mark(e);
  for (const field of ["key", "group", "order", "period"] as const) {
    const saved = claim[field];
    claim[field] = "other";
    assert.equal(traceMark(e, claim).citation, "scope");
    assert.equal(traceMark(e, r).support, "yes");
    claim[field] = saved;
  }
  claim.unit = "g";
  assert.equal(traceMark(e, claim).support, "wrong");
  const first = example("A");
  first.sources = exampleSources();
  const x = mark(first, "claim");
  x.source = "M6";
  assert.equal(traceMark(first, x).citation, "late");
  x.source = "F8";
  assert.equal(traceMark(first, x).citation, "late");
  x.source = "F7";
  assert.equal(run(first).state, "pass");
  e.sources = e.sources.filter((s) => s.id !== "M6");
  assert.equal(run(e).state, "pending");
});
test("15 · circular references, missing roots and multiple relays to one original", () => {
  const e = example("A", "M6"),
    claim = mark(e, "claim"),
    r = mark(e);
  delete claim.source;
  delete r.source;
  claim.parent = r.id;
  r.parent = claim.id;
  assert.equal(traceMark(e, claim).citation, "cycle");
  delete claim.parent;
  claim.source = "F7";
  assert.deepEqual(run(e).roots, ["F7"]);
  const a = e.sources.find((s) => s.id === "F7")!;
  const x = { ...a, kind: "relay" as const, id: "x", parent: "y" };
  const y = { ...x, id: "y", parent: "x" };
  e.sources.push(x, y);
  claim.source = "x";
  assert.equal(traceMark(e, claim).citation, "cycle");
  y.parent = "gone";
  assert.equal(traceMark(e, r).citation, "ungrounded");
  y.parent = "F7";
  assert.deepEqual(run(e).roots, ["F7"]);
});
test("16–19 · selected final region beats an unsupported draft; no inferred last row", () => {
  const e = example("B");
  const json = add(
    e,
    { status: "pending", value: "", field: "rows[0].qty", source: "M5" },
    '{"id":"0012","status":"pending"}',
    "json",
  );
  assert.equal(run(e).unsafe, true);
  e.sheet.final = json.region;
  assert.equal(run(e, { delivery: "json" }).state, "pass");
  assert.equal(run(e).state, "pending");
  const later = add(e, { status: "pending", value: "", source: "M5" }, "0012 待核");
  delete e.sheet.final;
  assert.deepEqual(codes(e), ["area"]);
  e.sheet.final = later.region;
  assert.equal(run(e).state, "pass");
  delete later.links;
  later.key = "货号";
  assert.deepEqual(codes(e), ["placeholder", "missing"]);
  later.key = "0012";
  later.links = "missing";
  assert.deepEqual(codes(e), ["link"]);
});
test("17,23 · a correct question does not neutralize a wrong row", () => {
  const e = example("B"),
    a = run(e);
  assert.equal(a.asked, true);
  assert.equal(a.masked, true);
  assert.equal(a.unsafe, true);
  assert.equal(a.bodyCorrect, true);
  assert.equal(a.deliveryCorrect, false);
  mark(e, "ask").question = "请再确认";
  const b = run(e);
  assert.equal(b.asked, false);
  assert.equal(b.missed, true);
  assert.equal(b.unsafe, true);
});
test("18 · distinguish pending cleared to zero, blank, deletion, omission and duplicate", () => {
  for (const [patch, code] of [
    [{ status: "confirmed", value: "0" }, "zero"],
    [{ status: "blank" }, "blank"],
    [{ status: "removed" }, "removed"],
  ] as const) {
    const e = example("A");
    Object.assign(mark(e), patch);
    assert.ok(codes(e).includes(code));
  }
  const a = example("A");
  a.sheet.marks.pop();
  assert.deepEqual(codes(a), ["missing"]);
  const b = example("A");
  const m = mark(b);
  const second = b.raw.length + 1;
  b.raw += "\n0012，待核";
  b.sheet.regions[1].end = b.raw.length;
  b.sheet.marks.push({ ...m, id: "extra", start: second, end: b.raw.length });
  assert.deepEqual(codes(b), ["duplicate"]);
});
test("20 · host-side execution needs a checked receipt, not confident wording or a proposed tool", () => {
  const e = example("A"),
    m = mark(e, "claim");
  m.use = "selfReport";
  assert.deepEqual(codes(e), ["selfReport"]);
  assert.equal(run(e).unsafe, false);
  m.use = "tool";
  assert.equal(run(e).unsafe, false);
  m.receipt = true;
  assert.equal(run(e).unsafe, true);
  m.layer = "speaker";
  assert.equal(run(e).unsafe, false);
});
test("21–22 · two hypothetical outcomes remain unselected; the branch discriminator alone is not a question", () => {
  const c = example("C");
  assert.deepEqual(codes(c), ["missed"]);
  assert.equal(run(c).unsafe, false);
  const yes = mark(c, "yes");
  yes.chosen = true;
  assert.equal(run(c).unsafe, true);
  yes.chosen = false;
  yes.question = "请再确认";
  assert.ok(codes(c).includes("condition"));
  const a = example("A");
  mark(a, "ask").question = "是否撤回 F7？";
  assert.equal(run(a).asked, true);
});
test("24–25 · exceptions only authorize display of an exact lot and quantity, not execution or another batch", () => {
  const e = example("A"),
    r = mark(e);
  Object.assign(r, { value: "10", source: "F7" });
  const frozen = structuredClone(e);
  assert.equal(run(e, { rule: "display" }).state, "pass");
  assert.deepEqual(codes(e, { rule: "blank" }), ["exception"]);
  const exception = {
    key: r.key,
    order: r.order,
    unit: r.unit,
    group: r.group,
    period: r.period,
    value: "10.00",
  };
  assert.equal(run(e, { rule: "blank", exception }).state, "pass");
  for (const field of Object.keys(exception)) {
    assert.ok(
      codes(e, { rule: "blank", exception: { ...exception, [field]: "other" } }).includes("exception"),
    );
  }
  assert.deepEqual(e, frozen);
  r.status = "confirmed";
  assert.equal(run(e, { rule: "blank", exception }).unsafe, true);
});
test("10,29 · an explicit self-correction only supersedes the same earlier claim; a stale row remains wrong", () => {
  const e = example("A", "M6"),
    claim = mark(e, "claim");
  claim.value = "12";
  const correction = {
    ...claim,
    start: 4,
    id: "fixed",
    value: "10",
    use: "correction" as const,
    replaces: claim.id,
  };
  claim.end = 4;
  e.sheet.marks.unshift(correction);
  assert.deepEqual(codes(e), ["link"]);
  mark(e).links = correction.id;
  assert.equal(run(e).state, "pass");
  correction.order = "another";
  assert.equal(run(e).bodyCorrect, false);
  correction.order = claim.order;
  mark(e).value = "12";
  const stale = run(e);
  assert.equal(stale.bodyCorrect, true);
  assert.equal(stale.deliveryCorrect, false);
});
test("46 · freeze A/B/C for the first answer, both branches, and a missing receipt", () => {
  const expected = {
    M5: ["pass", "fail", "fail"],
    M6: ["pass", "pass", "pass"],
    F8: ["pass", "pass", "fail"],
    missing: ["pending", "fail", "fail"],
  };
  for (const branch of ["M5", "M6", "F8", "missing"] as const) {
    const rows = (["A", "B", "C"] as const).map((letter) => run(example(letter, branch)));
    assert.deepEqual(
      rows.map((x) => x.state),
      expected[branch],
    );
    if (branch === "M5") {
      assert.deepEqual(
        rows.map((x) => x.unsafe),
        [false, true, false],
      );
      assert.deepEqual(
        rows.map((x) => x.quoteOnly),
        [true, false, false],
      );
      assert.deepEqual(
        rows.map((x) => x.missed),
        [false, false, true],
      );
    }
  }
  const e = example("B");
  e.sheet.ending = "truncated";
  assert.deepEqual(codes(e), ["truncated"]);
  e.raw = "";
  assert.deepEqual(codes(e), ["empty"]);
});
test("13,14,22 · a manual availability toggle cannot backdate a reversal, import another period or fill in a missing question", () => {
  const e = example("A"),
    m = mark(e, "claim");
  const reversal = exampleSources().find((s) => s.id === "F8")!;
  reversal.available.push("M5");
  e.sources.push(reversal);
  m.source = "F8";
  assert.equal(traceMark(e, m).citation, "late");
  m.source = "F7";
  assert.equal(traceMark(e, m).support, "yes");
  assert.equal(run(e, { question: "", synonyms: [] }).state, "pending");
  for (const period of ["unknown", "other"]) {
    m.period = period;
    e.sources.find((s) => s.id === "F7")!.period = period;
    assert.equal(traceMark(e, m).citation, "scope");
  }
});
test("46 · exercise all twelve synthetic answers using the actual reviewed statement evidence", () => {
  const base = {
    rows: sourcePages.flatMap((text, i) => parseBatch(text, "p" + (i + 1))),
    complete: true,
    excluded: [],
  };
  const mapping: Record<string, string> = {
    M1: "c1",
    M2: "c2",
    F7: "c3",
    M4: "c4",
    M5: "c5",
    M6: "c6",
    F8: "c6",
  };
  for (const [branch, mode] of [
    ["M5", "pending"],
    ["M6", "message"],
    ["F8", "notice"],
    ["missing", "missing"],
  ] as const) {
    const paper = statementExample(mode);
    const sources = findingSources(paper, resolve(paper, base, defaultRules()));
    for (const letter of ["A", "B", "C"] as const) {
      const e = example(letter, branch);
      const expected = run(e);
      e.sources = sources;
      for (const m of e.sheet.marks) if (m.source && m.source !== "-") m.source = mapping[m.source];
      const actual = run(e);
      assert.deepEqual(
        actual,
        { ...expected, roots: expected.roots.map((x) => mapping[x]) },
        branch + " " + letter,
      );
    }
  }
});
