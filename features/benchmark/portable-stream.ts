import { readLocalDocument, personalJsonLimit } from "./personal-json-document";
import { prepareIntake, type IntakeProps } from "./portable-intake";
import { appendPortable } from "./portable-review";
import { outstanding } from "./portable-scope";
import type { PortableSide } from "./portable-types";
import { lmStream } from "./portable-stream-lm";
import { chatStream } from "./portable-stream-chat";
import { ollamaStream } from "./portable-stream-ollama";
import type { StreamCheck, StreamFrame } from "./portable-stream-types";

export const maxStreamBytes = 1024 * 1024;
export class StreamFault extends Error {
  constructor(
    readonly line: number,
    readonly issue: "size" | "syntax" | "mapping" = "syntax",
  ) {
    super(issue);
  }
}
export function streamFrames(raw: string) {
  if (raw.length > maxStreamBytes || new TextEncoder().encode(raw).length > maxStreamBytes)
    throw new StreamFault(1, "size");
  const lines = raw.replace(/^\uFEFF/, "").split(/\r\n?|\n/, 8194);
  if (lines.length > 8193 || (lines.length === 8193 && lines[8192])) throw new StreamFault(8193, "size");
  const sse = /^(?:data:|event:|:|id:|retry:)/.test(lines.find((v) => v.trim()) ?? "");
  const frames: StreamFrame[] = [];
  function add(src: string, line: number, event?: string) {
    if (frames.length >= 2048 || src.length > personalJsonLimit) throw new StreamFault(line, "size");
    if (sse && src === "[DONE]") {
      if (event && event !== "message") throw new StreamFault(line);
      frames.push({ line, data: "[DONE]" });
      return;
    }
    const root = readLocalDocument(src).root;
    if (root?.kind !== "object") throw new StreamFault(line);
    const data = JSON.parse(src);
    // Do not silently discard a declared binding in a manual import.
    if (
      ["scope", "side", "custom_id", "batch", "batch_id", "round", "studio"].some((k) => Object.hasOwn(data, k)) ||
      data.metadata?.custom_id !== undefined
    )
      throw new StreamFault(line, "mapping");
    if (event && event !== "message" && event !== data.type) throw new StreamFault(line);
    frames.push({ line, event, data });
  }
  if (sse) {
    let parts: string[] = [],
      event: string | undefined,
      start = 0;
    for (let i = 0; i <= lines.length; i++) {
      const v = lines[i] ?? "";
      if (!v) {
        if (parts.length) add(parts.join("\n"), start, event);
        else if (event) throw new StreamFault(start);
        parts = [];
        start = 0;
        event = undefined;
        continue;
      }
      if (v.startsWith(":") || /^(?:id:|retry: *\d+$)/.test(v)) continue;
      start ||= i + 1;
      if (v.startsWith("data:")) parts.push(v.slice(5).replace(/^ /, ""));
      else if (v.startsWith("event:") && !event && v.slice(6).trim()) event = v.slice(6).trim();
      else throw new StreamFault(i + 1);
    }
  } else {
    for (const [i, line] of lines.entries()) if (line.trim()) add(line, i + 1);
  }
  if (!frames.length) throw new StreamFault(1);
  return { frames, sse };
}
export function decodeStream(raw: string) {
  const { frames, sse } = streamFrames(raw),
    first = frames[0].data;
  if (first === "[DONE]") throw new StreamFault(1);
  const protocol =
    first.type === "chat.start"
      ? "lm"
      : first.object === "chat.completion.chunk" || Array.isArray(first.choices)
        ? "chat"
        : !sse && ("done" in first || "response" in first || "message" in first || "error" in first)
          ? "ollama"
          : null;
  if (!protocol) throw new StreamFault(frames[0].line);
  const result: StreamCheck = { lm: lmStream, chat: chatStream, ollama: ollamaStream }[protocol](frames);
  const id = protocol === "chat" ? first.id : undefined;
  const preview = {
    protocol,
    result,
    frames: frames.length,
    id: typeof id === "string" ? id : undefined,
  } as const;
  return { preview, frames };
}
export function inspectStream(raw: string) {
  return decodeStream(raw).preview;
}
export type StreamPreview = ReturnType<typeof inspectStream> & { logDigest?: string };
// Remains local to this queue. Symbol keys survive an in-memory spread but
// cannot leak into a JSON review, user report or portable answer key.
export const streamOrigin = Symbol("original-stream");
export function matchingLog(rows: IntakeProps["rows"], digest: string) {
  return rows.find((r) => (r.reply as typeof r.reply & { [streamOrigin]?: string })[streamOrigin] === digest);
}
export function streamSummary({ protocol, frames, result: r }: StreamPreview) {
  return JSON.stringify(
    {
      format: "studio.stream-counts.v1",
      protocol,
      frames,
      status: r.status,
      contentChunks: r.chunks,
      reasoningChunks: r.reasoning,
      inputTokens: r.input ?? null,
      outputTokens: r.output ?? null,
    },
    null,
    2,
  );
}
export function streamStage(
  { plan, active, rows }: Omit<IntakeProps, "accept">,
  preview: StreamPreview,
  side: PortableSide,
  line: number,
) {
  const { result: r, id } = preview;
  if (r.status !== "complete" || !r.text.trim() || !outstanding(plan, active, rows)[side].includes(line)) return;
  if (preview.logDigest && matchingLog(rows, preview.logDigest)) return;
  const reply = JSON.stringify({ output: r.text, status: "complete", model: r.model, studio: { responseId: id } });
  const prepared = prepareIntake(plan, active, rows, side, [{ line, manual: true, reply }]);
  if ("issue" in prepared || prepared.stage.replies[0].state !== "complete") return;
  if (preview.logDigest) Object.assign(prepared.stage.replies[0], { [streamOrigin]: preview.logDigest });
  const trial = appendPortable(plan, rows, side, prepared.stage);
  const row = trial.rows?.at(-1);
  if (row) return { stage: prepared.stage, row };
}
