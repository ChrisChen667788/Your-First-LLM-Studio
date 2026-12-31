import type { RecheckTrace } from "./recheck-types";
import { lmStream } from "./portable-stream-lm";
import { failed } from "./recheck-trace-messages";
import {
  args,
  bag,
  consistent,
  equivalent,
  identifier,
  name,
  Problem,
  requireTrace,
  resultValue,
  visible,
  type Frame,
  type Bag,
  type Position,
} from "./recheck-trace-core";

function output(trace: RecheckTrace, root: Bag, position: Position, streamed: boolean) {
  consistent(trace, root.model_instance_id);
  requireTrace(trace.model && Array.isArray(root.output), "unsupported");
  requireTrace(root.error == null, "upstream");
  requireTrace(root.status == null || root.status === "completed" || root.status === "complete", "incomplete");
  const end = root.stop_reason ?? root.finish_reason;
  requireTrace(end == null || end === "stop" || end === "eos", "incomplete");
  let index = 0;
  for (const [i, item] of root.output.entries()) {
    requireTrace(bag(item), "unsupported");
    if (!streamed) trace.line = position(item);
    if (item.type === "reasoning") continue;
    if (item.type === "message") {
      requireTrace(typeof item.content === "string", "unsupported");
      trace.final = visible(item.content);
      trace.text ||= !!trace.final;
      continue;
    }
    if (item.type === "invalid_tool_call" || item.error != null) throw new Problem("upstream");
    requireTrace(item.type === "tool_call", "unsupported");
    trace.final = undefined;
    const tool = name(item.tool);
    requireTrace(index < 32, "large");
    if (streamed) {
      const call = trace.calls[index++];
      requireTrace(tool === call?.name, "mixed");
      if (item.arguments !== undefined) requireTrace(equivalent(item.arguments, call.args), "mixed");
      if (item.output !== undefined) requireTrace(equivalent(resultValue(item.output), call.result), "mixed");
      call.message = i + 1;
      call.resultMessage = i + 1;
    } else {
      requireTrace(item.arguments !== undefined, "incomplete");
      const result = resultValue(item.output),
        has = item.output !== undefined;
      trace.calls.push({
        name: tool,
        args: args(item.arguments),
        line: trace.line,
        message: i + 1,
        argsLine: trace.line,
        endLine: trace.line,
        result,
        state: !has ? "missing" : failed(item, result) ? "failed" : "returned",
        resultLine: has ? trace.line : undefined,
        resultMessage: has ? i + 1 : undefined,
      });
      index++;
    }
  }
  if (trace.calls.some((c) => c.state === "missing")) trace.final = undefined;
  requireTrace(trace.calls.length || trace.text, "incomplete");
}

export function lm(trace: RecheckTrace, frames: Frame[], position: Position) {
  const root = frames[0].data;
  if (frames.length === 1 && root.type === undefined) return output(trace, root, position, false);
  // Delegate order, phase, identity and message consistency to the same
  // checker used for ordinary answer streams. Project only declared tools.
  const checked = lmStream(frames);
  trace.model = checked.model;
  if (checked.status !== "complete" && checked.status !== "tool") {
    trace.line = checked.issueLine ?? trace.line;
    throw new Problem(
      checked.status === "conflict" ? "mixed" : checked.status === "error" ? "upstream" : "incomplete",
    );
  }
  let start = 0,
    parameters: Bag | undefined,
    at: number | undefined;
  for (const frame of frames) {
    const { line, data: d } = frame;
    trace.line = line;
    if (d.type === "tool_call.start") {
      start = line;
      parameters = undefined;
      at = undefined;
    } else if (d.type === "tool_call.arguments") {
      requireTrace(!parameters, "duplicate");
      parameters = args(d.arguments);
      at = line;
    } else if (d.type === "tool_call.success") {
      const values = args(d.arguments),
        result = resultValue(d.output);
      requireTrace(!parameters || equivalent(parameters, values), "mixed");
      requireTrace(trace.calls.length < 32, "large");
      trace.calls.push({
        name: name(d.tool),
        args: values,
        id: d.tool_call_id == null ? undefined : identifier(d.tool_call_id),
        state: failed(d, result) ? "failed" : "returned",
        line: start,
        message: 0,
        argsLine: at ?? line,
        endLine: line,
        result,
        resultLine: line,
      });
    } else if (d.type === "chat.end") {
      requireTrace(bag(d.result), "invalid");
      output(trace, d.result, position, true);
    }
  }
}
