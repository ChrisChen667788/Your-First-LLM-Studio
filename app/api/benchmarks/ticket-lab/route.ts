import { assertTrustedOperatorRequest, operatorAuthorizationStatus } from "@/features/security/operator-auth";
import { runTicketModel, ticketModels, readTicketJson, validTicketModel } from "@/features/agent/ticket-lab";
import { z } from "zod";

export const runtime = "nodejs";
const query = z.union([
  z.strictObject({ action: z.literal("list") }),
  z.strictObject({
    action: z.literal("run"),
    model: z.string().max(180).refine(validTicketModel),
    scenario: z.enum(["cn", "us", "gb"]),
    confirm: z.literal(true),
  }),
]);
const inflight = new Set<string>();
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "cache-control": "no-store" } });
export async function POST(request: Request) {
  try {
    assertTrustedOperatorRequest(request);
  } catch (e) {
    return reply({}, operatorAuthorizationStatus(e));
  }
  const h = request.headers;
  const url = new URL(request.url);
  // Next may expose the bind address in request.url even when the browser
  // opened localhost. Only allow a loopback alias supplied by the Host header.
  const host = h.get("host") ?? "";
  const origin = h.get("origin");
  const loopbackAlias =
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host) && origin === url.protocol + "//" + host;
  if (
    !/^application\/json(?:;\s*charset=utf-8)?$/i.test(h.get("content-type") ?? "") ||
    h.get("x-studio-lab") !== "ticket" ||
    (origin !== null && origin !== url.origin && !loopbackAlias)
  )
    return reply({}, 400);
  const parsed = query.safeParse(await readTicketJson(request, 1024).catch(() => null));
  if (!parsed.success) return reply({}, 400);
  const data = parsed.data;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(90000)]);
  try {
    if (data.action === "list") return reply({ models: await ticketModels(signal) });
    if (inflight.size) return reply({}, 409);
    inflight.add(data.model);
    try {
      return reply(await runTicketModel(data.scenario, data.model, signal));
    } finally {
      inflight.delete(data.model);
    }
  } catch {
    return reply({}, 503);
  }
}
