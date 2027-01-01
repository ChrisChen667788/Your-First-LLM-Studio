import { z } from "zod";
import { readAssertions } from "@/features/benchmark/portable-assertions";
import { isRecord, readObject, type ServiceObject } from "@/features/benchmark/portable-service-parser";
import { sourceDigest, readSources } from "./adoption-sources";
import { visible } from "./adoption-sources-chat";

export const originOwners = ["unknown", "planned", "other", "human"] as const;
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const grade = z.strictObject({ score: z.number().min(0).max(1), pass: z.boolean() });
export const originSchema = z.strictObject({
  owner: z.enum(originOwners),
  source: z
    .strictObject({
      stamp: digest,
      position: z.int().min(1).max(512),
      status: z.enum(["complete", "retry", "late"]),
      usedLate: z.literal(true).optional(),
      original: grade.optional(),
      adjusted: grade.optional(),
    })
    .refine((s) => (!s.adjusted || !!s.original) && (s.status === "late") === !!s.usedLate)
    .optional(),
});
export type OriginState = z.infer<typeof originSchema>;
type Score = z.infer<typeof grade>;
type Mark = { key: string; test: number; column: number; score: Score };
type Status = "complete" | "late" | "retry" | "cancelled" | "partial";
type RawAttempt = {
  text: string;
  fileModel?: string;
  model?: string;
  instance?: string;
  template?: string;
  status: Status;
  request?: string;
  batch?: string;
  candidate?: number;
  attempt?: number;
  mark?: Mark;
  unverifiedScore?: true;
};
export type OriginAttempt = Omit<RawAttempt, "request" | "batch"> & {
  segment: number;
  position: number;
  stamp: string;
  batch?: number;
  request?: number;
  ambiguous: boolean;
};
function check(v: unknown): asserts v {
  if (!v) throw Error("origin");
}
const atom = (v: unknown) =>
  typeof v === "string" && v.length <= 160 && v.trim() === v && v && !/[\p{Cc}\p{Cf}]/u.test(v)
    ? v
    : undefined;
