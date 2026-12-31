import { readAssertions } from "@/features/benchmark/portable-assertions";
import { isRecord, readObject, type ServiceObject } from "@/features/benchmark/portable-service-parser";
import { readPartitionFiles } from "@/features/benchmark/portable-partitions";
import { parseTable } from "@/features/benchmark/reconcile-table-read";
import type { Draft, Parsed } from "./adoption-sources-chat";
function check(condition: unknown): asserts condition {
  if (!condition) throw Error("input");
}
const integer = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
function identity(value: unknown) {
  return typeof value === "string" &&
    value.trim() === value &&
    value.length <= 256 &&
    !/[\p{Cc}\p{Cf}]/u.test(value)
    ? value
    : undefined;
}
// Only use an explicit single-model chat request in the same checked batch.
// Never accept an orphan, an ambiguous retry, or a vector/score/render row.
export async function readBatch(raw: string): Promise<Parsed> {
  const groups = await readPartitionFiles([new Blob([raw])]);
  check(groups?.length);
  const rows: Draft[] = [];
  let hidden = 0;
  for (const [index, { id, rows: entries, copies }] of groups.entries()) {
    hidden += copies;
    check(entries.length === 2 && !entries.some((e) => e.sensitive));
    const items = entries.map((e) => readObject(e.raw));
    const req = items.find((i) => i.url === "/v1/chat/completions" && i.method === "POST");
    const reply = items.find((i) => isRecord(i.response));
    check(req && reply && req !== reply && !req.response && !reply.url && !reply.error);
    const batch = identity(req.batch_id ?? req.batch);
    check(batch && batch === (reply.batch_id ?? reply.batch));
    for (const k of ["scope", "side", "round"]) check(req[k] === reply[k]);
    const body = req.body,
      response = reply.response;
    check(isRecord(body) && isRecord(response) && Array.isArray(body.messages) && body.messages.length);
    check(body.messages.some((v) => isRecord(v) && v.role === "user") && response.status_code === 200);
    const out = response.body;
    check(isRecord(out) && !out.error && Array.isArray(out.choices) && out.choices.length);
    check(identity(body.model) && body.model === out.model && (!out.object || out.object === "chat.completion"));
    if (body.n !== undefined) check(integer(body.n) && body.n === out.choices.length);
    const seen = new Set<number>();
    for (const candidate of out.choices) {
      check(
        isRecord(candidate) &&
          integer(candidate.index) &&
          !seen.has(candidate.index) &&
          candidate.index < out.choices.length,
      );
      seen.add(candidate.index);
      const m = candidate.message;
      check(isRecord(m) && m.role === "assistant");
      const text = typeof m.content === "string" ? m.content : "";
      const ok =
        !!text.trim() &&
        candidate.finish_reason === "stop" &&
        !m.refusal &&
        !m.function_call &&
        (!m.tool_calls || (Array.isArray(m.tool_calls) && !m.tool_calls.length)) &&
        !candidate.truncated;
      rows.push({
        origin: "vllm",
        turn: index + 1,
        label:
          "vLLM · " +
          id.slice(0, 48) +
          " · #" +
          candidate.index +
          " · " +
          (candidate.finish_reason === "stop" ? "stop" : candidate.finish_reason === "length" ? "length" : "—"),
        event: JSON.stringify(["vllm", batch, id]),
        text: ok ? text : "",
        complete: ok,
        stop: ok ? undefined : "interrupted",
      });
    }
  }
  return { kind: "vllm", rows, hidden };
}
// Project just the output cells into the same classifier used by the grading report.
export function readPrompt(data: ServiceObject[]): Parsed {
  const root =
    data.length === 1 && isRecord(data[0].results) ? data[0] : { results: { version: 3, results: data } };
  const report = readAssertions(JSON.stringify(root));
  const original = (root.results as ServiceObject).results as ServiceObject[];
  const rows: Draft[] = report.rows.map((row, i) => {
    const item = original[i];
    const provider = identity(row.columnLabel) ?? identity(item.provider) ?? "—";
    const id = identity(item.id);
    const run = identity(root.evalId ?? item.evaluationId);
    const valid = !row.invalidInput && !!row.answer && row.result !== "error";
    return {
      origin: "promptfoo",
      turn: row.source,
      label: "Promptfoo · " + provider.slice(0, 48) + " · " + row.test + " / " + row.column,
      text: valid ? row.answer! : "",
      complete: valid,
      stop: valid ? undefined : "error",
      grade: row.result === "assert" ? "fail" : row.result === "pass" ? "pass" : undefined,
      event: run && id ? JSON.stringify(["promptfoo", run, id]) : undefined,
    };
  });
  return { kind: "promptfoo", rows };
}
export function readColumns(raw: string) {
  // Generic private table parsing drops all prompt* columns. This one is
  // solely a numeric column index. Map its exact header, never the prompt.
  const header = raw.split(/\r?\n/, 1)[0];
  const columns = header.split(",").map((v) => v.trim().replace(/^"(.*)"$/, "$1"));
  check(columns.includes("promptIdx") && !columns.includes("columnIndex"));
  const table = parseTable(
    header.replace(/(^|,)"?promptIdx"?(?=,|$)/, "$1columnIndex") + raw.slice(header.length),
  );
  check(table.format === "csv" && table.rows.length > 0);
  const names = table.columns.map((c) => c.name);
  check(["testIdx", "columnIndex", "provider", "response.output"].every((k) => names.includes(k)));
  return readPrompt(
    table.rows.map((row) => {
      const get = (k: string) => row.cells[names.indexOf(k)]?.value;
      const index = (k: string) => {
        const value = get(k);
        check(value && /^(?:0|[1-9]\d*)$/.test(value));
        return Number(value);
      };
      return {
        testIdx: index("testIdx"),
        promptIdx: index("columnIndex"),
        provider: { id: get("provider") },
        success: get("success") === "true" ? true : get("success") === "false" ? false : undefined,
        failureReason: get("failureReason") ? index("failureReason") : undefined,
        error: get("error"),
        response: {
          output: get("response.output"),
          error: get("response.error"),
          finishReason: get("response.finishReason"),
        },
      };
    }),
  );
}
