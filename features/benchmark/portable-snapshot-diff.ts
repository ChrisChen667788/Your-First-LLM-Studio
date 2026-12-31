import { PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import {
  AssertionError,
  assertionBytes,
  assertionMatch,
  assertionPreview,
  readAssertions,
  type AssertionRow,
} from "./portable-assertions";
import type { PortablePlan, PortableObservation } from "./portable-types";

type Dict = Record<string, unknown>;
const isObject = (v: unknown): v is Dict => !!v && typeof v === "object" && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && !!v.trim() && v === v.trim();

// Only fingerprints, row coordinates, grades and measurements survive parsing.
// Sort object keys but keep array order (messages and assertion order matter).
async function fingerprint(...parts: unknown[]) {
  const encoded = JSON.stringify(parts, (_, value: unknown) => {
    if (typeof value === "number" && !Number.isFinite(value)) throw new AssertionError("file");
    if (!isObject(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(encoded));
  return Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join("");
}

export class SnapshotConflict extends Error {
  constructor(
    readonly issue: "duplicate" | "unmatched" | "plan",
    readonly line?: number,
  ) {
    super(issue);
  }
}

type SnapshotRow = Readonly<{
  line: number;
  source: number;
  upstream: AssertionRow["result"];
  local: PortableObservation["verdict"];
  judge: boolean;
  rescore: boolean;
  duration?: number;
  cache: "hit" | "miss" | "unknown";
  clock?: "result" | "response";
  config?: string;
  execution?: string;
  response?: string;
  payload: string;
}>;
export type Snapshot = Readonly<{
  basis: string;
  origin: string;
  column: number;
  rows: readonly SnapshotRow[];
}>;
export type SnapshotFile = Readonly<{
  columns: readonly number[];
  select: (column: number) => Promise<Snapshot>;
}>;

function elapsed(raw: Dict, response: Dict) {
  const clock = raw.latencyMs !== undefined ? "result" : "response";
  const value = clock === "result" ? raw.latencyMs : response.latencyMs;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 86_400_000) return;
  return { clock, duration: value } as const;
}

function cacheState(raw: Dict, response: Dict) {
  const metadata = isObject(response.metadata) ? response.metadata : {};
  const flags = [response.cached, metadata.cached, raw.cached].filter((v) => v !== undefined);
  if (flags.includes(true)) return "hit";
  return response.cached === false && flags.every((v) => v === false) ? "miss" : "unknown";
}

// Never execute a test suite or grade script. A grader may cost another call;
// its verdict remains separate even when the personal check can be recovered.
function grading(raw: Dict, row: AssertionRow, defaults: unknown) {
  const test = isObject(raw.testCase) ? raw.testCase : {};
  const grade = isObject(raw.gradingResult) ? raw.gradingResult : {};
  const checks = [
    ...(Array.isArray(test.assert) ? test.assert : []),
    ...(isObject(defaults) && Array.isArray(defaults.assert) ? defaults.assert : []),
  ];
  const gap = row.result === "unknown" || row.checks.missing > 0 || (checks.length > 0 && row.checks.known === 0);
  const judge =
    gap &&
    [...checks, grade.assertion].some(
      (a) =>
        isObject(a) &&
        typeof a.type === "string" &&
        /^(?:not-)?(?:llm-rubric|model-graded|factuality|g-eval|answer-relevance|context-|similar|classifier|javascript|python|webhook|select-best|closedqa)/i.test(
          a.type,
        ),
    );
  return { judge, gap };
}

// A Promptfoo export may put custom_id in the test case only. Do not
// silently prefer it over a different ID on the result itself.
function identify(row: AssertionRow, record: Dict) {
  const test = isObject(record.testCase) ? record.testCase : {};
  const id = isObject(test.vars) ? test.vars.custom_id : undefined;
  if (id === undefined) return row;
  if (!isId(id) || (row.id !== undefined && row.id !== id)) throw new SnapshotConflict("unmatched", row.source);
  return { ...row, id };
}

// Adapters may record a terminal condition in response.metadata instead of
// finishReason. Never turn an incomplete but syntactically valid reply into a pass.
function cutOff(response: Dict) {
  return [response, response.metadata].some(
    (v) =>
      isObject(v) &&
      (v.truncated === true ||
        v.done === false ||
        [v.status, v.finishReason, v.finish_reason, v.done_reason, v.stop_reason].some(
          (s) =>
            typeof s === "string" &&
            /^(?:incomplete|in_progress|interrupted|cancelled|canceled|truncated|failed|error|length|max_output_tokens|max_tokens|max_length|context_length_exceeded|content_filter|tool_calls|function_call)$/i.test(
              s,
            ),
        )),
  );
}

function taskFor(plan: PortablePlan, row: AssertionRow) {
  const hits = assertionMatch(
    plan,
    plan.tasks.map((task) => task.line),
    row,
  );
  const claims = row.claims;
  if (
    (!row.id && !row.prompt) ||
    hits.length !== 1 ||
    [claims.batch, claims.batch_id].some((v) => v !== undefined && v !== plan.batch) ||
    (claims.side !== undefined && claims.side !== "A" && claims.side !== "B") ||
    (claims.scope !== undefined && !isId(claims.scope))
  )
    throw new SnapshotConflict("unmatched", row.source);
  return hits[0];
}

export async function readSnapshot(plan: PortablePlan, raw: string): Promise<SnapshotFile> {
  // Reuse the v3 reader's byte/depth/duplicate-key and output guards before
  // projecting extra metadata from the same, already validated JSON.
  const report = readAssertions(raw);
  const root = JSON.parse(raw) as { config?: Dict; evalId?: string; results: { results: Dict[] } };
  const frozen = structuredClone(plan);
  const basis = await fingerprint(
    PERSONAL_JSON_EVALUATOR_VERSION,
    frozen.batch,
    frozen.tasks.map(({ line, id, prompt, rule, expected }) => ({ line, id, prompt, rule, expected })),
  );
  const config = isObject(root.config) ? root.config : {};
  const providers = Array.isArray(config.providers) ? config.providers.filter(isObject) : [];
  const suite = await fingerprint(
    config.providers,
    config.prompts,
    config.defaultTest,
    config.evaluateOptions,
    config.scenarios,
  );
  const origin = await fingerprint(raw);
  async function select(column: number): Promise<Snapshot> {
    if (!report.columns.includes(column)) throw new AssertionError("shape");
    const seen = new Set<number>();
    const selected = report.rows
      .filter((row) => row.column === column)
      .map((source) => {
        const row = identify(source, root.results.results[source.source - 1]);
        const task = taskFor(frozen, row);
        if (seen.has(task.line)) throw new SnapshotConflict("duplicate", row.source);
        seen.add(task.line);
        return { row, task };
      });
    const executions = new Set<string>();
    const rows = await Promise.all(
      selected.map(async ({ row, task }): Promise<SnapshotRow> => {
        const record = root.results.results[row.source - 1];
        const provider = isObject(record.provider) ? record.provider : {};
        const test = isObject(record.testCase) ? record.testCase : {};
        const response = isObject(record.response) ? record.response : {};
        const metadata = isObject(response.metadata) ? response.metadata : {};
        const run = isId(record.id) ? record.id : undefined;
        if (run && executions.has(run)) throw new SnapshotConflict("duplicate", row.source);
        if (run) executions.add(run);
        const configKnown =
          row.prompt === task.prompt &&
          isId(provider.id) &&
          (isObject(provider.config) ||
            (providers.filter((p) => p.id === provider.id).length === 1 &&
              providers.some((p) => p.id === provider.id && isObject(p.config))));
        const settings = configKnown
          ? await fingerprint(
              suite,
              provider,
              record.promptId,
              record.prompt,
              record.vars,
              test.options,
              test.assert,
              test.vars,
              response.model,
              metadata.model,
              metadata.model_instance_id,
              metadata.system_fingerprint,
              row.claims.scope,
              row.claims.side,
            )
          : undefined;
        const { gap, judge } = grading(record, row, config.defaultTest);
        const preview = cutOff(response)
          ? undefined
          : assertionPreview(frozen, [task.line], row, row.claims.side === "B" ? "B" : "A", task.line);
        const local = preview?.verdict ?? "pending";
        // testIdx is a position in this export, never task identity.
        const content = { ...record };
        delete content.testIdx;
        delete content.promptIdx;
        return Object.freeze({
          line: task.line,
          source: row.source,
          upstream: row.result,
          local,
          judge,
          rescore: gap && local !== "pending",
          ...elapsed(record, response),
          cache: cacheState(record, response),
          config: settings,
          execution: run ? await fingerprint(run) : undefined,
          response: isId(response.id) ? await fingerprint(response.id) : undefined,
          payload: await fingerprint(content, suite),
        });
      }),
    );
    return Object.freeze({ basis, origin, column, rows: Object.freeze(rows) });
  }
  return { columns: Object.freeze(report.columns), select };
}

export async function openSnapshot(plan: PortablePlan, file: Blob, current: () => boolean) {
  if (file.size > assertionBytes) throw new AssertionError("size");
  if (!current()) return;
  const bytes = await file.arrayBuffer();
  if (!current()) return;
  const data = await readSnapshot(plan, new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  return current() ? data : undefined;
}

export const changes = ["added", "replaced", "removed", "same"] as const;
type Change = (typeof changes)[number];
function observation(
  before: SnapshotRow | undefined,
  after: SnapshotRow | undefined,
): "new" | "reused" | "hit" | "unknown" | "missing" {
  if (!after || after.duration === undefined) return "missing";
  if (after.cache !== "miss") return after.cache;
  if (
    before &&
    ((before.execution && before.execution === after.execution) ||
      (before.response && before.response === after.response) ||
      before.payload === after.payload)
  )
    return "reused";
  if (!after.execution || (before && !before.execution)) return "unknown";
  return "new";
}

export function compareSnapshots(before: Snapshot, after: Snapshot) {
  if (before.basis !== after.basis) throw new SnapshotConflict("plan");
  const previous = new Map(before.rows.map((r) => [r.line, r]));
  const incoming = new Map(after.rows.map((r) => [r.line, r]));
  const summary = {
    added: 0,
    replaced: 0,
    removed: 0,
    same: 0,
    fixed: 0,
    regressed: 0,
    slower: 0,
    missing: 0,
    incomparable: 0,
    new: 0,
  };
  const rows = [...new Set([...previous.keys(), ...incoming.keys()])]
    .sort((a, b) => a - b)
    .map((line) => {
      const old = previous.get(line),
        next = incoming.get(line);
      const change: Change = !old
        ? "added"
        : !next
          ? "removed"
          : old.payload === next.payload
            ? "same"
            : "replaced";
      const otherExecution =
        next &&
        before.rows.some(
          (prior) =>
            prior.line !== line &&
            ((next.execution && next.execution === prior.execution) ||
              (next.response && next.response === prior.response)),
        );
      const observed = otherExecution ? "reused" : observation(old, next);
      const comparable = !!old && !!next && !otherExecution && !!old.config && old.config === next.config;
      const fixed = comparable && old.local === "fail" && next.local === "pass";
      const regressed = comparable && old.local === "pass" && next.local === "fail";
      const delta =
        fixed &&
        observed === "new" &&
        old.cache === "miss" &&
        old.clock === next.clock &&
        old.duration !== undefined &&
        next.duration !== undefined
          ? next.duration - old.duration
          : undefined;
      summary[change]++;
      if (observed === "new") summary.new++;
      if (fixed) summary.fixed++;
      if (regressed) summary.regressed++;
      if (delta !== undefined && delta > 0) summary.slower++;
      if (old && next && !comparable) summary.incomparable++;
      if (old?.local === "fail" && (!next || next.local === "pending" || (fixed && delta === undefined)))
        summary.missing++;
      return { line, old, next, change, comparable, observed, fixed, regressed, delta } as const;
    });
  return { summary, rows };
}

// A review-only overlay. Rows absent from a partial export remain available
// from the baseline; the comparison still reports each omission explicitly.
export function reviewSnapshot(before: Snapshot, after?: Snapshot) {
  if (after && before.basis !== after.basis) throw new SnapshotConflict("plan");
  const rows = new Map(before.rows.map((row) => [row.line, { row, source: before, replaced: false }]));
  if (after)
    for (const row of after.rows) {
      if (rows.get(row.line)?.row.payload !== row.payload)
        rows.set(row.line, { row, source: after, replaced: true });
    }
  const current = [...rows.values()];
  const held = new Set(
    after
      ? compareSnapshots(before, after)
          .rows.filter(({ old, next, comparable }) => old && old.local !== "pass" && next && !comparable)
          .map(({ line }) => line)
      : [],
  );
  return {
    current,
    todo: current.filter(({ row }) => row.local !== "pass" || held.has(row.line)).map(({ row }) => row.line),
    judges: current.filter(({ row }) => row.judge).map(({ row }) => row.line),
    rescored: current.filter(({ row }) => row.rescore).map(({ row }) => row.line),
  };
}
