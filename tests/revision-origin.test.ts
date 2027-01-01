import test from "node:test";
import assert from "node:assert/strict";
import { compareGrades, decideOrigin, originSchema, readOriginFiles } from "@/features/agent/revision-origin";
import { originWords } from "@/features/agent/revision-origin-copy";

const raw = (...messages: unknown[]) => JSON.stringify({ model: "header", messages });
const message = {
  role: "assistant",
  content: "draft",
  model: "A",
  instance_id: "a",
  template_id: "t1",
  request_id: "private-id",
  batch_id: "original",
};

test("06 · file labels cannot become reply labels or infer a draft owner", async () => {
  const [markdown] = await readOriginFiles([
    "# Chat\nModel: last\n---\n## User\nprivate\n## Assistant\nkept\n<attachment>private</attachment>",
  ]);
  assert.equal(markdown.fileModel, "last");
  assert.equal(markdown.model, undefined);
  assert.equal(markdown.text, "kept");
  assert.equal(decideOrigin("unknown", markdown).owner, "unknown");
  const [json] = await readOriginFiles([
    raw({ role: "user", content: "private" }, { role: "assistant", content: "<think>private</think>kept" }),
  ]);
  assert.equal(json.model, undefined);
  assert.equal(json.fileModel, "header");
  assert.doesNotMatch(JSON.stringify(json), /private/);
});
test("07 · identify adjacent configuration changes without resolving aliases from a header", async () => {
  const rows = await readOriginFiles([
    raw(
      message,
      message,
      { ...message, instance_id: "b" },
      { ...message, template_id: "t2" },
      { ...message, model: "alias" },
      { ...message, model: undefined },
      { ...message, model: undefined },
    ),
  ]);
  assert.deepEqual(
    rows.map((r) => r.segment),
    [1, 1, 2, 3, 4, 5, 6],
  );
});
test("08 · repeated IDs across exports do not authorize inherited credit after a reorder or batch change", async () => {
  const docs = [raw({ ...message, index: 0 }), raw({ ...message, batch_id: "next", index: 1 })];
  const a = await readOriginFiles(docs);
  assert.ok(a.every((r) => r.ambiguous));
  assert.deepEqual(
    a.map((r) => [r.batch, r.request, r.candidate]),
    [
      [1, 1, 0],
      [2, 1, 1],
    ],
  );
  assert.notEqual(a[0].stamp, a[1].stamp);
  assert.equal(a[1].stamp, (await readOriginFiles(docs))[1].stamp);
  assert.ok((await readOriginFiles(docs.slice().reverse())).every((r) => r.stamp !== a[1].stamp));
  assert.doesNotMatch(JSON.stringify(a), /private-id/);
});
test("08 · vLLM pairs preserve actual candidate indexes, incomplete positions stay blocked", async () => {
  const scope = { batch_id: "first", custom_id: "private" };
  const request = {
    ...scope,
    url: "/v1/chat/completions",
    method: "POST",
    body: { model: "M", n: 2, messages: [{ role: "user", content: "private" }] },
  };
  const choice = (index: number, finish_reason: string) => ({
    index,
    finish_reason,
    message: { role: "assistant", content: "ok" },
  });
  const response = {
    ...scope,
    response: { status_code: 200, body: { model: "M", choices: [choice(1, "stop"), choice(0, "length")] } },
  };
  const rows = await readOriginFiles([JSON.stringify(request), JSON.stringify(response)]);
  assert.deepEqual(
    rows.map((r) => [r.candidate, r.model, r.status, r.request]),
    [
      [1, "M", "complete", 1],
      [0, "M", "partial", 1],
    ],
  );
  assert.throws(() => decideOrigin("planned", rows[1]));
  await assert.rejects(
    readOriginFiles([JSON.stringify(request), JSON.stringify({ ...response, batch_id: "other" })]),
  );
});
test("09 · cancelled and truncated attempts are ineligible, a late answer needs additional confirmation", async () => {
  const [cancelled, late, retry, partial] = await readOriginFiles([
    raw(
      { ...message, status: "cancelled" },
      { ...message, status: "late" },
      { ...message, attempt: 2, status: "regenerated" },
      { ...message, finish_reason: "length" },
    ),
  ]);
  assert.equal(cancelled.text, "");
  assert.throws(() => decideOrigin("planned", cancelled, true));
  assert.throws(() => decideOrigin("planned", late));
  assert.equal(decideOrigin("other", late, true).source?.status, "late");
  assert.equal(decideOrigin("planned", retry).source?.status, "retry");
  assert.throws(() => decideOrigin("planned", partial, true));
});
test("10 · changing attribution preserves the selected answer and stores no chat identifiers or content", async () => {
  const [r] = await readOriginFiles([raw(message)]);
  const previous = decideOrigin("planned", r);
  const updated = decideOrigin("other", r);
  assert.equal(r.text, "draft");
  assert.equal(previous.owner, "planned");
  assert.deepEqual(previous.source, updated.source);
  assert.doesNotMatch(JSON.stringify(updated), /draft|header|private-id|original|request_id|template/);
  assert.ok(!originSchema.safeParse({ ...updated, extra: "payload" }).success);
  assert.ok(
    !originSchema.safeParse({ ...updated, source: { ...updated.source, status: "cancelled" } }).success,
  );
  assert.ok(
    !originSchema.safeParse({
      ...updated,
      source: { ...updated.source, adjusted: { score: 0.5, pass: true } },
    }).success,
  );
});

