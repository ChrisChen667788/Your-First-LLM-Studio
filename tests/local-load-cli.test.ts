import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";

// Only the OpenAI-compatible wire contract is simulated here, not vLLM performance.
test("load CLI separates warm-up, exact answers and failures without publishing prompts", async t => {
  let count = 0, active = 0, peak = 0, failure = false;
  let releaseFirst: (() => void) | undefined;
  const model = "local-load-fixture";
  const server = createServer(async (req, res) => {
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: model }] }));
    if (req.url !== "/v1/chat/completions") { res.statusCode = 404; return res.end(); }
    const index = count++;
    active++;
    peak = Math.max(active, peak);
    // Hold the first concurrent request until its partner actually arrives.
    if (index === 5) await new Promise<void>(resolve => {
      const timer = setTimeout(resolve, 10_000);
      releaseFirst = () => { clearTimeout(timer); resolve(); };
    });
    if (index === 6) releaseFirst?.();
    active--;
    if (failure && index === 2) {
      res.statusCode = 503;
      return res.end("diagnostic text must stay private");
    }
    const content = ["3","11","14","17","12","11","14","17","extra text 12"][index];
    const frame = { model, choices: [{ delta: { content }, finish_reason: "stop" }] };
    res.setHeader("Content-type", "text/event-stream");
    res.end("data: " + JSON.stringify(frame) + "\n\ndata: [DONE]\n\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address() as AddressInfo;
  const args = ["--import","tsx","scripts/measure-local-load.ts","vllm",model,String(port)];
  const run = () => new Promise<{code: number | string; stdout: string}>((resolve, reject) => {
    execFile(process.execPath, args, { timeout: 90_000 }, (error, stdout, stderr) => {
      if (!stdout.trim()) { reject(Error(stderr)); return; }
      resolve({ code: error?.code ?? 0, stdout });
    });
  });
  const result = await run();
  assert.equal(result.code, 0);
  const report = JSON.parse(result.stdout);
  assert.equal(report.protocol, "compatible");
  assert.equal(report.warmup.index, -1);
  assert.equal(count, 9);
  assert.equal(peak, 2);
  assert.equal(report.batches[0].correct, 4);
  assert.equal(report.batches[1].completed, 4);
  assert.equal(report.batches[1].correct, 3);
  assert.doesNotMatch(result.stdout, /Calculate|extra text|local-load-fixture/);
  count = 0;
  failure = true;
  const stopped = await run();
  assert.equal(stopped.code, 1);
  assert.equal(count, 3);
  const { batches } = JSON.parse(stopped.stdout);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].planned, 4);
  assert.equal(batches[0].completed, 1);
  assert.equal(batches[0].rows.length, 2);
  assert.doesNotMatch(stopped.stdout, /diagnostic text/);
});
