import assert from "node:assert/strict";
import test from "node:test";
import { explainReceiptAnswer } from "../features/benchmark/receipt-answer";
import { receiptAmount } from "../features/benchmark/device-tasks";

test("local explanations separate a correct number in a code block from a wrong amount", () => {
  const wrapped = (n: string) => ["```json", "{", '  "amount": ' + n, "}", "```"].join("\n");
  assert.equal(explainReceiptAnswer(wrapped("110"), 110), "金额正确，多了代码块");
  assert.equal(explainReceiptAnswer(wrapped("-230"), 117), "金额错误，且多了代码块");
  assert.equal(explainReceiptAnswer('{"amount":0.5368421052631579}', 117), "金额错误");
  assert.equal(explainReceiptAnswer(wrapped("110.00000000000000001"), 110), "金额错误，且多了代码块");
  assert.match(explainReceiptAnswer(wrapped("110"), 110, true), /截断/);
  assert.match(explainReceiptAnswer('{"amount":110,"amount":123}', 110), /格式/);
  assert.match(explainReceiptAnswer('{"amount":110.00}', 110), /复核/);
  assert.equal(receiptAmount("ja-receipt-control.v1", 28), 243);
});
