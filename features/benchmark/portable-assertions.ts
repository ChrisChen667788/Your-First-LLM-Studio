import {
  BENCHMARK_OUTPUT_LIMIT,
  countJsonMembers,
  PERSONAL_JSON_EVALUATOR_VERSION,
} from "@/lib/agent/benchmark-personal-json";
import { appendPortable } from "./portable-review";
import type { PortablePlan, PortableSide } from "./portable-types";

// https://www.promptfoo.dev/docs/configuration/outputs/ — the v3 results JSON
// envelope only. Never load the suite, expand templates or run assertions.
export const assertionBytes = 524288;
const maxRows = 512;
type Dict = Record<string, unknown>;
type Result = "pass" | "assert" | "error" | "unknown";
export const pfStates = ["pass", "assert", "error", "skip", "unknown"] as const;
export type AssertionRow = {
  source: number;
  test: number;
  column: number;
  result: Result;
  prompt?: string;
  id?: string;
  answer?: string;
  claims: Record<string, string | number>;
  columnLabel?: string;
  missingReference: boolean;
  checks: { known: number; missing: number };
  invalidInput: boolean;
};
export type AssertionReport = {
  rows: AssertionRow[];
  columns: number[];
  unknown: string[];
  bytes: number;
};
export class AssertionError extends Error {
  constructor(
    readonly issue: "file" | "version" | "size" | "shape",
    readonly line?: number,
  ) {
    super(issue);
  }
}
const object = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
function decode(text: string): Dict {
  try {
    const value: unknown = JSON.parse(text);
    if (!object(value)) throw Error();
    let members = 0;
    function inspect(v: unknown, depth: number) {
      if (depth > 48) throw Error();
      if (object(v)) members += Object.keys(v).length;
      if (v && typeof v === "object") for (const child of Object.values(v)) inspect(child, depth + 1);
    }
    inspect(value, 0);
    if (countJsonMembers(text, true) !== members) throw Error();
    return value;
  } catch {
    throw new AssertionError("file");
  }
}
const empty = (value: unknown) => value == null || (typeof value === "string" && !value.trim());
const index = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
function missingReference(row: Dict, grade: Dict) {
  const test = object(row.testCase) ? row.testCase : {};
  const assertions = [grade.assertion, ...(Array.isArray(test.assert) ? test.assert : [])];
  if (Array.isArray(grade.componentResults))
    for (const result of grade.componentResults) {
      if (object(result) && result.pass === false) assertions.push(result.assertion);
    }
  if (
    assertions.some(
      (a) =>
        object(a) &&
        typeof a.type === "string" &&
        ["equals", "icontains", "contains", "similar", "levenshtein", "rouge-n"].includes(a.type) &&
        empty(a.value),
    )
  )
    return true;
  const missing =
    /\b(?:missing|no|empty|undefined)\s+(?:expected value|reference(?: answer)?|ground truth)\b|\b(?:reference answer|expected value)\s+(?:is )?(?:required|missing|undefined)|缺少(?:参考|标准)答案/i;
  if ([grade.reason, row.error].some((v) => typeof v === "string" && missing.test(v))) return true;
  return [row.vars, test.vars].some(
    (v) => object(v) && ["reference", "expected", "groundTruth"].some((key) => Object.hasOwn(v, key) && empty(v[key])),
  );
}
function classify(row: Dict, grade: Dict, response: Dict): Result {
  // Promptfoo also populates row.error with assertion failure text.
  if (row.failureReason === 2 || !empty(response.error)) return "error";
  if (row.failureReason !== undefined && row.failureReason !== 0 && row.failureReason !== 1) return "unknown";
  if (row.success !== undefined && typeof row.success !== "boolean") return "unknown";
  if (row.failureReason === 1) return row.success === true ? "unknown" : "assert";
  if (row.success === false && grade.pass === false) return "assert";
  if (!empty(row.error)) return row.success === true ? "unknown" : "error";
  if (row.success === true && grade.pass !== false) return "pass";
  return "unknown";
}
function assertionComponents(row: Dict, grade: Dict) {
  const configured = object(row.testCase) && Array.isArray(row.testCase.assert) ? row.testCase.assert.length : 0;
  const results = Array.isArray(grade.componentResults) ? grade.componentResults : [];
  const known = results.length
    ? results.filter((v) => object(v) && typeof v.pass === "boolean").length
    : typeof grade.pass === "boolean" && configured <= 1
      ? 1
      : 0;
  return { known, missing: Math.max(configured, results.length, known) - known };
}
function readRow(row: unknown, source: number): AssertionRow {
  if (!object(row) || !index(row.promptIdx) || !index(row.testIdx)) throw new AssertionError("shape", source);
  const response = object(row.response) ? row.response : {},
    grade = object(row.gradingResult) ? row.gradingResult : {};
  const result = classify(row, grade, response);
  const prompt = object(row.prompt) ? row.prompt.raw : row.prompt;
  const varId = object(row.vars) ? row.vars.custom_id : undefined;
  const id = row.custom_id === undefined ? varId : row.custom_id;
  const provider = object(row.provider) ? (row.provider.label ?? row.provider.id) : undefined;
  // Forward explicit provenance to the same scope guard as other importers.
  // Never turn an execution label into a verified model identity.
  const claims: AssertionRow["claims"] = {};
  for (const key of ["batch", "batch_id", "scope", "side", "round"]) {
    const claim = row[key];
    if (claim === undefined) continue;
    if (typeof claim !== "string" && typeof claim !== "number") throw new AssertionError("shape", source);
    claims[key] = claim;
  }
  const metadata = object(response.metadata) ? response.metadata : {};
  const stopped =
    response.truncated === true ||
    [response.finishReason, response.finish_reason, metadata.finishReason, metadata.finish_reason].some(
      (reason) =>
        typeof reason === "string" && ["length", "max_tokens", "content_filter", "tool_calls"].includes(reason),
    );
  const valid =
    result !== "error" &&
    !stopped &&
    typeof response.output === "string" &&
    response.output.trim() &&
    response.output.length <= BENCHMARK_OUTPUT_LIMIT;
  return {
    source,
    test: row.testIdx,
    column: row.promptIdx,
    claims,
    columnLabel: typeof provider === "string" ? provider.slice(0, 80) : undefined,
    result,
    missingReference: missingReference(row, grade),
    checks: assertionComponents(row, grade),
    id: typeof id === "string" ? id : undefined,
    prompt: typeof prompt === "string" ? prompt : undefined,
    invalidInput:
      (varId !== undefined && varId !== id) ||
      (id !== undefined && typeof id !== "string") ||
      (row.prompt !== undefined && typeof prompt !== "string"),
    answer: valid ? (response.output as string) : undefined,
  };
}
export function readAssertions(raw: string): AssertionReport {
  const bytes = new TextEncoder().encode(raw).byteLength;
  if (bytes > assertionBytes) throw new AssertionError("size");
  const root = decode(raw),
    report = root.results;
  if (!object(report) || report.version !== 3) throw new AssertionError("version");
  if (!Array.isArray(report.results) || !report.results.length) throw new AssertionError("shape");
  if (report.results.length > maxRows) throw new AssertionError("size");
  const unknown = new Set<string>();
  function fields(v: unknown, where: string, expected: string) {
    if (!object(v)) return;
    const known = expected.split(" ");
    for (const key of Object.keys(v))
      if (!known.includes(key)) {
        // Arbitrary user-controlled keys may themselves contain paths or credentials.
        unknown.add(where + (/^[a-zA-Z_][a-zA-Z_0-9-]{0,39}$/.test(key) ? key : "…"));
        if (unknown.size > 32) return;
      }
  }
  fields(root, "", "evalId results config shareableUrl author metadata");
  fields(report, "results.", "version timestamp results prompts stats");
  const rows = report.results.map((row, i) => {
    if (unknown.size <= 32) {
      fields(
        row,
        "[].",
        "id testIdx promptIdx promptId provider prompt vars testCase response gradingResult success error failureReason score latencyMs namedScores metadata tokenUsage cost incurredCost description parentId traceId evaluationId custom_id side batch batch_id scope round",
      );
      if (object(row)) {
        fields(
          row.response,
          "response.",
          "output error tokenUsage metadata cached cost latencyMs model logProbs finishReason finish_reason truncated",
        );
        fields(
          row.gradingResult,
          "gradingResult.",
          "pass score reason assertion componentResults namedScores tokensUsed metadata",
        );
      }
    }
    return readRow(row, i + 1);
  });
  return {
    rows,
    bytes,
    unknown: [...unknown].slice(0, 32).concat(unknown.size > 32 ? ["…"] : []),
    columns: [...new Set(rows.map((r) => r.column))].sort((a, b) => a - b),
  };
}
export type AssertionColumns = Partial<Record<PortableSide, number>>;
export function assertionCounts(report: AssertionReport, columns: AssertionColumns, skipped: ReadonlySet<number>) {
  if (
    (columns.A !== undefined && columns.A === columns.B) ||
    Object.values(columns).some((v) => v !== undefined && !report.columns.includes(v))
  )
    throw new AssertionError("shape");
  const selected = report.rows.filter((row) => row.column === columns.A || row.column === columns.B);
  const counts = { pass: 0, assert: 0, error: 0, skip: 0, unknown: 0 };
  const retry: number[] = [],
    fix: number[] = [];
  for (const row of selected) {
    const state = skipped.has(row.source) ? "skip" : row.result;
    counts[state]++;
    if (state === "assert" || state === "error") {
      if (row.missingReference) fix.push(row.source);
      else if (state === "error") retry.push(row.source);
    }
  }
  return { selected, counts, retry, fix };
}
export function assertionMatch(plan: PortablePlan, allowed: number[], row: AssertionRow) {
  if (row.invalidInput) return [];
  return plan.tasks.filter(
    (task) =>
      allowed.includes(task.line) &&
      (row.id === undefined || row.id === task.id) &&
      (row.prompt === undefined || row.prompt === task.prompt),
  );
}
export function assertionPreview(
  plan: PortablePlan,
  allowed: number[],
  row: AssertionRow,
  side: PortableSide,
  line: number,
) {
  const task = assertionMatch(plan, allowed, row).find((t) => t.line === line);
  if (!task || !row.answer) return;
  const preview = appendPortable(plan, [], side, {
    unmatched: 0,
    conflicts: 0,
    duplicates: 0,
    replies: [
      {
        line: row.source,
        id: task.id,
        state: "complete",
        text: row.answer,
        cache: "unknown",
        mode: "unknown",
        round: 1,
      },
    ],
  });
  if (preview.issue) return;
  const verdict = preview.rows[0].verdict;
  return {
    verdict,
    version: PERSONAL_JSON_EVALUATOR_VERSION,
    exact: !!task.rule.exactKeys,
    critical: task.draft.critical,
    conflict: (row.result === "pass" && verdict === "fail") || (row.result === "assert" && verdict === "pass"),
    entry: {
      line,
      prompt: row.prompt,
      manual: true,
      reply: JSON.stringify({ ...row.claims, status: "complete", output: row.answer }),
    },
  };
}

