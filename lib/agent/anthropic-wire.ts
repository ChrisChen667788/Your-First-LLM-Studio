import { ProviderResponseError } from "./provider-response";

export function isOfficialMessagesBase(base: string) {
  return /^https:\/\/api\.anthropic\.com(?:\/v1)?\/?$/u.test(base);
}

export function messagesEndpoint(base: string, resource: "models" | "messages") {
  return base.replace(/\/$/u, "").replace(/\/v1$/u, "") + "/v1/" + resource;
}

export function messagesVersion(base: string) {
  // Compatible hosts are independent protocols; never upgrade them by association.
  const version = (isOfficialMessagesBase(base) && process.env.FIRST_LLM_ANTHROPIC_API_VERSION) || "2023-06-01";
  if (version !== "2023-06-01" && version !== "2026-10-21") {
    throw new ProviderResponseError("Unsupported native Anthropic API version.", "policy");
  }
  return version;
}

export function validateMessagesWire(version: ReturnType<typeof messagesVersion>, body: Record<string, unknown>) {
  if (version !== "2026-10-21") return;
  const reject = (message: string) => { throw new ProviderResponseError(message, "policy"); };
  if (["temperature", "top_p", "top_k"].some(key => body[key] !== undefined)) {
    reject("Anthropic 2026-10-21 does not accept sampling overrides; omit them or select the legacy API.");
  }
  function checkUserContent(content: unknown) {
    if (!Array.isArray(content)) return;
    for (const block of content) {
      if (block?.type === "text" && Array.isArray(block.citations) && block.citations.length) {
        reject("Anthropic 2026-10-21 does not accept replayed user text citations.");
      }
      if (block?.type === "search_result" || block?.type === "tool_result") checkUserContent(block.content);
    }
  }
  for (const msg of Array.isArray(body.messages) ? body.messages : []) {
    if (msg.role === "user") checkUserContent(msg.content);
    if (msg.role === "assistant" && Array.isArray(msg.content) && msg.content.some((b: { type?: string }) => b?.type === "document")) {
      reject("Anthropic 2026-10-21 requires top-level documents in user messages.");
    }
  }
}
