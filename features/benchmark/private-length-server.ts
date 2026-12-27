import { reportsRemote as remote } from "@/features/runtime/remote-flags";
import { createHash, randomUUID } from "node:crypto";
import { request, type IncomingMessage } from "node:http";
import { z } from "zod";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import { listUserManagedTargets } from "@/features/runtime/user-managed-endpoints";
import { assertTrustedOperatorRequest } from "@/features/security/operator-auth";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "./contracts";
import { availableInput, isObservation, lengthTasks, positiveCount, type LengthObservation } from "./private-length";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSettings } from "./upgrade-session";

const renderPath = "/v1/chat/completions/render";
const selection = {
  target: z.string().regex(/^user-endpoint-[0-9a-f]{24}$/),
  position: z.number().int().min(1).max(259),
  side: z.union([z.literal(0), z.literal(1)]),
  localOnly: z.literal(false),
  maxTokens: z.number().int().min(32).max(16384),
  thinkingMode: z.enum(["standard", "thinking"]),
};
const schema = z.discriminatedUnion("action", [
  z.object({ ...selection, action: z.literal("probe"), taskHash: z.string().regex(/^[a-f0-9]{64}$/) }).strict(),
  z.object({
    ...selection, action: z.literal("render"), confirmed: z.literal(true),
    ticket: z.string().uuid(), prompt: z.string().min(1).max(65536),
  }).strict(),
]);
type Selected = z.infer<typeof schema>;
type ObjectData = Record<string, unknown>;

function object(value: unknown): value is ObjectData {
  return !!value && typeof value === "object" && !Array.isArray(value);
}


function parse(bytes: Buffer) {
  const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  let members = 0;
  const data: unknown = JSON.parse(raw, (_, value) => {
    if (object(value)) members += Object.keys(value).length;
    return value;
  });
  if (!object(data) || members !== countJsonMembers(raw, true) || data.error != null) throw Error();
  return data;
}

async function readBody(input: Request) {
  const reader = input.body?.getReader();
  if (!reader) throw Error();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((size += value.length) > 256 * 1024) {
      await reader.cancel();
      throw Error();
    }
    chunks.push(value);
  }
  return schema.parse(parse(Buffer.concat(chunks)));
}

// No URL, headers, model, template or custom paths supplied by the client.
// Use a direct socket, even if the desktop has an HTTP(S) proxy configured.
async function read(port: number, path: "/openapi.json" | "/v1/models" | typeof renderPath,
  signal: AbortSignal, body?: string) {
  signal.throwIfAborted();
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port, path, signal, agent: false,
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) } : {},
    }, resolve);
    req.on("error", reject);
    req.end(body);
  });
  if (response.statusCode !== 200) {
    response.destroy();
    throw Error();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response) {
    if ((size += chunk.length) > 4 * 1024 * 1024) throw Error();
    chunks.push(chunk);
  }
  return parse(Buffer.concat(chunks));
}

type Endpoint = NonNullable<ReturnType<typeof destination>>;
function destination(id: string, targets = listUserManagedTargets()) {
  const target = targets.find(t => t.id === id);
  if (!target || !("catalogService" in target) || target.catalogService !== "compatible" ||
      !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(target.baseUrlDefault) ||
      /(?:^|[-.:/])(cloud|remote)(?:$|[-.:/])/i.test(target.modelDefault)) return;
  const port = Number(new URL(target.baseUrlDefault).port);
  if (port < 1024) return;
  return {
    id, port, model: target.modelDefault,
    revision: target.artifactRevision, quantization: target.quantizationLabel, repo: target.sourceRepoId,
  };
}

async function probe(to: Endpoint, signal: AbortSignal) {
  const api = await read(to.port, "/openapi.json", signal);
  const render = object(api.paths) && api.paths[renderPath];
  if (!object(render) || !object(render.post) || remote(api)) throw Error();
  const catalog = await read(to.port, "/v1/models", signal);
  if (!Array.isArray(catalog.data) || remote(catalog)) throw Error();
  const models = catalog.data.filter(m => object(m) && m.id === to.model);
  const live = models[0];
  if (models.length !== 1 || remote(live) || remote(live.details) ||
      (live.artifact_revision ?? undefined) !== to.revision ||
      (live.quantization ?? undefined) !== to.quantization ||
      (live.base_repository ?? undefined) !== to.repo ||
      (live.max_model_len != null && !positiveCount(live.max_model_len))) throw Error();
  return (live.max_model_len ?? null) as number | null;
}

