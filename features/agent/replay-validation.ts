type ReplayMessage = { role?: unknown; content?: unknown; tool_calls?: unknown; tool_call_id?: unknown };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid replay block.");
  return value as Record<string, unknown>;
}

function toolId(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing replay tool id.");
  return value;
}

// Keep the original assistant message (including signed thinking) and all results atomic.
export function prepareAgentReplay<T extends ReplayMessage>(messages: T[], options: {
  maxMessages?: number;
  tokenBudget?: number;
  incompleteTail?: "reject" | "trim";
} = {}): T[] {
  const groups: T[][] = [];
  const seenCalls = new Set<string>();
  let pending = new Set<string>();
  let pendingFormat: "openai" | "anthropic" | undefined;
  let exchange: T[] = [];
  for (const message of messages) {
    if (!message || !["system", "user", "assistant", "tool"].includes(String(message.role))) {
      throw new Error("Invalid replay message role.");
    }
    if (message.role === "system" && (groups.length > 0 || exchange.length > 0)) {
      throw new Error("Replay system message must be the first and only system prefix.");
    }
    const blocks = Array.isArray(message.content) ? message.content.map(object) : [];
    for (const block of blocks) {
      if (block.type === "thinking" &&
          (message.role !== "assistant" || typeof block.thinking !== "string" ||
            typeof block.signature !== "string" || !block.signature.trim())) {
        throw new Error("Signed thinking replay block is incomplete.");
      }
      if (block.type === "redacted_thinking" &&
          (message.role !== "assistant" || typeof block.data !== "string" || !block.data.trim())) {
        throw new Error("Redacted thinking replay block is incomplete.");
      }
    }
    const uses = blocks.filter((block) => block.type === "tool_use");
    const results = blocks.filter((block) => block.type === "tool_result");
    if (message.tool_calls !== undefined && !Array.isArray(message.tool_calls)) throw new Error("Invalid replay tool calls.");
    const calls = (message.tool_calls as unknown[] | undefined) || [];
    const isResult = message.role === "tool" || results.length > 0;
    if (isResult) {
      if (calls.length || uses.length || !pending.size ||
          (pendingFormat === "openai" ? message.role !== "tool" || results.length > 0 : message.role !== "user")) {
        throw new Error("Orphan or non-adjacent replay tool result.");
      }
      if (pendingFormat === "anthropic" && blocks.slice(0, results.length).some((block) => block.type !== "tool_result")) {
        throw new Error("Replay tool results must precede user text.");
      }
      const ids = pendingFormat === "openai" ? [toolId(message.tool_call_id)] : results.map((block) => toolId(block.tool_use_id));
      for (const id of ids) {
        if (!pending.delete(id)) throw new Error("Duplicate or orphan replay tool result.");
      }
      exchange.push(message);
      if (!pending.size) {
        groups.push(exchange);
        exchange = [];
      } else if (pendingFormat === "anthropic") {
        throw new Error("Incomplete adjacent Anthropic tool results.");
      }
      continue;
    }
    if (message.tool_call_id !== undefined) throw new Error("Orphan replay tool result id.");
    if (pending.size) throw new Error("Missing adjacent replay tool results.");
    if (calls.length || uses.length) {
      if (message.role !== "assistant" || (calls.length && uses.length)) throw new Error("Invalid replay tool-call role or format.");
      const ids = calls.length ? calls.map((call) => toolId(object(call).id)) : uses.map((block) => toolId(block.id));
      for (const id of ids) {
        if (seenCalls.has(id)) throw new Error("Duplicate replay tool call id.");
        seenCalls.add(id);
      }
      pending = new Set(ids);
      pendingFormat = calls.length ? "openai" : "anthropic";
      exchange = [message];
    } else {
      groups.push([message]);
    }
  }
  if (pending.size && options.incompleteTail !== "trim") throw new Error("Incomplete replay tool exchange.");
  const systemPrefix = groups[0]?.[0]?.role === "system" ? groups.shift()! : [];
  const selected: T[][] = [];
  let count = 0;
  let cost = 0;
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index];
    const groupCost = group.reduce((sum, message) => sum + Math.ceil(JSON.stringify(message).length / 4) + 8, 0);
    if (count + group.length > (options.maxMessages ?? Infinity) || cost + groupCost > (options.tokenBudget ?? Infinity)) {
      // Preserve the latest complete exchange even if it exceeds a soft context budget.
      if (selected.length) break;
    }
    selected.unshift(group);
    count += group.length;
    cost += groupCost;
  }
  return [...systemPrefix, ...selected.flat()];
}

export type AgentTurnCompletion = "pending" | "complete" | "cancelled" | "interrupted";

export function isReplayableAgentTurn(turn: { completion?: AgentTurnCompletion; response: string }) {
  return turn.completion === "complete" || (turn.completion === undefined && Boolean(turn.response.trim()));
}
