import { bag, equivalent, type Bag } from "./recheck-trace-core";
import { parseArguments } from "./tool-trace";
import { check, documentOf, id, objects, scope, type Document } from "./reconcile-adapter-core";
import type { EvidenceRow, Material } from "./reconcile-types";

type Form = "object" | "array" | "jsonl";
type Call = {
  tool: string;
  callId?: string;
  args: unknown;
  forms: Form[];
  ambiguous?: boolean;
  partial?: boolean;
};

function index(v: unknown) {
  check(typeof v === "number" && Number.isSafeInteger(v) && v >= 0);
  return v;
}
export function isPromptfoo(v: Bag) {
  return (
    (bag(v.results) && Array.isArray(v.results.results)) ||
    ("testIdx" in v && "promptIdx" in v && ("response" in v || "success" in v || "gradingResult" in v))
  );
}
function toolGrade(grade: Bag) {
  const components = objects(grade.componentResults ?? [], 512);
  const tools = [grade, ...components].filter(
    (r) =>
      bag(r.assertion) &&
      [
        "tool-call-f1",
        "is-valid-openai-tools-call",
        "is-valid-openai-function-call",
        "trajectory:tool-used",
        "trajectory:tool-args-match",
        "trajectory:tool-sequence",
      ].includes(String(r.assertion.type)),
  );
  if (tools.some((r) => r.pass === false)) return false;
  if (tools.length && tools.every((r) => r.pass === true)) return true;
}

function call(v: Bag, form: Form): Call | undefined {
  let name: unknown, callId: unknown, args: unknown;
  if (v.type === "function_call") {
    name = v.name;
    callId = v.call_id;
    args = v.arguments;
  } else if (v.type === "tool_use") {
    name = v.name;
    callId = v.id;
    args = v.input;
  } else if ((v.type === "function" || v.type == null) && bag(v.function)) {
    name = v.function.name;
    callId = v.id;
    args = v.function.arguments;
  } else return;
  const tool = id(name);
  check(tool);
  if (typeof args === "string") args = parseArguments(args) ?? args;
  return {
    tool,
    callId: id(callId),
    args,
    forms: [form],
    partial: v.status === "incomplete" || v.status === "in_progress",
  };
}

function decode(value: unknown): Call[] {
  if (value == null) return [];
  let rows: Bag[], form: Form;
  if (typeof value === "string") {
    // Promptfoo ResponsesProcessor serializes calls then joins them with
    // newlines. Do not search free text, prompts, variables or assertion code.
    if (!/^\s*[[{]/.test(value)) return [];
    let doc: Document;
    try {
      doc = documentOf(value.replace(/\r\n?/g, "\n"));
    } catch {
      // A failed test may return an arbitrary non-JSON answer such as
      // "[unknown]". Keep its grade and ignore the unparseable answer.
      return [];
    }
    check(doc.form !== "stream");
    rows = doc.rows;
    form = doc.form;
  } else if (Array.isArray(value)) {
    check(value.length <= 2048);
    rows = value.filter(bag);
    form = "array";
  } else if (bag(value)) {
    rows = [value];
    form = "object";
  } else return [];
  const out: Call[] = [];
  for (const row of rows) {
    if (row.role != null && row.role !== "assistant") continue;
    const nested = Array.isArray(row.tool_calls);
    for (const entry of nested ? objects(row.tool_calls) : [row]) {
      const candidate = call(entry, nested ? "array" : form);
      if (candidate) out.push(candidate);
    }
  }
  return out;
}

// Deduplicate views of the same invocation only *inside* one test result.
// Without an ID keep the multiplicity within each representation.
function calls(response: Bag) {
  const raw = bag(response.raw) ? response.raw : {};
  const values = [response.output, response.tool_calls, raw.output, raw.tool_calls];
  for (const choice of objects(raw.choices ?? [], 64))
    if (bag(choice.message)) values.push(choice.message.tool_calls);
  const result: Call[] = [];
  for (const value of values) {
    const used = new Set<Call>();
    for (const c of decode(value)) {
      check(result.length < 256);
      const existing = result.find(
        (e) =>
          e.callId === c.callId &&
          (!!c.callId || (!used.has(e) && e.tool === c.tool && equivalent(e.args, c.args))),
      );
      if (existing) {
        if (existing.tool !== c.tool || !equivalent(existing.args, c.args) || existing.partial !== c.partial) {
          existing.ambiguous = c.ambiguous = true;
          result.push(c);
        } else if (!existing.forms.includes(c.forms[0])) existing.forms.push(c.forms[0]);
      } else result.push(c);
      used.add(existing ?? c);
    }
  }
  return result;
}

export function promptfoo(doc: Document): Material {
  const rows: EvidenceRow[] = [];
  const traces = new Map<string, number>();
  let resultIndex = 0;
  for (const root of doc.rows) {
    const report = bag(root.results) ? root.results : undefined;
    if (report) check(report.version === 3);
    for (const row of report ? objects(report.results) : [root]) {
      resultIndex++;
      check(isPromptfoo(row));
      const response = bag(row.response) ? row.response : {};
      const grade = bag(row.gradingResult) ? row.gradingResult : {};
      const meta = bag(response.metadata) ? response.metadata : {};
      const rowMeta = bag(row.metadata) ? row.metadata : {};
      const provider = bag(row.provider) ? row.provider.id : row.provider;
      const identity = scope(row, response, meta);
      if (
        ["echo", "mock", "dummy"].includes(String(provider)) ||
        rowMeta.mock === true ||
        rowMeta.simulated === true
      )
        identity.origin = "mock";
      if (rowMeta.cached === true && identity.origin !== "mock") identity.origin = "cached";
      const passed =
        typeof row.success === "boolean" &&
        (grade.pass == null || grade.pass === row.success) &&
        (!row.success || !(row.failureReason || response.error))
          ? row.success
          : undefined;
      const base = {
        ...identity,
        line: doc.line(row),
        testIndex: index(row.testIdx),
        providerIndex: index(row.promptIdx),
        repeatIndex: row.repeatIndex == null ? undefined : index(row.repeatIndex),
        runId: id(root.evalId, row.evaluationId),
        passed,
        toolPassed: toolGrade(grade),
      };
      const found = calls(response);
      check(rows.length < 2048);
      if (!found.length) rows.push({ ...base, stage: "unknown", partial: true });
      if (base.traceId) {
        const existing = traces.get(base.traceId);
        traces.set(base.traceId, existing == null ? resultIndex : -1);
      }
      for (const c of found) {
        check(rows.length < 2048);
        rows.push({
          ...base,
          stage: c.partial ? "unknown" : "proposal",
          tool: c.tool,
          callId: c.callId,
          source: c.forms[0],
          representations: c.forms,
          ambiguous: c.ambiguous,
          partial: !!c.partial || !c.callId || !base.traceId,
        });
      }
    }
  }
  check(rows.length);
  for (const row of rows) if (row.traceId && traces.get(row.traceId) === -1) row.ambiguous = true;
  return { kind: "promptfoo", rows, partial: rows.some((r) => r.partial || r.ambiguous) };
}
