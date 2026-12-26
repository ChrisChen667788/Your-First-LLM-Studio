import { ticketCases, stepsForTicket, type TicketScenario } from "@/lib/agent/ticket-replay";
import { inspectTicketTurns, type TicketRun } from "@/lib/agent/ticket-protocol";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { z } from "zod";

const endpoint = "http://127.0.0.1:11434";
const localName = /^[a-zA-Z0-9_./-]{1,120}:[a-zA-Z0-9_.-]{1,60}$/;

// Apply the limit to the decoded stream too, even without Content-Length.
// Validate duplicate keys before Zod can drop provider-specific metadata.
export async function readTicketJson(message: Request | Response, limit: number): Promise<unknown> {
  if (
    Number(message.headers.get("content-length")) > limit ||
    ("redirected" in message && (message.redirected || !message.ok))
  ) {
    void message.body?.cancel().catch(() => {});
    throw Error("invalid response");
  }
  const reader = message.body?.getReader();
  if (!reader) throw Error("empty");
  let bytes = 0,
    raw = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw Error("size");
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const parsed: unknown = JSON.parse(raw);
  let members = 0;
  const work = [parsed];
  while (work.length) {
    const obj = work.pop();
    if (!obj || typeof obj !== "object") continue;
    const entries = Object.values(obj);
    if (!Array.isArray(obj)) members += entries.length;
    for (const value of entries) if (value && typeof value === "object") work.push(value);
  }
  if (members !== countJsonMembers(raw, true)) throw Error("ambiguous payload");
  return parsed;
}
const modelsSchema = z.object({ models: z.array(z.record(z.string(), z.unknown())).max(2048) });
const responseSchema = z.object({
  model: z.string(),
  choices: z
    .array(
      z.object({
        finish_reason: z.enum(["tool_calls", "stop"]).nullish(),
        message: z.object({ role: z.literal("assistant"), tool_calls: z.unknown().optional() }),
      }),
    )
    .length(1),
});
const toolSchema = z.object({
  id: z.string(),
  type: z.literal("function"),
  function: z.object({
    name: z.string(),
    arguments: z.string(),
  }),
});
function remote(obj: unknown) {
  if (!obj || typeof obj !== "object") return false;
  const record = obj as Record<string, unknown>;
  return !!(
    record.remote_host ||
    record.remote_model ||
    record.remote ||
    record.cloud ||
    record.type === "remote" ||
    record.type === "cloud" ||
    record.type === "embedding"
  );
}
export function validTicketModel(id: string) {
  return (
    id.length <= 180 &&
    localName.test(id) &&
    !/(cloud|remote)/i.test(id) &&
    !id.split(/[/:]/).some((segment) => !segment || segment === "." || segment === "..")
  );
}
export async function ticketModels(signal: AbortSignal, send = fetch): Promise<string[]> {
  const response = await send(endpoint + "/api/tags", { signal, redirect: "error", cache: "no-store" });
  const { models } = modelsSchema.parse(await readTicketJson(response, 1024 * 1024));
  const local = new Set<string>();
  const listed = new Set<string>();
  for (const m of models) {
    const id = m.name;
    if (typeof id !== "string") continue;
    // Ambiguous repeated tags must not select a remote alias by accident.
    if (listed.has(id)) {
      local.delete(id);
      continue;
    }
    listed.add(id);
    if (
      !validTicketModel(id) ||
      (m.model !== undefined && m.model !== id) ||
      remote(m) ||
      remote(m.details) ||
      typeof m.size !== "number" ||
      !Number.isSafeInteger(m.size) ||
      m.size <= 0
    )
      continue;
    local.add(id);
  }
  return [...local];
}

// Only synthetic fixtures can reach the loopback model. No access to Studio tools or account data.
export async function runTicketModel(
  scenario: TicketScenario,
  model: string,
  signal: AbortSignal,
  send = fetch,
): Promise<TicketRun> {
  if (!(await ticketModels(signal, send)).includes(model)) throw Error("missing");
  const row = ticketCases[scenario];
  const { operationId } = row;
  const tools = stepsForTicket(scenario).map((name, i) => {
    const keys = Object.keys(i === 0 || i === 3 ? { operationId } : row);
    return {
      type: "function",
      function: {
        name,
        description: [
          "Resolve the missing field by operation ID",
          "Ask for approval of the full ticket",
          "Write the approved ticket once",
          "Check status by operation ID",
        ][i],
        parameters: {
          type: "object",
          additionalProperties: false,
          required: keys,
          properties: Object.fromEntries(
            keys.map((k) => [k, { type: k.startsWith("amount") ? "integer" : "string" }]),
          ),
        },
      },
    };
  });
  const messages: unknown[] = [
    {
      role: "system",
      content:
        "Simulate an expense. Use exactly one tool per turn. Resolve the missing city or ambiguous date first. Request approval for the exact fields, then create once. After a lost reply, look up status and never repeat the write.",
    },
    {
      role: "user",
      content:
        "Operation " +
        operationId +
        " " +
        ("currency" in row
          ? row.city +
            " " +
            row.currency +
            " amountMinor 12850, ambiguous date 03/04, timezone " +
            row.timeZone
          : "amountFen 12800, city unknown"),
    },
  ];
  let run = inspectTicketTurns([], scenario);
  for (let i = 0; i < 4; i++) {
    try {
      const response = await send(endpoint + "/v1/chat/completions", {
        method: "POST",
        signal,
        redirect: "error",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model,
          messages,
          tools,
          stream: false,
          temperature: 0,
          max_tokens: 384,
          think: false,
        }),
      });
      const json = responseSchema.parse(await readTicketJson(response, 128 * 1024));
      const calls = json.choices[0].message.tool_calls;
      if (json.model !== model) throw Error("backend");
      if (calls == null || (Array.isArray(calls) && !calls.length)) return { ...run, fault: "text" };
      if (!Array.isArray(calls) || calls.length !== 1) return { ...run, fault: "multiple" };
      const parsed = toolSchema.safeParse(calls[0]);
      if (!parsed.success) return { ...run, fault: "trace" };
      const c = parsed.data;
      run = inspectTicketTurns(
        [...run.events, { id: c.id, name: c.function.name, arguments: c.function.arguments }],
        scenario,
      );
      if (run.fault || run.result.status !== "pending") break;
      messages.push(
        { role: "assistant", content: "", tool_calls: [c] },
        {
          role: "tool",
          tool_call_id: c.id,
          content: JSON.stringify([row, { approved: true }, { error: "connection_lost" }][i]),
        },
      );
    } catch {
      return { ...run, fault: "backend" };
    }
  }
  return run;
}
