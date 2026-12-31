// One synthetic prompt on an already installed loopback target. Never read a user worksheet.
import { randomUUID, createHash } from "node:crypto";
import { mkdirSync, writeFileSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { request } from "node:http";
import { checkTrialTarget, localTrialCatalog } from "../features/benchmark/trial-catalog";
import { collectMachine } from "../features/benchmark/portable-machine-server";
import { publicWaitPlan } from "../features/benchmark/capture-sample";
import { portableKey, portableTasks } from "../features/benchmark/portable-sheet";
import { readPressure } from "./local-device-check.mjs";

async function main() {
  const [flag, name, dir, ...more] = process.argv.slice(2);
  if (flag !== "--one" || !name || !dir || more.length)
    throw Error("Usage: node --import tsx scripts/measure-public-wait.ts --one MODEL NEW_FOLDER");
  const signal = AbortSignal.timeout(15000);
  const target = (await localTrialCatalog(signal)).targets.find((m) => m.name === name);
  if (!target || target.bytes > 2_000_000_000 || (await checkTrialTarget(target, signal)) !== "ready")
    throw Error("Choose one local completion model under 2 GB.");
  const snapshot = await collectMachine(signal, target.digest);
  const model = snapshot.models?.find((m) => m.name === target.name);
  if (
    !model ||
    model.digest !== target.digest ||
    model.capability !== "completion" ||
    model.resident !== "absent" ||
    snapshot.models?.some((m) => m.resident !== "absent") ||
    snapshot.pressure?.level !== "normal"
  )
    throw Error("Check available memory, model identity and running models first.");
  const plan = publicWaitPlan();
  const body = {
    model: name,
    prompt: plan.tasks[0].prompt,
    think: false,
    stream: true,
    format: "json",
    keep_alive: 0,
    options: { num_predict: 48, num_ctx: 1024, temperature: 0 },
  };
  mkdirSync(dir, { mode: 0o700 });
  const write = (f: string, content: string | Buffer) =>
    writeFileSync(join(dir, f), content, { flag: "wx", mode: 0o600 });
  const space = statfsSync(dir);
  if (
    space.bavail * space.bsize < 4 * 1024 ** 3 ||
    (await checkTrialTarget(target, signal)) !== "ready" ||
    readPressure()?.level !== "normal"
  )
    throw Error("Preflight failed.");
  write("key.json", portableKey(plan));
  write("tasks.jsonl", portableTasks(plan));
  const clock = randomUUID(),
    requestId = randomUUID();
  write("request.json", JSON.stringify({ clock, request: requestId, target, body }, null, 2));
  const start = performance.now(),
    now = () => Math.floor(performance.now() - start);
  let sent: number | undefined,
    firstByte: number | undefined,
    bytes = 0,
    pending = false,
    failed = false;
  const frames: Array<{ seq: number; at: number }> = [];
  const chunks: Buffer[] = [];
  const frame = (at: number) => {
    if (pending) frames.push({ seq: frames.length + 1, at });
    pending = false;
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const data = JSON.stringify(body);
      const req = request(
        {
          hostname: "127.0.0.1",
          port: 11434,
          agent: false,
          method: "POST",
          path: "/api/generate",
          signal: AbortSignal.timeout(120000),
          headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.destroy();
            reject(Error("HTTP"));
            return;
          }
          res.on("error", reject);
          res.on("data", (chunk: Buffer) => {
            const at = now();
            firstByte ??= at;
            if ((bytes += chunk.length) > 262144) {
              res.destroy(Error("size"));
              return;
            }
            chunks.push(chunk);
            // Timestamp a frame only when the NDJSON line has been received in full.
            for (const b of chunk) {
              if (b === 10 || b === 13) frame(at);
              else if (b !== 32 && b !== 9) pending = true;
            }
          });
          res.on("end", resolve);
        },
      );
      req.on("error", reject);
      sent = now();
      req.end(data);
    });
  } catch {
    failed = true;
  }
  const ended = now();
  frame(ended);
  const raw = Buffer.concat(chunks);
  write("response.ndjson", raw);
  const timing = {
    format: "studio.client-clock.v1",
    unit: "ms",
    digest: createHash("sha256").update(raw).digest("hex"),
    clock,
    request: requestId,
    started: 0,
    sent,
    firstByte,
    ended,
    frames,
    cache: "fresh",
  };
  write("client.json", JSON.stringify(timing, null, 2));
  const stable = await checkTrialTarget(target, AbortSignal.timeout(12000)).catch(() => "unknown");
  const summary = {
    frames: frames.length,
    firstByte,
    ended,
    transport: failed ? "interrupted" : "ended",
    after: stable,
  };
  write("capture.json", JSON.stringify(summary, null, 2));
  console.log(summary);
  if (failed || stable !== "ready") process.exitCode = 1;
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
