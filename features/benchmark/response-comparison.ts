import { inspectResponse, type ResponseInspection } from "./response-inspector";

export const responseExample = [
  JSON.stringify({
    message: { role: "assistant", thinking: "…", content: "" },
    done: true,
    done_reason: "stop",
    eval_count: 64,
  }),
  JSON.stringify({
    choices: [{ index: 0, message: { role: "assistant", content: "OK" }, finish_reason: "stop" }],
    usage: { completion_tokens: 15, completion_tokens_details: { reasoning_tokens: 10 } },
  }),
] as const;

export function readReply(raw: string) {
  return raw.trim() ? inspectResponse(raw) : null;
}

type Side = ResponseInspection | null;
export function compareReplies(a: Side, b: Side) {
  if (!a && !b) return "empty";
  if (!a || !b) return "single";
  if (!a.ok || !b.ok) return "unknown";
  if (a.body === "tool" || b.body === "tool" || a.finish === "tool" || b.finish === "tool") return "tool";
  if ([a.finish, b.finish].some((f) => f === "other" || f === "missing")) return "unknown";
  if (a.delivered) return b.delivered ? "both" : "lost";
  return b.delivered ? "fixed" : "neither";
}
