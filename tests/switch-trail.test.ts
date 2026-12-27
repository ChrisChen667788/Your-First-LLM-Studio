import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { series } from "./fixtures/switch-trail";
import { sealRetest } from "./fixtures/retest-history";
import { buildTrail } from "@/features/benchmark/switch-trail-server";
import {
  filterRows,
  shortlist,
  traceRows,
  trailSummary,
  validTrail,
  evaluateCell,
  type TrailCell,
} from "@/features/benchmark/switch-trail";

test("origin traversal follows saved ancestry, bounds depth and stops at changed parents", () => {
  const { read, prior, next, last } = series();
  assert.equal(read().stop, "root");
  assert.equal(read(2).stop, "depth");
  assert.equal(read(2).sessions.length, 2);
  for (const n of [1, 9, 1.2, NaN]) assert.equal(read(n).stop, "invalid");
  prior.session.plan.input.reuseOf = { id: next.session.id, runId: next.log.runId! };
  assert.equal(read().stop, "loop");
  prior.session.plan.input.reuseOf!.id = "missing";
  assert.equal(read().stop, "missing");
  next.session.jobs.evaluation!.status = "running";
  assert.equal(read().stop, "incomplete");
  next.session.jobs.evaluation!.status = "completed";
  next.session.jobs.evaluation!.runId = last.log.runId!;
  assert.equal(read().stop, "stale");
  last.session.plan.input.reuseOf!.runId = last.log.runId!;
  assert.equal(read().stop, "loop");
  next.session.plan.input.pack.scope!.projectId = "other";
  assert.equal(read().stop, "scope");
  assert.equal(read().sessions.length, 1);
});

test("sealed answer log, identity and task boundaries are checked independently", () => {
  const { build, read, runs, next, last } = series();
  const data = build();
  assert.ok(validTrail(data, last.session, last.log.id, 4));
  assert.ok(!validTrail(data, last.session, "stale", 4));
  assert.ok(!validTrail(data, last.session, last.log.id, 2));
  assert.equal(
    buildTrail(read(), () => null),
    null,
  );
  assert.equal(buildTrail(read(), (id) => (id === last.log.runId ? last.log : null))!.stop, "missing");
  assert.doesNotMatch(
    JSON.stringify(data),
    /source-|case-|invoices|题目|key-old|prompt|owner|private|requestedModel/,
  );
  next.log.id = last.log.id;
  assert.equal(build().stop, "loop");
  next.log.id = "prior";
  next.session.plan.selected[0].prompt = "edited";
  assert.equal(build().stop, "invalid");
  sealRetest(next.session);
  assert.ok(build().columns[1].cells.includes("revised"));
  const row = next.session.plan.selected[1];
  next.session.plan.selected[1] = { ...next.session.plan.selected[2], caseId: row.caseId };
  sealRetest(next.session);
  assert.ok(build().columns[1].cells.includes("ambiguous"));
  next.session.plan.selected[0].caseId = "another";
  sealRetest(next.session);
  assert.ok(build().columns[1].cells.includes("absent"));
  runs[0].session.plan.manifestDigest = "not-sealed";
  assert.equal(build(), null);
});

test("changed conditions expose only field names and independent candidate aliases", () => {
  const { next, build } = series();
  next.session.settings.contextWindow = 7777;
  next.session.settings.maxTokens = 1024;
  next.session.settings.thinkingMode = "thinking";
  next.session.settings.changeKind = "lora";
  next.session.buildDigest = "private-build";
  next.session.identities[0].variantKey = "private-key";
  next.session.identities[1].variantKey = "private-candidate";
  sealRetest(next.session);
  const trail = build();
  assert.deepEqual(trail.columns[1].changes, [
    "contextWindow",
    "maxTokens",
    "thinkingMode",
    "changeKind",
    "baseline",
    "build",
  ]);
  assert.deepEqual(
    trail.columns.map((c) => c.model),
    [1, 2, 1],
  );
  assert.ok(trail.columns[1].cells.every((v) => v === "conditions"));
  assert.doesNotMatch(JSON.stringify(trail), /7777|private|1024/);
});