function chat(model: string, prompt: string, maxTokens: number) {
  return JSON.stringify({
    model,
    messages: [
      { role: "system", content: BENCHMARK_DEFAULT_SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    max_tokens: maxTokens, stream: true, stream_options: { include_usage: true },
  });
}

function digest(...parts: unknown[]) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

// Next.js may load the two routes in separate bundles. Only short-lived hashes
// live in this process. A restart requires a new measurement before freezing.
type Cache = Map<string, number>;
const internal = process as NodeJS.Process & { firstLlmRenderChecks?: { tickets: Cache; receipts: Cache } };
const cache = internal.firstLlmRenderChecks ??= { tickets: new Map(), receipts: new Map() };
function remember(store: Cache, key: string, minutes: number) {
  const now = Date.now();
  for (const [id, expires] of store) if (expires <= now) store.delete(id);
  if (store.size >= 2048) store.delete(store.keys().next().value!);
  store.set(key, now + minutes * 60000);
}
function ticketKey(id: string, input: Selected, to: Endpoint, maximum: number | null) {
  const hash = input.action === "probe" ? input.taskHash : createHash("sha256").update(input.prompt).digest("hex");
  return digest(id, input.position, input.side, to, maximum, hash, input.maxTokens, input.thinkingMode);
}
function receipt(row: LengthObservation, to: Endpoint, prompt: string,
  settings: Pick<UpgradeSettings, "thinkingMode" | "maxTokens">) {
  return digest(row.position, row.side, row.rendered, row.maximum, to, settings.thinkingMode,
    chat(to.model, prompt, settings.maxTokens));
}

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function inspectInputLength(req: Request) {
  let input: Selected;
  try {
    assertTrustedOperatorRequest(req);
    const url = new URL(req.url);
    const origin = new URL(req.headers.get("origin") ?? "");
    if (req.method !== "POST" || url.search || !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) ||
        origin.host !== req.headers.get("host") || origin.protocol !== url.protocol ||
        req.headers.get("content-type")?.split(";")[0] !== "application/json") throw Error();
    input = await readBody(req);
  } catch {
    return reply({ available: false }, 400);
  }
  try {
    const to = destination(input.target);
    if (!to) throw Error();
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(8000)]);
    const maximum = await probe(to, signal);
    if (input.action === "probe") {
      const ticket = randomUUID();
      remember(cache.tickets, ticketKey(ticket, input, to, maximum), 5);
      return reply({ available: true, ticket, model: to.model, port: to.port });
    }
    const key = ticketKey(input.ticket, input, to, maximum);
    const until = cache.tickets.get(key);
    cache.tickets.delete(key);
    if (!until || until <= Date.now() || input.prompt !== input.prompt.trim() ||
        digest(to) !== digest(destination(input.target))) throw Error();
    const result = await read(to.port, renderPath, signal, chat(to.model, input.prompt, input.maxTokens));
    const ids = result.token_ids;
    if (remote(result) || !Array.isArray(ids) || !positiveCount(ids.length) ||
        !ids.every(id => Number.isSafeInteger(id) && id >= 0) ||
        (result.model != null && result.model !== to.model) ||
        (result.prompt_tokens != null && result.prompt_tokens !== ids.length) ||
        result.input_truncated || result.truncated) throw Error();
    const row: LengthObservation = { position: input.position, side: input.side, rendered: ids.length, maximum };
    remember(cache.receipts, receipt(row, to, input.prompt, input), 30);
    return reply({ available: true, observation: row });
  } catch {
    // Do not return raw upstream diagnostics. Some servers echo the full request.
    return reply({ available: false });
  }
}

function verify(plan: UpgradePlan, settings: UpgradeSettings, freezing: boolean) {
  const rows = settings.lengthChecks;
  if (rows === undefined) return;
  const tasks = lengthTasks(plan);
  const bad = "请重新检查本次题目的输入长度。 Recheck the input lengths for this selection.";
  if (!Array.isArray(rows) || !rows.length || rows.length > tasks.length * 2 ||
      tasks.some(t => t.localOnly)) throw Error(bad);
  const seen = new Set<number>();
  const saved = listUserManagedTargets();
  const endpoints = [plan.baselineId, plan.candidateId].map(id => destination(id, saved));
  for (const row of rows) {
    if (!isObservation(row) || row.position > tasks.length || seen.has(row.position * 2 + row.side)) throw Error(bad);
    seen.add(row.position * 2 + row.side);
    const to = endpoints[row.side];
    if (!to || (freezing && (cache.receipts.get(receipt(row, to, tasks[row.position - 1].prompt, settings)) ?? 0) <= Date.now()))
      throw Error(bad);
    if (row.rendered > availableInput(row, settings))
      throw Error("输入与输出预算超过窗口，两侧均未启动。 Input plus output exceeds the window. Neither side can start.");
  }
}

export function assertLengths(plan: UpgradePlan, settings: UpgradeSettings) {
  verify(plan, settings, true);
}

export function guardLengths(plan: UpgradePlan, settings: UpgradeSettings) {
  verify(plan, settings, false);
}
