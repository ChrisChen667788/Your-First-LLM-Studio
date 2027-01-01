// Sealed fixture. A1 and B1 share the original version. Only B3 saw the correction.
export const original = [{ role: "user", content: "核对甲仓 0012", note: "original" }];
export function attempt(model: string, ordinal: number, overrides: Record<string, unknown> = {}) {
  const id = model.toLowerCase() + ordinal;
  return {
    role: "assistant",
    id,
    response_id: id,
    request_id: "req-" + id,
    model,
    task: "order",
    ordinal,
    method: "first",
    evidence: "M5",
    content: model === "A" ? "0012 甲仓 待核" : "0012 甲仓 仍待核",
    actual: original,
    request: { messages: original, max_tokens: 64, temperature: 0 },
    effective: { loadedContext: 2048, reserve: 64, shared: true },
    usage: { input_tokens: 20 },
    startMs: ordinal * 1000,
    endMs: ordinal * 1000 + 400,
    deliveredMs: ordinal * 1000 + 600,
    adopted: true,
    ...overrides,
  };
}
export const correction = [...original, { role: "user", content: "甲仓已入账", note: "correction" }];
export const A1 = attempt("A", 1);
export const B1 = attempt("B", 1);
export const B2 = attempt("B", 2, {
  method: "fixed",
  content: "",
  status: "failed",
  adopted: false,
  deliveredMs: undefined,
});
export const B3 = attempt("B", 3, {
  method: "best",
  evidence: "M6",
  actual: correction,
  request: { messages: correction, max_tokens: 128, temperature: 0 },
  content: "0012 甲仓 已确认",
});
export const chat = (...rows: unknown[]) =>
  JSON.stringify({ messages: [{ role: "user", content: "LOCAL_ONLY_2099" }, ...rows] });