const row = (n: number, score: number) => ({
  id: "answer-" + n,
  provider: { id: "engine" },
  response: { output: "ok-" + n, model: "model" },
  testIdx: n,
  promptIdx: 0,
  success: true,
  score,
});
const report = (...items: unknown[]) =>
  readOriginFiles([
    JSON.stringify({
      evalId: "rev",
      rubricVersion: "v1",
      results: { version: 3, stats: { successes: 99 }, results: items },
    }),
  ]);
test("25 · score-only edits recompute the mean after row reordering while success count is unchanged", async () => {
  const old = await report(row(1, 1), row(2, 0.5));
  const changes = compareGrades(old, await report(row(2, 0.5), row(1, 0.25)));
  assert.deepEqual(changes.before, { mean: 0.75, passed: 2 });
  assert.deepEqual(changes.after, { mean: 0.375, passed: 2 });
  const decision = decideOrigin("other", old[0], false, changes);
  assert.equal(decision.source?.original?.score, 1);
  assert.equal(decision.source?.adjusted?.score, 0.25);
  assert.doesNotMatch(JSON.stringify(decision), /engine|answer-|ok-|rev|v1/);
});
test("25 · reject mismatched criteria, duplicate coordinates, omitted answers or stale grade fields", async () => {
  const base = await report(row(1, 0.8));
  for (const patch of [
    { rubricVersion: "old" },
    { testIdx: 2 },
    { promptIdx: 1 },
    { id: "different" },
    { evaluationId: "different" },
    { response: { output: "changed" } },
    { score: 2 },
    { gradingResult: { score: 0.5 } },
    { score: undefined },
  ]) {
    const changed = await report({ ...row(1, 0.8), ...patch });
    assert.throws(() => compareGrades(base, changed));
  }
  const duplicates = await report(row(1, 0.8), row(1, 0.8));
  assert.throws(() => compareGrades(duplicates, duplicates));
  assert.throws(() => compareGrades(base, []));
});
test("reject oversized, unmarked and duplicate-key files and keep the manual paste path explicit", async () => {
  for (const input of [
    "x".repeat(1048577),
    "only an excerpt",
    '{"role":"assistant","content":"a","content":"b"}',
    raw({ role: "tool", content: "private" }),
  ]) {
    await assert.rejects(readOriginFiles([input]));
  }
  assert.equal((await readOriginFiles(["public"], false))[0].text, "public");
  assert.equal(
    new Set(["zh-CN", "en", "zh-TW", "ko", "ja"].map((lang) => originWords(lang).heading)).size,
    5,
  );
});
test("09 · completing the same cancelled attempt needs reauthorization even if the export omits the late flag", async () => {
  const rows = await readOriginFiles([
    raw({ ...message, cancelled: true }, message, { ...message, batch_id: "other" }),
  ]);
  assert.deepEqual(
    rows.map((r) => r.status),
    ["cancelled", "late", "complete"],
  );
  assert.throws(() => decideOrigin("planned", rows[1]));
  const confirmed = decideOrigin("planned", rows[1], true);
  assert.ok(
    !originSchema.safeParse({ ...confirmed, source: { ...confirmed.source, usedLate: undefined } }).success,
  );
});
test("10/25 · changing only the owner keeps prior external edits tied to the exact answer", async () => {
  const old = await report(row(1, 1));
  const edits = compareGrades(old, await report(row(1, 0.25)));
  const saved = decideOrigin("planned", old[0], false, edits);
  assert.equal(decideOrigin("other", old[0], false, undefined, saved).source?.adjusted?.score, 0.25);
  assert.equal(
    decideOrigin("other", (await report(row(2, 0.5)))[0], false, undefined, saved).source?.adjusted,
    undefined,
  );
});

test("25 · assertion feedback is not a transport error and failed answers still contribute to the grade", async () => {
  const before = { ...row(1, 0.1), success: false, error: "private reason", failureReason: 1 };
  const a = await report(before),
    b = await report({ ...before, score: 0.4 });
  assert.deepEqual(compareGrades(a, b).after, { mean: 0.4, passed: 0 });
  assert.doesNotMatch(JSON.stringify(a), /private reason/);
});