test("manual preferences and checkpoints stay out, incomplete errors cannot look fixed", () => {
  const b = series(3, true);
  assert.ok(
    traceRows(b.build(), b.last.session.plan.selected, 0, 500).every(
      (row) => row.pattern === "manual" && row.risk === null,
    ),
  );
  const { next, last, build } = series();
  next.log.results[1].samples[0].resumedFromCheckpoint = true;
  next.log.results[0].samples[3].outputTruncated = true;
  next.log.results[1].samples[4].dispatchUnknown = true;
  const data = build();
  assert.equal(data.columns[1].cells.filter((c) => c === "checkpoint").length, 1);
  assert.equal(data.columns[1].cells.filter((c) => c === "unverified").length, 2);
  assert.equal(traceRows(data, last.session.plan.selected, 0, null).filter((r) => r.pattern === "gap").length, 3);
  data.columns[2].cells[0] = { pass: [true], elapsed: [2], baseline: 1 };
  assert.ok(!validTrail(data, last.session, last.log.id, 4));
});

test("repeated failures, a repair followed by relapse and mixed passes are distinct", () => {
  const { build, last } = series();
  const data = build(),
    tasks = last.session.plan.selected;
  const rows = traceRows(data, tasks, 0, null);
  const byId = (id: number) => rows.find((row) => row.task.caseId === "case-" + id)!;
  assert.equal(byId(0).pattern, "again");
  assert.equal(byId(0).flips, 2);
  assert.equal(byId(1).pattern, "fixed");
  assert.equal(byId(2).pattern, "failed");
  assert.equal(byId(2).streak, 3);
  assert.equal(byId(3).pattern, "steady");
  assert.equal(byId(4).pattern, "unstable");
  assert.equal(traceRows(data, tasks, 1, null)[byId(0).index].pattern, "lost");
  assert.deepEqual(
    filterRows(rows, "risk", "all", "changes").map((r) => r.index),
    [byId(0).index, byId(2).index],
  );
  assert.equal(filterRows(rows, "baseline", "all", "slow").length, 2);
  assert.equal(filterRows(rows, "old", "all", "required").length, 0);
  const totals = trailSummary(rows, 3, null);
  assert.equal(totals.requiredAtRisk, 2);
  assert.equal(totals.patterns.again, 1);
  assert.equal(totals.sources, 6);
  assert.doesNotMatch(JSON.stringify(totals), /invoices|source-|case-|题目|old|new|session|manifest/);
});

test("wall-clock threshold includes boundary, ignores failed grades and never fills missing or retried timings", () => {
  const point: TrailCell = { baseline: 1, pass: [true, true, false], elapsed: [100, 101, null] };
  assert.deepEqual(evaluateCell(point, 100), {
    baseline: 1,
    good: 2,
    kept: 1,
    total: 3,
    late: 1,
    state: "mixed",
    slowest: null,
  });
  point.elapsed[0] = null;
  const unknown = evaluateCell(point, 101);
  assert.ok(typeof unknown !== "string" && unknown.kept === null);
  const { build, last } = series();
  last.log.results[1].samples[6].priorAttempts = [{ state: "timeout", elapsedMs: 903 }];
  const data = build(),
    tasks = last.session.plan.selected;
  const rows = traceRows(data, tasks, 0, 499);
  assert.equal(rows.find((r) => r.task.caseId === "case-3")!.pattern, "gap");
  assert.equal(filterRows(rows, "slower", "all", "slow").length, 4);
  assert.ok(filterRows(rows, "changed", "all", "slow").length);
  assert.equal(filterRows(traceRows(data, tasks, 0, 500), "slower", "all", "slow").length, 0);
  assert.equal(traceRows(data, tasks, 0, null).find((r) => r.task.caseId === "case-3")!.pattern, "steady");
});

test("budgeted shortlist takes complete pairs, spreads sources within priority, preserves mandatory cases", () => {
  const { build, last } = series();
  const tasks = last.session.plan.selected;
  const rows = traceRows(build(), tasks, 0, 1);
  rows[0].task.critical = false;
  rows[2].task.sourceGroupId = rows[1].task.sourceGroupId;
  assert.deepEqual(
    shortlist(rows, 9, 2).picked.map((r) => r.index),
    [1, 3],
  );
  const { used, remaining, cost, sources, requiredShortage } = shortlist(rows, 9, 2);
  assert.deepEqual([used, remaining, cost, sources, requiredShortage], [8, 1, 24, 2, 11]);
  assert.equal(shortlist(rows, 3, 2).picked.length, 0);
  rows[1].risk = null;
  assert.equal(shortlist(rows, 99, 1).picked.length, 5);
});

