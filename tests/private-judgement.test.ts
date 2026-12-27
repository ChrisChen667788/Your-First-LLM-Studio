import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  dispatchManifest,
  rebuildUpgradePlan,
} from "@/features/benchmark/upgrade-planner";
import {
  judgementCases,
  judgementChanges,
  judgementCounts,
  judgementPairs,
  judgementProblem,
  parseJudgement,
  pilotCalls,
  ruleProblem,
  trialPending,
} from "@/features/benchmark/private-judgement";
import { privatePilotFixture } from "./fixtures/private-judgement";
import { sealRetest } from "./fixtures/retest-history";

test("5.23.1 private pilot accepts 1–3 distinct tasks, never a public or unknown task", () => {
  for (const n of [1, 2, 3]) {
    const {
      session: { plan },
      pack,
      rules,
    } = privatePilotFixture(n);
    assert.equal(pilotCalls(plan), n * 2);
    assert.deepEqual(
      judgementCases(plan).map((r) => r.caseId),
      rules.map((r) => r.caseId),
    );
    assert.equal(judgementProblem([...rules, rules[0]], pack), "selection");
    assert.equal(
      judgementProblem([{ ...rules[0], caseId: "missing" }], pack),
      "selection",
    );
    assert.equal(judgementProblem([], pack), "selection");
    assert.equal(
      judgementProblem(rules, {
        ...pack,
        cases: pack.cases.map((c) => ({
          ...c,
          choiceRule: {} as NonNullable<typeof c.choiceRule>,
        })),
      }),
      "selection",
    );
    const ordinary = rebuildUpgradePlan({
      input: { ...plan.input, judgement: undefined },
    });
    assert.equal(pilotCalls(ordinary), 2);
    assert.deepEqual(judgementCases(ordinary), []);
  }
});

test("5.23.2 success criteria precede dispatch and reject secrets and empty text", () => {
  const {
    rules: [r],
    pack,
  } = privatePilotFixture();
  for (const criterion of ["  ", "\u200b", "x".repeat(601), "\udc00"]) {
    assert.equal(ruleProblem({ ...r, criterion }), "criterion");
    assert.throws(() =>
      parseJudgement({ version: 1, rules: [{ ...r, criterion }] }, pack),
    );
  }
  assert.equal(ruleProblem({ ...r, forbidden: "abc@example.com" }), "privacy");
  assert.throws(() =>
    parseJudgement({ version: 1, rules: [{ ...r, answer: "sample" }] }, pack),
  );
});

test("5.23.3 literal contradictions normalize case, width and whitespace", () => {
  const {
    rules: [r],
  } = privatePilotFixture();
  assert.equal(
    ruleProblem({
      ...r,
      required: "A  ＴO\u200btal  Amount",
      forbidden: "total amount",
    }),
    "conflict",
  );
  assert.equal(
    ruleProblem({ ...r, required: "yes", forbidden: "yes please" }),
    null,
  );
});

test("5.23.4 blind review checks item, target, attempt and frozen manifest, without model labels", () => {
  const { session, pilot } = privatePilotFixture();
  pilot.results.reverse();
  const pairs = judgementPairs(session, pilot);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs[0].answers, ["No total", "The total is 100"]);
  assert.doesNotMatch(
    JSON.stringify(pairs),
    /key-old|key-new|targetId|variantKey/,
  );
  assert.deepEqual(judgementPairs(session, { ...pilot, runId: "another" }), []);
  pilot.personalCaseSnapshot![0].prompt += "modified";
  assert.deepEqual(judgementPairs(session, pilot), []);
});

test("5.23.5 undecidable ratings and missing, stale or cut-off answers do not count as failures", () => {
  const { session, pilot } = privatePilotFixture(3);
  pilot.results[0].samples[0].outputTruncated = true;
  pilot.results[1].samples[0].dispatched = false;
  pilot.results[1].samples[2].finishReason = "length";
  const pairs = judgementPairs(session, pilot);
  assert.deepEqual(
    judgementCounts(
      pairs,
      new Map([
        [0, "missed"],
        [2, "unclear"],
        [3, "met"],
      ]),
    ),
    { tasks: 3, met: 1, missed: 0, unclear: 1, unavailable: 3, pending: 1 },
  );
  assert.deepEqual(session.votes, []);
});

