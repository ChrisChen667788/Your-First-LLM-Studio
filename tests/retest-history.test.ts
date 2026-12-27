import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { candidateTransitions } from "@/features/benchmark/retest-history";
import { retestFixture, sealRetest } from "./fixtures/retest-history";

test("an observed recovery requires all previous misses and every new round to pass", () => {
  const { prior, next } = retestFixture(6, false, 2, 1);
  delete next.session.plan.selected.find(r => r.caseId === "case-5")!.regressionId;
  sealRetest(next.session);
  const result = candidateTransitions(prior, next)!;
  const item = (i: number) => result.entries[next.session.plan.selected.findIndex(row => row.caseId === "case-" + i)];
  assert.deepEqual(item(0), { state: "recovered", previous: 0, current: 2 });
  assert.deepEqual(item(1), { state: "relapsed", previous: 1, current: 0 });
  assert.deepEqual(item(2), { state: "still-wrong", previous: 0, current: 0 });
  assert.deepEqual(item(3), { state: "still-pass", previous: 1, current: 2 });
  assert.deepEqual(item(4), { state: "variable", previous: 1, current: 1 });
  assert.equal(item(5), null);
  assert.equal(result.previousRuns, 1);
  assert.equal(result.currentRuns, 2);
  assert.doesNotMatch(JSON.stringify(result), /case-|source-|题目|测试材料|outputText|回答|invoice|发票/);
});

test("typed task identity ignores rename, rejects a changed prompt, rule, language, source or ambiguous match", () => {
  const { prior, next } = retestFixture(1);
  const task = prior.session.plan.selected[0];
  task.caseId = prior.log.personalCaseSnapshot![0].caseId = "renamed";
  sealRetest(prior.session);
  assert.equal(candidateTransitions(prior, next)!.entries[0]!.state, "recovered");
  for (const update of [
    { prompt: task.prompt + " " }, { sourceGroupId: "other" }, { language: { locale: "ja" } },
    { jsonRule: { version: 1, fields: [] } }, { scenario: "other" }, { contextProbe: "verbatim-v1" },
  ]) {
    const other = structuredClone(next);
    Object.assign(other.session.plan.selected[0], update);
    sealRetest(other.session);
    assert.deepEqual(candidateTransitions(prior, other)!.entries[0], { state: "no-match" });
  }
  prior.session.plan.selected.push({ ...task, caseId: "another" });
  prior.session.plan.totalCalls *= 2;
  sealRetest(prior.session);
  assert.deepEqual(candidateTransitions(prior, next)!.entries[0], { state: "ambiguous" });
});

test("invalid rulings, unknown dispatch, partial copies and mixed runs cannot establish a repair", () => {
  for (const patch of [
    { dispatchUnknown: true }, { outputTruncated: true }, { outputText: "{}" },
    { resumedFromCheckpoint: true }, { passed: true }, { ok: false }, { skipped: true },
  ]) {
    const { prior, next } = retestFixture(1);
    Object.assign(prior.log.results[1].samples[0], patch);
    assert.deepEqual(candidateTransitions(prior, next)!.entries[0], { state: "unverified" }, JSON.stringify(patch));
  }
  const { prior, next } = retestFixture(1, true);
  assert.deepEqual(candidateTransitions(prior, next)!.entries[0], { state: "manual" });
});

test("bind both exact manifests, the jobs and their own logs without crossing a series", () => {
  const { prior, next } = retestFixture(1);
  for (const change of [
    (row: typeof prior) => { row.session.plan.input.pack.scope!.lineageId = "other"; sealRetest(row.session); },
    (row: typeof prior) => { row.session.jobs.evaluation!.runId = "later"; },
    (row: typeof prior) => { row.session.jobs.evaluation!.retryable = true; },
    (row: typeof prior) => { row.session.jobs.evaluation!.status = "stopped"; },
    (row: typeof prior) => { row.session.plan.selected[0].prompt = "different"; },
    (row: typeof prior) => { row.log.runId = "stale"; },
    (row: typeof prior) => { row.log.runs++; },
  ]) {
    const before = structuredClone(prior), after = structuredClone(next);
    change(before);
    change(after);
    assert.equal(candidateTransitions(before, next), null);
    assert.equal(candidateTransitions(prior, after), null);
  }
  next.session.settings.thinkingMode = "thinking";
  sealRetest(next.session);
  assert.deepEqual(candidateTransitions(prior, next)!.entries[0], { state: "conditions" });
});