test("GET resolves three real SQLite records and answer logs, rejects bad depth and cannot nominate other parents", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fls-trail-"));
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
  const { runs, build, last } = series();
  withHistory("write", (h) => {
    for (const r of runs) h.put(r.session);
  });
  const query = (n: string) =>
    GET(
      new Request(
        "http://localhost/api/benchmarks/upgrade?view=trail&prior=ignored&id=" + last.session.id + "&depth=" + n,
      ),
    );
  assert.equal(query("9").status, 400);
  assert.equal(query("3").status, 409);
  for (const item of runs) appendBenchmarkLog(item.log);
  const response = query("3");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await response.json(), build());
});

test("unmeasured passes never erase an observed late answer and filtered plans preserve required task costs", async () => {
  const { replayFloor } = await import("@/features/benchmark/switch-trail");
  const { last, build } = series();
  const tasks = last.session.plan.selected;
  const data = build();
  data.columns[2].cells[0] = { pass: [true, true], elapsed: [501, null], baseline: 1 };
  const rows = traceRows(data, tasks, 0, 500);
  assert.equal(rows[0].pattern, "gap");
  assert.equal(rows[0].late, 1);
  assert.equal(rows[0].risk, true);
  assert.equal(replayFloor(tasks, [rows[0]], 2), 24);
  data.columns[2].cells[0] = "blind";
  assert.ok(!validTrail(data, last.session, last.log.id, 4));
  data.columns[2].cells[0] = "conditions";
  assert.ok(!validTrail(data, last.session, last.log.id, 4));
});

test("3.11.1 a different lineage in the same project stops history before reading that answer log", () => {
  for (const distance of [1, 2]) {
    const { runs, read, last } = series();
    const foreign = runs[distance].session;
    const anchor = last.session.plan.input.pack.scope!;
    foreign.plan.input.pack.scope = { ...anchor, lineageId: anchor.lineageId + "-other" };
    sealRetest(foreign);
    const origin = read();
    assert.equal(origin.stop, "scope");
    assert.deepEqual(
      origin.sessions.map((s) => s.id),
      runs.slice(0, distance).map((r) => r.session.id),
    );
    const accessed: string[] = [];
    const result = buildTrail(origin, (id) => {
      accessed.push(id);
      return runs.find((r) => r.log.runId === id)?.log;
    });
    assert.equal(result?.stop, "scope");
    assert.equal(result.columns.length, distance);
    assert.deepEqual(
      accessed,
      runs.slice(0, distance).map((r) => r.log.runId),
    );
  }
});

test("3.17.4 tied priorities rank risk, then pattern, then original task position across all three orders", () => {
  const { last, build } = series(8);
  const source = traceRows(build(), last.session.plan.selected, 0, null);
  const specs = [
    [true, "again", true, 2, 120],
    [false, "lost", true, 1, 90],
    [true, "failed", true, 0, 120],
    [true, "steady", false, 0, 200],
    [true, "gap", null, 0, null],
    [true, "again", true, 2, 120],
    [false, "steady", false, 0, 120],
    [false, "lost", true, 1, null],
  ] as const;
  const rows = specs
    .map(([critical, pattern, risk, flips, worst], i) => ({
      ...source[i],
      task: { ...source[i].task, critical },
      pattern,
      risk,
      flips,
      worst,
    }))
    .reverse();
  const order = (key: Parameters<typeof filterRows>[3]) =>
    filterRows(rows, "all", "all", key).map((r) => r.index);
  assert.deepEqual(order("required"), [0, 5, 2, 4, 3, 1, 7, 6]);
  assert.deepEqual(order("changes"), [0, 5, 1, 7, 2, 4, 3, 6]);
  assert.deepEqual(order("slow"), [3, 0, 5, 2, 6, 1, 7, 4]);
  assert.deepEqual(
    rows.map((r) => r.index),
    [7, 6, 5, 4, 3, 2, 1, 0],
  );
});
