import test from "node:test";
import assert from "node:assert/strict";
import { createPortablePlan } from "@/features/benchmark/portable-sheet";
import { appendPortable, portableReport, type ScoredReply } from "@/features/benchmark/portable-review";
import {
  allowedRepairs,
  trialText,
  repairTrial,
  repairImpact,
  repairKinds,
} from "@/features/benchmark/portable-repair";
import type { PortableReply, PortableSide } from "@/features/benchmark/portable-types";

const plan = createPortablePlan(
  {
    scenario: "Private receipts",
    at: null,
    draft: null,
    tasks: [true, false].map((exact, i) => ({
      prompt: "Read the count and receipt code in packet " + i,
      source: "Records" + i,
      exact,
      critical: true,
      fields: [
        { key: "code", type: "string", value: "007" },
        { key: "count", type: "number", value: "11" },
      ],
    })),
  },
  [1, 2],
  "en",
  "local999",
);
const expected = plan.tasks[0].expected;
const block = (text: string) => "```json\n" + text + "\n```";
const wrong = '{"code":7,"count":15}';
function add(text: string, side: PortableSide = "A", index = 0, round = 1, patch: Partial<PortableReply> = {}) {
  const { rows } = appendPortable(plan, [], side, {
    replies: [
      {
        text,
        id: plan.tasks[index].id,
        line: 1,
        mode: "unknown",
        cache: "unknown",
        state: "complete",
        round,
        ...patch,
      },
    ],
    duplicates: 0,
    unmatched: 0,
    conflicts: 0,
  });
  assert.ok(rows);
  return rows[0];
}

test("01/02 · unwrap only a complete single JSON block, preserving original bytes and rejecting ambiguous boundaries", () => {
  const raw = block(expected);
  assert.equal(trialText(expected, raw, []), raw);
  assert.equal(trialText(expected, raw, ["order", "extras"]), raw);
  for (const text of [
    raw,
    "\n " + raw + " \n",
    raw.replace(/\n/g, "\r\n"),
    raw.replace("json", "JSON"),
    raw.replace("json", ""),
  ]) {
    assert.equal(trialText(expected, text, ["fence"]), expected);
  }
  for (const text of [
    raw + " with notes",
    "Notes\n" + raw,
    raw + "\n" + raw,
    raw.slice(0, -3),
    block(block(expected)),
    block("[]"),
    block('{"code":"a","code":"b"}'),
    block("{"),
    block("null"),
    raw.replace("json", "ts"),
  ]) {
    assert.equal(trialText(expected, text, repairKinds), text);
  }
  assert.deepEqual(allowedRepairs(["order", "extras", "replace", "fence", "order"]), ["fence", "order", "extras"]);
});
test("03 · preserve exact numeric and escaped tokens when moving keys, independently of extra removal", () => {
  const actual = '{"extra":{"key": 1.10e-02},"count":11.000000000000000001,"c\\u006fde":"0\\u00307"}';
  assert.equal(
    trialText(expected, actual, ["order"]),
    '{"c\\u006fde":"0\\u00307","count":11.000000000000000001,"extra":{"key": 1.10e-02}}',
  );
  assert.equal(trialText(expected, actual, ["extras"]), '{"count":11.000000000000000001,"c\\u006fde":"0\\u00307"}');
  const trial = repairTrial(plan, add(actual), ["order", "extras"]);
  assert.equal(trial.result.verdict, "fail");
  assert.equal(trial.first?.path, "/count");
  assert.equal(trialText('{"9":1,"1":2}', '{"1":2,"9":1}', ["order"]), '{"9":1,"1":2}');
  assert.equal(trialText(expected, '{"count":11,"code":"007"}', ["order"]), expected);
});
test("04 · never supply a missing value, coerce types or modify an unrecognized root", () => {
  for (const text of [
    '{"count":11,"note":"007"}',
    '{"code":"007","note":11}',
    '{"code":7,"count":11,"flag":false}',
    wrong,
    '{"__proto__":123}',
    '["007",11]',
  ]) {
    const trial = repairTrial(plan, add(text), repairKinds);
    assert.equal(trial.result.verdict, "fail");
    assert.equal(trial.outcome, "needsReview");
  }
  assert.equal(trialText(expected, '{"__proto__":123,"count":11}', ["extras"]), '{"count":11}');
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});
test("05/06 · distinguish recoverable answer, wrong quantity, notation, voluntary extra and incomplete response", () => {
  const rows = [
    add(block(expected)),
    add('{"code":"007","count":15}', "B"),
    add('{"count":11.00,"code":"007","note":0}', "A", 1),
    add(block(expected), "B", 1, 1, { state: "truncated" }),
  ];
  const before = structuredClone(rows);
  const snapshot = portableReport(plan, rows);
  const trials = rows.map((r) => repairTrial(plan, r, repairKinds));
  assert.deepEqual(
    trials.map((t) => t.outcome),
    ["repaired", "needsReview", "unchanged", "incomplete"],
  );
  assert.deepEqual(
    trials.map((t) => t.result.verdict),
    ["pass", "fail", "pass", "pending"],
  );
  assert.deepEqual(
    trials.map((t) => t.result.strict),
    ["pass", "fail", "fail", "pending"],
  );
  assert.equal(trials[2].first?.issue, "notation");
  assert.equal(trials[3].changed, false);
  assert.deepEqual(rows, before);
  assert.deepEqual(portableReport(plan, rows), snapshot);
});
test("07 · multiple rounds, sides and fields count each affected task only once", () => {
  const rows = [add(wrong), add(wrong, "B"), add(wrong, "B", 0, 2), add(wrong, "A", 1), add(wrong)];
  const { included } = portableReport(plan, rows);
  const impact = repairImpact(plan, rows, included);
  assert.equal(impact.tasks, 2);
  assert.deepEqual(impact.groups, [
    { path: "/code", tasks: 2 },
    { path: "/count", tasks: 2 },
  ]);
  const permissive = [add('{"code":"007","count":15,"extra":7}', "A", 1)];
  assert.deepEqual(repairImpact(plan, permissive, portableReport(plan, permissive).included).groups, [
    { path: "/count", tasks: 1 },
  ]);
  const conflict = [add(wrong), add(expected)];
  assert.equal(repairImpact(plan, conflict, portableReport(plan, conflict).included).tasks, 0);
});
test("08–10 · preserve full escaped pointers across sides and restore scores after resetting all edits", () => {
  const long = "x".repeat(48) + "/~끝";
  const key = JSON.stringify({ [long]: false });
  function synthetic(raw: string): ScoredReply {
    return { ...add(raw), expected: key };
  }
  const a = synthetic(JSON.stringify({ [long]: true }));
  const b = synthetic("{}");
  const first = repairTrial(plan, a, []).first;
  assert.equal(first?.path, "/" + "x".repeat(48) + "~1~0끝");
  assert.equal(repairTrial(plan, b, []).fields.find((f) => f.path === first?.path)?.issue, "missing");
  const source = add(block(expected));
  assert.ok(repairTrial(plan, source, ["fence"]).changed);
  assert.equal(repairTrial(plan, source, []).result, source);
});
