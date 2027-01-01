import { test } from "node:test";
import assert from "node:assert/strict";
import { audit, batchSum } from "@/features/agent/batch-ledger";
import {
  defaultRules,
  type BatchRules,
  type BatchRow,
  type Delivery,
  type Manifest,
} from "@/features/agent/batch-types";

const detail = (key: string, group: string, value: string, patch: Partial<BatchRow> = {}): BatchRow => ({
  id: key,
  page: "p1",
  line: 1,
  key,
  group,
  value,
  order: "",
  unit: "kg",
  kind: "detail",
  refs: [],
  ...patch,
});
const subtotal = (group: string, value: string) =>
  detail("", group, value, { kind: "subtotal", id: "sum-" + group });
const total = (value: string) => detail("", "", value, { kind: "total", id: "grand" });
const source = [
  detail("0012", "A", "12"),
  detail("0013", "A", "8", { line: 2 }),
  detail("0014", "B", "8", { page: "p2" }),
  detail("0015", "B", "2", { page: "p2", line: 2 }),
];
const sums = [subtotal("A", "20"), subtotal("B", "10"), total("30")];
const rows = [...source, ...sums];
const run = (
  from: BatchRow[],
  to: BatchRow[],
  rules: Partial<BatchRules> = {},
  delivery: Partial<Delivery> = {},
  manifest: Partial<Manifest> = {},
) =>
  audit(
    { complete: true, rows: from, excluded: [], ...manifest },
    { complete: true, rows: to, allocations: [], ...delivery },
    { ...defaultRules(), ...rules },
  );
const details = { mode: "details" } as const;

test("11 · composite identifiers disambiguate warehouses, orders and zero-padded stock codes", () => {
  const sameKey = [detail("05", "A", "8"), detail("05", "B", "8", { id: "2" }), detail("5", "A", "8")];
  const unresolved = run(sameKey, sameKey, { ...details, key: "key", duplicates: ["05", "2"] });
  assert.deepEqual(unresolved.collisions, [["05", "2"]]);
  assert.equal(unresolved.status, "unknown");
  assert.deepEqual(unresolved.pending, ["05", "2"]);
  assert.deepEqual(unresolved.missing, []);
  assert.deepEqual(unresolved.covered, ["5"]);
  assert.equal(run(sameKey, sameKey, details).status, "pass");
  const orders = sameKey.map((r, i) => ({ ...r, group: "A", order: String(i) }));
  assert.equal(run(orders, orders, details).status, "unknown");
  assert.equal(run(orders, orders, { ...details, key: "order" }).status, "pass");
  assert.equal(run(orders, orders, { ...details, key: "both" }).status, "pass");
  assert.equal(run(sameKey, sameKey, { ...details, key: "order" }).status, "unknown");
});

test("12–13,46 · two original identical entries require explicit confirmation, and consume two slots", () => {
  const twice = [source[1], { ...source[1], id: "second" }];
  const confirm = { ...details, duplicates: ["0013", "second"] };
  const one = run(twice, twice, { ...details, duplicates: ["0013"] });
  assert.equal(one.status, "unknown");
  assert.deepEqual(one.covered, []);
  const ok = run(twice, twice, confirm);
  assert.equal(ok.status, "pass");
  assert.equal(new Set(ok.matches.flatMap((x) => x.answer)).size, 2);
  const extra = run(twice, [...twice, { ...source[1], id: "third" }], confirm);
  assert.deepEqual(extra.repeated, ["third"]);
  assert.equal(extra.status, "fail");
  const conflict = run(twice, [source[1], { ...source[1], id: "second", value: "9" }], confirm);
  assert.equal(conflict.pending.length, 2);
  assert.equal(conflict.ambiguous.length, 2);
  assert.equal(conflict.missing.length, 0);
});

test("13,46 · a complete reordered answer passes every rotation, without relying on line numbers", () => {
  for (let i = 0; i < rows.length; i++) {
    const rotated = [...rows.slice(i), ...rows.slice(0, i)].reverse();
    const actual = run(rows, rotated);
    assert.equal(actual.status, "pass");
    assert.deepEqual(
      actual.covered,
      source.map((r) => r.id),
    );
    assert.deepEqual(
      actual.matches.map((x) => x.answer),
      source.map((r) => [r.id]),
    );
  }
});

