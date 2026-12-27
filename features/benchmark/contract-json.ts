// This check concerns the bytes a downstream consumer would accept. It must
// never repair an answer in place or promote a diagnostic to an original grade.
import { BENCHMARK_OUTPUT_LIMIT } from "@/lib/agent/benchmark-personal-json";

export type ContractIssue = {
  code: "limit" | "duplicate" | "number" | "unicode" | "reserved" | "syntax" |
    "fence" | "encoded" | "singleton" | "prefix" | "suffix" | "multiple" | "root" |
    "keyword" | "invalid" | "missing" | "extra" | "type" | "range" | "enum" |
    "length" | "date" | "size" | "unique";
  path: string;
};
export type JsonRead = { value: unknown; issue?: never } | { issue: ContractIssue; value?: never };
export const policies = ["strict", "fence", "encoded", "singleton"] as const;
export type WrapperPolicy = typeof policies[number];
export function at(path: string, key: string | number) {
  return path + "/" + String(key).replace(/~/g, "~0").replace(/\//g, "~1");
}
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function risk(code: ContractIssue["code"], path = ""): JsonRead {
  return { issue: { code, path } };
}

// Validate syntax natively, then check the raw tokens. Looking only at parsed
// keys or values would lose duplicates and the original exponent of a number.
export function inspectJson(text: string): JsonRead {
  if (text.length > BENCHMARK_OUTPUT_LIMIT) return risk("limit");
  let value: unknown;
  try { value = JSON.parse(text); }
  catch { return risk("syntax"); }

  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\]:,]|[^{}[\]:,\s"]+/gu)!;
  const issue = (code: ContractIssue["code"], path: string): ContractIssue => ({ code, path });
  let index = 0;
  let remaining = 1024;
  function visit(path: string, depth: number): ContractIssue | undefined {
    if (--remaining < 0 || depth > 24) return issue("limit", path);
    const token = tokens[index++];
    if (token === "{" || token === "[") {
      const array = token === "[";
      const seen = new Set<string>();
      let slot = 0;
      while (tokens[index] !== (array ? "]" : "}")) {
        if (tokens[index] === ",") index++;
        const key: string = array ? String(slot++) : JSON.parse(tokens[index++]);
        const next = at(path, key);
        if (!array) {
          if (/[\uD800-\uDFFF]/u.test(key)) return issue("unicode", path);
          if (seen.has(key)) return issue("duplicate", next);
          seen.add(key);
          if (["__proto__", "constructor", "prototype"].includes(key)) return issue("reserved", next);
          index++; // colon
        }
        const child = visit(next, depth + 1);
        if (child) return child;
      }
      index++;
    } else if (token.startsWith('"')) {
      if (/[\uD800-\uDFFF]/u.test(JSON.parse(token))) return issue("unicode", path);
    } else if (/^[-0-9]/.test(token)) {
      const number = Number(token);
      if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
        (number === 0 && /[1-9]/.test(token.split(/[eE]/)[0]))) return issue("number", path);
    }
  }
  const problem = visit("", 0);
  return problem ? { issue: problem } : { value };
}

// Identify a complete object embedded in narration for diagnostics only.
// Never select an object from mixed text, even if it meets the contract.
function mixed(text: string): JsonRead {
  const start = text.indexOf("{");
  if (start < 0) return risk("syntax");
  let quoted = false, depth = 0;
  for (let i = start; i < text.length; i++) {
    if (quoted && text[i] === "\\") { i++; continue; }
    if (text[i] === '"') quoted = !quoted;
    if (quoted) continue;
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) {
      if (inspectJson(text.slice(start, i + 1)).issue) return risk("syntax");
      const rest = text.slice(i + 1).trimStart();
      if (rest.startsWith("{")) return risk("multiple");
      return risk(start ? "prefix" : "suffix");
    }
  }
  return risk("syntax");
}

export function inspectEnvelope(source: string, policy: WrapperPolicy): JsonRead {
  if (source.length > BENCHMARK_OUTPUT_LIMIT) return risk("limit");
  const text = source.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
  if (text.startsWith("```")) {
    const lines = text.split(/\r?\n/);
    if (!/^```(?:json)?[ \t]*$/i.test(lines[0]) || lines.at(-1) !== "```" || lines.length < 3) return risk("syntax");
    const inner = lines.slice(1, -1).join("\n");
    if (/^[ \t]*```/m.test(inner)) return risk("multiple");
    if (policy !== "fence") return risk("fence");
    return inspectJson(inner);
  }
  const parsed = inspectJson(text);
  if (parsed.issue?.code === "syntax") return mixed(text);
  if (parsed.issue) return parsed;
  if (typeof parsed.value === "string" && parsed.value.trimStart().startsWith("{")) {
    return policy === "encoded" ? inspectJson(parsed.value) : risk("encoded");
  }
  if (Array.isArray(parsed.value) && parsed.value.length === 1 && object(parsed.value[0])) {
    return policy === "singleton" ? { value: parsed.value[0] } : risk("singleton");
  }
  return parsed;
}
