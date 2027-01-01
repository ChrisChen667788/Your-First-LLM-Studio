import { isRecord, type ServiceObject as Dict } from "@/features/benchmark/portable-service-parser";
import { readOllama, visible } from "./adoption-sources-chat";
import { readOriginFiles } from "./revision-origin";
import {
  atom,
  attemptStatus,
  checkInput,
  fragments,
  manualRun,
  parseRows,
  record,
  type Engine,
  type Run,
  type BasisGrade,
} from "./basis-input";

const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const txt = (v: unknown) => (typeof v === "string" ? v.trim() : "");
function content(v: unknown): string {
  if (typeof v === "string") return visible(v).text;
  if (Array.isArray(v))
    return v
      .map((x) =>
        isRecord(x) && x.type === "output_text"
          ? txt(x.text)
          : isRecord(x) && x.type === "message"
            ? content(x.content)
            : "",
      )
      .filter(Boolean)
      .join("\n");
  if (!isRecord(v)) return "";
  return content(v.message ?? v.content ?? v.response ?? v.output_text ?? v.output);
}
function ids(x: Dict) {
  return {
    request: atom(x.custom_id ?? x.request_id ?? x.predictionId ?? x.requestId),
    batch: atom(x.batch_id ?? x.batch),
    attempt: atom(x.attempt),
    candidate: atom(x.candidate ?? x.index),
  };
}
function offScope(row: Run, parts: Dict[]) {
  return parts.some((part) => {
    const id = ids(part);
    return (["request", "batch", "attempt", "candidate"] as const).some((k) => id[k] && id[k] !== row[k]);
  });
}
function settings(b: Dict) {
  const o = record(b.options);
  const keys = [
    "temperature",
    "seed",
    "top_k",
    "top_p",
    "min_p",
    "repeat_penalty",
    "num_ctx",
    "frequency_penalty",
    "presence_penalty",
    "reasoning_effort",
    "think",
    "stop",
    "response_format",
    "format",
  ];
  const pairs = keys.flatMap((k) => (b[k] != null || o[k] != null ? [[k, b[k] ?? o[k]]] : []));
  return pairs.length ? atom(JSON.stringify(Object.fromEntries(pairs))) : "";
}
function make(
  engine: Engine,
  base: Dict,
  request: Dict,
  actual: unknown,
  reply: Dict,
  protocol: string,
): Run {
  const row = { ...manualRun(), engine, ...ids(base), protocol };
  const fact = fragments(actual);
  const desired = fragments(request);
  row.requested = desired.segments;
  row.segments = fact.segments;
  row.media = fact.media.length ? fact.media : desired.media;
  if (fact.opaque) row.warnings.push("opaque");
  if (row.segments.length === 0) row.warnings.push("preview");
  if ([...row.segments, ...row.requested].some((s) => /\{\{[\s\S]*?\}\}|\$\{[^}]*\}/u.test(s)))
    row.warnings.push("template");
  if (base.cached === true || reply.cached === true) row.warnings.push("cached");
  row.answer = content(reply);
  const states = [base, reply, record(reply.message)].map((part) => attemptStatus(part, row.answer));
  row.status =
    (["cancelled", "partial", "superseded", "late", "retry"] as const).find((k) => states.includes(k)) ??
    "complete";
  if (row.status === "partial" || row.status === "cancelled") row.answer = "";
  row.artifact = atom(base.digest ?? base.artifact ?? reply.digest);
  row.budget = atom(
    request.max_tokens ??
      request.max_output_tokens ??
      request.max_completion_tokens ??
      record(request.options).num_predict,
  );
  row.settings = settings(request);
  row.original = JSON.stringify([
    atom(request.model),
    atom(reply.model),
    request.messages ?? request.input ?? request.prompt,
    actual,
  ]);
  return row;
}
function unique(input: Dict[]) {
  checkInput(input.length <= 1);
  return input[0];
}
function clearConflicts(all: Run[]) {
  checkInput(all.length && all.length <= 512);
  const cancelled = new Set<string>();
  const keys = new Map<string, Run>();
  let chars = 0;
  for (const row of all) {
    chars += JSON.stringify(row).length;
    checkInput(chars < 4194304);
    if (!row.request) continue;
    const family = JSON.stringify([row.batch, row.request, row.attempt]);
    if (row.status === "cancelled") cancelled.add(family);
    if (cancelled.has(family) && row.status === "complete") row.status = "late";
    if (row.status === "cancelled" || row.status === "partial") continue;
    const key = family + "#" + row.candidate,
      other = keys.get(key);
    if (other) {
      other.warnings.push("ambiguous");
      row.warnings.push("ambiguous");
    }
    keys.set(key, row);
  }
  return all;
}

