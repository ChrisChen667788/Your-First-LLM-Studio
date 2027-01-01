import {
  isRecord,
  readObject,
  type ServiceObject as Row,
} from "@/features/benchmark/portable-service-parser";
import { readAssertions } from "@/features/benchmark/portable-assertions";
import { readColumns } from "./adoption-sources-batch";
import {
  alias,
  cut,
  key,
  records,
  requireExport,
  thought,
  turn,
  type ExportTurn,
} from "./excerpt-source-core";
import { chatJSON, chatText } from "./excerpt-source-chat";
import { streamJSON } from "./excerpt-source-stream";

export type { ExportTurn } from "./excerpt-source-core";
const maxBytes = 1048576;

function studio(rows: Row[]): ExportTurn[] {
  return rows
    .filter((r) => r.kind !== "check")
    .map((r, i) => {
      requireExport(typeof r.response === "string" && typeof r.prompt === "string");
      const stopped = r.completion !== undefined && r.completion !== "complete";
      return turn(
        {
          kind: "chat",
          task: String(i + 1),
          attempt: "1",
          identity: key("studio", r.id),
          model: alias(r.resolvedModel),
          truncated: stopped,
          status: stopped ? "failed" : "normal",
        },
        r.response as string,
      );
    });
}

// Match the structure of buildTurnMarkdownLines. The heading and prompt can
// contain arbitrary text. Reject nested transcript boundaries instead of
// guessing which response a user intended to import.
function studioMarkdown(raw: string) {
  const turns: ExportTurn[] = [];
  // A markdown answer can itself have ## and ### headings. Only split at
  // headings followed by the exported turn's or session's metadata block.
  const sessions = raw
    .replace(/\r\n?/gu, "\n")
    .split(
      /^## [^\n]*\n\n- Session ID: [^\n]*\n- Updated: [^\n]*\n- Target: [^\n]*\n- Pinned: (?:yes|no)\n/mu,
    );
  const sections = sessions.flatMap((s, i) => {
    const rows = s.split(/^### (?=[^\n]*\n\n- Target: [^\n]*\n- Provider: [^\n]*\n- Model: [^\n]+)/mu);
    if (i) {
      const gap = rows.shift()?.trim();
      requireExport(!gap || gap === "_No turns captured._");
    }
    return rows;
  });
  const prefix = sections.shift()!;
  requireExport(!prefix.trim() || prefix.startsWith("# Agent Sessions Export"));
  for (const section of sections) {
    const parts = section.split(/^#### (Prompt|Response|Tool Runs|Retrieval)\s*$/mu);
    requireExport(
      parts[1] === "Prompt" &&
        parts[3] === "Response" &&
        !parts.slice(5).some((s, i) => !(i % 2) && (s === "Response" || s === "Prompt")),
    );
    const model = /^- Target: [^\n]*\n- Provider: [^\n]*\n- Model: ([^\n]+)$/mu.exec(parts[0]);
    requireExport(model && parts[4] !== undefined);
    requireExport(!/^- (?:Session ID|Provider):/mu.test(parts[4]));
    const text = parts[4].trim();
    turns.push(
      turn(
        { kind: "chat", task: String(turns.length + 1), attempt: "1", model: alias(model[1]) },
        text === "_No response captured._" ? "" : text,
      ),
    );
  }
  return turns;
}

function results(data: Row[], root?: Row) {
  const source: Row = root ?? { results: { version: 3, results: data } };
  const report = readAssertions(JSON.stringify(source));
  return report.rows.map((cell, n) => {
    const item = data[n],
      reply = isRecord(item.response) ? item.response : {};
    const failed = cell.invalidInput || cell.result === "error";
    const clipped = cut(reply) || (isRecord(reply.metadata) && cut(reply.metadata));
    return turn(
      {
        kind: "result",
        task: String(cell.test),
        attempt: String(cell.column),
        model: alias(reply.model),
        identity: key("result", source.evalId ?? item.evaluationId, item.id),
        status: failed ? "failed" : "normal",
        reasoningOnly: !failed && thought(reply),
        truncated: clipped,
      },
      failed ? "" : (cell.answer ?? ""),
    );
  });
}

// Unknown service-shaped data must not be offered verbatim as a business
// table. Apply this to nested objects too, including members after a good row.
const reserved =
  /^(?:__proto__|constructor|role|content|messages?|versions|system|instructions?|prompts?|input|output|tests?|testIdx|testCase|response|answers?|choices|results?|model|history|conversations|turns|text|attachments?|files?|tools?|tool_calls?|function_call|context|retrieval|documents?|reasoning(?:_content)?|thinking|thoughts?|metadata|grader|gradingResult|assertions?|expected|error|secret|api_key|token|authorization|password|private_key|credential|payload|headers|body)$/iu;
function business(v: unknown): boolean {
  if (Array.isArray(v)) return v.every(business);
  if (!isRecord(v)) return true;
  return Object.keys(v).every((k) => !reserved.test(k) && business(v[k]));
}

function structured(raw: string): ExportTurn[] {
  let data: Row[],
    single = false;
  if (raw.startsWith("[")) {
    const wrapper = readObject('{"rows":' + raw + "}");
    requireExport(Object.keys(wrapper).length === 1);
    data = records(wrapper.rows);
  } else {
    try {
      data = [readObject(raw)];
      single = true;
    } catch {
      data = raw
        .split(/\r?\n/)
        .filter((s) => s.trim())
        .map((s, n) => readObject(s, n + 1));
    }
  }
  requireExport(data.length && data.length <= 8192);
  const first = data[0];
  if (single && "turns" in first) return studio(records(first.turns));
  if (single && "sessions" in first) return studio(records(first.sessions).flatMap((s) => records(s.turns)));
  if (single && "results" in first) {
    const report = first.results;
    if (Array.isArray(report)) return results(records(report));
    requireExport(isRecord(report));
    return results(records(report.results), first);
  }
  if ("testIdx" in first) return results(data);
  if ("done" in first || first.type === "chat.start" || "choices" in first) return streamJSON(data);
  if (single && ("messages" in first || "chat" in first || "history" in first || "conversations" in first)) {
    const root = isRecord(first.chat) ? first.chat : first;
    if (isRecord(root.history)) return chatJSON(root, []);
    if (Array.isArray(root.conversations) && !("messages" in root)) {
      return chatJSON(
        root,
        records(root.conversations).map((r) => {
          requireExport(!("role" in r || "content" in r));
          return { ...r, role: r.from === "gpt" ? "assistant" : r.from, content: r.value };
        }),
      );
    }
    return chatJSON(root, records(root.messages));
  }
  if ("role" in first || "versions" in first) return chatJSON({ messages: data }, data);
  requireExport((single || raw.startsWith("[")) && data.every(business));
  return [turn({ kind: "plain", task: "1", attempt: "1" }, raw)];
}

function parse(raw: string) {
  if (/^data:[ \t]*(?:\{|\[DONE\])/mu.test(raw)) return streamJSON([], raw);
  if (/^(?:\{|\[\s*(?:[{\["\]\d-]|null|true|false))/u.test(raw)) return structured(raw);
  if (/^(?:# Agent Sessions Export|### )/u.test(raw) && /^#### (?:Prompt|Response)\s*$/mu.test(raw))
    return studioMarkdown(raw);
  const head = raw.split(/\r?\n/, 1)[0];
  if (/(^|,)"?testIdx"?(?:,|$)/.test(head)) {
    return readColumns(raw).rows.map((item) => {
      const label = / · (\d+) \/ (\d+)$/.exec(item.label ?? "");
      requireExport(label);
      return turn(
        { kind: "result", task: label[1], attempt: label[2], status: item.complete ? "normal" : "failed" },
        item.text,
      );
    });
  }
  if (/[,\t|]/u.test(head))
    requireExport(!head.split(/[,\t|]/u).some((s) => reserved.test(s.trim().replaceAll('"', ""))));
  return chatText(raw);
}

/** In-memory projection only. No filename, original question or grader output. */
export function readExport(input: string): { kind: ExportTurn["kind"]; turns: ExportTurn[] } {
  try {
    requireExport(
      input.length <= maxBytes &&
        new TextEncoder().encode(input).length <= maxBytes &&
        !/[\0\uFFFD\uD800-\uDFFF]/u.test(input) &&
        input.split(/\r\n?|\n/u, 8193).length <= 8192,
    );
    const raw = input.replace(/^\uFEFF/u, "").trim();
    requireExport(raw);
    const turns = parse(raw);
    requireExport(turns.length > 0 && turns.length <= 512);
    return { kind: turns[0].kind, turns };
  } catch {
    // Provider and JSON errors can contain private excerpts. Keep error codes generic.
    throw Error("input");
  }
}
