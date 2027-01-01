import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assemble,
  BatchKindError,
  newPage,
  parseBatch,
} from "@/features/agent/batch-scope";
import {
  assess,
  emptySubmission,
  type Snapshot,
} from "@/features/agent/batch-review";
import { defaultRules } from "@/features/agent/batch-types";

const heading = "ID,Group,Qty,Unit,Kind";
const table = heading + "\na,A,10,kg,detail\nb,A,20,kg,detail";
const scope: Snapshot = {
  manifest: { rows: parseBatch(table, "p1"), excluded: [], complete: true },
  rules: { ...defaultRules(), mode: "details" },
  required: { critical: [], must: [] },
};
function assessCsv(text: string) {
  const delivery = emptySubmission();
  delivery.rows = parseBatch(text, "b").filter(
    (r) => r.kind !== "header" && r.kind !== "separator",
  );
  delivery.timing = "same";
  delivery.linked = true;
  delivery.form = {
    ...delivery.form,
    linked: true,
    all: true,
    finish: "complete",
  };
  return assess(scope, delivery);
}

test("07/17 · metadata cannot conceal an extra delivery, including in a transcription", () => {
  assert.equal(assessCsv(table).status, "pass");
  assert.equal(assessCsv(table + "\nb,A,20,kg,detail").status, "fail");
  for (const label of [
    "header",
    "separator",
    "carry",
    "total",
    "subtotal",
    "表头",
    "分隔",
    "上頁結轉",
    "繰越",
    "구분",
  ]) {
    const forged = table + "\nb,A,20,kg," + label;
    assert.throws(
      () => assessCsv(forged),
      (e: unknown) => e instanceof BatchKindError && e.line === 3,
    );
    const page = { ...newPage(1), text: forged };
    assert.equal(assemble([page], [], true).manifest.complete, false);
    assert.equal(
      assemble([{ ...page, text: table, copy: forged }], [], true).invalid,
      true,
    );
  }
});

test("07 · quantities, order IDs and references do not vanish in structural rows", () => {
  for (const row of [
    ",,0,,header",
    ",,12,,separator",
    "a,,,,header",
    "a,,,,carry",
  ])
    assert.throws(() => parseBatch(table + "\n" + row, "p1"), BatchKindError);
  for (const row of [
    ",A,12,kg,carry,123,",
    "上页结转,A,12,kg,,123,",
    ",,,,separator,,p1r3",
  ])
    assert.throws(
      () => parseBatch(heading + ",Order,Refs\n" + row, "p1"),
      BatchKindError,
    );
});

test("07/23 · real headers, separators and carried balances retain page positions without adding weight", () => {
  const a = { ...newPage(1), text: heading + "\na,A,10,kg,detail" };
  const b = {
    ...newPage(2),
    text:
      heading +
      "\n" +
      heading +
      "\n上页结转,A,10,kg,\n,,,,separator\nb,A,20,kg,detail",
  };
  const pages = assemble([a, b], [], true);
  assert.equal(pages.manifest.complete, true);
  assert.deepEqual(
    pages.manifest.rows.map((x) => x.id),
    ["p1r1", "p2r4"],
  );
  assert.deepEqual(
    pages.pages[1]!.rows.map((x) => x.kind),
    ["header", "carry", "separator", "detail"],
  );
  for (const marker of [
    ",A,10,kg,carry",
    "上页结转,A,10,kg,carry",
    "繰越,A,10,kg,繰越",
  ]) {
    const valid = [
      a.text,
      "ID,Group,Qty,Unit,header",
      marker,
      "",
      "b,A,20,kg,detail",
    ].join("\n");
    assert.equal(assessCsv(valid).status, "pass");
  }
});
