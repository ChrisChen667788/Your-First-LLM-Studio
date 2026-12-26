import os from "os";
import path from "path";
import { createHash, randomUUID } from "node:crypto";
import { appendServerRequestEntry } from "@/features/models/server-request-ledger";
import {
  prependDurableListEntry,
  readDurableList,
} from "@/features/persistence/durable-list-store";

export const OPENAI_CONFORMANCE_SCHEMA_VERSION = "runtime.openai-compatible-conformance.v1" as const;

const DATA_DIR = process.env.LOCAL_AGENT_DATA_DIR || path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");
const REPORT_FILE = path.join(DATA_DIR, "openai-compatible-conformance.json");

export type OpenAiCompatibleConformanceReport = { id: string; generatedAt: string; serverId: string; baseUrl: string; endpointDigest?: string; model: string; probeProfile?: "baseline" | "structured-json" | "thinking" | "responses" | "responses-overflow"; probeContextWindow?: number; ok: boolean; checks: Record<string, boolean>; metrics: Record<string, number>; error?: string };
type ConformanceReport = OpenAiCompatibleConformanceReport;
export type OpenAiCompatibleConformanceProbeProfile = NonNullable<OpenAiCompatibleConformanceReport["probeProfile"]>;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_MODEL_ROWS = 4096;
const MAX_BASELINE_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const BASELINE_MARKER = "CONFORMANCE_OK";
class ConformanceProbeError extends Error {}

function responsesText(payload: Record<string, unknown>) {
  if (typeof payload.output_text === "string") return payload.output_text.trim();
  if (!Array.isArray(payload.output)) return "";
  return payload.output.flatMap((item) => {
    if (!item || typeof item !== "object" || (item as { type?: unknown }).type !== "message") return [];
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) return [];
    return content.flatMap((part) =>
      part && typeof part === "object" &&
      ((part as { type?: unknown }).type === "output_text" || (part as { type?: unknown }).type === "text") &&
      typeof (part as { text?: unknown }).text === "string"
        ? [(part as { text: string }).text]
        : [],
    );
  }).join("\n").trim();
}

function responsesUsage(payload: Record<string, unknown>) {
  return payload.usage && typeof payload.usage === "object" && !Array.isArray(payload.usage)
    ? payload.usage as Record<string, unknown>
    : {};
}

function explicitInputLimit(payload: Record<string, unknown> | null) {
  const error = payload?.error;
  const response = payload?.response && typeof payload.response === "object"
    ? payload.response as Record<string, unknown>
    : null;
  const nestedError = response?.error;
  const details = [error, nestedError, payload?.incomplete_details, response?.incomplete_details].flatMap((value) =>
    value && typeof value === "object"
      ? Object.values(value as Record<string, unknown>).filter((part): part is string => typeof part === "string")
      : typeof value === "string" ? [value] : [],
  ).join(" ").toLowerCase();
  return /(context|input).{0,40}(limit|length|token|overflow|too large|exceed)|(?:limit|length|token|overflow|too large|exceed).{0,40}(context|input)/u.test(details);
}

async function probeResponsesOverflow(input: {
  baseUrl: string;
  headers: Record<string, string>;
  model: string;
  contextWindow: number;
}) {
  const marker = `OVERFLOW_${randomUUID().replace(/-/gu, "")}`;
  const paddingCharacters = Math.min((input.contextWindow + 256) * 5, 512 * 1024);
  const prefix = `Return both boundary markers verbatim: START_${marker} and END_${marker}. ${"padding ".repeat(Math.ceil(paddingCharacters / 8))}`;
  const probeInput = `${prefix} END_${marker}`;
  let response: Response;
  try {
    response = await fetch(`${input.baseUrl}/v1/responses`, {
      method: "POST",
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      headers: input.headers,
      body: JSON.stringify({
        model: input.model,
        input: probeInput,
        max_output_tokens: 32,
        truncation: "disabled",
        stream: false,
      }),
    });
  } catch {
    throw new ConformanceProbeError("Responses overflow probe failed or timed out.");
  }
  if (response.status >= 300 && response.status < 400) return false;
  let payload: Record<string, unknown> | null = null;
  try {
    payload = await readBoundedJson(response, "Responses overflow");
  } catch {
    return false;
  }
  if (!response.ok) return [400, 413, 422].includes(response.status) && explicitInputLimit(payload);
  const status = payload.status;
  return (status === "incomplete" || status === "failed") && explicitInputLimit(payload);
}

function publicReport(report: ConformanceReport): ConformanceReport {
  let baseUrl = "redacted";
  try { baseUrl = new URL(report.baseUrl).origin; } catch { /* Historical invalid endpoints stay hidden. */ }
  return { ...report, baseUrl, error: report.error ? "Conformance probe failed; upstream details were removed." : undefined };
}

