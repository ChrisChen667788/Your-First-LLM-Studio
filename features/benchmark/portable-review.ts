import { evaluatePersonalJson, PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import { compareDocuments, defaultPolicy, previewChecks, type FieldIssue } from "./personal-json-check";
import { readLocalDocument, type JsonProblem } from "./personal-json-document";
import { previewDraft, type DraftState } from "./draft-backup";
import type { PortableObservation, PortablePlan, PortableSide, PortableStage, PortableTask } from "./portable-types";
import { assessHistory } from "./portable-history";

type Verdict = PortableObservation["verdict"];
export type ScoredReply = PortableObservation & {
  strict: Verdict;
  problem?: JsonProblem;
  differences: FieldIssue[];
  original: number;
  expected: string;
  field?: string;
};
const strictPolicy = { ...defaultPolicy, keys: true, notation: true };
const strictVersion = "1";
const maxObservations = 256;
const maxStoredBytes = 2 * 1024 * 1024;

// Personal scoring is the evaluator used by the original task. The format
// check is a separate diagnostic, never a replacement in the history ledger.
function grade(task: PortableTask, observation: PortableObservation): ScoredReply {
  const { reply } = observation;
  const pending: ScoredReply = {
    ...observation,
    original: task.line,
    expected: task.expected,
    strict: "pending",
    differences: [],
  };
  if (reply.state !== "complete") return pending;
  const text = reply.text;
  if (!text.trim()) return { ...pending, problem: "blank" };
  const actual = readLocalDocument(text),
    target = readLocalDocument(task.expected);
  if (!target.root || actual.issue === "limit" || actual.issue === "oversize") return { ...pending, problem: "limit" };
  const { passed } = evaluatePersonalJson(text, task.rule, task.id);
  const verdict: Verdict = passed === null ? "pending" : passed ? "pass" : "fail";
  if (!actual.root) return { ...pending, verdict, strict: "fail", problem: actual.issue };
  const checks = compareDocuments(target.root, actual.root);
  const check = previewChecks(checks, strictPolicy, "complete").trial;
  const strict: Verdict = check === "pass" || check === "fail" ? check : "pending";
  const differences = [...new Set(checks.map((c) => c.issue).filter((issue) => issue !== "match"))];
  const first = checks.find((c) => c.issue !== "match" && c.issue !== "keys");
  return { ...pending, verdict, strict, differences, field: first?.expected?.path ?? first?.observed?.path };
}

export function appendPortable(plan: PortablePlan, previous: ScoredReply[], side: PortableSide, stage: PortableStage) {
  const byId = new Map(plan.tasks.map((task) => [task.id, task]));
  const ids = new Set<string>();
  if (
    !stage.replies.length ||
    stage.replies.some((r) => {
      const key = JSON.stringify([r.id, r.round]);
      if (!byId.has(r.id) || ids.has(key) || !Number.isSafeInteger(r.round) || r.round < 1 || r.round > 9999)
        return true;
      ids.add(key);
      return false;
    })
  )
    return { issue: "mapping" } as const;
  if (previous.length + stage.replies.length > maxObservations) return { issue: "limit" } as const;
  const encoder = new TextEncoder();
  const bytes = (reply: PortableObservation["reply"]) => encoder.encode(JSON.stringify(reply)).length;
  let size = previous.reduce((sum, row) => sum + bytes(row.reply), 0);
  for (const item of stage.replies) {
    size += bytes(item);
    if (size > maxStoredBytes) return { issue: "limit" } as const;
  }
  const added = stage.replies.map((reply) => grade(byId.get(reply.id)!, { reply, side, verdict: "pending" }));
  return { rows: [...previous, ...added], issue: undefined };
}

export function portableReport(plan: PortablePlan, rows: ScoredReply[]) {
  const history = assessHistory(plan, rows);
  const lookup = new Map<PortableObservation, ScoredReply>(rows.map((row) => [row, row]));
  function score(side: PortableSide) {
    const personal = { passed: 0, checked: 0 },
      strict = { passed: 0, checked: 0 };
    let different = 0;
    for (const task of history.tasks) {
      for (const round of task.rounds) {
        const answer = round[side].answer;
        const row = answer && lookup.get(answer);
        if (!row) continue;
        if (row.verdict !== "pending") {
          personal.checked++;
          if (row.verdict === "pass") personal.passed++;
        }
        if (row.strict !== "pending") {
          strict.checked++;
          if (row.strict === "pass") strict.passed++;
        }
        if (row.verdict !== "pending" && row.strict !== "pending" && row.verdict !== row.strict) different++;
      }
    }
    return { personal, strict, different };
  }
  // Only code-defined keys and numeric totals can be downloaded. Do not
  // include even a hashed reference to an individual task or response.
  return {
    unresolved: history.unresolved,
    included: new Set(history.tasks.flatMap((t) => t.rounds.flatMap((r) => [r.A.answer, r.B.answer]))),
    summary: {
      schema: "studio.external-review.v1",
      rules: { personal: PERSONAL_JSON_EVALUATOR_VERSION, strict: strictVersion },
      tasks: plan.tasks.length,
      A: score("A"),
      B: score("B"),
      history: history.counts,
    },
  };
}

export function restoreIssues(current: DraftState, plan: PortablePlan, ids: string[]) {
  const wanted = new Set(ids);
  const tasks = plan.tasks.filter((task) => wanted.has(task.id)).map((t) => t.draft);
  if (!tasks.length || tasks.length !== ids.length) return null;
  const next: DraftState = { scenario: plan.scenario, tasks, at: null, draft: null };
  const preview = previewDraft(current, next);
  return { next, preview };
}
