import { parseArguments, parseToolTrace } from "./tool-trace";
import { checkToolTrace, type ToolCheck } from "./tool-expectation";
import type { ToolTrace } from "./tool-trace-types";

export type ReplayInput = { a: string; b: string; name: string; count: string; args: string; exact: boolean };
export type Side = "a" | "b";
export type SideResult = { trace: ToolTrace; check: ToolCheck };
export const emptyInput: ReplayInput = { a: "", b: "", name: "", count: "1", args: "{}", exact: true };
export const examples = ["meeting", "none", "protocol"] as const;

export function toolExample(key: (typeof examples)[number]): ReplayInput {
  const name = "calendar_lookup",
    args = { weekday: "Thursday", hour: 10 };
  const chat = (hour: number) =>
    JSON.stringify({
      choices: [
        {
          index: 0,
          finish_reason: "tool_calls",
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              { id: "call_1", type: "function", function: { name, arguments: JSON.stringify({ ...args, hour }) } },
            ],
          },
        },
      ],
    });
  const ollama = (calls: boolean) =>
    JSON.stringify({
      message: {
        role: "assistant",
        content: calls ? "" : "OK",
        ...(calls ? { tool_calls: [{ function: { name, arguments: args } }] } : {}),
      },
      done: true,
      done_reason: "stop",
    });
  if (key === "none") return { ...emptyInput, count: "0", a: ollama(false), b: chat(10) };
  return { ...emptyInput, name, args: JSON.stringify(args), a: chat(key === "meeting" ? 15 : 10), b: ollama(true) };
}
export function toolReplay(input: ReplayInput) {
  const count = /^(?:0|[1-9]\d?)$/.test(input.count) ? Number(input.count) : -1;
  const args = count === 0 ? {} : parseArguments(input.args);
  const expected = { count: args ? count : -1, args: args ?? {}, exact: input.exact, name: input.name };
  const valid = checkToolTrace({ ok: true, kind: "chat", text: false, calls: [] }, expected).eligible;
  const review = (source: string): SideResult | null => {
    if (!source.trim() || !valid) return null;
    const trace = parseToolTrace(source);
    return { trace, check: checkToolTrace(trace, expected) };
  };
  const a = review(input.a),
    b = review(input.b);
  const change: "single" | "unknown" | "lost" | "fixed" | "both" | "neither" =
    !a || !b
      ? "single"
      : !a.check.eligible || !b.check.eligible
        ? "unknown"
        : a.check.passed
          ? b.check.passed
            ? "both"
            : "lost"
          : b.check.passed
            ? "fixed"
            : "neither";
  return { a, b, valid, change };
}
export type Replay = ReturnType<typeof toolReplay>;
export function shareReplay(result: Replay) {
  const counts = (side: SideResult | null) => {
    if (!side) return null;
    const check = side.check;
    if (!check.eligible) return { checked: 0, unverified: 1 };
    return {
      checked: 1,
      matched: Number(check.passed),
      calls: check.calls.length,
      duplicates: check.duplicates,
      countMismatch: Number(!check.countMatch),
      nameMismatches: check.calls.filter((c) => !c.nameMatch).length,
      differences: check.diff,
    };
  };
  return { schema: "first-llm-studio.proposed-tools.v1", executed: 0, a: counts(result.a), b: counts(result.b) };
}