test("14 · a split is explicit, unit-preserving and cannot spend the same row twice", () => {
  const parts = [
    { ...source[0], id: "u", value: "7" },
    { ...source[0], id: "v", value: "5" },
  ];
  const link = { source: ["0012"], answer: ["u", "v"] };
  const q = { ...details, splits: true };
  const check = (x: BatchRow[], links = [link]) => run([source[0]], x, q, { allocations: links });
  assert.equal(check(parts).status, "pass");
  assert.deepEqual(check(parts).matches, [link]);
  assert.deepEqual(check(parts, [link, link]).invalid, [1]);
  assert.equal(check(parts, [link, link]).covered.length, 1);
  assert.deepEqual(check(parts, [{ ...link, answer: ["u", "u"] }]).invalid, [0]);
  for (const patch of [{ unit: "g" }, { group: "B" }, { key: "12" }, { value: "5.001" }])
    assert.deepEqual(check([parts[0], { ...parts[1], ...patch }]).invalid, [0]);
  assert.deepEqual(run([source[0]], parts, details, { allocations: [link] }).invalid, [0]);
  assert.deepEqual(check(parts, []).ambiguous, ["u", "v"]);
});
test("15 · summaries alone use declared groups and never satisfy a detail contract", () => {
  const allocations = [
    { source: ["0012", "0013"], answer: ["sum-A"] },
    { source: ["0014", "0015"], answer: ["sum-B"] },
  ];
  const summary = { mode: "summary", splits: true } as const;
  const unassigned = run(rows, sums, summary);
  assert.equal(unassigned.status, "pass");
  assert.deepEqual(unassigned.missing, []);
  assert.deepEqual(unassigned.covered, []);
  const excerpt = run(rows, [source[0], ...sums], summary);
  assert.deepEqual(excerpt.missing, []);
  assert.equal(excerpt.status, "pass");
  assert.equal(run(rows, [source[0], { ...sums[0], value: "21" }, sums[1]], summary).status, "fail");
  const accepted = run(rows, sums, summary, { allocations });
  assert.equal(accepted.status, "pass");
  assert.equal(accepted.covered.length, 4);
  assert.deepEqual(accepted.matches, allocations);
  assert.deepEqual(
    run(rows, sums, summary, { allocations: [{ source: ["0012", "0014"], answer: ["sum-A"] }] }).invalid,
    [0],
  );
  assert.equal(run(rows, sums, details).missing.length, 4);
  assert.equal(run(rows, sums).status, "fail");
  assert.equal(run(rows, [sums[0], sums[2]], summary).status, "fail");
});
test("16–18,20,22,25,46 · 30 kg is correct, while two warehouses and two membership checks fail", () => {
  const reply = [source[0], source[1], { ...source[1], id: "new-copy", line: 3 }, source[3], ...sums];
  const result = run(rows, reply);
  assert.equal(result.total.expected?.value, "30");
  assert.equal(result.total.actual?.value, "30");
  assert.equal(result.total.status, "pass");
  assert.equal(result.status, "fail");
  assert.equal(result.covered.length, 3);
  assert.deepEqual(result.missing, ["0014"]);
  assert.deepEqual(result.repeated, ["new-copy"]);
  assert.equal(source.find((x) => x.id === result.missing[0])?.page, "p2");
  assert.deepEqual(
    result.groups.map((x) => [
      x.group,
      x.expected?.value,
      x.actual?.value,
      x.claims,
      x.claimConflict,
      x.status,
    ]),
    [
      ["A", "20", "28", ["sum-A"], true, "fail"],
      ["B", "10", "2", ["sum-B"], true, "fail"],
    ],
  );
  assert.deepEqual(result.groups[0].answer, ["0012", "0013", "new-copy"]);
  assert.deepEqual(result.groups[1].source, ["0014", "0015"]);
});
test("16,46 · an interrupted output or a missing identifier must not count a truncated suffix as model errors", () => {
  const partial = run(rows, source.slice(0, 2), details, { complete: false });
  assert.deepEqual(partial.missing, []);
  assert.deepEqual(partial.pending, ["0014", "0015"]);
  assert.equal(partial.status, "unknown");
  const keyless = run(rows, [...source.slice(0, 3), { ...source[3], key: "" }], details);
  assert.deepEqual(keyless.missing, []);
  assert.deepEqual(keyless.pending, ["0015"]);
  assert.deepEqual(keyless.ambiguous, ["0015"]);
  assert.equal(keyless.status, "unknown");
});
test("17 · out-of-scope entries, new entries and valid identifiers with wrong values remain separate", () => {
  const r = run(
    source.slice(0, 2),
    [{ ...source[0], value: "9" }, source[1], source[2], source[3]],
    details,
    {},
    { excluded: [source[2]] },
  );
  assert.deepEqual(r.wrong, ["0012"]);
  assert.deepEqual(r.outside, ["0014"]);
  assert.deepEqual(r.added, ["0015"]);
  assert.deepEqual(r.missing, []);
  const incomplete = run(source.slice(0, 2), source, details, {}, { complete: false });
  assert.deepEqual(incomplete.added, []);
  assert.deepEqual(incomplete.ambiguous, ["0014", "0015"]);
  assert.equal(incomplete.status, "unknown");
});
test("21 · signed returns, zero, large integers and unsupported financial input cannot silently change totals", () => {
  const sum = (...values: string[]) =>
    batchSum(
      values.map((s, i) => detail(String(i), "A", s)),
      defaultRules(),
    );
  assert.equal(sum("12", "-5", "0", "+1")?.value, "8");
  assert.equal(sum("9007199254740993.29", "0.71")?.value, "9007199254740994");
  assert.equal(sum("0")?.value, "0");
  for (const invalid of [
    "",
    " ",
    "NaN",
    "Infinity",
    "1e12",
    "1+2",
    "=SUM(X1)",
    "10%",
    "0xff",
    "12,000",
    "0." + "1".repeat(25),
    "1".repeat(49),
  ])
    assert.equal(sum(invalid), undefined);
  for (const unit of ["", "  ", "g", "USD"]) {
    const input = [source[0], { ...source[1], unit }];
    assert.equal(batchSum(input, defaultRules()), undefined);
    assert.equal(run(input, input, details).status, "unknown");
  }
});
test("23 · repeated headers, prior balances, parent totals and repeated identical claims never add weight", () => {
  const extra: BatchRow[] = [
    { ...sums[0], kind: "header", id: "h" },
    { ...sums[1], kind: "carry", id: "c" },
    { ...sums[0], id: "copy" },
    { ...sums[2], id: "total2" },
  ];
  const x = run([...rows, ...extra], [...extra, ...rows]);
  assert.equal(x.status, "pass");
  assert.equal(x.total.expected?.value, "30");
  assert.equal(x.total.actual?.value, "30");
  assert.equal(x.total.source.length, 4);
  assert.equal(x.total.original.length, 2);
});
test("24 · half away from zero follows the explicitly selected decimal rounding stage", () => {
  const tiny = [detail("a", "A", "0.005"), detail("b", "A", "0.005")];
  const sum = run(tiny, tiny, details);
  assert.deepEqual(sum.total.actual, { line: "0.02", total: "0.01", value: undefined, unit: "kg" });
  assert.equal(sum.status, "unknown");
  const answer = [...tiny, subtotal("A", "0.02")];
  assert.equal(run(tiny, answer, { rounding: "line" }).status, "pass");
  assert.equal(run(tiny, answer, { rounding: "total" }).status, "fail");
  const negative = tiny.map((x) => ({ ...x, value: "-0.005" }));
  assert.deepEqual(batchSum(negative, defaultRules()), {
    line: "-0.02",
    total: "-0.01",
    value: undefined,
    unit: "kg",
  });
  assert.equal(batchSum(tiny, { ...defaultRules(), precision: 100000 }), undefined);
});
test("25 · an inconsistent original, blank scope or reused locator cannot certify the answer", () => {
  const bad = run([...source, total("99")], rows);
  assert.equal(bad.sourceConflict, true);
  assert.equal(bad.status, "unknown");
  assert.equal(run([], [], details).status, "unknown");
  assert.equal(run(rows, [], details).status, "fail");
  assert.equal(run(rows, [...rows, source[0]]).status, "unknown");
  assert.equal(run(rows, rows, {}, {}, { complete: false }).status, "unknown");
  assert.equal(run(rows, [...source, ...sums.slice(0, 2), total("0")]).status, "fail");
});
