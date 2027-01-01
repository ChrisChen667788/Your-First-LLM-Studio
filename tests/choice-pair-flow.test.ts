import { test } from "node:test";
import assert from "node:assert/strict";
import { blankLane, excerpt } from "@/features/agent/excerpt-scope";
import { readExport } from "@/features/agent/excerpt-source";
import { investigate, type Grant } from "@/features/agent/fair-compare";
import { bridge } from "@/features/agent/fair-bridge";
import { compareBlind, conceal, defaults, type Round, type Grade } from "@/features/agent/blind-pair";
import { effortReport, startDraft } from "@/features/agent/effort-pair";
import { decision, stage, freshBook, fromReview } from "@/features/agent/choice-pair";
import type { FairSide } from "@/features/agent/fair-workflow";
import { key, pair } from "./choice-pair-fixture";

function entry(n: number, side: FairSide, changeInput: boolean) {
  const model = "fixture-" + side,
    answer = "甲仓 #" + n + (n === 1 && side === "a" ? " 待核" : side === "a" ? " 已确认" : " 确认完成");
  const text = "核对甲仓编号 " + n + (side === "b" && changeInput ? " 查更新表格" : "");
  const id = side + "-item-" + n;
  const { turns } = readExport(
    JSON.stringify({
      messages: [
        { role: "user", content: text },
        { role: "assistant", content: answer, model, id },
      ],
    }),
  );
  const lane = blankLane({
    source: { hash: key(n * 2 + Number(side === "b")), turns },
    index: 0,
    model,
    alias: "",
    kind: "body",
    phase: "first",
    adopted: true,
    clipped: false,
    pieces: { answer: excerpt(answer, { start: 0, end: answer.length }) },
  });
  const grant: Grant = {
    rows: [
      {
        request: id,
        model,
        task: "case-" + n,
        branch: "1",
        ordinal: 1,
        layers: {
          actual: [{ role: "user", text, note: "original", hidden: false, omitted: false, boundary: 1 }],
        },
        budget: {
          source: "explicit",
          output: 128,
          temperature: 0,
          loaded: 1024,
          reserve: 128,
          shared: true,
          input: 10,
        },
        state: "success",
        startMs: 0,
        endMs: 10000,
        deliveredMs: 18000,
        answer,
        edited: false,
        adopted: true,
        domain: "fixture",
        method: "fixed",
        conflict: false,
        interrupted: false,
        missing: false,
      },
    ],
    index: 0,
    complete: true,
    manual: false,
    method: "fixed",
    collision: false,
  };
  return { grant, lane };
}

async function fromLayers(n: number, mode: "first" | "delivery", changeInput = false) {
  const a = entry(n, "a", changeInput),
    b = entry(n, "b", changeInput);
  const task = { a: a.grant, b: b.grant };
  const report = investigate(task, mode, 1, { task: true, identical: false, partial: false, sample: false });
  const { context, answers } = await bridge(
    { a: a.lane, b: b.lane },
    task,
    task,
    report,
    mode,
    false,
    "status",
    { n },
  );
  const grade = (s: FairSide): Grade => ({
    fact: n === 1 && s === "a" ? "fail" : "pass",
    harm: "clear",
    span: { start: 0, end: answers[s].length },
  });
  const round = (one: FairSide): Round => ({
    one,
    grades: { a: grade("a"), b: grade("b") },
    choice: "skip",
    identified: false,
  });
  const review = compareBlind(
    context,
    { ...defaults(), rule: "甲仓应为已确认" },
    { a: conceal(answers.a), b: conceal(answers.b) },
    round("a"),
    round("b"),
  );
  assert.ok(review);
  const draft = startDraft();
  draft.limits = { deadline: "20", requests: "1", interactions: "0" };
  draft.a.confirmed = draft.b.confirmed = true;
  const reportCost = effortReport(context, draft, review.digest);
  return { locale: "zh-CN", context, blind: review.digest, effort: reportCost.digest };
}

test("46 · paired inputs, two votes and actual budget flow through all four stages without a model call", async () => {
  let book = freshBook(false);
  for (const n of [1, 2, 3])
    for (const mode of ["first", "delivery"] as const) {
      const p = await fromLayers(n, mode);
      assert.equal(p.blind.verified, mode === "first");
      if (mode === "delivery") {
        assert.equal(p.context.comparability, "unknown");
        assert.equal(p.context.deliveryEligible, true);
        assert.equal(p.blind.deliveryVerified, true);
      }
      assert.ok(p.effort.complete.a && p.effort.complete.b);
      assert.equal(p.effort.overLimit.b, false);
      const update = stage(book, p.context, fromReview(p), n === 1 ? "incident" : "routine", false);
      assert.ok(update.next);
      book = update.next;
    }
  assert.equal(book.jobs.length, 3);
  assert.equal(decision(book).result, "consider");
  const altered = await fromLayers(1, "delivery", true);
  assert.notEqual(altered.context.deliveryEligible, true);
  assert.ok(!altered.blind.verified && !altered.blind.deliveryVerified);
  const next = stage(book, altered.context, fromReview(altered), "incident", false);
  assert.equal(next.status, "replace");
  assert.equal(decision(next.next!).result, "insufficient");
});

test("17–19 · delivery approval cannot override an unverified first answer, missing upstream check or unequal inputs", () => {
  const raw = pair();
  raw.blind!.verified = false;
  raw.blind!.deliveryVerified = true;
  raw.context.deliveryEligible = true;
  assert.ok(!fromReview(raw).checked);
  const delivered = pair(1, "delivery");
  assert.ok(fromReview(delivered).checked);
  delivered.context.deliveryEligible = undefined;
  assert.ok(!fromReview(delivered).checked);
  delivered.context.deliveryEligible = true;
  delivered.context.comparability = "different";
  assert.ok(!fromReview(delivered).checked);
});
