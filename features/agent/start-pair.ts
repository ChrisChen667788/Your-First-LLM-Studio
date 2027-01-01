import { alias, clean } from "./excerpt-source-core";
import { excerpt, pieceError, sides, type Picked } from "./excerpt-scope";
import { bookKey } from "./locate-memory";

export type Column = (typeof sides)[number];
export type Draft = Pick<Picked, "model" | "kind" | "phase"> & { text: string };
export type Pair = Record<Column, Draft>;
export type Problem = "empty" | "limit" | "invalid" | "roles" | "hidden" | "envelope" | "model";
export const maxText = 32000;
export const blank = (): Draft => ({ text: "", model: "", kind: "body", phase: "unknown" });
export const pair = (): Pair => ({ a: blank(), b: blank() });
export const changed = (v: Draft) =>
  v.text !== "" || v.model !== "" || v.kind !== "body" || v.phase !== "unknown";
export const lines = (s: string) => (s ? s.split(/\r\n?|\n/u).length : 0);
export const normalize = (s: string) => s.replace(/\r\n?/gu, "\n");
const speaker =
  /^[^\S\r\n]*(?:#{1,6}\s*|>\s*)?(?:\*\*)?(?:user|human|system|assistant|developer|tool|you|model|模型|用户|使用者|用戶|助手|助理|系统|系統|工具|利用者|ユーザー|アシスタント|システム|시스템|사용자|어시스턴트)(?:\*\*)?\s*(?:[:：]|$)/imu;
const internal =
  /<\/?(?:(?:[\w.-]+:)?(?:analysis|think|thinking|reasoning|reasoning_content|tool_call|tool_result|system|attachment|context|retrieval|document|metadata))\b|\[\/?(?:THINKING|THINK|思考|TOOL)\]|<\|(?:im_start|im_end|channel|message|assistant|system)\|>/iu;
const wrapper =
  /^[^\S\r\n]*(?:data:\s*(?:\{|\[DONE\])|event:\s*response\.)|"(?:messages|reasoning_content|tool_calls|thinking|reasoning|choices|output_text)"\s*:|"role"\s*:\s*"(?:user|assistant|tool|system|developer)"|"type"\s*:\s*"(?:input_text|output_text|response\.[^"]*)"/imu;
export function problem(d: Draft): Problem | undefined {
  const { text } = d;
  if (text.length > maxText) return "limit";
  if (!/[^\s\p{Cf}]/u.test(text)) return "empty";
  if (/[\0\uFFFD\uD800-\uDFFF]/u.test(text)) return "invalid";
  if (speaker.test(text)) return "roles";
  if (internal.test(text)) return "hidden";
  if (wrapper.test(text)) return "envelope";
  // The shared export cleaner may decline a boundary. Never silently replace what the user saw.
  try {
    const visible = clean(text);
    if (visible.blocked || visible.thoughts || visible.text !== normalize(text).trim()) return "hidden";
  } catch {
    return "invalid";
  }
  if (d.model.trim() && !alias(d.model.trim())) return "model";
}
export function keep(v: Draft, start: number, end: number) {
  const picked = excerpt(normalize(v.text), { start, end });
  return picked ? { ...v, text: picked.text } : undefined;
}
export type Card = { current: Draft; previous?: Draft };
export function revise(
  card: Card,
  action: "undo" | "clear" | { selection: Draft } | { edit: Partial<Draft> },
): Card {
  if (action === "undo") return card.previous ? { current: card.previous } : card;
  if (action === "clear") return changed(card.current) ? { previous: card.current, current: blank() } : card;
  if ("selection" in action) return { previous: card.current, current: action.selection };
  return { current: { ...card.current, ...action.edit } };
}
export function notices({ a, b }: Pair) {
  const seen: string[] = [];
  if (a.text === b.text) seen.push("duplicate");
  else if (a.text.trim() === b.text.trim()) seen.push("space");
  if (a.model.trim() && a.model.trim() === b.model.trim()) seen.push("shared");
  if (a.phase === "unknown" || b.phase === "unknown" || a.phase !== b.phase) seen.push("phase");
  if ([a, b].some((d) => /(?:…|\.{3}|\[truncated\])\s*$/iu.test(d.text))) seen.push("cut");
  return seen;
}
async function pick(v: Draft): Promise<Picked> {
  const text = normalize(v.text),
    answer = excerpt(text, { start: 0, end: text.length });
  if (!answer || problem(v)) throw Error("reply");
  // Equal visible passages share a key. An alias, slot or display convention must not manufacture an extra trial.
  const hash = await bookKey(JSON.stringify(["manual-reply.v1", text.trim()]));
  const p: Picked = {
    source: {
      hash,
      turns: [
        {
          task: "1",
          attempt: "1",
          kind: "plain",
          status: "normal",
          text,
          truncated: true,
          reasoningOnly: false,
        },
      ],
    },
    index: 0,
    kind: v.kind,
    phase: v.phase,
    model: v.model.trim(),
    alias: "",
    adopted: false,
    clipped: true,
    pieces: { answer },
  };
  if (pieceError(p)) throw Error("scope");
  return p;
}
export async function prepare(
  data: Pair,
  consent: Record<Column, boolean>,
  example: boolean,
  sample: boolean,
) {
  if ((example && !sample) || !sides.every((k) => consent[k] && !problem(data[k]))) throw Error("consent");
  return Promise.all([pick(data.a), pick(data.b)] as const);
}