// Retest the exact same bytes. Only the policy on additional fields changes.
// Keep the frozen task, prompt and upstream decision untouched.
export function assertionRuleDiff(
  plan: PortablePlan,
  allowed: number[],
  row: AssertionRow,
  side: PortableSide,
  line: number,
) {
  const task = assertionMatch(plan, allowed, row).find((t) => t.line === line);
  if (!task || !row.answer) return;
  const toggled = { ...task, rule: { ...task.rule, exactKeys: !task.rule.exactKeys } };
  return assertionPreview({ ...plan, tasks: [toggled] }, allowed, row, side, line);
}

export type AssertionTrial = ReturnType<typeof assertionPreview>;
export type AssertionFilter = "all" | "critical" | "conflict" | "missing" | "held";
export function localAssertion(row: AssertionRow, trial: AssertionTrial, held: boolean, skip: boolean) {
  if (skip) return { category: "skip", verdict: "pending" } as const;
  if (held && row.missingReference) return { category: "held", verdict: "pending" } as const;
  if (!trial || trial.verdict === "pending") return { category: "missing", verdict: "pending" } as const;
  const category =
    trial.critical && trial.verdict === "fail"
      ? "critical"
      : row.missingReference || row.checks.missing || row.result === "unknown" || row.result === "error"
        ? "missing"
        : trial.conflict
          ? "conflict"
          : "match";
  return { category, verdict: trial.verdict } as const;
}

