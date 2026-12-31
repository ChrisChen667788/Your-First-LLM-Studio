import assert from "node:assert/strict";
import test from "node:test";
import {
  compareTraces, findEvaluation, promptfooPage, reviewArchive, reviewPages, reviewTrace,
} from "@/features/agent/triage-cause-archive";
import { causeDemo } from "@/features/agent/triage-cause-demo";

const data = causeDemo("en").archive!;
const [a, b] = data.traces!;
const results = data.results!;
const index = data.index!;

test("26 · a score or truncated saved input does not identify omitted steps", () => {
  const score = reviewTrace({ ...a, score: 1, judge: undefined });
  assert.equal(score.scoreOnly, true);
  assert.equal(score.unknown, 1);
  assert.equal(score.omitted, "");
  const bound = reviewTrace(a);
  assert.deepEqual([bound.visible, bound.omitted], ["1, 3", "2"]);
  const partial = reviewTrace({ ...a, judge: { ...a.judge!, complete: false } });
  assert.equal(partial.visible, "1, 3");
  assert.equal(partial.omitted, "");
  assert.equal(partial.unknown, 1);
});

test("27 · intersect only located failures with proven omissions, count distinct hidden positions", () => {
  const hidden = reviewTrace({ ...a, failures: [2, 2, 3, null, 999] });
  assert.deepEqual([hidden.hidden, hidden.hiddenSteps, hidden.unknown], [1, "2", 2]);
  const mismatch = reviewTrace({ ...a, steps: ["bad", "error", "end"] });
  assert.deepEqual([mismatch.complete, mismatch.hidden, mismatch.unknown], [false, 0, 1]);
  const reversed = reviewTrace({ ...a, judge: { complete: true, input: {
    prompt: "grade", steps: a.judge!.input.steps.slice().reverse(),
  } } });
  assert.equal(reversed.complete, false);
});

test("28 · same answer alone cannot prove identical grader inputs; compare prompt and each step", () => {
  assert.equal(compareTraces(a, b).indistinguishable, true);
  assert.equal(compareTraces(a, a).indistinguishable, false);
  assert.equal(compareTraces(a, { ...b, answer: "other" }).indistinguishable, false);
  assert.equal(compareTraces(a, { ...b, judge: undefined }).sameSteps, undefined);
  const changed = { ...b, judge: { complete: true, input: { ...b.judge!.input, prompt: "other" } } };
  assert.equal(compareTraces(a, changed).indistinguishable, false);
  const revealed = { ...b, judge: { complete: true, input: { ...b.judge!.input,
    steps: b.steps.map((event, i) => ({ event, step: i + 1 })) } } };
  assert.equal(compareTraces(a, revealed).sameSteps, false);
  assert.equal(reviewArchive(data).pair?.changes, "2");
});

test("29 · 50 passes do not exclude the only failure at row 51; order, gaps and overlap", () => {
  assert.deepEqual(reviewPages(results), { covered: "1–50", total: 51, failed: "", next: 51 });
  const complete = causeDemo("en", true).archive!.results!;
  assert.deepEqual(reviewPages(complete), { covered: "1–51", total: 51, failed: "51", next: undefined });
  assert.deepEqual(reviewPages({ ...complete, pages: complete.pages.slice().reverse() }), reviewPages(complete));
  assert.deepEqual(reviewPages({ ...complete, pages: [complete.pages[1]] }),
    { covered: "51", total: 51, failed: "51", next: 1 });
  assert.throws(() => reviewPages({ ...complete, pages: [...complete.pages, complete.pages[1]] }));
});

test("29 · native Promptfoo export locates failure lines without retaining prompts or outputs", () => {
  const raw = JSON.stringify({ evalId: "A", results: { version: 3, results: [
    { testIdx: 1, promptIdx: 0, response: { output: "private text" }, success: true },
    { testIdx: 2, promptIdx: 0, response: { output: "private text" }, success: false },
  ] } }, null, 2);
  const page = promptfooPage(raw);
  assert.match(raw.split("\n")[Number(page.failed) - 1], /\{/);
  assert.doesNotMatch(JSON.stringify(page), /private/);
  assert.throws(() => promptfooPage('{"messages":[{"role":"user","content":"private"}]}'));
});

test("30 · exact source and evaluation search beyond 100 distinguishes tombstones from scope and gaps", () => {
  assert.deepEqual(findEvaluation(index, "lab", "run-101"), { state: "found", position: 101 });
  assert.equal(findEvaluation(index, "Lab", "run-101").state, "outside");
  assert.equal(findEvaluation(index, "lab", "run-6").state, "purged");
  assert.equal(findEvaluation({ ...index, complete: false }, "lab", "run-102").state, "unfinished");
  assert.equal(findEvaluation({ ...index, entries: [...index.entries, index.entries[0]] }, "lab", "run-1").state,
    "ambiguous");
});
