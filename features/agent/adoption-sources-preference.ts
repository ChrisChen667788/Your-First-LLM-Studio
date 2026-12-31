export const formats = ["lm", "ollama", "promptfoo", "vllm"] as const;
export function isPreference(s: unknown): s is (typeof formats)[number] {
  return formats.some((k) => k === s);
}