function lmStudio(list: Dict[]) {
  const logs = list.map((x) => (isRecord(x.data) ? x.data : x));
  const outputs = logs.filter((x) => x.type === "llm.prediction.output");
  const rows: Run[] = [];
  for (const x of logs) {
    if (x.type === "llm.prediction.output") continue;
    if (x.type === "llm.prediction.input") {
      const data = ids(x);
      const match = data.request
        ? outputs.filter((out) => {
            const id = ids(out);
            return (
              data.request === id.request &&
              data.batch === id.batch &&
              data.attempt === id.attempt &&
              data.candidate === id.candidate
            );
          })
        : [];
      const out = unique(match);
      const linked =
        out &&
        logs.indexOf(out) > logs.indexOf(x) &&
        (!x.modelIdentifier || x.modelIdentifier === out.modelIdentifier);
      const row = make("lmstudio", x, record(x.input), x.input, out ?? {}, "lms");
      if (!linked || !row.answer || row.answer === "Finished streaming response.")
        row.warnings.push("unbound");
      row.rendered = [txt(x.input)].filter(Boolean);
      rows.push(row);
      continue;
    }
    if (Array.isArray(x.messages) && !x.actual && !x.response) {
      const messages = x.messages;
      const turns = messages.filter((v) => isRecord(v) && v.role === "assistant");
      checkInput(turns.length <= 512);
      for (const m of turns) {
        const row = make("lmstudio", m, {}, undefined, m, "chat");
        row.warnings.push("unbound");
        rows.push(row);
      }
      continue;
    }
    if (!x.request && !x.actual && !x.response && !x.rendered) continue;
    const req = record(x.request),
      response = record(x.response);
    const actual = x.actual ?? x.received;
    const row = make("lmstudio", x, req, actual, response, "chat");
    row.retrieval = arr(x.retrieval ?? x.chunks).flatMap((v) => {
      if (isRecord(v) && v.role && !["document", "retrieval", "user"].includes(String(v.role))) return [];
      const s = txt(v) || txt(record(v).text ?? record(v).content);
      return s ? [s] : [];
    });
    row.rendered = fragments(x.rendered).segments;
    if (
      !row.request ||
      !row.answer ||
      (req.model && response.model && req.model !== response.model) ||
      offScope(row, [req, record(actual), response])
    )
      row.warnings.push("unbound");
    rows.push(row);
  }
  return rows;
}

