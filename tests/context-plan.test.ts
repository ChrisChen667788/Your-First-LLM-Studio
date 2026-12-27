import test from "node:test";
import assert from "node:assert/strict";
import {
  checkContext,
  contextSummary,
  countSheet,
  emptyContext,
  readCounts,
  sameSelection,
  selectChecks,
  sizePlan,
  taskFootprint,
  type ContextDraft,
} from "@/features/benchmark/context-plan";
import { rebuildUpgradePlan } from "@/features/benchmark/upgrade-planner";
import { upgradePlannerPresets } from "@/features/benchmark/upgrade-planner-presets";

function plan(n = 5, rounds = 3) {
  return rebuildUpgradePlan({
    input: {
      baselineId: "private-model-A",
      candidateId: "private-model-B",
      pack: {
        ...upgradePlannerPresets[0],
        cases: upgradePlannerPresets[0].cases.map((row) => ({ ...row, critical: false })),
      },
      rounds,
      mode: "quick",
      seed: "test",
      subset: "all",
      holdoutPercent: 25,
      budget: { kind: "calls", calls: n * rounds * 2 },
    },
  });
}

const settings = { contextWindow: 4096, maxTokens: 256 };
function audit(p = plan(), more: Partial<ContextDraft> = {}, s = settings) {
  const data = checkContext(taskFootprint(p), p.rounds, s, {
    ...emptyContext(),
    counts: countSheet(p.selected.map(() => [100, 200])),
    limits: ["4096", "8192"],
    ...more,
  });
  if ("issue" in data) throw Error(data.issue);
  return data;
}

test("window worksheet tracks UTF-8 size, material linkage and old mistakes without exposing private or holdout text", () => {
  const p = plan();
  p.selected[0].prompt = "甲🍊";
  p.selected[1].regressionId = "private";
  p.selected[2].sourceGroupId = p.selected[0].sourceGroupId;
  const profile = taskFootprint(p);
  assert.equal(profile[0].bytes, 7);
  assert.equal(profile[2].siblings, 1);
  assert.equal(profile[1].retest, true);
  assert.equal(profile[2].position, 3);
  assert.ok(!JSON.stringify(profile).includes("private"));
  assert.equal(profile.filter((x) => x.holdout).length, p.selected.filter((x) => x.partition === "holdout").length);
  assert.deepEqual(
    selectChecks(audit(p).checks, "retest", "plan").map((r) => r.position),
    [2],
  );
});

