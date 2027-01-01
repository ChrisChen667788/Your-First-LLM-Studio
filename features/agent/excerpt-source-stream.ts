import { isRecord, type ServiceObject as Row } from "@/features/benchmark/portable-service-parser";
import { chatStream } from "@/features/benchmark/portable-stream-chat";
import { lmStream } from "@/features/benchmark/portable-stream-lm";
import { ollamaStream } from "@/features/benchmark/portable-stream-ollama";
import { streamFrames } from "@/features/benchmark/portable-stream";
import type { StreamCheck, StreamFrame } from "@/features/benchmark/portable-stream-types";
import {
  alias,
  cut,
  hiddenChannel,
  key,
  records,
  requireExport,
  thought,
  turn,
  type ExportTurn,
} from "./excerpt-source-core";

function projection(check: StreamCheck, identity?: string) {
  requireExport(check.status !== "conflict");
  const failed = check.status === "error" || check.status === "refused";
  return turn(
    {
      task: "1",
      attempt: "1",
      kind: "stream",
      status: failed ? "failed" : "normal",
      model: alias(check.model),
      identity,
      reasoningOnly: check.reasoning > 0 && !failed,
      truncated: ["truncated", "interrupted", "tool"].includes(check.status),
    },
    failed ? "" : check.text,
  );
}

function completions(row: Row) {
  requireExport(!row.error && (row.object === undefined || row.object === "chat.completion"));
  const seen = new Set<number>();
  const choices = records(row.choices);
  requireExport(choices.length > 0 && choices.length <= 512);
  return choices.map((v, n) => {
    const m = v.message;
    const index = v.index ?? (choices.length === 1 ? 0 : undefined);
    requireExport(
      isRecord(m) &&
        m.role === "assistant" &&
        typeof index === "number" &&
        Number.isSafeInteger(index) &&
        index >= 0 &&
        !seen.has(index),
    );
    seen.add(index);
    const failed = !!v.error || !!m.error || !!m.refusal || v.finish_reason === "error";
    return turn(
      {
        task: "1",
        attempt: String(n + 1),
        kind: "stream",
        model: alias(row.model),
        identity: key("completion", row.id, String(index)),
        status: failed ? "failed" : "normal",
        reasoningOnly: thought(m),
        truncated: cut(v) || cut(row) || cut(m) || v.finish_reason === "tool_calls",
      },
      !failed && !hiddenChannel(m) && typeof m.content === "string" ? m.content : "",
    );
  });
}

// The same request can appear as deltas and as a saved completion. Never join
// two bodies. A divergence leaves two choices sharing one attempt identity.
function compare(stream: ExportTurn, final: ExportTurn) {
  if (
    !stream.identity ||
    stream.identity !== final.identity ||
    stream.model !== final.model ||
    stream.text !== final.text
  )
    return [stream, { ...final, attempt: "2" }];
  return [final];
}

export function streamJSON(input: Row[], sse?: string) {
  const frames: StreamFrame[] = sse
    ? streamFrames(sse).frames
    : input.map((data, i) => ({ data, line: i + 1 }));
  requireExport(frames.length > 0 && frames.length <= 2048);
  const first = frames[0].data;
  requireExport(isRecord(first));
  const last = frames.at(-1)!.data;
  if (first.type === "chat.start") {
    for (const { data } of frames) {
      requireExport(isRecord(data));
      if (data.type === "message.delta") requireExport(!hiddenChannel(data));
      if (data.type === "chat.end" && isRecord(data.result) && Array.isArray(data.result.output))
        for (const item of data.result.output)
          if (isRecord(item) && item.type === "message") requireExport(!hiddenChannel(item));
    }
    const check = lmStream(frames);
    const id = key("lm", first.request_id ?? first.response_id);
    if (check.status === "conflict" && isRecord(last) && last.type === "chat.end" && isRecord(last.result)) {
      const finish = last.result;
      const prior = lmStream(frames.slice(0, -1));
      requireExport(
        prior.status === "interrupted" &&
          !!id &&
          prior.model === finish.model_instance_id &&
          !finish.error &&
          !last.error &&
          (finish.status === undefined || finish.status === "completed"),
      );
      const output = records(finish.output);
      const content = output.filter((row) => row.type === "message");
      requireExport(
        content.length === 1 && !hiddenChannel(content[0]) && typeof content[0].content === "string",
      );
      // Isolate a body-only disagreement. A malformed event sequence, a
      // changed request ID or a second protocol error must still be rejected.
      const checked = lmStream([
        ...frames.slice(0, -1),
        {
          ...frames.at(-1)!,
          data: {
            ...last,
            result: {
              ...finish,
              output: output.map((r) => (r === content[0] ? { ...r, content: prior.text } : r)),
            },
          },
        },
      ]);
      requireExport(["complete", "truncated", "empty", "reasoning"].includes(checked.status));
      const copy = turn(
        {
          task: "1",
          attempt: "1",
          kind: "stream",
          model: alias(prior.model),
          identity: key("lm", finish.request_id ?? last.request_id ?? finish.response_id ?? last.response_id),
          truncated: cut(finish),
        },
        content[0].content,
      );
      requireExport(copy.identity === id && copy.text !== prior.text);
      return compare(projection(prior, id), copy);
    }
    return [projection(check, id)];
  }
  if ("done" in first) {
    for (const { data } of frames)
      requireExport(
        isRecord(data) && !hiddenChannel(data) && (!isRecord(data.message) || !hiddenChannel(data.message)),
      );
    const check = ollamaStream(frames);
    const id = frames.map((x) => x.data).find((d) => isRecord(d) && !!d.request_id);
    // Ollama terminal content is still a delta. Equal adjacent tokens
    // (e.g. "0" and "0") are not evidence that the final token is a copy.
    return [projection(check, key("ollama", isRecord(id) ? id.request_id : first.response_id))];
  }
  if (
    !sse &&
    input.length === 1 &&
    Array.isArray(first.choices) &&
    first.choices.some((c) => isRecord(c) && "message" in c)
  )
    return completions(first);
  const id = key("completion", first.id, "0");
  for (const { data } of frames) {
    if (!isRecord(data)) continue;
    requireExport(!hiddenChannel(data));
    if (Array.isArray(data.choices))
      for (const c of data.choices)
        requireExport(isRecord(c) && (!isRecord(c.delta) || !hiddenChannel(c.delta)));
  }
  if (
    isRecord(last) &&
    Array.isArray(last.choices) &&
    last.choices.some((c) => isRecord(c) && "message" in c)
  ) {
    const copies = completions(last);
    requireExport(
      copies.length === 1 && !!id && id === copies[0].identity && copies[0].model === first.model,
    );
    const check = chatStream(frames.slice(0, -1));
    return compare(projection(check, id), copies[0]);
  }
  return [projection(chatStream(frames), id)];
}
