import type { RecheckTrace } from "./recheck-types";
import { parseToolTrace } from "./tool-trace";
import {
  bag,
  body,
  consistent,
  identifier,
  kindOf,
  Problem,
  readFrames,
  requireTrace,
  visible,
  type Position,
  type Frame,
} from "./recheck-trace-core";
import { transcript } from "./recheck-trace-messages";
import { responses } from "./recheck-trace-responses";
import { lm } from "./recheck-trace-lm";

// The existing parser remains authoritative for Chat and Ollama. Enrich
// validated calls with locations without running a second grading pass.
function legacy(trace: RecheckTrace, raw: string, frames: Frame[], position: Position) {
  const parsed = parseToolTrace(raw);
  if (!parsed.ok) throw new Problem(parsed.problem);
  trace.kind = parsed.kind;
  const locations = new Map<number, { id?: string; line: number; argsLine?: number; endLine?: number }>();
  let text = "",
    finish: number | undefined;
  for (const { data: d, line } of frames) {
    trace.line = line;
    const choice = Array.isArray(d.choices) ? d.choices[0] : undefined;
    const message = choice?.message ?? choice?.delta ?? d.message;
    if (choice?.finish_reason != null) finish = line;
    if (!bag(message)) continue;
    text += body(message.content);
    if (!Array.isArray(message.tool_calls)) continue;
    for (const entry of message.tool_calls) {
      const streamed = parsed.kind === "sse";
      const index = streamed ? entry.index : locations.size;
      const start = streamed ? line : position(entry);
      const loc = locations.get(index) ?? { line: start };
      if (entry.id != null) loc.id = identifier(entry.id);
      if (!streamed) {
        loc.argsLine = bag(entry.function.arguments)
          ? position(entry.function.arguments)
          : position(entry.function);
        loc.endLine = loc.argsLine;
      } else {
        // A complete JSON object ends at the last non-space closing
        // brace of the already validated argument stream.
        const chunk = entry.function.arguments?.trimEnd();
        if (chunk) loc.argsLine = chunk.endsWith("}") ? line : undefined;
      }
      locations.set(index, loc);
    }
  }
  trace.calls = parsed.calls.map((call, i) => {
    const loc = locations.get(i);
    requireTrace(loc, "mixed");
    return { ...call, ...loc, message: 1, endLine: loc.endLine ?? finish, state: "missing" };
  });
  const answer = visible(text);
  trace.text = !!answer;
  requireTrace(trace.calls.length || trace.text, "incomplete");
  if (!trace.calls.length) trace.final = answer;
}
export function parseRecheck(raw: string): RecheckTrace {
  const trace: RecheckTrace = { kind: "unknown", line: 1, calls: [], text: false };
  try {
    requireTrace(raw.length <= 131072 && new TextEncoder().encode(raw).length <= 131072, "large");
    const input = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const { list, position, single, done, sse } = readFrames(input, trace);
    const last = trace.line;
    trace.kind = kindOf(list[0].data, single, sse);
    for (const { data: d, line } of list) {
      trace.line = line;
      requireTrace(
        d.format === undefined || (d.format === "studio.tool-messages.v1" && Array.isArray(d.messages)),
        "unsupported",
      );
      if (trace.kind !== "messages" || d.role !== "tool") requireTrace(d.error == null, "upstream");
      if (trace.kind === "messages")
        requireTrace(!("done" in d || "choices" in d || "message" in d || "output" in d), "mixed");
      if (trace.kind !== "messages" || Array.isArray(d.messages)) consistent(trace, d.model);
      if (trace.kind !== "lmstudio" && trace.kind !== "responses") requireTrace(d.type == null, "mixed");
      const envelopes = ["messages", "choices", "output", "message"].filter((key) => Object.hasOwn(d, key));
      requireTrace(envelopes.length <= 1, "mixed");
      if (d.object != null) {
        requireTrace(
          d.object === "response" || d.object === "chat.completion" || d.object === "chat.completion.chunk",
          "unsupported",
        );
        requireTrace(
          d.object === "response" ? trace.kind === "responses" : trace.kind === "chat" || trace.kind === "sse",
          "mixed",
        );
      }
    }
    trace.line = last;
    switch (trace.kind) {
      case "messages":
        requireTrace(!sse, "mixed");
        transcript(trace, list, position);
        break;
      case "responses":
        responses(trace, list, position);
        break;
      case "lmstudio":
        requireTrace(!done, "mixed");
        lm(trace, list, position);
        break;
      case "unknown":
        throw new Problem("unsupported");
      default:
        legacy(trace, input, list, position);
    }
    trace.line = last;
    return trace;
  } catch (e) {
    return {
      kind: trace.kind,
      line: trace.line,
      calls: [],
      text: false,
      problem: e instanceof Problem ? e.issue : "invalid",
    };
  }
}
