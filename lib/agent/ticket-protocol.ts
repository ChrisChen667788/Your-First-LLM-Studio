import { countJsonMembers } from "./benchmark-personal-json";
import {
  exampleForTicket,
  replayTicketJson,
  ticketTraceLimit,
  type TicketReplay,
  type TicketScenario,
} from "./ticket-replay";

export type ToolTurn = { id: string; name: string; arguments: string };
export type TicketRun = {
  events: ToolTurn[];
  result: TicketReplay;
  fault?: "trace" | "id" | "text" | "multiple" | "reply" | "backend";
};

const encoder = new TextEncoder();
function tooLarge(text: string) {
  return text.length > ticketTraceLimit || encoder.encode(text).byteLength > ticketTraceLimit;
}

function validArguments(source: string) {
  if (typeof source !== "string" || tooLarge(source)) return false;
  try {
    // A tool receives one flat object. Parse it in isolation so a closing brace
    // cannot introduce new turns. Retain the raw numbers for replayTicketJson.
    const value = JSON.parse(source);
    return (
      !!value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.values(value).every((x) => typeof x === "string" || typeof x === "number") &&
      countJsonMembers(source, true) === Object.keys(value).length
    );
  } catch {
    return false;
  }
}

// Never trust a provider flag carried inside a trace. Only the live caller can
// establish provenance. Keep the raw argument string until the strict parser.
export function inspectTicketTurns(turns: ToolTurn[], scenario: TicketScenario): TicketRun {
  const events: ToolTurn[] = [];
  const seen = new Set<string>();
  let result = replayTicketJson("[]", scenario);
  const fail = (fault: "trace" | "id"): TicketRun => ({
    events,
    result: { ...result, status: "blocked", issue: "invalid" },
    fault,
  });
  if (!Array.isArray(turns) || turns.length > 16) return fail("trace");
  for (const turn of turns) {
    if (!turn || typeof turn.id !== "string" || !/^[\w.-]{1,128}$/.test(turn.id) || seen.has(turn.id))
      return fail("id");
    if (
      typeof turn.name !== "string" ||
      !/^[A-Za-z0-9_.-]{1,128}$/.test(turn.name) ||
      !validArguments(turn.arguments)
    )
      return fail("trace");
    seen.add(turn.id);
    events.push({ id: turn.id, name: turn.name, arguments: turn.arguments });
    const json =
      "[" +
      events.map((e) => '{"name":' + JSON.stringify(e.name) + ',"arguments":' + e.arguments + "}").join(",") +
      "]";
    if (tooLarge(json)) {
      events.pop();
      return fail("trace");
    }
    result = replayTicketJson(json, scenario);
    if (result.status === "blocked") break;
  }
  return { events, result };
}

export function exampleProtocol(scenario: TicketScenario) {
  return exampleForTicket(scenario).flatMap((step, i) => {
    const id = "sim-" + (i + 1);
    return [
      {
        role: "assistant",
        tool_calls: [
          { id, type: "function", function: { name: step.name, arguments: JSON.stringify(step.arguments) } },
        ],
      },
      { role: "tool", tool_call_id: id, content: i === 2 ? "connection_lost" : "ok" },
    ];
  });
}

export function replayProtocol(text: string, scenario: TicketScenario): TicketRun {
  const fail = (fault: TicketRun["fault"]): TicketRun => ({ ...inspectTicketTurns([], scenario), fault });
  if (typeof text !== "string" || tooLarge(text)) return fail("trace");
  try {
    const messages = JSON.parse(text);
    if (!Array.isArray(messages) || messages.length > 32) return fail("trace");
    const events: ToolTurn[] = [];
    let fields = 0;
    for (let i = 0; i < messages.length; i += 2) {
      const m = messages[i],
        response = messages[i + 1];
      if (m?.role !== "assistant" || !Array.isArray(m.tool_calls)) return fail("text");
      if (m.tool_calls.length !== 1) return fail("multiple");
      const call = m.tool_calls[0];
      if (
        call?.type !== "function" ||
        !call.function ||
        !Object.keys(m).every((k) => ["role", "content", "tool_calls"].includes(k)) ||
        (m.content != null && typeof m.content !== "string") ||
        Object.keys(call).length !== 3 ||
        Object.keys(call.function).length !== 2
      )
        return fail("trace");
      if (
        response?.role !== "tool" ||
        response.tool_call_id !== call.id ||
        Object.keys(response).length !== 3 ||
        response.content !== (call.function.name === "create_ticket" ? "connection_lost" : "ok")
      )
        return fail("reply");
      fields += Object.keys(m).length + 8;
      events.push({ id: call.id, name: call.function.name, arguments: call.function.arguments });
    }
    return countJsonMembers(text, true) === fields ? inspectTicketTurns(events, scenario) : fail("trace");
  } catch {
    return fail("trace");
  }
}
