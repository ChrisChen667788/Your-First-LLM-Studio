import { requestProviderText, parseProviderJson } from "../lib/agent/provider-response";
import { reportsRemote } from "../features/runtime/remote-flags";
import type { loadLoopback } from "../features/runtime/private-loopback";

// The native catalog gives the model's maximum, not the loaded context.
// Bind each observation to a unique instance of the selected artifact.
export function residentContext(models: unknown, model: string, revision: string) {
  if (!Array.isArray(models) || !/^[a-f0-9]{64}$/.test(revision)) return null;
  const matches = models.filter(row => row?.model === model || row?.name === model);
  if (matches.length !== 1) return null;
  const [row] = matches;
  if ([row.name, row.model].some(name => name != null && name !== model) ||
      reportsRemote(row) || reportsRemote(row.details) ||
      typeof row.digest !== "string" || row.digest.toLowerCase().replace(/^sha256:/, "") !== revision) return null;
  const context: unknown = row.context_length;
  return typeof context === "number" && Number.isSafeInteger(context) && context > 0 && context <= 1000000000
    ? context : null;
}

export async function sampleResidentContext(port: number, model: string, revision: string, signal: AbortSignal,
  transport: ReturnType<typeof loadLoopback>) {
  try {
    const { response, text } = await requestProviderText("http://127.0.0.1:" + port + "/api/ps",
      { method: "GET", signal, cache: "no-store" }, { timeoutMs: 1500, transport });
    return response.ok ? residentContext(parseProviderJson(text).models, model, revision) : null;
  } catch {
    // Older Ollama builds may not have the endpoint or this field.
    return null;
  }
}