test("the history API resolves the source from the saved plan only and withholds stale run comparisons", async t => {
  const dir = mkdtempSync(join(tmpdir(), "studio-retest-history-"));
  const old = process.env.LOCAL_AGENT_DATA_DIR;
  process.env.LOCAL_AGENT_DATA_DIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  });
  const { appendBenchmarkLog } = await import("@/lib/agent/log-store");
  const { withHistory } = await import("@/features/benchmark/upgrade-history");
  const { GET } = await import("@/app/api/benchmarks/upgrade/route");
  const { prior, next } = retestFixture(1);
  withHistory("write", h => { h.put(prior.session); h.put(next.session); });
  const query = (id: string) => GET(new Request("http://localhost/api/benchmarks/upgrade?view=retest&prior=ignored&id=" + id));
  assert.equal(query(next.session.id).status, 409);
  appendBenchmarkLog(prior.log);
  appendBenchmarkLog(next.log);
  const result = query(next.session.id);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await result.json(), candidateTransitions(prior, next));
  assert.equal(query(prior.session.id).status, 409);
  assert.equal(query("invalid").status, 400);
  prior.session.jobs.evaluation!.runId = "different";
  withHistory("write", h => h.put(prior.session));
  assert.equal(query(next.session.id).status, 409);
});

test("3.13.2 paired and multi-run history both recognize NFC and line endings without relaxing grading or source scope", async () => {
  const { buildTrail, followOrigins } = await import("@/features/benchmark/switch-trail-server");
  const { traceRows } = await import("@/features/benchmark/switch-trail");
  const { prior, next } = retestFixture(1);
  function replaceQuestion(run: typeof prior, text: string) {
    const { plan } = run.session;
    for (const row of [
      plan.input.pack.cases[0],
      plan.selected[0],
      plan.population[0],
      run.log.personalCaseSnapshot![0],
    ])
      row.prompt = text;
    sealRetest(run.session);
  }
  const current = "Café\n请给出金额";
  replaceQuestion(next, current);
  for (const previous of ["Café\r\n请给出金额", "Cafe\u0301\n请给出金额", "Cafe\u0301\r请给出金额"]) {
    replaceQuestion(prior, previous);
    const pair = candidateTransitions(prior, next);
    assert.equal(pair?.entries[0]?.state, "recovered");
    const runs = [prior, next];
    const source = followOrigins(next.session.id, 4, (id) => runs.find((r) => r.session.id === id)?.session);
    const trail = buildTrail(source, (id) => runs.find((r) => r.log.runId === id)?.log);
    assert.ok(trail);
    assert.equal(traceRows(trail, next.session.plan.selected, 0, null)[0].pattern, "fixed");
  }
  for (const text of [current + " ", " " + current, "Café 请给出金额", "CAFÉ\n请给出金额"]) {
    replaceQuestion(prior, text);
    assert.equal(candidateTransitions(prior, next)?.entries[0]?.state, "no-match");
  }
  replaceQuestion(prior, current);
  for (const patch of [
    { sourceGroupId: "unrelated" },
    { contextProbe: "verbatim-v1" },
    { jsonRule: { version: 1, fields: [{ key: "n", type: "number", equals: 43 }] } },
  ]) {
    const altered = structuredClone(prior);
    Object.assign(altered.session.plan.selected[0], patch);
    sealRetest(altered.session);
    assert.equal(candidateTransitions(altered, next)?.entries[0]?.state, "no-match");
  }
});

test("3.13.3 reordered JSON fields and object properties match across both comparisons and history", async () => {
  const { reportInput } = await import("@/features/benchmark/upgrade-session");
  const { scoreFrozenFixture } = await import("./fixtures/upgrade-report");
  const { buildTrail, followOrigins } = await import("@/features/benchmark/switch-trail-server");
  const { prior, next } = retestFixture(1);
  const runs = [prior, next];
  for (const run of runs) {
    const { plan } = run.session;
    const fields =
      run === prior
        ? [
            { key: "n", type: "number", equals: 42 },
            { key: "currency", type: "string", equals: "CNY" },
          ]
        : [
            { type: "string", equals: "CNY", key: "currency" },
            { equals: 42, type: "number", key: "n" },
          ];
    for (const row of [
      plan.input.pack.cases[0],
      plan.population[0],
      plan.selected[0],
      run.log.personalCaseSnapshot![0],
    ])
      Object.assign(row, { jsonRule: { version: 1, exactKeys: true, fields } });
    sealRetest(run.session);
    scoreFrozenFixture(
      reportInput(run.session, run.log),
      run === prior ? '{"n":41,"currency":"CNY"}' : '{"currency":"CNY","n":42}',
    );
  }
  const trace = () =>
    buildTrail(
      followOrigins(next.session.id, 4, (id) => runs.find((r) => r.session.id === id)?.session),
      (id) => runs.find((r) => r.log.runId === id)?.log,
    );
  assert.equal(candidateTransitions(prior, next)?.entries[0]?.state, "recovered");
  assert.deepEqual(
    trace()
      ?.columns.map((c) => c.cells[0])
      .map((c) => (typeof c === "string" ? c : c.pass)),
    [
      [false, false],
      [true, true],
    ],
  );
  prior.session.plan.selected[0].jsonRule!.fields[1].equals = "USD";
  sealRetest(prior.session);
  assert.equal(candidateTransitions(prior, next)?.entries[0]?.state, "no-match");
  assert.equal(trace()?.columns[0].cells[0], "revised");
});