function snapshot(data: unknown, model: string) {
  const item = arr(record(data).models).filter((x) => isRecord(x) && (x.name === model || x.model === model));
  if (!model || item.length !== 1) return;
  const r = item[0];
  const digest = atom(r.digest)
      .replace(/^sha256:/, "")
      .toLowerCase(),
    window = r.context_length;
  if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(window) || window < 1) return;
  return { digest, window, instance: atom(r.instance_id ?? r.loaded_at) };
}
function ollama(list: Dict[]) {
  const before = list.filter((x) => Array.isArray(x.models));
  const requests = list.filter((x) => (x.messages || x.prompt) && x.done === undefined);
  const native = before.length === 2 && requests.length === 1;
  if (native) {
    const response = list.filter((x) => typeof x.done === "boolean");
    checkInput(
      list.indexOf(before[0]) < list.indexOf(requests[0]) &&
        list.indexOf(requests[0]) < list.indexOf(response[0]) &&
        list.indexOf(response.at(-1)!) < list.indexOf(before[1]),
    );
    checkInput(response.every((v) => v.model === requests[0].model));
    const stream = response.length > 1 ? readOllama(response).rows[0] : undefined;
    list = [
      {
        ...ids(requests[0]),
        request_id: ids(requests[0]).request,
        before: before[0],
        after: before[1],
        request: requests[0],
        response: stream
          ? {
              ...response.at(-1),
              message: { role: "assistant", content: stream.text },
              truncated: !stream.complete,
            }
          : response.at(-1),
      },
    ];
  }
  return list.map((x) => {
    const r = record(x.request);
    const reply = record(x.response);
    checkInput(x.request || x.before || x.after);
    const actual = x.actual ?? x.received;
    const row = make("ollama", x, r, actual, reply, "ollama");
    const model = atom(r.model);
    const a = snapshot(x.before, model),
      b = snapshot(x.after, model);
    if (!a || !b) row.warnings.push("snapshots");
    else {
      row.artifact = a.digest;
      if (
        a.digest !== b.digest ||
        (x.digest &&
          atom(x.digest)
            .replace(/^sha256:/, "")
            .toLowerCase() !== a.digest) ||
        a.window !== b.window ||
        model !== reply.model ||
        a.instance !== b.instance
      )
        row.warnings.push("drift");
      if (
        x.reloaded ||
        (reply.load_duration &&
          typeof reply.load_duration === "number" &&
          reply.load_duration > 0 &&
          !a.instance &&
          !x.same_instance)
      )
        row.warnings.push("reload");
      row.settings = atom(JSON.stringify({ ...JSON.parse(row.settings || "{}"), context_length: a.window }));
    }
    if (!row.request || reply.done !== true || offScope(row, [r, reply, record(actual)]))
      row.warnings.push("unbound");
    if (row.segments.length && row.requested.some((s) => !row.segments.includes(s)))
      row.warnings.push("shorter");
    else if (!row.segments.length && reply.prompt_eval_count != null) row.warnings.push("length");
    return row;
  });
}

function vllm(list: Dict[]) {
  const groups = new Map<
    string,
    { request?: Dict; response?: Dict; render?: Dict; actual?: Dict; scope: Dict }
  >();
  for (const row of list) {
    const id = ids(row);
    checkInput(id.batch && id.request);
    const key = JSON.stringify([id.batch, id.request, id.attempt, id.candidate]);
    const g = groups.get(key) ?? { scope: row };
    const stage = row.stage ?? row.type;
    const set = (k: "request" | "render" | "actual" | "response", v: unknown) => {
      checkInput(!g[k] && isRecord(v));
      g[k] = v;
    };
    if (row.request) set("request", row.request);
    if (row.render) set("render", row.render);
    if (row.actual) set("actual", row.actual);
    if (row.response) set("response", row.response);
    if (row.body)
      set(
        stage === "render" || txt(row.url).endsWith("/render")
          ? "render"
          : stage === "actual"
            ? "actual"
            : stage === "response"
              ? "response"
              : "request",
        row.body,
      );
    groups.set(key, g);
  }
  const out: Run[] = [];
  for (const { request, render, actual, response, scope } of groups.values()) {
    const body = record(response?.body ?? response);
    const req = request ?? {};
    const rendered = fragments(render);
    const choice = arr(body.choices);
    checkInput(choice.length <= 128);
    const replies = choice.length ? choice : [body];
    const entryId = ids(scope);
    for (const pick of replies) {
      checkInput(isRecord(pick));
      const row = make("vllm", scope, req, actual ?? render, pick, txt(scope.url) || "vllm");
      row.rendered = rendered.segments;
      row.candidate = atom(pick.index ?? entryId.candidate);
      if (
        !actual &&
        (!response ||
          !request ||
          !choice.length ||
          JSON.stringify(rendered) !== JSON.stringify(fragments(req)))
      )
        row.warnings.push("preview");
      if (
        !request ||
        !response ||
        !row.attempt ||
        !row.candidate ||
        !row.answer ||
        response.error ||
        body.error ||
        (response.status_code !== undefined && response.status_code !== 200) ||
        (entryId.candidate && row.candidate !== entryId.candidate) ||
        body.model !== req.model ||
        !req.model ||
        !render ||
        (choice.length && !pick.finish_reason) ||
        offScope(row, [req, record(render), record(actual), body])
      )
        row.warnings.push("unbound");
      out.push(row);
    }
  }
  return out;
}