export type ComparedAssertion = { row: AssertionRow; side: PortableSide; local: ReturnType<typeof localAssertion> };
// Count each (testIdx, promptIdx) once even with multiple components or retries.
// Denominator uses the union of observed test indices, never a maximum index:
// sparse or adversarially large testIdx must not create unbounded loops.
export function assertionDenominators(report: AssertionReport, columns: AssertionColumns, items: ComparedAssertion[]) {
  const tests = new Set(report.rows.map((r) => r.test));
  return (["A", "B"] as const).flatMap((side) => {
    if (columns[side] === undefined) return [];
    const groups = new Map<number, ComparedAssertion[]>();
    for (const item of items) {
      if (item.side !== side) continue;
      const key = item.row.test;
      const group = groups.get(key) ?? [];
      group.push(item);
      groups.set(key, group);
    }
    const missing: number[] = [],
      repeat: number[] = [];
    let passed = 0,
      failed = 0,
      localPassed = 0,
      localFailed = 0;
    for (const test of tests) {
      const group = groups.get(test)?.filter((i) => i.local.category !== "skip");
      if (!group?.length) {
        missing.push(test);
        continue;
      }
      if (group.length > 1) {
        repeat.push(test);
        continue;
      }
      const { row, local } = group[0];
      if (row.checks.missing || row.missingReference || row.result === "unknown" || row.result === "error")
        missing.push(test);
      else if (row.result === "pass") passed++;
      else failed++;
      if (local.verdict === "pass") localPassed++;
      if (local.verdict === "fail") localFailed++;
    }
    return [{ side, total: tests.size, passed, failed, missing, repeat, localPassed, localFailed }];
  });
}