const index = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : undefined);
function label(v: unknown) {
  const name = atom(v);
  // Only expose plain labels. Full templates and local paths do not belong here.
  return name &&
    /^[\p{L}\p{N}._@-][\p{L}\p{N}_.@/:+ -]*$/u.test(name) &&
    !/(?:^|\/)\.\.(?:\/|$)|:\/|^(?:sk-|ghp_|bearer )/i.test(name)
    ? name
    : undefined;
}
function status(m: ServiceObject, text: string): Status {
  const state = m.status,
    reason = m.finish_reason ?? m.done_reason;
  if (
    m.cancelled === true ||
    m.canceled === true ||
    [state, reason].some((v) => v === "cancelled" || v === "canceled")
  )
    return "cancelled";
  if (
    !text ||
    m.error ||
    (m.tool_calls && (!Array.isArray(m.tool_calls) || m.tool_calls.length > 0)) ||
    m.function_call ||
    m.refusal ||
    m.truncated ||
    m.done === false ||
    (reason != null && (typeof reason !== "string" || !["stop", "end_turn", "completed"].includes(reason))) ||
    (state != null &&
      (typeof state !== "string" ||
        !["complete", "completed", "late", "regenerated", "retry", "done", "success"].includes(state)))
  )
    return "partial";
  if (m.late === true || state === "late") return "late";
  if (m.regenerated === true || state === "regenerated" || state === "retry") return "retry";
  return "complete";
}
function messageRows(messages: unknown[], fileModel?: string): RawAttempt[] {
  const rows: RawAttempt[] = [];
  for (const m of messages) {
    check(isRecord(m));
    if (m.role !== "assistant") continue;
    const text = typeof m.content === "string" ? visible(m.content).text : "";
    const state = status(m, text);
    rows.push({
      fileModel,
      model: label(m.model),
      instance: label(m.instance_id),
      template: label(m.template_id),
      text: state === "cancelled" || state === "partial" ? "" : text,
      status: state,
      request: atom(m.request_id),
      batch: atom(m.batch_id),
      candidate: index(m.index),
      attempt: index(m.attempt),
    });
  }
  return rows;
}
function unpack(raw: string): ServiceObject[] {
  try {
    const obj = readObject('{"input":' + raw + "}");
    const rows = Array.isArray(obj.input) ? obj.input : [obj.input];
    check(Object.keys(obj).length === 1 && rows.length && rows.every(isRecord));
    return rows;
  } catch {
    return raw
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((s) => readObject(s));
  }
}
async function promptRows(root: ServiceObject): Promise<RawAttempt[]> {
  const report = readAssertions(JSON.stringify(root));
  const records = (root.results as ServiceObject).results as ServiceObject[];
  return Promise.all(
    report.rows.map(async (row, i) => {
      const item = records[i],
        response = isRecord(item.response) ? item.response : {};
      const grading = isRecord(item.gradingResult) ? item.gradingResult : {};
      const meta = isRecord(item.metadata) ? item.metadata : {};
      const evalId = atom(root.evalId ?? item.evaluationId);
      const rubric = atom(item.rubricVersion ?? meta.rubricVersion ?? root.rubricVersion);
      const id = atom(item.id);
      const text = row.answer && !row.invalidInput ? visible(row.answer).text : "";
      // Promptfoo may store assertion feedback in row.error. The shared
      // classifier has already excluded transport and provider failures.
      const state = status(row.result === "assert" ? { ...item, error: undefined } : item, text);
      const pass = row.result === "pass";
      const value = grade.safeParse({ score: item.score ?? grading.score, pass });
      // A report-wide pass count or its v3 file format is never a rubric version.
      let mark: Mark | undefined;
      if (
        text &&
        state === "complete" &&
        id &&
        rubric &&
        evalId &&
        (row.result === "pass" || row.result === "assert") &&
        value.success &&
        [root.evalId, item.evaluationId].every((v) => v === undefined || v === evalId) &&
        [root.rubricVersion, item.rubricVersion, meta.rubricVersion].every(
          (v) => v === undefined || v === rubric,
        ) &&
        [item.score, grading.score].every((v) => v === undefined || v === value.data.score) &&
        [item.success, grading.pass].every((v) => v === undefined || v === pass)
      ) {
        const provider = isRecord(item.provider) ? item.provider.id : item.provider;
        const key = await sourceDigest(
          JSON.stringify([
            evalId,
            id,
            row.test,
            row.column,
            rubric,
            provider,
            response.model,
            item.promptId,
            item.custom_id,
            item.batch_id,
            item.batch,
            item.scope,
            item.side,
            item.round,
            row.answer,
          ]),
        );
        mark = { key, test: row.test, column: row.column, score: value.data };
      }
      return {
        text: state === "partial" || state === "cancelled" ? "" : text,
        mark,
        unverifiedScore: mark ? undefined : (true as const),
        model: label(response.model),
        request: id,
        batch: evalId,
        candidate: row.column,
        status: state,
      };
    }),
  );
}
function fileHeader(raw: string) {
  const lines = raw.split(/\r?\n/, 18);
  const labels: string[] = [];
  for (const [i, line] of lines.entries()) {
    if (
      /^(?:#{1,6}\s+|\*\*)?(?:user|assistant|system|tool|attachment|附件|用户|用戶|助手|助理|アシスタント|ユーザー|사용자|어시스턴트)(?:[\s:：*]|$)|[<\[]/iu.test(
        line.trim(),
      )
    )
      break;
    const found = /^(?:\*\*)?model(?:\*\*)?:\s*(?:\*\*)?(.{1,160})$/iu.exec(line);
    if (found) labels.push(found[1]);
    if (line.trim() === "---" && i !== 0) break;
  }
  return labels.length === 1 ? label(labels[0]) : undefined;
}
async function readOne(raw: string, fromFile: boolean): Promise<RawAttempt[]> {
  const objects = /^(?:\{|\[\s*\{)/.test(raw) ? unpack(raw) : [];
  const first = objects[0];
  if (first && objects.length === 1 && Array.isArray(first.messages))
    return messageRows(first.messages, label(first.model));
  if (first && first.role) return messageRows(objects);
  if (first && objects.length === 1 && isRecord(first.results)) return promptRows(first);
  const report = await readSources(raw);
  check(!fromFile || report.kind !== "manual");
  const header = report.kind === "lm" ? fileHeader(raw) : undefined;
  // Match paired batch rows by the existing parser's full event identity, never a cropped label.
  const batch = new Map<string, ServiceObject>();
  if (report.kind === "vllm") {
    for (const o of objects)
      if (isRecord(o.response)) {
        const key = await sourceDigest(
          JSON.stringify(["vllm", o.batch_id ?? o.batch, o.custom_id ?? o.request_id]),
        );
        batch.set(key, o);
      }
  }
  const order = new Map<string, number>();
  return report.rows.map((r) => {
    const record = r.event ? batch.get(r.event) : undefined;
    const body =
      record && isRecord(record.response) && isRecord(record.response.body)
        ? record.response.body
        : undefined;
    const position = order.get(r.event ?? "") ?? 0;
    if (r.event) order.set(r.event, position + 1);
    const candidate = body && Array.isArray(body.choices) ? body.choices[position] : undefined;
    const source = record ?? (report.kind === "ollama" ? objects.at(-1) : undefined);
    const flag = source ? status(source, r.text) : "complete";
    const state = !r.complete || r.edit ? "partial" : flag;
    return {
      fileModel: header,
      model: label(body?.model ?? source?.model),
      text: state === "partial" || state === "cancelled" ? "" : r.text,
      status: state,
      candidate: isRecord(candidate) ? index(candidate.index) : undefined,
      request: atom(source?.custom_id ?? source?.request_id),
      batch: atom(source?.batch_id ?? source?.batch),
    };
  });
}

export async function readOriginFiles(inputs: string[], fromFile = true): Promise<OriginAttempt[]> {
  check(
    inputs.length > 0 &&
      inputs.length <= 2 &&
      inputs.reduce((n, v) => n + new TextEncoder().encode(v).length, 0) <= 1048576,
  );
  const docs = inputs.map((raw) => raw.trim());
  check(docs.every((v) => v && !/[\0\uFFFD]/.test(v) && v.split("\n").length <= 8192));
  let all: RawAttempt[][] = [];
  try {
    all = await Promise.all(docs.map((raw) => readOne(raw, fromFile)));
  } catch {
    // A vLLM request and its response may arrive as separate JSONL files.
    check(docs.length === 2 && docs.every((v) => v.startsWith("{")));
    const pair = docs.join("\n");
    check((await readSources(pair)).kind === "vllm");
    all = [await readOne(pair, true)];
  }
  const count = all.reduce((n, r) => n + r.length, 0);
  check(count > 0 && count <= 512);
  const fingerprint = await sourceDigest(JSON.stringify(docs));
  const rows: OriginAttempt[] = [];
  const batches = new Map<string, number>(),
    requests = new Map<string, number>();
  const number = (map: Map<string, number>, key?: string) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, map.size + 1);
    return map.get(key);
  };
  let segment = 0;
  for (const file of all) {
    let previous: string | undefined;
    const cancelled = new Set<string>();
    for (const { request, batch, ...row } of file) {
      // A completed answer to the same cancelled attempt still needs the
      // user's explicit acknowledgement, even without a late marker.
      if (request) {
        const key = JSON.stringify([batch, request, row.attempt]);
        if (row.status === "cancelled") cancelled.add(key);
        if (cancelled.has(key) && row.status === "complete") row.status = "late";
      }
      const config = JSON.stringify([row.model, row.instance, row.template, batch]);
      if (!row.model || config !== previous) segment++;
      previous = config;
      const position = rows.length + 1;
      rows.push({
        ...row,
        segment,
        position,
        request: number(requests, request),
        batch: number(batches, batch),
        ambiguous: false,
        stamp: await sourceDigest(fingerprint + "#" + position),
      });
    }
  }
  for (const row of rows)
    row.ambiguous =
      !!row.request &&
      rows.some(
        (r) =>
          r !== row &&
          r.request === row.request &&
          (!r.batch || r.batch !== row.batch || (r.candidate === row.candidate && r.attempt === row.attempt)),
      );
  return rows;
}
export function compareGrades(before: OriginAttempt[], after: OriginAttempt[]) {
  const marks = (rows: OriginAttempt[]) => {
    const list = rows.map((r) => r.mark);
    check(list.length > 0 && list.every((m): m is Mark => !!m));
    check(new Set(list.map((m) => m.key)).size === list.length);
    check(new Set(list.map((m) => m.test + "/" + m.column)).size === list.length);
    return list;
  };
  const base = marks(before),
    next = marks(after);
  check(base.length === next.length);
  const adjusted = new Map(next.map((m) => [m.key, m.score]));
  check(base.every((m) => adjusted.has(m.key)));
  const summarize = (list: Mark[]) => ({
    mean: list.reduce((sum, m) => sum + m.score.score, 0) / list.length,
    passed: list.filter((m) => m.score.pass).length,
  });
  return { before: summarize(base), after: summarize(next), adjusted };
}
export function decideOrigin(
  owner: OriginState["owner"],
  pick?: OriginAttempt,
  usedLate = false,
  comparison?: ReturnType<typeof compareGrades>,
  previous?: OriginState,
): OriginState {
  if (!pick) return originSchema.parse({ owner });
  check(
    pick.text &&
      pick.status !== "partial" &&
      pick.status !== "cancelled" &&
      (pick.status !== "late" || usedLate),
  );
  const prior = previous?.source;
  const adjusted =
    pick.mark &&
    (comparison
      ? comparison.adjusted.get(pick.mark.key)
      : prior?.stamp === pick.stamp
        ? prior.adjusted
        : undefined);
  check(!comparison || adjusted);
  return originSchema.parse({
    owner,
    source: {
      position: pick.position,
      stamp: pick.stamp,
      status: pick.status,
      usedLate: pick.status === "late" ? true : undefined,
      original: pick.mark?.score,
      adjusted,
    },
  });
}
