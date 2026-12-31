import {
  assertionBytes,
  AssertionError,
  assertionMatch,
  assertionPreview,
  assertionRuleDiff,
  readAssertions,
  type AssertionRow,
} from "./portable-assertions";
import type { PortablePlan, PortableObservation } from "./portable-types";

type Dict = Record<string, unknown>;
type Verdict = PortableObservation["verdict"];
const object = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
const dict = (v: unknown): Dict => (object(v) ? v : {});
const id = (v: unknown): v is string =>
  typeof v === "string" && v !== "" && v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v);
const index = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const repeatLimits = { files: 8, bytes: 4 * assertionBytes, rows: 1024 };
export const repeatStates = ["fresh", "cached", "unknown", "regraded", "duplicate", "conflict"] as const;
export type RepeatState = (typeof repeatStates)[number];
type Origin = Extract<RepeatState, "fresh" | "cached" | "unknown" | "regraded">;
type Entry = Readonly<{
  source: number;
  column: number;
  line?: number;
  repeat?: number;
  ms?: number;
  kind: Origin;
  execution?: string;
  copy: string;
  response?: string;
  slot?: string;
  payload: string;
  grade: string;
  answer?: string;
  verdict: Verdict;
  alternative: Verdict;
  exact: boolean;
  judge: boolean;
}>;
export type RepeatFile = Readonly<{ entries: readonly Entry[]; bytes: number }>;

