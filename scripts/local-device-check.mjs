#!/usr/bin/env node
// A standalone, opt-in loopback client. Run with Node 22. No telemetry, downloads or npm dependencies.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { arch, cpus, platform, release, totalmem } from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const usage = `Local LLM Lab · 本地端点自测 / loopback benchmark (Node 22)
node scripts/local-device-check.mjs --model qwen3:0.6b --out summary.json
node scripts/local-device-check.mjs --api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID
  --levels 1,2,4     固定在途数。可单测 1。单档最高 4
  --requests 4       每窗口计划数 1–120，不小于最高在途数
  --windows 1        每档独立窗口数 1–5。默认单窗仅用于探索
  --rate 2           可选，额外以固定速率投递，每秒 0.1–20 项
  --queue 2          固定速率时最多等待数 0–32
  --deadline-ms 5000 计划到达到答完的时限，含客户端排队
  --min-goodput 80   每个窗口每分钟至少按时答对的任务数（1–60000，配合 --max-miss-pct）
  --max-miss-pct 0   每个窗口允许答错、迟到或未完成的计划占比上限（0–99，整数百分比）
  --first-p50-ms 250 可选，每窗首字等待中位数上限。无可见流时无法核验
  --timeout-ms 30000 每个已派发请求的超时
  --max-seconds 180  整次测试的时间预算，含预热，最大 1800 秒
  --timing buffered  已知上游切片回放时关闭首字计时。默认 auto 只计观察到的流式内容
  --local-execution  主动声明模型也在这台设备执行。默认执行机未知
  --verify-artifact  仅 Ollama，运行前后核对本机目录中的模型摘要及引擎版本
  --details FILE     本机复核用逐请求明细
  --out FILE         可供自行审阅分享的汇总。省略则写至标准输出。文件不可已存在
