import { chat, isChat } from "./reconcile-adapter-chat";
import { check, documentOf } from "./reconcile-adapter-core";
import { isLm, isLog, lmChat, lmLogs } from "./reconcile-adapter-lm";
import { isPromptfoo, promptfoo } from "./reconcile-adapter-promptfoo";
import { isVllm, otlp, vllm } from "./reconcile-adapter-trace";
import type { Material } from "./reconcile-types";

export { compatible } from "./reconcile-adapter-trace";

const maxBytes = 2 * 1024 * 1024,
  maxLine = 256 * 1024;
function read(text: string): Material | null {
  const encoder = new TextEncoder();
  check(text.length <= maxBytes && encoder.encode(text).length <= maxBytes);
  const raw = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  check(!/[\0\uFFFD\uD800-\uDFFF]/u.test(raw) && !/^\s*(?:#!|(?:curl|sh|bash|powershell)\s)/i.test(raw));
  if (!/^\s*(?:[[{]|event:|data:|id:|retry:|:)/.test(raw)) return null;
  const parts = raw.split("\n", 8194);
  check(parts.length <= 8192 || (parts.length === 8193 && !parts.at(-1)));
  for (const s of parts) if (s.length > maxLine / 3) check(encoder.encode(s).length <= maxLine);
  const doc = documentOf(raw, true);
  const first = doc.rows[0];
  if (!first) return null;
  if (isLog(first)) return lmLogs(doc);
  check(!doc.partial || first.type === "chat.start");
  if (isLm(first)) return lmChat(doc);
  if ("resourceSpans" in first) return otlp(doc);
  if (isPromptfoo(first)) return promptfoo(doc);
  if (isVllm(first)) return vllm(doc);
  if (isChat(first)) return chat(raw, doc);
  check(doc.form !== "stream");
  return null;
}

// A null result allows the table mapper to try an unrelated JSON/CSV
// export. Recognized but malformed protocol data must not fall through.
export function parseAdapter(text: string): Material | null {
  try {
    const material = read(text);
    if (!material) return null;
    check(material.rows.length <= 2048);
    const positions = new Map<number, number>();
    for (const row of material.rows) {
      const ordinal = (positions.get(row.line) ?? 0) + 1;
      positions.set(row.line, ordinal);
      row.index = ordinal;
    }
    return material;
  } catch {
    throw new Error("format");
  }
}
