import { NextResponse, type NextRequest } from "next/server";
import publicCatalog from "./features/benchmark/public-shards.json";

const MAX_MUTATION_BODY_BYTES = 8 * 1024 * 1024;

function normalizedOrigin(value: string) {
  try {
    const url = new URL(value);
    if (!new Set(["http:", "https:"]).has(url.protocol) || url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

function addressedOrigin(url: URL, host: string | undefined) {
  if (host === url.host.toLowerCase()) return url.origin;
  // NextURL rewrites literal loopback hosts to localhost before middleware sees the URL.
  if (url.hostname !== "localhost") return null;
  const suffix = url.port ? `:${url.port}` : "";
  if (host !== `127.0.0.1${suffix}` && host !== `[::1]${suffix}`) return null;
  return `${url.protocol}//${host}`;
}

function trustedOrigins(origin: string) {
  const configured = (process.env.FIRST_LLM_TRUSTED_ORIGINS || "")
    .split(",")
    .map((value) => normalizedOrigin(value.trim()))
    .filter((value): value is string => Boolean(value));
  return new Set([origin, ...configured]);
}

async function bodyExceedsLimit(request: NextRequest) {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MUTATION_BODY_BYTES) return true;
  const body = request.clone().body;
  if (!body) return false;
  const reader = body.getReader();
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return false;
    total += value.byteLength;
    if (total > MAX_MUTATION_BODY_BYTES) {
      await reader.cancel().catch(() => undefined);
      return true;
    }
  }
}

function rejected(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function middleware(request: NextRequest) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return NextResponse.next();

  const url = new URL(request.url);
  const host = request.headers.get("host")?.trim().toLowerCase();
  const addressed = addressedOrigin(url, host);
  if (!addressed) {
    return rejected(400, "Request Host does not match the addressed application host.");
  }

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase();
  if (fetchSite === "cross-site") return rejected(403, "Cross-site mutation requests are not accepted.");

  const originHeader = request.headers.get("origin");
  if (originHeader) {
    const origin = normalizedOrigin(originHeader);
    if (!origin || !trustedOrigins(addressed).has(origin) || (addressed !== url.origin && originHeader !== addressed)) {
      return rejected(403, "Mutation Origin is not in the trusted application origin set.");
    }
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim().toLowerCase();
    const explicitlyTrusted = (process.env.FIRST_LLM_TRUSTED_ORIGINS || "")
      .split(",")
      .map((value) => normalizedOrigin(value.trim()))
      .includes(origin);
    if (originHost !== host && !(explicitlyTrusted && forwardedHost === originHost)) {
      return rejected(403, "Mutation Origin host does not match the inbound Host.");
    }
  } else if (request.headers.get("referer")) {
    const referer = request.headers.get("referer") || "";
    const refererOrigin = normalizedOrigin(referer);
    if (!refererOrigin || !trustedOrigins(addressed).has(refererOrigin) ||
        (addressed !== url.origin && referer !== addressed && !referer.startsWith(addressed + "/"))) {
      return rejected(403, "Mutation Referer is not in the trusted application origin set.");
    }
  }

  // This single same-origin binary route enforces its own per-file streaming limit
  // and SHA-256 before publishing. Avoid cloning and buffering large language files.
  if (request.method === "POST" && url.pathname === "/api/benchmarks/public-packs" &&
      request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() === "application/octet-stream") {
    if (originHeader !== addressed || (fetchSite && fetchSite !== "same-origin"))
      return rejected(403, "Only same-origin file imports are accepted.");
    const id = url.searchParams.get("id");
    const entry = publicCatalog.files.find(file => file.id === id);
    if (!entry || url.searchParams.size !== 1 || request.headers.has("content-encoding"))
      return rejected(400, "Select one registered file without content encoding.");
    const length = request.headers.get("content-length");
    if (length !== null && Number(length) !== entry.bytes)
      return NextResponse.json({ ok: false, code: "integrity", error: "File size does not match the catalog." },
        { status: Number(length) > entry.bytes ? 413 : 422 });
    return NextResponse.next();
  }

  if (await bodyExceedsLimit(request)) {
    return rejected(413, `Mutation request body exceeds ${MAX_MUTATION_BODY_BYTES} bytes.`);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*", "/v1/:path*"] };