function readReports(): ConformanceReport[] {
  return readDurableList(
    REPORT_FILE,
    OPENAI_CONFORMANCE_SCHEMA_VERSION,
    "reports",
  );
}

function persist(report: ConformanceReport) {
  prependDurableListEntry(
    REPORT_FILE,
    OPENAI_CONFORMANCE_SCHEMA_VERSION,
    "reports",
    report,
    100,
  );
}

function normalizeBaseUrl(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("baseUrl must be a valid absolute URL."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("baseUrl must use http or https.");
  if (url.username || url.password || url.search || url.hash) throw new Error("baseUrl cannot include credentials, query or fragment.");
  return url.toString().replace(/\/+$/, "").replace(/\/v1$/, "");
}

export function conformanceEndpointDigest(baseUrl: string) {
  return createHash("sha256").update(normalizeBaseUrl(baseUrl)).digest("hex");
}

export function readOpenAiCompatibleConformance() {
  const reports = readReports().map(publicReport);
  const seenServers = new Set<string>();
  const latestBaselines = reports.filter((report) => {
    if (report.probeProfile && report.probeProfile !== "baseline") return false;
    if (seenServers.has(report.serverId)) return false;
    seenServers.add(report.serverId);
    return true;
  });
  const now = Date.now();
  const latestPassing = latestBaselines.find((report) => {
    const age = now - Date.parse(report.generatedAt);
    return report.ok && Number.isFinite(age) && age >= 0 && age <= MAX_BASELINE_AGE_MS;
  }) || null;
  return { ok: true as const, schemaVersion: OPENAI_CONFORMANCE_SCHEMA_VERSION, generatedAt: new Date().toISOString(), reports, latestBaselines, latestPassing, path: REPORT_FILE };
}

async function readBoundedJson(response: Response, phase: string): Promise<Record<string, unknown>> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) throw new ConformanceProbeError(`${phase} response exceeded the size limit.`);
  if (!response.body) throw new ConformanceProbeError(`${phase} response was empty.`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_RESPONSE_BYTES) throw new ConformanceProbeError(`${phase} response exceeded the size limit.`);
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), length).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new ConformanceProbeError(`${phase} response was not a JSON object.`);
  }
}