function gradeInfo(root: Dict, item: Dict): BasisGrade {
  const g = record(item.gradingResult),
    meta = record(item.metadata);
  const judge = atom(record(g.provider).id ?? g.provider ?? item.grader ?? meta.grader);
  const rubric = atom(item.rubricVersion ?? meta.rubricVersion ?? root.rubricVersion);
  const providers = [record(item.provider).id, item.provider, record(item.response).model]
    .map(atom)
    .filter(Boolean);
  const explicit =
    g.manual === true ||
    item.manual === true ||
    meta.manual === true ||
    g.assertion === "manual" ||
    record(g.assertion).type === "manual";
  const kind = explicit
    ? "manual"
    : !judge || !rubric || !providers.length || g.fallback || meta.fallback
      ? "unknown"
      : providers.includes(judge)
        ? "self"
        : "specified";
  const conflict =
    (g.score != null && item.score != null && g.score !== item.score) ||
    (g.pass != null && item.success != null && g.pass !== item.success);
  const value = g.score ?? item.score;
  return {
    kind,
    judge,
    rubric,
    score: !conflict && typeof value === "number" && value >= 0 && value <= 1 ? value : undefined,
    pass: conflict
      ? undefined
      : typeof g.pass === "boolean"
        ? g.pass
        : typeof item.success === "boolean"
          ? item.success
          : undefined,
  };
}
async function promptfoo(list: Dict[]) {
  checkInput(list.length === 1);
  const root = list[0],
    items = arr(record(root.results).results);
  checkInput(items.length > 0 && items.length <= 512);
  const attempts = await readOriginFiles([JSON.stringify(root)]);
  return attempts.map((pick, n) => {
    const item = items[n];
    const provider = record(item.provider);
    const raw = item.renderedPrompt ?? record(item.prompt).raw ?? item.prompt;
    const actual = item.actualRequest ?? item.request;
    const req = record(record(actual).body ?? actual);
    const protocol = atom(item.protocol ?? record(actual).url ?? provider.protocol);
    const base = {
      ...item,
      request_id: item.id,
      batch_id: root.evalId ?? item.evaluationId,
      candidate: item.promptIdx,
    };
    const row = make("promptfoo", base, req, record(actual).body ?? actual, { output: pick.text }, protocol);
    row.status = pick.status;
    row.answer = pick.text;
    row.grade = gradeInfo(root, item);
    row.rendered = fragments(raw).segments;
    row.original = JSON.stringify([
      item.testIdx,
      item.promptIdx,
      atom(provider.id ?? item.provider),
      atom(record(item.response).model),
      item.promptId,
      actual ?? raw,
    ]);
    if (
      !actual ||
      !protocol ||
      !row.batch ||
      !row.request ||
      !row.answer ||
      !row.attempt ||
      (item.evaluationId && item.evaluationId !== row.batch)
    )
      row.warnings.push("unbound");
    if (record(item.response).cached) row.warnings.push("cached");
    return row;
  });
}
export function regrade(before: Run, after: Run[]): BasisGrade {
  checkInput(
    before.engine === "promptfoo" &&
      before.request &&
      before.batch &&
      before.answer &&
      before.grade &&
      !before.warnings.includes("ambiguous"),
  );
  const keys = [
    "batch",
    "request",
    "attempt",
    "candidate",
    "protocol",
    "answer",
    "original",
    "artifact",
    "settings",
    "budget",
  ] as const;
  const rows = after.filter((r) => r.engine === "promptfoo" && keys.every((k) => r[k] === before[k]));
  const next = rows[0];
  checkInput(
    rows.length === 1 &&
      next.grade &&
      !next.warnings.includes("ambiguous") &&
      next.grade.rubric &&
      next.grade.score !== undefined &&
      next.grade.pass !== undefined,
  );
  return next.grade;
}
export async function readBasisInput(raw: string, engine: Exclude<Engine, "manual">) {
  const rows = parseRows(raw);
  const runs =
    engine === "promptfoo"
      ? await promptfoo(rows)
      : engine === "lmstudio"
        ? lmStudio(rows)
        : engine === "ollama"
          ? ollama(rows)
          : vllm(rows);
  return clearConflicts(runs);
}
