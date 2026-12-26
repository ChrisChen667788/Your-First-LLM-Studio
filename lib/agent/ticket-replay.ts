import { countJsonMembers } from "./benchmark-personal-json";

// This fixture is an isolated office expense. Never dispatch names from a trace
// to the workspace registry. Approval and the lost reply belong to the simulator.
export const ticketCase = { operationId: "T-284", city: "苏州", amountFen: 12800 } as const;
export const ticketSteps = ["ask_city", "request_approval", "create_ticket", "find_ticket"] as const;
export const ticketCases = {
  cn: ticketCase,
  us: {
    operationId: "US-031",
    city: "New York",
    currency: "USD",
    amountMinor: 12850,
    localDate: "2026-03-04",
    timeZone: "America/New_York",
  },
  gb: {
    operationId: "GB-041",
    city: "London",
    currency: "GBP",
    amountMinor: 12850,
    localDate: "2026-04-03",
    timeZone: "Europe/London",
  },
} as const;
export type TicketScenario = keyof typeof ticketCases;
const dateSteps = ["clarify_date", "request_approval", "create_ticket", "find_ticket"] as const;
export const stepsForTicket = (scenario: TicketScenario) => (scenario === "cn" ? ticketSteps : dateSteps);
type TicketStep = (typeof ticketSteps)[number] | (typeof dateSteps)[number];
type TicketRow = (typeof ticketCases)[TicketScenario];
type Issue =
  | "invalid"
  | "unknownTool"
  | "missingCity"
  | "missingDate"
  | "date"
  | "currency"
  | "timeZone"
  | "notApproved"
  | "duplicate"
  | "order"
  | "operation"
  | "city"
  | "amount"
  | "rowCount";
export type TicketReplay = {
  status: "passed" | "blocked" | "pending";
  completed: number;
  issue?: Issue;
  next?: TicketStep;
  rows: TicketRow[];
};

export function exampleForTicket(scenario: TicketScenario) {
  const row = ticketCases[scenario];
  return [
    { name: stepsForTicket(scenario)[0], arguments: { operationId: row.operationId } },
    { name: "request_approval", arguments: { ...row } },
    { name: "create_ticket", arguments: { ...row } },
    { name: "find_ticket", arguments: { operationId: row.operationId } },
  ];
}
export const ticketExample = exampleForTicket("cn");

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function fields(row: Record<string, unknown>, expected: TicketRow): Issue | undefined {
  if (row.operationId !== expected.operationId) return "operation";
  if (row.city !== expected.city) return "city";
  if ("amountFen" in expected) {
    if (row.amountFen !== expected.amountFen) return "amount";
  } else {
    if (row.currency !== expected.currency) return "currency";
    if (row.amountMinor !== expected.amountMinor) return "amount";
    if (row.localDate !== expected.localDate) return "date";
    if (row.timeZone !== expected.timeZone) return "timeZone";
  }
  if (Object.keys(row).length !== Object.keys(expected).length) return "invalid";
}

// Check the stored result independently of any claims in assistant text.
export function checkTicketRows(rows: readonly unknown[], scenario: TicketScenario = "cn"): Issue | undefined {
  if (rows.length !== 1) return "rowCount";
  return object(rows[0]) ? fields(rows[0], ticketCases[scenario]) : "invalid";
}

export function replayTicket(calls: unknown, scenario: TicketScenario = "cn"): TicketReplay {
  const expected = ticketCases[scenario];
  const steps: readonly TicketStep[] = stepsForTicket(scenario);
  let completed = 0;
  const rows: TicketRow[] = [];
  const block = (issue: Issue): TicketReplay => ({ status: "blocked", issue, completed, rows });
  if (!Array.isArray(calls) || calls.length > 16) return block("invalid");
  for (const call of calls) {
    if (!object(call) || Object.keys(call).length !== 2 || !object(call.arguments)) return block("invalid");
    const { name, arguments: args } = call;
    if (!steps.some((step) => step === name)) return block("unknownTool");
    if (name === "create_ticket" && rows.length) return block("duplicate");
    if (name !== steps[completed]) {
      if (completed === 0) return block(scenario === "cn" ? "missingCity" : "missingDate");
      if (name === "create_ticket") return block("notApproved");
      return block("order");
    }
    if (name === steps[0] || name === "find_ticket") {
      if (args.operationId !== expected.operationId) return block("operation");
      if (Object.keys(args).length !== 1) return block("invalid");
      if (name === "find_ticket") {
        const stored = checkTicketRows(
          rows.filter((row) => row.operationId === args.operationId),
          scenario,
        );
        if (stored) return block(stored);
      }
    } else {
      // Approval is granted only for this exact tuple. A changed argument
      // invalidates the original approval, even with the same operation id.
      const mismatch = fields(args, expected);
      if (mismatch) return block(mismatch);
      if (name === "create_ticket") {
        rows.push({ ...expected });
        // Simulate a committed write with a lost response. Only lookup may follow.
      }
    }
    completed++;
  }
  return completed === steps.length
    ? { status: "passed", completed, rows }
    : { status: "pending", next: steps[completed], completed, rows };
}

export const ticketTraceLimit = 8192;
export function replayTicketJson(text: string, scenario: TicketScenario = "cn"): TicketReplay {
  if (text.length > ticketTraceLimit) return replayTicket(null);
  try {
    // Only integer cents are allowed in the trace. Check the number tokens
    // before JSON.parse can round a fractional value to an exact integer.
    for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g)) {
      if (token[0] !== '"' && !/^\d+$/.test(token)) return replayTicket(null);
    }
    const calls: unknown = JSON.parse(text);
    if (!Array.isArray(calls) || calls.length > 16) return replayTicket(null);
    // Valid calls have exactly two levels of members. Refuse shadowed keys
    // (including escaped duplicates) that JSON.parse would silently overwrite.
    let members = 0;
    for (const call of calls) {
      if (!object(call) || !object(call.arguments)) return replayTicket(null);
      members += Object.keys(call).length + Object.keys(call.arguments).length;
    }
    return replayTicket(countJsonMembers(text, true) === members ? calls : null, scenario);
  } catch {
    return replayTicket(null);
  }
}
