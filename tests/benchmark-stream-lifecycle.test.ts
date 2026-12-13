import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { fetchWithTimeout, readNdjsonStream } from "@/features/benchmark/run-network";

test("stop cancels the actual body after a managed endpoint sends headers", async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.write('{"type":"delta","delta":"a"}\n');
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const controller = new AbortController();
    const response = await fetchWithTimeout("http://127.0.0.1:" + address.port, {}, 5000, controller.signal);
    await assert.rejects(readNdjsonStream(response, () => controller.abort(), 2000), { name: "AbortError" });
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("managed body idle timeout cancels a stalled stream", async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({ cancel() { cancelled = true; } });
  await assert.rejects(readNdjsonStream(new Response(stream), () => {}, 15), /idle timeout/);
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});
