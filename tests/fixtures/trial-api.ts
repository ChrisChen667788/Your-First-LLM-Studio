import type { TrialRead } from "@/features/benchmark/trial-catalog";

export function modelRow(name = "qwen3.5:0.8b") {
  return {
    name,
    model: name,
    size: 1322069277,
    digest: "a".repeat(64),
    details: { format: "gguf", quantization_level: "Q8_0" },
  };
}
export const testRead: TrialRead = async (path) =>
  path === "/api/tags"
    ? { models: [modelRow()] }
    : path === "/api/version"
      ? { version: "0.30.1" }
      : { details: modelRow().details, capabilities: ["completion"] };

export function trialRequest(action: string, id = "", headers: Record<string, string> = {}, body?: string) {
  const host = "127.0.0.1:3456";
  return new Request("http://" + host + "/api/benchmarks/device-check", {
    method: "POST",
    body,
    headers: {
      host,
      origin: "http://" + host,
      "sec-fetch-site": "same-origin",
      "x-studio-lab": "device-check",
      "x-device-action": action,
      "x-device-ticket": id,
      "x-device-protocol": "2",
      "x-device-confirm": "local-ollama",
      ...headers,
    },
  });
}
export function selection(id: string, language = "zh", profile = "short") {
  return { "x-device-choice": id, "x-device-language": language, "x-device-profile": profile };
}