// Project each row before returning to the UI. Never retain raw text, provider
// settings, assertions, arbitrary IDs, credentials or filenames in the ledger.
async function hash(...fields: unknown[]) {
  const canonical = JSON.stringify(fields, (_, v: unknown) => {
    if (typeof v === "number" && !Number.isFinite(v)) throw new AssertionError("file");
    return object(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v;
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

function explicit(parts: unknown[], accept: (v: unknown) => boolean) {
  const claims = parts.filter((v) => v !== undefined);
  return claims.length && claims.every((v) => v === claims[0] && accept(v)) ? claims[0] : undefined;
}

function judgeRequired(row: Dict, defaults: Dict) {
  const test = dict(row.testCase),
    grading = dict(row.gradingResult);
  const checks = [
    grading.assertion,
    ...[test.assert, defaults.assert].flatMap((a) => (Array.isArray(a) ? a : [])),
  ];
  if (Array.isArray(grading.componentResults))
    for (const c of grading.componentResults) checks.push(dict(c).assertion);
  return checks.some(
    (c) =>
      object(c) &&
      typeof c.type === "string" &&
      /^(?:not-)?(?:llm-|model-|g-eval|factuality|context-|answer-|similar|classifier|webhook|javascript|python|select-|closedqa|rubric)/i.test(
        c.type,
      ),
  );
}
function interrupted(record: Dict, response: Dict) {
  return [record, response, dict(response.metadata)].some(
    (v) =>
      v.truncated === true ||
      v.done === false ||
      [v.status, v.finishReason, v.finish_reason, v.done_reason, v.stop_reason].some(
        (s) =>
          typeof s === "string" &&
          /^(?:aborted|incomplete|in_progress|interrupted|cancelled|canceled|truncated|failed|error|length|max_output_tokens|max_tokens|max_length|context_length_exceeded|content_filter|tool_calls|function_call)$/i.test(
            s,
          ),
      ),
  );
}
function taskFor(plan: PortablePlan, row: AssertionRow, test: Dict) {
  const other = dict(test.vars).custom_id;
  if (other !== undefined && (!id(other) || (row.id !== undefined && row.id !== other))) return;
  const { batch, batch_id, scope, side } = row.claims;
  if (
    [batch, batch_id].some((v) => v !== undefined && v !== plan.batch) ||
    (scope !== undefined && !id(scope)) ||
    (side !== undefined && side !== "A" && side !== "B")
  )
    return;
  const view = { ...row, id: row.id ?? other };
  if (!view.id && !row.prompt) return;
  const hits = assertionMatch(
    plan,
    plan.tasks.map((t) => t.line),
    view,
  );
  return hits.length === 1 ? hits[0] : undefined;
}
export async function readRepeats(plan: PortablePlan, raw: string): Promise<RepeatFile> {
  const report = readAssertions(raw);
  // Exports without result IDs are only known copies when the entire document
  // and original row number agree. Equal answer text is not a run identity.
  const document = await hash(raw);
  const root = JSON.parse(raw) as { evalId?: unknown; config?: Dict; results: { results: Dict[] } };
  const config = dict(root.config),
    defaults = dict(config.defaultTest);
  const suite = await hash(config.providers, config.prompts, defaults.options, config.scenarios);
  const entries = await Promise.all(
    report.rows.map(async (row): Promise<Entry> => {
      const record = root.results.results[row.source - 1],
        meta = dict(record.metadata);
      const response = dict(record.response),
        details = dict(response.metadata),
        test = dict(record.testCase);
      const evalId = explicit([root.evalId, record.evaluationId, record.evalId], id);
      const provider = dict(record.provider);
      const name = typeof record.provider === "string" ? record.provider : provider.id;
      const task = taskFor(plan, row, test);
      // testIdx is the export position, never a repetition counter. A missing
      // original index cannot be reconstructed from row order or the repeat count.
      const repeat = explicit(
        [record.repeatIndex, meta.repeatIndex, dict(test.metadata).repeatIndex, details.repeatIndex],
        index,
      );
      const complete = !!task && !!row.answer && !interrupted(record, response);
      const side = row.claims.side === "B" ? "B" : "A";
      const trial = complete ? assertionPreview(plan, [task.line], row, side, task.line) : undefined;
      const revised = trial && task ? assertionRuleDiff(plan, [task.line], row, side, task.line) : undefined;
      const cached = explicit(
        [response.cached, details.cached, record.cached, meta.cached],
        (v) => typeof v === "boolean",
      );
      const regraded = record.regraded === true || meta.regraded === true || record.executionType === "regrade";
      const elapsed = record.latencyMs === undefined ? response.latencyMs : record.latencyMs;
      const ms =
        typeof elapsed === "number" && Number.isFinite(elapsed) && elapsed >= 0 && elapsed <= 86400000
          ? elapsed
          : undefined;
      const references = [
        root.evalId,
        record.evaluationId,
        record.evalId,
        record.repeatIndex,
        meta.repeatIndex,
        dict(test.metadata).repeatIndex,
        details.repeatIndex,
      ];
      const params = await hash(
        suite,
        record.provider,
        record.prompt,
        record.promptId,
        record.vars,
        test.vars,
        test.options,
        row.claims,
        plan.batch,
        task?.id,
        response.model,
        details.model,
        details.model_instance_id,
        details.system_fingerprint,
      );
      const grade = await hash(
        record.success,
        record.score,
        record.namedScores,
        record.gradingResult,
        record.failureReason,
        test.assert,
        defaults.assert,
        regraded,
      );
      const execution = id(record.id) ? await hash(record.id) : undefined;
      const valid = complete && id(evalId) && index(repeat) && id(name) && row.prompt === task.prompt;
      const slot = valid ? await hash(evalId, params, repeat) : undefined;
      const kind: Origin = regraded
        ? "regraded"
        : cached === true
          ? "cached"
          : valid && execution && cached === false && response.cached === false
            ? "fresh"
            : "unknown";
      const payload = await hash(
        params,
        evalId ?? references,
        repeat ?? references,
        response,
        record.latencyMs,
        record.cached,
        meta.cached,
        record.traceId,
        row.id,
        row.result === "error" ? record.error : null,
      );
      return Object.freeze({
        source: row.source,
        column: row.column,
        line: task?.line,
        repeat: index(repeat) ? repeat : undefined,
        ms,
        kind,
        execution,
        copy: document + ":" + row.source,
        response: id(response.id) ? await hash(response.id) : undefined,
        slot,
        payload,
        grade,
        answer: complete ? await hash(row.answer) : undefined,
        verdict: trial?.verdict ?? "pending",
        alternative: revised?.verdict ?? "pending",
        exact: !!trial?.exact,
        judge: judgeRequired(record, defaults),
      });
    }),
  );
  return Object.freeze({ entries: Object.freeze(entries), bytes: report.bytes });
}

export async function openRepeats(plan: PortablePlan, files: readonly Blob[], current: () => boolean) {
  if (
    !files.length ||
    files.length > repeatLimits.files ||
    files.some((f) => f.size > assertionBytes) ||
    files.reduce((n, f) => n + f.size, 0) > repeatLimits.bytes
  )
    throw new AssertionError("size");
  const frozen = structuredClone(plan);
  const result: RepeatFile[] = [];
  let rows = 0;
  for (const file of files) {
    if (!current()) return;
    const bytes = await file.arrayBuffer();
    if (!current()) return;
    const data = await readRepeats(frozen, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!current()) return;
    if ((rows += data.entries.length) > repeatLimits.rows) throw new AssertionError("size");
    result.push(data);
  }
  return result;
}

type Reference = { file: number; source: number };
type Observation = Reference & Entry & { state: RepeatState; from?: Reference };
function group(rows: Observation[], key: (row: Observation) => string | undefined) {
  const map = new Map<string, Observation[]>();
  for (const row of rows) {
    const name = key(row);
    if (!name) continue;
    const list = map.get(name) ?? [];
    list.push(row);
    map.set(name, list);
  }
  return map;
}

// A conflict invalidates the whole execution group, including its first copy.
// Collapse by execution ID, never by (testIdx, promptIdx) or response text.
export function countRepeats(files: readonly RepeatFile[], revise = false) {
  const rows: Observation[] = files.flatMap((f, i) =>
    f.entries.map((entry) => ({ ...entry, file: i + 1, state: entry.kind })),
  );
  const executions = group(rows, (r) => (r.execution ? "id-" + r.execution : "copy-" + r.copy));
  for (const duplicates of executions.values()) {
    if (duplicates.length === 1) continue;
    const primary = duplicates.find((r) => r.kind !== "regraded") ?? duplicates[0];
    const grades = new Set([primary.grade]);
    const conflict = duplicates.some((r) => r.payload !== primary.payload);
    for (const row of duplicates) {
      if (conflict) {
        row.state = "conflict";
        continue;
      }
      if (row === primary) continue;
      row.state = grades.has(row.grade) ? "duplicate" : "regraded";
      grades.add(row.grade);
    }
  }
  // Different execution IDs can still refer to the same response. A cached
  // copy is separate; two claims of independent generation must agree.
  const generated = group(
    rows.filter((r) => r.state === "fresh"),
    (r) => r.response,
  );
  for (const same of generated.values()) {
    if (same.length < 2) continue;
    const first = same[0];
    if (same.some((r) => r.payload !== first.payload)) {
      for (const row of same)
        for (const related of executions.get("id-" + row.execution)!) related.state = "conflict";
    } else for (const row of same.slice(1)) row.state = "duplicate";
  }
  const available = group(
    rows.filter((r) => r.state === "fresh"),
    (r) => r.slot,
  );
  for (const row of rows) {
    if (row.state !== "cached" || !row.slot || !row.answer) continue;
    const candidates = available
      .get(row.slot)
      ?.filter((r) => r.answer === row.answer && (!row.response || !r.response || row.response === r.response));
    if (candidates?.length === 1) row.from = { file: candidates[0].file, source: candidates[0].source };
  }
  const counts = { fresh: 0, cached: 0, unknown: 0, regraded: 0, duplicate: 0, conflict: 0 };
  let freshMs = 0,
    timed = 0,
    rescored = 0,
    changed = 0;
  for (const row of rows) {
    counts[row.state]++;
    if (row.state === "fresh" && row.ms !== undefined) {
      timed++;
      freshMs += row.ms;
    }
    if (
      row.state === "conflict" ||
      row.state === "duplicate" ||
      row.state === "regraded" ||
      row.verdict === "pending"
    )
      continue;
    if (revise && row.alternative !== "pending") {
      rescored++;
      if (row.alternative !== row.verdict) changed++;
    }
  }
  return { counts, rows, timed, freshMs, rescored, changed };
}
