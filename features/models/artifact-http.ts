import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

const denied = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) denied.addSubnet(address, bits);
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [address, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20]] as const) {
  denied.addSubnet(address, bits, "ipv6");
}

export function isPublicArtifactAddress(address: string) {
  if (isIP(address) === 4) return !denied.check(address);
  return isIP(address) === 6 && !address.includes("%") && globalV6.check(address, "ipv6") && !denied.check(address, "ipv6");
}

function fixtureOrigin(url: URL) {
  return url.origin === process.env.FIRST_LLM_ARTIFACT_LOOPBACK_ORIGIN && url.protocol === "http:" &&
    !!url.port && ["127.0.0.1", "[::1]"].includes(url.hostname);
}

export function artifactUrl(raw: string, base?: URL) {
  let url: URL;
  try { url = new URL(raw, base); } catch { throw new Error("Invalid artifact URL."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      (base?.protocol === "https:" && url.protocol !== "https:")) throw new Error("Artifact URL scheme or credentials rejected.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if ((isIP(host) && !isPublicArtifactAddress(host) && !fixtureOrigin(url)) || /(?:^|\.)localhost\.?$/iu.test(host)) {
    throw new Error("Non-public artifact address denied.");
  }
  return url;
}

type Resolver = (host: string) => Promise<Array<{ address: string }>>;
export function requiresArtifactProxy(url: URL, env: NodeJS.ProcessEnv = process.env) {
  const httpProxy = env.http_proxy || env.HTTP_PROXY;
  const proxy = (url.protocol === "https:" && (env.https_proxy || env.HTTPS_PROXY)) ||
    httpProxy || env.all_proxy || env.ALL_PROXY;
  if (!proxy || fixtureOrigin(url)) return false;
  const host = url.hostname.toLowerCase();
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return !(env.no_proxy || env.NO_PROXY || "").toLowerCase().split(/[\s,]+/u).some(entry => {
    if (entry === "*") return true;
    const match = /^(\[[^\]]+\]|[^:]+?)(?::(\d+))?$/u.exec(entry);
    if (!match || (match[2] && match[2] !== port)) return false;
    const pattern = match[1].replace(/^\*\./u, ".");
    return pattern.startsWith(".") ? host.endsWith(pattern) : host === pattern;
  });
}

export async function resolveArtifactAddress(url: URL, signal: AbortSignal,
  resolve: Resolver = host => lookup(host, { all: true, verbatim: true })) {
  signal.throwIfAborted();
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) {
    if (fixtureOrigin(url) || isPublicArtifactAddress(host)) return host;
    throw new Error("Non-public artifact address denied.");
  }
  let abort!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    abort = () => reject(new Error("Artifact request cancelled."));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    const records = await Promise.race([resolve(host), cancelled]);
    if (!records.length || records.some(record => !isPublicArtifactAddress(record.address))) throw new Error("Denied address.");
    return records[0].address;
  } catch { throw new Error("Artifact DNS lookup denied, failed or cancelled."); }
  finally { signal.removeEventListener("abort", abort); }
}

function openPinned(url: URL, address: string, headers: Record<string, string>, signal: AbortSignal) {
  // Dial the vetted literal, not the name. Preserve the original virtual host and TLS identity.
  const tls = url.protocol === "https:";
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const req = (tls ? https : http).get({
      hostname: address, port: url.port || (tls ? 443 : 80), path: url.pathname + url.search,
      ...(tls && !isIP(url.hostname.replace(/^\[|\]$/g, "")) ? { servername: url.hostname } : {}),
      agent: false, signal, headers: { ...headers, host: url.host, "accept-encoding": "identity" },
    }, resolve);
    req.on("error", reject);
  });
}

export function hubCredentialOrigin(source: string, url: URL) {
  return (source === "hugging-face" && url.origin === "https://huggingface.co") ||
    (source === "modelscope" && ["https://modelscope.cn", "https://www.modelscope.cn"].includes(url.origin));
}

export async function readArtifactHttp(raw: string, options: {
  source: string; token?: string; range?: string; ifRange?: string; maxBytes: number; signal: AbortSignal;
}, ports: { resolve?: typeof resolveArtifactAddress; open?: typeof openPinned } = {}) {
  let url = artifactUrl(raw);
  let sendToken = !!options.token && hubCredentialOrigin(options.source, url);
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) throw new Error("Invalid artifact byte budget.");
  for (let hop = 0; hop <= 5; hop++) {
    if (requiresArtifactProxy(url)) throw new Error("Artifact requires an outbound proxy; refusing an unpinned proxy or an unauthorized direct connection.");
    const address = await (ports.resolve ?? resolveArtifactAddress)(url, options.signal);
    options.signal.throwIfAborted();
    const headers: Record<string, string> = {};
    if (options.range) headers.range = options.range;
    if (options.ifRange) headers["if-range"] = options.ifRange;
    if (sendToken) headers.authorization = `Bearer ${options.token}`;
    let response: http.IncomingMessage;
    try { response = await (ports.open ?? openPinned)(url, address, headers, options.signal); }
    catch { throw new Error("Artifact connection failed or cancelled."); }
    try {
      const status = response.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        if (!response.headers.location || hop === 5) throw new Error("Invalid artifact redirect or too many hops.");
        const next = artifactUrl(response.headers.location, url);
        if (fixtureOrigin(next) && next.origin !== url.origin) throw new Error("Cross-origin redirect to local fixture denied.");
        sendToken = sendToken && next.origin === url.origin;
        url = next;
        continue;
      }
      if (status !== 200 && status !== 206) throw new Error(`Artifact server returned HTTP ${status}.`);
      if (Number(response.headers["content-length"]) > options.maxBytes) throw new Error("Artifact exceeds byte limit.");
      const buffers: Buffer[] = [];
      let size = 0;
      try {
        for await (const chunk of response) {
          options.signal.throwIfAborted();
          size += chunk.length;
          if (size > options.maxBytes) throw new Error("Artifact exceeds byte limit.");
          buffers.push(chunk);
        }
      } catch { throw new Error("Artifact body exceeded its budget, was interrupted or failed."); }
      options.signal.throwIfAborted();
      return { status, headers: response.headers, bytes: Buffer.concat(buffers, size) };
    } finally { response.destroy(); }
  }
  throw new Error("Too many artifact redirects.");
}