test("5.24.1 source groups and transitive aliases stay out of holdout even if a client submits forged groups", () => {
  const { session, pack, rules } = privatePilotFixture(1);
  pack.cases[1].prompt = pack.cases[4].prompt;
  const plan = rebuildUpgradePlan({
    input: {
      ...session.plan.input,
      pack,
      judgement: { version: 1, rules, groups: ["source-3"] },
    },
  });
  assert.deepEqual(plan.input.judgement?.groups, ["source-0", "source-1"]);
  assert.deepEqual(plan.selected.map((c) => c.caseId).sort(), [
    "case-2",
    "case-3",
  ]);
  assert.ok(
    plan.population
      .filter((c) => ["case-0", "case-1", "case-4"].includes(c.caseId))
      .every((c) => c.partition === "development"),
  );
  assert.equal(plan.totalCalls, 4);
});

test("5.24.2 a changed criterion or incomplete attempt cannot reuse previous pilot approval", () => {
  const { session, pilot } = privatePilotFixture();
  assert.equal(trialPending(session), false);
  session.jobs.pilot!.retryable = true;
  assert.equal(trialPending(session), true);
  session.jobs.pilot!.retryable = false;
  const original = session.plan.manifestDigest;
  session.plan.input.judgement!.rules[0].criterion = "Check the date";
  sealRetest(session);
  assert.notEqual(session.plan.manifestDigest, original);
  assert.equal(trialPending(session), true);
  assert.deepEqual(judgementPairs(session, pilot), []);
});

test("5.24.3 and 5.24.4 return diff counts a task edit once and exports no identifiers, prompts or criteria", () => {
  const { session, pack, rules } = privatePilotFixture(3);
  pack.cases[0].prompt = "Edit";
  const changes = judgementChanges(session.plan, pack, [
    { ...rules[0], criterion: "Sensitive new criterion" },
    rules[2],
    { ...rules[1], caseId: pack.cases[3].caseId },
  ]);
  assert.deepEqual(changes, { added: 1, removed: 1, changed: 1, unchanged: 1 });
  assert.doesNotMatch(JSON.stringify(changes), /source|case|Sensitive|Edit/);
});

test("5.24 claim, exposure and six recoverable SQLite checkpoints share one pilot manifest", async () => {
  const old = process.env.LOCAL_AGENT_DATA_DIR,
    dir = mkdtempSync(join(tmpdir(), "private-judgement-"));
  try {
    process.env.LOCAL_AGENT_DATA_DIR = dir;
    const store = await import("@/features/benchmark/upgrade-store");
    const { exposedGroups } =
      await import("@/features/benchmark/upgrade-history");
    const { session } = privatePilotFixture(3);
    const plan = rebuildUpgradePlan({
      input: {
        ...session.plan.input,
        baselineId: "local-qwen35-0.8b-4bit",
        candidateId: "local-qwen35-4b-4bit",
      },
    });
    const keys = store.previewVariants();
    const manifest = dispatchManifest(
      plan,
      session.settings,
      session.policy,
      [plan.baselineId, plan.candidateId].map(
        (id) => keys[JSON.stringify([id, "standard"])],
      ),
    );
    plan.manifestDigest = createHash("sha256").update(manifest).digest("hex");
    const { id } = store.freezeUpgrade(
      randomUUID(),
      plan,
      session.settings,
      session.policy,
    );
    assert.throws(() => store.claimUpgrade(id, "evaluation"), /试评/);
    const { claimed, session: started } = store.claimUpgrade(id, "pilot");
    assert.ok(claimed);
    assert.equal(started.jobs.pilot?.pilotTotal, 6);
    assert.equal(store.claimUpgrade(id, "pilot").claimed, false);
    assert.equal(exposedGroups([started]).length, 4);
    store.finishUpgrade(
      id,
      "pilot",
      "failed",
      "interrupted",
      true,
      started.jobs.pilot!.runId,
    );
    const review = store.readUpgrade(id).recoveryReview?.pilot;
    assert.equal(review?.calls, 6);
    assert.equal(review?.counts.waiting, 6);
    assert.throws(() => store.claimUpgrade(id, "evaluation"), /试评/);
  } finally {
    if (old === undefined) delete process.env.LOCAL_AGENT_DATA_DIR;
    else process.env.LOCAL_AGENT_DATA_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  }
});
