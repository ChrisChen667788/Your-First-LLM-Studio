import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";

test("mutation origin matches the original loopback authority after Next URL normalization", async () => {
  async function send(url: string, host: string, headers: Record<string, string> = {}) {
    const request = new NextRequest(`${url}/api/benchmarks/endpoints`, { method: "POST", headers: { host, ...headers } });
    return middleware(request);
  }
  for (const literal of ["127.0.0.1", "[::1]"]) {
    const host = literal + ":3067";
    const origin = "http://" + host;
    assert.equal(new URL(new NextRequest(origin).url).hostname, "localhost");
    assert.equal((await send(origin, host, { origin })).headers.get("x-middleware-next"), "1");
    assert.equal((await send(origin, host, { referer: origin + "/benchmarks" })).status, 200);
    assert.equal((await send(origin, host, { origin: "http://localhost:3067" })).status, 403);
    assert.equal((await send(origin, host, { referer: "http://localhost:3067/benchmarks" })).status, 403);
    assert.equal((await send(origin, host, { origin: origin + "/path" })).status, 403);
    assert.equal((await send(origin, host, { origin, "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await send(origin, host, { origin, "content-length": String(8 * 1024 * 1024 + 1) })).status, 413);
    assert.equal((await send(origin, literal + ":3068")).status, 400);
    assert.equal((await send("http://app.example:3067", host)).status, 400);
  }
  const url = "http://localhost:3067";
  for (const host of ["127.0.0.2:3067", "127.1:3067", "localhost.evil:3067", "127.0.0.1", "localhost:3068"]) {
    assert.equal((await send(url, host)).status, 400);
  }
  assert.equal((await send(url, "127.0.0.1:3067", { origin: "http://127.1:3067" })).status, 403);
  assert.equal((await send(url, "127.0.0.1:3067", { origin: "https://127.0.0.1:3067" })).status, 403);
  assert.equal((await send(url, "localhost:3067", { origin: "http://127.0.0.1:3067" })).status, 403);
  assert.equal((await send(url, "localhost:3067", { origin: url })).status, 200);
});