test("spreadsheet restores positions despite row order, CRLF and BOM, leaves missing sides unknown and round-trips", () => {
  const data = readCounts("\uFEFF3,10,20\r\n\r\n1\t?\t7\r\n4 12 9", 4);
  if ("issue" in data) throw Error();
  assert.deepEqual(data.values, [
    [null, 7],
    [null, null],
    [10, 20],
    [12, 9],
  ]);
  assert.deepEqual(readCounts(countSheet(data.values), 4), data);
  assert.ok(!countSheet(data.values).includes("null"));
});
test("malformed rows never partially apply or echo clipboard data, formulas, repeated or unselected positions", () => {
  assert.deepEqual(readCounts("1 2 3\n01 20 4", 3), { issue: "duplicate", line: 2 });
  assert.deepEqual(readCounts("4 2 3", 3), { issue: "position", line: 1 });
  assert.deepEqual(readCounts("0 2 3", 3), { issue: "position", line: 1 });
  assert.deepEqual(readCounts("1\t2", 3), { issue: "columns", line: 1 });
  assert.deepEqual(readCounts("1".repeat(64001), 1), { issue: "length" });
  for (const x of ["0", "1.5", "-1", "=customer-private", "1e6", "10000001", "", "Infinity", "1000%"]) {
    assert.deepEqual(readCounts("1,3,5\n\n2,9," + x, 4), { issue: "tokens", line: 3, side: 1 });
  }
});
test("bad settings and service limits stop immediately instead of clamping invalid numbers", () => {
  const f = taskFootprint(plan());
  for (const [key, bad] of Object.entries({
    contextWindow: [511, 131073, 1024.1, 256],
    maxTokens: [31, 16385, 4096, NaN],
  })) {
    for (const v of bad)
      assert.equal(
        (checkContext(f, 1, { ...settings, [key]: v }, emptyContext()) as { issue: string }).issue,
        "settings",
      );
  }
  for (const [over, issue] of [
    [{ limits: ["0", "11"] }, "window"],
    [{ template: ["0", "?"] }, "extra"],
    [{ margin: "" }, "extra"],
    [{ budget: "9007199254740992" }, "budget"],
  ] as [Partial<ContextDraft>, string][]) {
    assert.equal((checkContext(f, 1, settings, { ...emptyContext(), ...over }) as { issue: string }).issue, issue);
  }
});
test("normalization and loaded limits are distinct, unknown caps cannot clear the check", () => {
  const p = plan(1);
  assert.equal(audit(p, {}, { ...settings, contextWindow: 512 }).request, 1024);
  const high = audit(p, { limits: ["100000", ""] }, { ...settings, contextWindow: 131072 });
  assert.equal(high.request, 32768);
  assert.equal(high.checks[0].a.ceiling, 32768);
  assert.equal(high.checks[0].b.status, "unknown");
  assert.equal(high.outputLimit, null);
  assert.equal(high.ready, false);
  const missing = audit(p, { counts: "", limits: ["", "256"] });
  assert.equal(missing.checks[0].a.status, "unknown");
  assert.equal(missing.checks[0].b.status, "over");
  assert.equal(missing.minimum, null);
});
test("template cost, safety margin and output are charged on each side, inclusive fit with one token difference", () => {
  const p = plan(1);
  const c = audit(p, { counts: "1 3810 3811", template: ["20", "20"], margin: "10" });
  assert.equal(c.checks[0].a.input, 3830);
  assert.equal(c.checks[0].a.remaining, 0);
  assert.equal(c.checks[0].a.status, "fit");
  assert.equal(c.checks[0].b.status, "over");
  assert.equal(c.checks[0].slack, -1);
  assert.equal(c.minimum, 4097);
  assert.equal(c.outputLimit, 255);
  assert.equal(c.cannotExpand, false);
  assert.equal(c.curve.find((r) => r.window === 4097)?.recovered, 1);
  assert.equal(c.one.max, 8173);
});
test("task explorer ranks by token room and cost without losing ordinal identity", () => {
  const p = plan(4);
  p.selected[2].critical = true;
  p.selected[0].prompt = "A".repeat(5000);
  const c = audit(p, { counts: "1 30 20\n2 45 4567\n3 300 100\n4 ? 400" });
  const rows = c.checks;
  assert.deepEqual(
    selectChecks(rows, "unresolved", "slack").map((r) => r.position),
    [2, 4],
  );
  assert.deepEqual(
    selectChecks(rows, "over", "plan").map((r) => r.position),
    [2],
  );
  assert.deepEqual(
    selectChecks(rows, "unknown", "plan").map((r) => r.position),
    [4],
  );
  assert.deepEqual(
    selectChecks(rows, "critical", "plan").map((r) => r.position),
    [3],
  );
  assert.deepEqual(
    selectChecks(rows, "holdout", "plan").map((r) => r.position),
    rows.filter((r) => r.holdout).map((r) => r.position),
  );
  assert.deepEqual(
    selectChecks(rows, "asymmetric", "plan").map((r) => r.position),
    [2, 4],
  );
  assert.deepEqual(selectChecks(rows, "all", "bytes")[0].position, 1);
  assert.deepEqual(
    selectChecks(rows, "all", "cost").map((r) => r.position),
    [2, 3, 1, 4],
  );
  assert.deepEqual(
    rows.map((r) => r.position),
    [1, 2, 3, 4],
  );
});
test("window sweep keeps service caps and required rows fixed, reports gains and losses against the current request", () => {
  const p = plan(2);
  p.selected[1].critical = true;
  const c = audit(p, { counts: "1 1900 2900\n2 20 6100" });
  assert.equal(c.curve.find((x) => x.window === 1024)?.lost, 1);
  assert.equal(c.curve.find((x) => x.window === 2048)?.unsafeRequired, 1);
  assert.equal(c.curve.find((x) => x.window === 8192)?.recovered, 1);
  assert.equal(c.curve.find((x) => x.window === 6356)?.fit, 2);
  const capped = audit(p, { counts: "1 4100 2100\n2 20 6100" });
  assert.ok(capped.cannotExpand);
  assert.equal(capped.curve.at(-1)?.over, 1);
  assert.ok(capped.checks[0].a.serviceShort);
  assert.equal(capped.outputLimit, 0);
  assert.equal(audit(p, { counts: "1 33000 1\n2 10 10", limits: ["50000", "50000"] }).cannotExpand, true);
});
test("input and generation totals separate required/retest costs, incomplete totals and exact affordable rounds", () => {
  const p = plan(3, 3);
  p.selected[0].critical = true;
  p.selected[1].critical = true;
  p.selected[1].regressionId = "old";
  const c = audit(p, { margin: "100", budget: String(812 * 9) });
  assert.equal(c.one.max, 812 * 3);
  assert.equal(c.all.max, 812 * 9);
  assert.equal(c.required.max, 812 * 6);
  assert.equal(c.retest.max, 812 * 3);
  assert.equal(c.all.outputCap, 18 * 256);
  assert.equal(c.roundsAffordable, 3);
  assert.equal(c.ready, true);
  assert.equal(audit(p, { budget: String(812 * 9 - 1) }).roundsAffordable, 2);
  assert.equal(audit(p, { budget: "12345678" }).roundsAffordable, 10);
  const missing = audit(p, { counts: "2 20 ?", budget: "16384" });
  assert.equal(missing.all.max, null);
  assert.equal(missing.all.lanes[0].known, 60);
  assert.equal(missing.roundsAffordable, null);
  assert.equal(contextSummary(missing).budgetExceeded, null);
  assert.equal(audit(p, { counts: "", budget: "50" }).tooExpensive, true);
});
test("sizing offers broad coverage and repeat-first alternatives only when a verified prefix can run", () => {
  const p = plan(5);
  const offers = sizePlan(p, audit(p, { budget: String(812 * 6) }));
  assert.deepEqual(offers, [
    { tasks: 5, rounds: 1, calls: 10, cost: 812 * 5, removedGroups: 0 },
    { tasks: 2, rounds: 3, calls: 12, cost: 812 * 6, removedGroups: 3 },
  ]);
  assert.ok(sameSelection(p, plan(2), offers[1]));
  const changed = plan(2);
  changed.selected[0].prompt = "new input";
  assert.equal(sameSelection(p, changed, offers[1]), false);
  assert.deepEqual(sizePlan(p, audit(p)), []);
  assert.deepEqual(sizePlan(p, audit(p, { budget: "811" })), []);
  assert.deepEqual(sizePlan(p, audit(p, { limits: ["", ""] })), []);
  p.input.budget = { kind: "minutes", minutes: 1, secondsPerCall: 3 };
  assert.deepEqual(sizePlan(p, audit(p, { budget: "812" })), []);
});
test("cuts preserve public tasks, saved failures, required tasks, source groups and translations", () => {
  for (const scenario of ["critical", "public", "failure", "group", "translation", "reverse"]) {
    const p = plan(3);
    const [first, , last] = p.selected;
    if (scenario === "critical") last.critical = true;
    if (scenario === "failure") last.regressionId = "old";
    if (scenario === "group") last.sourceGroupId = first.sourceGroupId;
    if (scenario === "public") last.choiceRule = {} as typeof last.choiceRule;
    const language = { input: "ja", answer: "zh", format: "plain", rubric: "translation", weight: 2 } as const;
    if (scenario === "translation") last.language = { ...language, translationOf: first.caseId };
    if (scenario === "reverse") first.language = { ...language, translationOf: last.caseId };
    assert.deepEqual(sizePlan(p, audit(p, { counts: "1 20 90\n2 3 3\n3 5200 21" })), [], scenario);
  }
});
test("sharing exports counts only, including explicit unknowns, never prompts, IDs, profiles or per-task values", () => {
  const p = plan(2);
  p.selected[0].prompt = "secret material";
  const result = contextSummary(audit(p, { counts: "1 9384765 190\n2 ? 500" }));
  assert.equal(result.basis, "manual");
  assert.equal(result.input, null);
  assert.equal(result.totalLimit, null);
  assert.equal(result.unknown, 1);
  assert.equal(result.exceeds, 1);
  assert.equal(result.fits, 0);
  assert.doesNotMatch(JSON.stringify(result), /secret|private|9384765|extract|caseId|template|prompt/);
});

test("conservative fit does not approve a conflicting service or runner window", () => {
  const p = plan(1);
  const declared = audit(p, { limits: ["3100", "3200"] });
  assert.ok(declared.checks[0].fit);
  assert.equal(declared.ready, false);
  assert.equal(declared.mismatch, true);
  assert.ok(declared.curve.some((c) => c.window === 3100 && c.fit === 1));
  assert.equal(audit(p, { limits: ["3100", "3200"] }, { ...settings, contextWindow: 3100 }).ready, true);
  assert.deepEqual(sizePlan(p, declared), []);
  assert.equal(audit(p, { limits: ["64000", "64000"] }, { ...settings, contextWindow: 131072 }).ready, false);
});