async function probeJson(url: string, init: RequestInit, phase: string, timeoutMs: number) {
  let response: Response;
  try {
    response = await fetch(url, { ...init, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ConformanceProbeError(`${phase} request failed or timed out.`);
  }
  if (response.status >= 300 && response.status < 400) throw new ConformanceProbeError(`${phase} endpoint redirected; the probe did not forward credentials.`);
  if (!response.ok) throw new ConformanceProbeError(`${phase} endpoint returned HTTP ${response.status}.`);
  return { response, payload: await readBoundedJson(response, phase) };
}

function usageCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : NaN;
}

export async function runOpenAiCompatibleConformance(input: { serverId?: string; baseUrl?: string; model?: string; apiKey?: string; probeProfile?: OpenAiCompatibleConformanceProbeProfile; contextWindow?: number }) {
  const serverId = input.serverId === undefined ? "manual-openai-compatible" : input.serverId.trim();
  const baseUrl = normalizeBaseUrl(input.baseUrl === undefined ? "http://127.0.0.1:11434" : input.baseUrl.trim());
  const model = input.model === undefined ? "qwen3.5:0.8b" : input.model.trim();
  const probeProfile = input.probeProfile || "baseline";
  if (!["baseline", "structured-json", "thinking", "responses", "responses-overflow"].includes(probeProfile)) throw new Error("Unsupported conformance probe profile.");
  if (probeProfile === "responses-overflow" &&
      (!Number.isSafeInteger(input.contextWindow) || (input.contextWindow || 0) < 512 || (input.contextWindow || 0) > 65536)) {
    throw new Error("Responses overflow conformance requires an explicit contextWindow from 512 to 65536 tokens.");
  }
  if (!serverId || !model || serverId.length > 128 || model.length > 256 || /[\u0000-\u001f\u007f]/u.test(serverId + model)) throw new Error("Invalid conformance target identity.");
  const headers = { "content-type": "application/json", ...(input.apiKey ? { authorization: `Bearer ${input.apiKey}` } : {}) };
  const checks: Record<string, boolean> = { modelsEndpoint: false, catalogNonEmpty: false, modelDiscovered: false, chatEndpoint: false, responseNonEmpty: false, responseMarker: false, usageShape: false };
  const metrics = { modelsLatencyMs: 0, chatLatencyMs: 0, responsesLatencyMs: 0, promptTokens: 0, completionTokens: 0, responsesInputTokens: 0, responsesOutputTokens: 0 };
  let error: string | undefined;
  try {
    let started = Date.now();
    const { response: modelsResponse, payload: modelsPayload } = await probeJson(`${baseUrl}/v1/models`, { headers }, "Model discovery", 15_000);
    metrics.modelsLatencyMs = Date.now() - started;
    const models: unknown[] = Array.isArray(modelsPayload.data) ? modelsPayload.data : [];
    checks.modelsEndpoint = Array.isArray(modelsPayload.data) && models.length <= MAX_MODEL_ROWS && models.every((entry) =>
      Boolean(entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string"));
    checks.catalogNonEmpty = checks.modelsEndpoint && models.length > 0;
    checks.modelDiscovered = checks.modelsEndpoint && models.some((entry) => (entry as { id: string }).id === model);
    appendServerRequestEntry({ serverId, modelId: model, operation: "models", status: checks.modelsEndpoint && checks.catalogNonEmpty ? "success" : "error", statusCode: modelsResponse.status, latencyMs: metrics.modelsLatencyMs, promptTokens: 0, completionTokens: 0, errorCode: checks.catalogNonEmpty ? undefined : "empty_or_invalid_catalog" });
    if (!checks.modelsEndpoint) throw new ConformanceProbeError("Model discovery returned an invalid catalog.");
    if (!checks.catalogNonEmpty) throw new ConformanceProbeError("Model catalog is empty; inference was skipped.");
    if (!checks.modelDiscovered) throw new ConformanceProbeError("Configured model was not advertised by the selected endpoint; chat probe skipped.");
    started = Date.now();
    const { response: chatResponse, payload: chatPayload } = await probeJson(`${baseUrl}/v1/chat/completions`, { method: "POST", headers, body: JSON.stringify({ model, messages: [{ role: "user", content: `Reply with exactly ${BASELINE_MARKER}.` }], temperature: 0, max_tokens: 64, stream: false }) }, "Baseline chat", 120_000);
    metrics.chatLatencyMs = Date.now() - started;
    const choices = chatPayload.choices;
    const message = Array.isArray(choices) && choices[0] && typeof choices[0] === "object"
      ? (choices[0] as { message?: { content?: unknown } }).message : undefined;
    const content = typeof message?.content === "string" ? message.content.trim() : "";
    checks.chatEndpoint = Array.isArray(choices);
    checks.responseNonEmpty = Boolean(content);
    checks.responseMarker = content === BASELINE_MARKER;
    const usage = chatPayload.usage && typeof chatPayload.usage === "object" ? chatPayload.usage as Record<string, unknown> : {};
    const promptTokens = usageCount(usage.prompt_tokens);
    const completionTokens = usageCount(usage.completion_tokens);
    checks.usageShape = Number.isFinite(promptTokens) && Number.isFinite(completionTokens) && completionTokens > 0;
    metrics.promptTokens = Number.isFinite(promptTokens) ? promptTokens : 0;
    metrics.completionTokens = Number.isFinite(completionTokens) ? completionTokens : 0;
    appendServerRequestEntry({ serverId, modelId: model, operation: "chat", status: checks.chatEndpoint ? "success" : "error", statusCode: chatResponse.status, latencyMs: metrics.chatLatencyMs, promptTokens: metrics.promptTokens, completionTokens: metrics.completionTokens, errorCode: checks.chatEndpoint ? undefined : "invalid_response" });
    if (!Object.values(checks).every(Boolean)) throw new ConformanceProbeError("Baseline response failed its marker, usage or response-shape contract.");
    if (probeProfile === "responses" || probeProfile === "responses-overflow") {
      checks.responsesEndpoint = false;
      checks.responsesCompleted = false;
      checks.responsesMarker = false;
      checks.responsesUsage = false;
      if (probeProfile === "responses-overflow") checks.responsesOverflowRejected = false;
      const responsesStarted = Date.now();
      const { response: responsesResponse, payload: responsesPayload } = await probeJson(`${baseUrl}/v1/responses`, {
        method: "POST", headers,
        body: JSON.stringify({
          model,
          input: `Reply with exactly ${BASELINE_MARKER}.`,
          max_output_tokens: 64,
          truncation: "disabled",
          stream: false,
        }),
      }, "Responses API", 120_000);
      metrics.responsesLatencyMs = Date.now() - responsesStarted;
      checks.responsesEndpoint = true;
      checks.responsesCompleted = responsesPayload.status === "completed";
      checks.responsesMarker = responsesText(responsesPayload) === BASELINE_MARKER;
      const responsesTokenUsage = responsesUsage(responsesPayload);
      const inputTokens = usageCount(responsesTokenUsage.input_tokens);
      const outputTokens = usageCount(responsesTokenUsage.output_tokens);
      checks.responsesUsage = Number.isFinite(inputTokens) && Number.isFinite(outputTokens) && outputTokens > 0;
      metrics.responsesInputTokens = Number.isFinite(inputTokens) ? inputTokens : 0;
      metrics.responsesOutputTokens = Number.isFinite(outputTokens) ? outputTokens : 0;
      appendServerRequestEntry({ serverId, modelId: model, operation: "responses", status: checks.responsesCompleted && checks.responsesMarker && checks.responsesUsage ? "success" : "error", statusCode: responsesResponse.status, latencyMs: metrics.responsesLatencyMs, promptTokens: metrics.responsesInputTokens, completionTokens: metrics.responsesOutputTokens, errorCode: checks.responsesCompleted ? undefined : "incomplete_or_invalid_response" });
      if (probeProfile === "responses-overflow") {
        const overflowStarted = Date.now();
        checks.responsesOverflowRejected = await probeResponsesOverflow({
          baseUrl,
          headers,
          model,
          contextWindow: input.contextWindow!,
        });
        metrics.responsesLatencyMs += Date.now() - overflowStarted;
        appendServerRequestEntry({ serverId, modelId: model, operation: "responses", status: checks.responsesOverflowRejected ? "success" : "error", statusCode: undefined, latencyMs: Date.now() - overflowStarted, promptTokens: 0, completionTokens: 0, errorCode: checks.responsesOverflowRejected ? undefined : "overflow_not_explicitly_rejected" });
      }
      if (!Object.entries(checks).filter(([key]) => key.startsWith("responses")).every(([, passed]) => passed)) {
        error = "Responses API failed its completion, marker, usage or explicit overflow-rejection contract.";
      }
    } else if (probeProfile !== "baseline") {
      const structured = probeProfile === "structured-json";
      if (structured) checks.structuredJson = false;
      else checks.thinkingRequestAccepted = false;
      const probeStarted = Date.now();
      const { response: probeResponse, payload: probePayload } = await probeJson(`${baseUrl}/v1/chat/completions`, {
        method: "POST", headers,
        body: JSON.stringify({ model, messages: [{ role: "user", content: structured
          ? "Return only a JSON object with ok=true." : "Reply with exactly CONFORMANCE_OK." }],
        max_tokens: 128, stream: false,
        ...(structured ? { response_format: { type: "json_object" } } : { reasoning_effort: "medium" }),
        }),
      }, "Capability probe", 120_000);
      const probeChoices = probePayload.choices;
      const probeMessage = Array.isArray(probeChoices) && probeChoices[0] && typeof probeChoices[0] === "object"
        ? (probeChoices[0] as { message?: { content?: unknown; reasoning_content?: unknown } }).message : undefined;
      if (structured) {
        let parsed: unknown;
        try { parsed = JSON.parse(typeof probeMessage?.content === "string" ? probeMessage.content : ""); } catch { parsed = null; }
        checks.structuredJson = Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed) && (parsed as { ok?: unknown }).ok === true);
      } else {
        checks.thinkingRequestAccepted = Boolean((typeof probeMessage?.content === "string" && probeMessage.content.trim()) ||
          (typeof probeMessage?.reasoning_content === "string" && probeMessage.reasoning_content.trim()));
      }
      appendServerRequestEntry({ serverId, modelId: model, operation: "chat", status: "success", statusCode: probeResponse.status, latencyMs: Date.now() - probeStarted, promptTokens: 0, completionTokens: 0 });
      if (!checks[structured ? "structuredJson" : "thinkingRequestAccepted"]) error = "Capability probe did not satisfy the selected response contract.";
    }
  } catch (caught) {
    error = caught instanceof ConformanceProbeError ? caught.message : "Conformance request failed or timed out.";
  }
  if (probeProfile === "structured-json" && checks.structuredJson === undefined) checks.structuredJson = false;
  if (probeProfile === "thinking" && checks.thinkingRequestAccepted === undefined) checks.thinkingRequestAccepted = false;
  const report: ConformanceReport = { id: `openai-${randomUUID()}`, generatedAt: new Date().toISOString(), serverId, baseUrl, endpointDigest: conformanceEndpointDigest(baseUrl), model, probeProfile, probeContextWindow: probeProfile === "responses-overflow" ? input.contextWindow : undefined, ok: Object.values(checks).every(Boolean) && !error, checks, metrics, error };
  persist(report);
  return report;
}
