import { request } from "node:http";
import { Readable } from "node:stream";

// Private evaluation never delegates destination selection to fetch, proxy
// settings or a redirect. Only the two first-party integration shapes exist.
const allowed = new Set([
  "GET http://127.0.0.1:11434/v1/models",
  "GET http://127.0.0.1:11434/api/tags",
  "POST http://127.0.0.1:11434/v1/chat/completions",
  "GET http://127.0.0.1:4000/v1/models",
  "POST http://127.0.0.1:4000/v1/chat/completions/stream",
]);

export async function privateLoopback(url: string, init: RequestInit): Promise<Response> {
  const method = init.method ?? "GET";
  if (!allowed.has(method + " " + url) || (method === "GET" ? init.body != null : typeof init.body !== "string"))
    throw new Error("LOCAL_SCOPE_BLOCKED");
  return send(url,init,method);
}

// Synthetic CLI probes opt in to a specific loopback port. They never extend
// the private-task whitelist or carry user-supplied prompts or headers.
export function loadLoopback(port: number, onPostHeaders?: () => void) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local port");
  const origin = "http://127.0.0.1:" + port;
  const catalogs = ["/v1/models","/api/v1/models","/api/tags","/api/ps","/api/version","/version"].map(path => origin + path);
  return async (url: string, init: RequestInit) => {
    const method = init.method ?? "GET";
    const allowedGet = method === "GET" && init.body == null && catalogs.includes(url);
    const allowedPost = method === "POST" && typeof init.body === "string" && url === origin + "/v1/chat/completions";
    if (!allowedGet && !allowedPost) throw Error("Invalid local probe");
    return send(url,init,method,allowedPost ? onPostHeaders : undefined);
  };
}

async function send(url:string, init:RequestInit, method:string, onHeaders?: () => void): Promise<Response> {
  init.signal?.throwIfAborted();
  const body = typeof init.body === "string" ? init.body : undefined;
  const target = new URL(url);
  return new Promise<Response>((resolve, reject) => {
    const req = request({
      hostname: "127.0.0.1", port: Number(target.port), path: target.pathname,
      method, signal: init.signal ?? undefined, agent: false,
      headers: body === undefined ? {} : { "Content-Type":"application/json","Content-Length":Buffer.byteLength(body) },
    }, res => {
      // A rejected status (including a redirect) is still an observed response.
      // Keep the status, headers and payload inside the transport boundary.
      try { onHeaders?.(); } catch (error) { res.destroy(); reject(error); return; }
      const status = res.statusCode ?? 0;
      if (status < 200 || status === 204 || status === 205 || (status >= 300 && status < 400) || status > 599) {
        res.destroy();
        reject(new Error("LOCAL_SCOPE_BLOCKED"));
        return;
      }
      try {
        const headers = new Headers();
        for (const name of ["content-type", "content-length", "x-studio-stream-source"]) {
          const value = res.headers[name];
          if (typeof value === "string") headers.set(name, value);
        }
        resolve(new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>, { status, headers }));
      } catch (error) {
        res.destroy();
        reject(error);
      }
    });
    req.once("error", reject);
    req.end(body);
  });
}