仅限本机 Ollama (默认 127.0.0.1:11434) 或 OpenAI 兼容端点。请确认后端不会转发到计费服务。
固定中文收据题，1 次预热，默认 12 次计时请求。Ctrl+C 停止。不会上传结果。`;

const sha = value => createHash("sha256").update(value).digest("hex");
const round = n => Math.round(n * 1000) / 1000;
const validCount = x => Number.isSafeInteger(x) && x >= 0;
const publicTask = i => {
  const amount = 110 + i * 7;
  return {
    prompt: `收据显示实付${amount}元。只输出一个 JSON 对象，唯一字段 amount 必须是数字，等于实付金额。不要解释。/no_think`,
    amount,
  };
};

export function options(args) {
  const names = ["api", "base", "model", "levels", "requests", "windows", "rate", "queue",
    "deadline-ms", "timeout-ms", "max-seconds", "timing", "out", "details",
    "min-goodput", "max-miss-pct", "first-p50-ms"];
  const { values: v } = parseArgs({ args, options: {
    ...Object.fromEntries(names.map(name => [name, { type: "string" }])),
    "local-execution": { type: "boolean" }, "verify-artifact": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  } });
  if (v.help) return null;
  const api = v.api ?? "ollama";
  if (!["ollama", "openai"].includes(api)) throw Error("Use --api ollama or openai.");
  if (v["verify-artifact"] && api !== "ollama") throw Error("--verify-artifact requires --api ollama.");
  if (!v.model?.trim() || v.model.length > 256) throw Error("Specify a local --model identifier.");
  const base = new URL(v.base ?? (api === "ollama" ? "http://127.0.0.1:11434" : "http://127.0.0.1:1234"));
  if (!["http:", "https:"].includes(base.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
      || base.username || base.password || base.search || base.hash
      || !(api === "ollama" ? /^\/$/ : /^\/(?:v1\/?)?$/).test(base.pathname)) {
    throw Error("Only a loopback base URL without credentials, query or custom paths is allowed.");
  }
  if (base.hostname === "localhost") base.hostname = "127.0.0.1";
  base.pathname = api === "ollama" ? "/api/chat" : "/v1/chat/completions";
  const levels = (v.levels ?? "1,2,4").split(",").map(Number);
  if (!levels.every((n, i) => [1, 2, 4].includes(n) && (!i || levels[i - 1] < n)))
    throw Error("Use ascending unique --levels from 1,2,4.");
  function number(name, fallback, min, max, integer = true) {
    const value = Number(v[name] ?? fallback);
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)))
      throw Error(`Invalid --${name}. Expected ${min} to ${max}.`);
    return value;
  }
  const requests = number("requests", 4, levels.at(-1), 120);
  const windows = number("windows", 1, 1, 5);
  const rate = v.rate === undefined ? null : number("rate", null, 0.1, 20, false);
  const timing = v.timing ?? "auto";
  if (!["auto", "buffered"].includes(timing)) throw Error("Use --timing auto or buffered.");
  const useGoals = ["min-goodput", "max-miss-pct", "first-p50-ms"].some(name => v[name] !== undefined);
  if (useGoals && (!v["min-goodput"]?.trim() || !v["max-miss-pct"]?.trim())) {
    throw Error("Specify both --min-goodput and --max-miss-pct to set load goals.");
  }
  const goals = useGoals ? {
    minGoodput: number("min-goodput", null, 1, 60000),
    maxMissPct: number("max-miss-pct", null, 0, 99),
    firstP50Ms: v["first-p50-ms"] === undefined ? null : number("first-p50-ms", null, 1, 300000),
  } : undefined;
  const recipe = {
    id: "zh-receipt-amount.v1", api, levels, requests, windows, rate, timing,
    queue: number("queue", 2, 0, 32),
    deadlineMs: number("deadline-ms", 5000, 1, 300000),
    timeoutMs: number("timeout-ms", 30000, 1, 300000),
    maxSeconds: number("max-seconds", 180, 1, 1800),
    ...(goals ? { goals } : {}),
    temperature: 0, maxTokens: 80, warmups: 1, strictRule: "one-numeric-amount-exact",
    tasksSha256: sha(JSON.stringify(Array.from({ length: requests + 1 }, (_, i) => publicTask(i - 1)))),
  };
  return {
    recipe, endpoint: base, model: v.model.trim(), local: Boolean(v["local-execution"]),
    verifyArtifact: Boolean(v["verify-artifact"]),
    out: v.out, details: v.details,
  };
}

// A response must finish and identify the requested model. Never copy server text or raw errors to receipts.
function receive(url, body, signal) {
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((accept, reject) => {
    // Use a direct numeric loopback connection, with no proxy, cookies, retries or redirect following.
    const req = request(url, {
      method: body === undefined ? "GET" : "POST", signal, agent: false,
      headers: body === undefined ? {} : { "content-type": "application/json", "content-length": Buffer.byteLength(body) },
    }, accept);
    req.on("error", reject);
    req.end(body);
  });
}

// Inventory is read only on explicit opt-in. Never save the catalog, paths or raw service replies.
async function catalogEntry(cfg, signal) {
  if (!cfg.verifyArtifact || signal.aborted) return null;
  const read = async path => {
    const res = await receive(new URL(path, cfg.endpoint), undefined,
      AbortSignal.any([signal, AbortSignal.timeout(2500)]));
    if (res.statusCode !== 200) { res.destroy(); return null; }
    let bytes = 0;
    const chunks = [];
    for await (const chunk of res) {
      if ((bytes += chunk.length) > 1024 * 1024) return null;
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  };
  try {
    const catalog = await read("/api/tags");
    const matches = catalog?.models?.filter(m => m.name === cfg.model);
    if (matches?.length !== 1) return null;
    const digest = matches[0].digest?.replace(/^sha256:/, "");
    const quantization = matches[0].details?.quantization_level;
    if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest) ||
        typeof quantization !== "string" || !/^[a-zA-Z0-9_.-]{1,32}$/.test(quantization)) return null;
    const version = (await read("/api/version"))?.version;
    if (typeof version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) return null;
    return { digest, quantization, version };
  } catch { return null; }
}

function visible(raw) {
  const text = raw.trimStart();
  if ("<think>".startsWith(text)) return "";
  if (!text.startsWith("<think>")) return text.trim();
  const end = text.indexOf("</think>");
  return end < 0 ? "" : text.slice(end + 8).trim();
}

async function readAnswer(res, cfg, row, now) {
  const isOllama = cfg.recipe.api === "ollama";
  const type = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  const sse = type === "text/event-stream";
  const ndjson = ["application/x-ndjson", "application/ndjson"].includes(type);
  const stream = sse || ndjson;
  const timed = stream && cfg.recipe.timing !== "buffered";
  row.transport = sse ? "sse" : ndjson ? "ndjson" : "buffered";
  if (res.statusCode !== 200) {
    row.httpStatus = res.statusCode;
    res.destroy();
    return "http-error";
  }
  let answer = "", buffer = "", bytes = 0, done = false, identified = false, truncated = false;
  function packet(line) {
    let data = line.trim();
    if (sse) {
      if (!data.startsWith("data:")) return;
      data = data.slice(5).trim();
      if (data === "[DONE]") { done = true; return; }
    }
    if (!data) return;
    const obj = JSON.parse(data);
    if (obj.error) throw Error("service-error");
    if (obj.model != null) {
      if (obj.model !== cfg.model && !(isOllama && obj.model === cfg.model + ":latest"))
        throw Error("identity-mismatch");
      identified = true;
    }
    const choice = obj.choices?.[0];
    const message = isOllama ? obj.message : choice?.delta ?? choice?.message;
    const piece = message?.content ?? "";
    const reasoning = message?.thinking ?? message?.reasoning_content ?? message?.reasoning;
    if (typeof piece !== "string") throw Error("invalid-payload");
    if (timed && (piece.trim() || reasoning)) row.firstDeltaMs ??= now();
    answer += piece;
    if (timed && visible(answer)) row.firstVisibleMs ??= now();
    const promptTokens = isOllama ? obj.prompt_eval_count : obj.usage?.prompt_tokens;
    const outputTokens = isOllama ? obj.eval_count : obj.usage?.completion_tokens;
    if (validCount(promptTokens)) row.promptTokens = promptTokens;
    if (validCount(outputTokens)) row.outputTokens = outputTokens;
    if (isOllama && validCount(obj.load_duration)) row.loadMs = round(obj.load_duration / 1e6);
    const reason = isOllama ? obj.done_reason : choice?.finish_reason;
    if (reason && reason !== "stop") truncated = true;
    if (isOllama ? obj.done === true : Boolean(reason)) done = true;
  }
  for await (const chunk of res) {
    bytes += chunk.length;
    if (bytes > 512 * 1024) throw Error("response-too-large");
    buffer += chunk;
    if (stream) {
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines) packet(line);
    }
  }
  packet(buffer);
  if (!done) return "incomplete";
  if (!identified) return "identity-missing";
  if (truncated) return "truncated";
  const content = visible(answer);
  if (!content) return "empty";
  // Check the raw JSON shape as well: JSON.parse silently accepts repeated keys.
  row.correct = /^\{\s*"amount"\s*:\s*(?:0|[1-9]\d*)(?:\.\d+)?\s*\}$/.test(content)
    && Number(content.slice(content.indexOf(":") + 1, -1)) === publicTask(row.index).amount;
  return "success";
}

async function attempt(cfg, row, now, signal) {
  const { recipe, model } = cfg;
  const fields = recipe.api === "ollama"
    ? { think: false, options: { temperature: recipe.temperature, num_predict: recipe.maxTokens } }
    : { temperature: recipe.temperature, max_tokens: recipe.maxTokens };
  const body = JSON.stringify({ model, stream: true, ...fields,
    messages: [{ role: "user", content: publicTask(row.index).prompt }] });
  const timeout = AbortSignal.timeout(recipe.timeoutMs);
  const ongoing = AbortSignal.any([signal, timeout]);
  row.dispatchedMs = now();
  try {
    const response = await receive(cfg.endpoint, body, ongoing);
    response.setEncoding("utf8");
    row.status = await readAnswer(response, cfg, row, now);
  } catch (err) {
    const safe = ["identity-mismatch", "service-error", "response-too-large", "invalid-payload"];
    row.status = signal.aborted ? "cancelled" : timeout.aborted ? "timeout" :
      safe.includes(err.message) ? err.message : err instanceof SyntaxError ? "invalid-payload" : "connection-error";
  }
  row.endedMs = now();
  row.queueMs = round(row.dispatchedMs - row.plannedMs);
  row.serviceMs = round(row.endedMs - row.dispatchedMs);
  row.elapsedMs = round(row.endedMs - row.plannedMs);
  row.timely = row.status === "success" && row.elapsedMs <= recipe.deadlineMs;
}

function percentile(values, p, min = 1) {
  if (values.length < min) return null;
  return [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1];
}

export function summarize(rows, durationMs) {
  const ok = rows.filter(row => row.status === "success");
  const elapsed = ok.map(row => row.elapsedMs);
  const sent = rows.filter(row => row.dispatchedMs != null);
  const onTime = ok.filter(row => row.timely);
  const good = onTime.filter(row => row.correct);
  const firstVisible = ok.filter(row => row.firstVisibleMs != null)
    .map(row => round(row.firstVisibleMs - row.plannedMs));
  const timeouts = rows.filter(row => row.status === "timeout").length;
  const cancelled = rows.filter(row => row.status === "cancelled").length;
  return {
    planned: rows.length, dispatched: sent.length, succeeded: ok.length,
    correct: ok.filter(row => row.correct).length, timely: onTime.length, correctTimely: good.length,
    timeouts, cancelled, failed: sent.length - ok.length - timeouts - cancelled, unsent: rows.length - sent.length,
    queueFull: rows.filter(row => row.status === "queue-full").length,
    durationMs, p50Ms: percentile(elapsed, .5), p95Ms: percentile(elapsed, .95, 20),
    p99Ms: percentile(elapsed, .99, 100), firstVisibleP50Ms: percentile(firstVisible, .5),
    firstVisibleCount: firstVisible.length, queueP50Ms: percentile(sent.map(row => row.queueMs), .5),
    serviceGoodputRps: durationMs > 0 ? round(onTime.length * 1000 / durationMs) : null,
    businessGoodputPerMin: durationMs > 0 ? round(good.length * 60000 / durationMs) : null,
  };
}

function newRow(index) {
  return { index, status: "unsent", plannedMs: null, enqueuedMs: null, dispatchedMs: null,
    firstDeltaMs: null, firstVisibleMs: null, endedMs: null, queueMs: null, serviceMs: null,
    elapsedMs: null, promptTokens: null, outputTokens: null, correct: false, timely: false };
}

async function measure(cfg, level, window, rate, signal) {
  const { requests, queue } = cfg.recipe;
  const rows = Array.from({ length: requests }, (_, i) => newRow(i));
  const active = new Set(), waiting = [];
  let maxInFlight = 0;
  const start = performance.now();
  const now = () => round(performance.now() - start);
  function dispatch(row) {
    const p = attempt(cfg, row, now, signal).finally(() => {
      active.delete(p);
      if (!signal.aborted && waiting.length) dispatch(waiting.shift());
    });
    active.add(p);
    maxInFlight = Math.max(maxInFlight, active.size);
  }
  if (rate) {
    // All arrivals are fixed before the window starts. A busy server cannot silently lower the offered load.
    for (const row of rows) row.plannedMs = round(row.index * 1000 / rate);
    for (const row of rows) {
      while (row.plannedMs > now() && !signal.aborted)
        await sleep(Math.ceil(row.plannedMs - now()), null, { signal }).catch(() => {});
      if (signal.aborted) break;
      if (active.size < level) {
        row.enqueuedMs = now();
        dispatch(row);
      } else if (waiting.length < queue) {
        row.enqueuedMs = now();
        waiting.push(row);
      } else {
        row.status = "queue-full";
        row.endedMs = now();
      }
    }
  } else {
    for (const row of rows) {
      if (active.size >= level) await Promise.race(active);
      if (signal.aborted) break;
      row.plannedMs = row.enqueuedMs = now();
      dispatch(row);
    }
  }
  while (active.size) await Promise.all(active);
  const endMs = now();
  const durationMs = rate && !signal.aborted ? Math.max(endMs, round(requests * 1000 / rate)) : endMs;
  if (durationMs > endMs) await sleep(Math.ceil(durationMs - endMs), null, { signal }).catch(() => {});
  const incomplete = signal.aborted || rows.some(r => ["timeout", "connection-error", "cancelled", "unsent"].includes(r.status));
  const summary = {
    mode: rate ? "rate" : "closed", level, window, rate, maxInFlight, incomplete,
    ...summarize(rows, signal.aborted ? now() : durationMs),
  };
  if (incomplete) summary.serviceGoodputRps = summary.businessGoodputPerMin = null;
  return { summary, rows };
}

export async function check(cfg, stop = new AbortController().signal) {
  const { recipe } = cfg;
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const controller = {
    platform: platform(), release: release(), arch: arch(),
    chip: cpus()[0]?.model?.trim().slice(0, 100) || null,
    memoryGiB: round(totalmem() / 2 ** 30), node: process.versions.node,
  };
  const execution = { source: cfg.local ? "user-declared-local" : "unknown" };
  const stages = [], details = [];
  const budget = AbortSignal.timeout(recipe.maxSeconds * 1000);
  const signal = AbortSignal.any([stop, budget]);
  const warmup = newRow(-1);
  const begin = performance.now();
  const before = await catalogEntry(cfg, signal);
  if (!signal.aborted) {
    warmup.plannedMs = warmup.enqueuedMs = 0;
    await attempt(cfg, warmup, () => round(performance.now() - begin), signal);
  }
  let stopped = warmup.status !== "success" ? "warmup-failed" : null;
  const plans = recipe.levels.map(level => ({ level, rate: null }));
  if (recipe.rate) plans.push({ level: recipe.levels.at(-1), rate: recipe.rate });
  outer: for (const { level, rate } of plans) {
    for (let window = 1; window <= recipe.windows; window++) {
      if (signal.aborted || stopped) break outer;
      const { summary, rows } = await measure(cfg, level, window, rate, signal);
      stages.push(summary);
      details.push({ mode: summary.mode, level, window, rows });
      if (summary.incomplete || summary.failed) stopped = "stage-failed";
    }
  }
  const after = before && !signal.aborted ? await catalogEntry(cfg, signal) : null;
  const artifact = !before || !after ? { status: "unknown" } :
    JSON.stringify(before) !== JSON.stringify(after) ? { status: "changed" } :
    { status: "catalog-match", ...after };
  if (signal.aborted) stopped = budget.aborted ? "budget" : "cancelled";
  return {
    summary: {
      schema: "local-llm-lab.device-check.v1", runId, startedAt, controller, execution,
      recipe, recipeSha256: sha(JSON.stringify(recipe)), modelHash: sha(cfg.model),
      ...(cfg.verifyArtifact ? { artifact } : {}),
      warmup, stages, stopped, elapsedMs: round(performance.now() - begin),
    },
    details: { runId, stages: details },
  };
}

async function main() {
  const cfg = options(process.argv.slice(2));
  if (!cfg) return console.log(usage);
  if ((cfg.out && existsSync(cfg.out)) || (cfg.details && existsSync(cfg.details)) ||
      (cfg.out && cfg.details && resolve(cfg.out) === resolve(cfg.details))) {
    throw Error("Choose separate, new --out and --details filenames.");
  }
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());
  const { summary, details } = await check(cfg, stop.signal);
  const json = value => JSON.stringify(value, null, 2) + "\n";
  if (cfg.out) writeFileSync(cfg.out, json(summary), { flag: "wx", mode: 0o600 });
  else process.stdout.write(json(summary));
  if (cfg.details) writeFileSync(cfg.details, json(details), { flag: "wx", mode: 0o600 });
  if (summary.stopped) {
    console.error("Stopped:", summary.stopped, "Warmup:", summary.warmup.status);
    process.exitCode = summary.stopped === "cancelled" ? 130 : 2;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
