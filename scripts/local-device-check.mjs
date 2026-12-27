#!/usr/bin/env node
// A standalone, opt-in loopback client. Run with Node 22. No telemetry, downloads or npm dependencies.
import { createHash, randomUUID } from "node:crypto";
import { accessSync, constants, existsSync, readFileSync, statSync, realpathSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { arch, cpus, freemem, platform, release, totalmem } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { isDeepStrictEqual, parseArgs } from "node:util";

const usage = `First LLM Studio · 本地端点自测 / loopback benchmark (Node 22)
node scripts/local-device-check.mjs --model qwen3.5:0.8b --out summary.json
node scripts/local-device-check.mjs --api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID
  --levels 1,2,4     从 1 开始逐档增加到 2 或 4。前一档达标且压力正常才升档
  --requests 4       每窗口计划数 1–120，不小于最高在途数
  --windows 1        每档独立窗口数 1–5。默认单窗仅用于探索
  --rate 2           可选，末档达标后以固定速率投递，每秒 0.1–20 项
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
  --remote-execution 声明本机端口转发至远端推理，不据此推断本机容量
  --language en      Input language: zh (default), en or ja. 题目语言与界面语言分开。
  --workload control 同金额的四组对照，--requests 为 4 的倍数
  --workload mixed   长短收据交替。默认 short，沿用原公开短题
  --pressure-limit warning   内存警告即停。默认 critical，内存压力严重时立即停止
  --save-recipe FILE 保存可携带配方和公开题。中断后也可用新窗口重测
  --recipe FILE      重放配方，必须用 --model 重新绑定本地模型。不可覆盖负载参数
  --details FILE     本机复核用逐请求明细
  --receipt-version 1   供旧版查看器读取。默认 2，记录窗口压力和预热前后驻留状态
  --failure-answers  仅在 --details 内保存未达标请求的原答，切勿分享
  --out FILE         可供自行审阅分享的汇总。省略则写至标准输出。文件不可已存在
仅限本机 Ollama (默认 127.0.0.1:11434) 或 OpenAI 兼容端点。请确认后端不会转发到计费服务。
未设目标时，前一档每个窗口均按时答对全部任务才升档。只用定时到达观测排队。
固定收据题，1 次预热，默认最多 12 次计时请求。Ctrl+C 停止。不会上传结果。`;

const sha = value => createHash("sha256").update(value).digest("hex");
const round = n => Math.round(n * 1000) / 1000;
const validCount = x => Number.isSafeInteger(x) && x >= 0;
const workloadOf = id => id.endsWith("-control.v1") ? "control" : id.endsWith("-amount-mixed.v1") ? "mixed" : "short";
function conditionAt(index) {
  return (index + Math.floor(index / 4)) % 4;
}

function renderTask(language, amount, count, prices) {
  const context = count === 0 ? "" : language === "en" ? "Store records. Read only the final receipt.\n" :
    language === "ja" ? "店舗の記録です。最後のレシートだけを読んでください。\n" :
    "以下是门店记录。只读取最后一张收据。\n";
  const records = Array.from({ length: count }, (_, j) => {
    if (language === "en") {
      const field = prices ? `listed price $${210 + j}` : `shelf number ${210 + j}`;
      return `Record ${j + 1}: packed for customer pickup, ${field}. Voided. Exclude from the amount paid.\n`;
    }
    if (language === "ja") {
      const field = prices ? `表示価格${210 + j}円` : `棚番号${210 + j}`;
      return `${j + 1}件目：商品は梱包済み、店頭受け取り、${field}。この記録は取り消し済みです。支払額には含めません。\n`;
    }
    const field = prices ? `订单标价${210 + j}元` : `货架编号${210 + j}号`;
    return `第${j + 1}笔：商品已打包，顾客自提，${field}。此记录已作废，不计入实付。\n`;
  }).join("");
  const question = language === "en"
    ? `Receipt: amount paid $${amount}. Return only a JSON object with a single numeric field named amount equal to the amount paid. No explanation. /no_think`
    : language === "ja"
      ? `レシートの実際の支払額は${amount}円です。支払額を数値で示す amount だけを含む JSON オブジェクトを出力してください。説明は不要です。/no_think`
      : `收据显示实付${amount}元。只输出一个 JSON 对象，唯一字段 amount 必须是数字，等于实付金额。不要解释。/no_think`;
  return { prompt: context + records + question, amount };
}

function publicTask(index, id) {
  const language = id.split("-")[0];
  const mode = workloadOf(id);
  if (mode === "control" && index >= 0) {
    const condition = conditionAt(index);
    const base = 117 + 14 * Math.floor(index / 4);
    return renderTask(language, base >= 210 ? base + 28 : base, condition < 2 ? 1 : 24, condition % 2 === 1);
  }
  return renderTask(language, 110 + index * 7, mode === "mixed" && index % 2 === 1 ? 24 : 0, true);
}

const publicTasks = recipe => Array.from({ length: recipe.requests + 1 }, (_, i) => publicTask(i - 1, recipe.id));
const recipeHash = recipe => sha(JSON.stringify(recipe));

export function portableRecipe(summary) {
  const { recipe, runId, stopped, artifact } = summary;
  return {
    schema: "local-llm-lab.device-recipe.v1", recipe, recipeSha256: recipeHash(recipe),
    tasks: publicTasks(recipe), originRunId: runId, restart: Boolean(stopped),
    ...(artifact?.status === "catalog-match" ? { expectedArtifact: {
      digest: artifact.digest, quantization: artifact.quantization, version: artifact.version,
    } } : {}),
  };
}

// Treat the file as data only. Rebuild with the same bounds as a new run and only use local endpoint flags.
function rebind(flags) {
  const allowed = ["recipe", "base", "model", "out", "details", "failure-answers", "save-recipe",
    "local-execution", "remote-execution", "verify-artifact", "receipt-version"];
  if (Object.keys(flags).some(k => !allowed.includes(k))) throw Error("Cannot override a saved recipe.");
  const stat = statSync(flags.recipe);
  if (!stat.isFile() || stat.size > 512 * 1024) throw Error("Invalid recipe file.");
  let input;
  try { input = JSON.parse(readFileSync(flags.recipe, "utf8")); } catch { throw Error("Invalid recipe JSON."); }
  const { recipe: r, expectedArtifact: a, originRunId: runId, restart } = input;
  if (typeof r?.id !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(runId) ||
      typeof runId !== "string" || typeof restart !== "boolean" || !Array.isArray(r?.levels) ||
      (a !== undefined && (r.api !== "ollama" || typeof a?.digest !== "string" || !/^[a-f0-9]{64}$/.test(a.digest) ||
        typeof a.quantization !== "string" || !/^[\w.-]{1,32}$/.test(a.quantization) ||
        typeof a.version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(a.version)))) throw Error("Invalid recipe fields.");
  const args = {
    ...flags, recipe: undefined, api: r.api, levels: r.levels.join(","), windows: r.windows, requests: r.requests,
    timing: r.timing, rate: r.rate, queue: r.queue, "deadline-ms": r.deadlineMs, "timeout-ms": r.timeoutMs,
    "max-seconds": r.maxSeconds, "min-goodput": r.goals?.minGoodput, "max-miss-pct": r.goals?.maxMissPct,
    "first-p50-ms": r.goals?.firstP50Ms, "pressure-limit": r.pressureLimit,
    workload: workloadOf(r.id), language: r.inputLanguage, "verify-artifact": Boolean(a || flags["verify-artifact"]),
  };
  const cfg = options(Object.entries(args).flatMap(([key, val]) =>
    val == null || val === false ? [] : val === true ? ["--" + key] : ["--" + key + "=" + val]));
  const expected = portableRecipe({ recipe: cfg.recipe, runId, stopped: restart, artifact: a && { ...a, status: "catalog-match" } });
  if (!isDeepStrictEqual(input, expected)) throw Error("Recipe, public tasks or checksum mismatch.");
  return { ...cfg, expectedArtifact: a, repeat: { originRunId: runId, restart } };
}

export function options(args) {
  const names = ["api", "base", "model", "levels", "requests", "windows", "rate", "queue",
    "deadline-ms", "timeout-ms", "max-seconds", "timing", "out", "details",
    "recipe", "save-recipe", "language", "workload", "pressure-limit", "receipt-version",
    "min-goodput", "max-miss-pct", "first-p50-ms"];
  const { values: v } = parseArgs({ args, options: {
    ...Object.fromEntries(names.map(name => [name, { type: "string" }])),
    "local-execution": { type: "boolean" }, "verify-artifact": { type: "boolean" },
    "remote-execution": { type: "boolean" }, "failure-answers": { type: "boolean" },
    help: { type: "boolean", short: "h" },
  } });
  if (v.help) return null;
  if (!["1", "2"].includes(v["receipt-version"] ?? "2")) throw Error("Use --receipt-version 1 or 2.");
  if (v.recipe !== undefined) return rebind(v);
  if (v["remote-execution"] && v["local-execution"]) throw Error("Choose one execution location.");
  if (v["failure-answers"] && !v.details) throw Error("--failure-answers requires --details.");
  if (!["short", "mixed", "control"].includes(v.workload ?? "short")) throw Error("Use --workload short, mixed or control.");
  if (!["warning", "critical"].includes(v["pressure-limit"] ?? "critical")) throw Error("Invalid --pressure-limit.");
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
  if (!levels.every((n, i) => n === [1, 2, 4][i]))
    throw Error("Start at 1 and do not skip levels. Use --levels 1, 1,2 or 1,2,4.");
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
  if (v.workload === "mixed" && requests < 2) throw Error("Mixed workload requires at least two requests.");
  if (v.workload === "control" && requests % 4 !== 0) throw Error("Use a multiple of four requests for the control workload.");
  const language = v.language ?? "zh";
  if (!["zh", "en", "ja"].includes(language)) throw Error("Use --language zh, en or ja.");
  const task = v.workload === "control" ? "control" : v.workload === "mixed" ? "amount-mixed" : "amount";
  const id = language + "-receipt-" + task + ".v1";
  const recipe = {
    id, ...(language !== "zh" ? { inputLanguage: language } : {}), api, levels, requests, windows, rate, timing,
    queue: number("queue", 2, 0, 32),
    deadlineMs: number("deadline-ms", 5000, 1, 300000),
    timeoutMs: number("timeout-ms", 30000, 1, 300000),
    maxSeconds: number("max-seconds", 180, 1, 1800),
    ...(goals ? { goals } : {}),
    ...(v["pressure-limit"] === "warning" ? { pressureLimit: "warning" } : {}),
    temperature: 0, maxTokens: 80, warmups: 1, strictRule: "one-numeric-amount-exact",
    tasksSha256: sha(JSON.stringify(publicTasks({ id, requests }))),
  };
  return {
    recipe, endpoint: base, model: v.model.trim(), local: Boolean(v["local-execution"]),
    verifyArtifact: Boolean(v["verify-artifact"]), receiptVersion: Number(v["receipt-version"] ?? 2),
    remote: Boolean(v["remote-execution"]), keepAnswers: Boolean(v["failure-answers"]),
    out: v.out, details: v.details, saveRecipe: v["save-recipe"],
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
async function readInventory(cfg, signal, path) {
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
}

async function catalogEntry(cfg, signal) {
  if (!cfg.verifyArtifact || signal.aborted) return null;
  try {
    const catalog = await readInventory(cfg, signal, "/api/tags");
    const matches = catalog?.models?.filter(m => m.name === cfg.model);
    if (matches?.length !== 1) return null;
    if (cfg.requireLocalGuard && (matches[0].remote_model || matches[0].remote_host)) return null;
    const digest = matches[0].digest?.replace(/^sha256:/, "");
    const quantization = matches[0].details?.quantization_level;
    if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest) ||
        typeof quantization !== "string" || !/^[a-zA-Z0-9_.-]{1,32}$/.test(quantization)) return null;
    const version = (await readInventory(cfg, signal, "/api/version"))?.version;
    if (typeof version !== "string" || !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(version)) return null;
    return { digest, quantization, version };
  } catch { return null; }
}

const noObservation = status => ({ status, identity: "none", others: null });

// Keep identifiers transient. A name alone cannot prove that the artifact is
// loaded. An incomplete inventory cannot establish absence either.
async function observeResidency(cfg, signal, artifact, attempted) {
  if (cfg.recipe.api !== "ollama") return noObservation("unsupported");
  if (!cfg.local || !cfg.verifyArtifact) return noObservation("not-requested");
  if (!attempted || signal.aborted) return noObservation("not-run");
  if (!artifact) return noObservation("unavailable");
  try {
    const loaded = (await readInventory(cfg, signal, "/api/ps"))?.models;
    if (!Array.isArray(loaded) || loaded.length > 10000) return noObservation("unavailable");
    let exact = 0, nameOnly = 0, unidentified = 0;
    for (const m of loaded) {
      const name = m?.name ?? m?.model;
      const same = name === cfg.model;
      if (m?.digest == null) {
        if (typeof name !== "string" || !name.trim()) return noObservation("unavailable");
        if (same) nameOnly++;
        else unidentified++;
      } else {
        if (typeof m.digest !== "string" || !/^(sha256:)?[0-9a-f]{64}$/.test(m.digest))
          return noObservation("unavailable");
        if (m.digest.replace(/^sha256:/, "") === artifact.digest) exact++;
        else if (same) return noObservation("unavailable");
      }
    }
    if (exact || nameOnly) return {
      status: "resident", identity: exact ? "digest" : "name",
      others: unidentified ? null : loaded.length - exact - nameOnly,
    };
    return unidentified ? noObservation("unavailable") :
      { status: "not-resident", identity: "none", others: loaded.length };
  } catch { return noObservation("unavailable"); }
}

// Match leading reasoning blocks across arbitrary frame boundaries. Keep only
// the tag-sized suffix while thinking. Never rescan or retain hidden text.
function contentReader(row) {
  const open = "<think>", close = "</think>";
  let hidden = false, carry = "", answer = "";
  function push(chunk) {
    if (answer) { answer += chunk; return; }
    let piece = carry + chunk;
    carry = "";
    while (piece) {
      if (hidden) {
        const i = piece.indexOf(close);
        if (i < 0) { carry = piece.slice(1 - close.length); return; }
        piece = piece.slice(i + close.length);
        hidden = false;
      } else {
        piece = piece.trimStart();
        if (piece.startsWith(open)) {
          hidden = true;
          row.reasoningObserved = true;
          piece = piece.slice(open.length);
        } else {
          if (open.startsWith(piece)) carry = piece;
          else answer = piece;
          return;
        }
      }
    }
  }
  return { push, visible: () => Boolean(answer), result: () => answer.trimEnd() };
}

// Recognize LF, CRLF and CR event boundaries even when the socket splits a
// delimiter. Do not rescan a partial event on every chunk.
function streamReader(sse, packet) {
  let partial = "", cr = false;
  const event = [];
  function line(value) {
    if (!sse) packet(value);
    else if (value) event.push(value);
    else if (event.length) { packet(event.join("\n")); event.length = 0; }
  }
  function push(chunk) {
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (cr && c === "\n") { cr = false; start = i + 1; continue; }
      cr = c === "\r";
      if (cr || c === "\n") {
        line(partial + chunk.slice(start, i));
        partial = "";
        start = i + 1;
      }
    }
    partial += chunk.slice(start);
  }
  return { push, end() { if (partial) line(partial); line(""); } };
}

const nativeCounters = new Set(["prompt_eval_count", "prompt_eval_cached_count"]);
const chatCounters = new Set(["usage", "prompt_tokens", "prompt_tokens_details", "cached_tokens"]);

// Only inspect frames carrying counters, after measuring the visible text.
// JSON.parse keeps the last duplicate and may round a fraction to an integer.
// Match every string, including escaped text, so quoted keys inside an answer
// are never read as metadata. A suspect counter only invalidates cache evidence.
function unambiguousCounters(data, native) {
  const names = native ? nativeCounters : chatCounters;
  const seen = new Set();
  for (const [, key, colon, number] of data.matchAll(/("(?:[^"\\]|\\.)*")\s*(?:(:)\s*([0-9.eE+-]+)?)?/g)) {
    if (!colon) continue;
    const name = JSON.parse(key);
    if (!names.has(name)) continue;
    if (seen.has(name)) return false;
    seen.add(name);
    if (number && !/^(0|[1-9]\d*)$/.test(number)) return false;
  }
  return true;
}

function conflictsWithCount(previous, next) {
  return next !== undefined && (!validCount(next) || (previous !== null && next !== previous));
}

async function readAnswer(res, cfg, row, now) {
  const isOllama = cfg.recipe.api === "ollama";
  const type = String(res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  const sse = type === "text/event-stream";
  const ndjson = ["application/x-ndjson", "application/ndjson"].includes(type);
  const stream = sse || ndjson;
  const source = res.headers["x-studio-stream-source"];
  const replay = source === "buffered" || cfg.recipe.timing === "buffered";
  row.source = !stream || source==="non-stream" ? "non-stream" : replay ? "replay" : source === "upstream" ? "upstream" : "observed";
  const timed = stream && !replay && source!=="non-stream";
  row.transport = sse ? "sse" : ndjson ? "ndjson" : "buffered";
  if (res.statusCode !== 200) {
    row.httpStatus = res.statusCode;
    res.destroy();
    return "http-error";
  }
  const answer = contentReader(row);
  let buffer = "", bytes = 0, done = false, identified = false, truncated = false;
  let requestId, finished = false, announcedFinish = false;
  let cacheCount = null, ambiguousCache = false;
  function packet(block) {
    const data = sse ? block.split(/\r?\n/).filter(line => line.startsWith("data:"))
      .map(line => line.slice(5).replace(/^ /, "")).join("\n").trim() : block.trim();
    if (!data) return;
    if (done) throw Error("invalid-payload");
    if (sse && data === "[DONE]") {
      // Ollama requires its own done:true frame. A relay marker is not one.
      if (!isOllama) done = true;
      return;
    }
    const obj = JSON.parse(data);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw Error("invalid-payload");
    if (obj.error) throw Error("service-error");
    if (!isOllama) {
      if (obj.id != null) {
        if (typeof obj.id !== "string" || !obj.id.trim()) throw Error("invalid-payload");
        if (requestId && obj.id !== requestId) throw Error("identity-mismatch");
        requestId = obj.id;
      }
      if (!Array.isArray(obj.choices) || obj.choices.length > 1 ||
          (obj.choices.length && (finished || !obj.choices[0] || (obj.choices[0].index ?? 0) !== 0)))
        throw Error("invalid-payload");
    }
    if (obj.model != null) {
      if (obj.model !== cfg.model && !(isOllama && obj.model === cfg.model + ":latest"))
        throw Error("identity-mismatch");
      identified = true;
    }
    const choice = obj.choices?.[0];
    const message = isOllama ? obj.message : choice?.delta ?? choice?.message;
    // A tool invocation or refusal is not a completed receipt, even if a
    // server includes plausible JSON alongside it and ends with "stop".
    if ((message?.role != null && message.role !== "assistant") || message?.function_call ||
        message?.refusal || (message?.tool_calls != null &&
          (!Array.isArray(message.tool_calls) || message.tool_calls.length))) throw Error("invalid-payload");
    const piece = message?.content ?? "";
    const reasoning = message?.thinking ?? message?.reasoning_content ?? message?.reasoning;
    if (typeof piece !== "string") throw Error("invalid-payload");
    if (typeof reasoning === "string" && reasoning.trim()) row.reasoningObserved = true;
    const before = row.firstVisibleMs;
    answer.push(piece);
    if (timed && before === null && (piece || row.reasoningObserved)) {
      const at = now();
      row.firstDeltaMs ??= at;
      if (answer.visible()) row.firstVisibleMs = at;
    }
    const promptTokens = isOllama ? obj.prompt_eval_count : obj.usage?.prompt_tokens;
    const outputTokens = isOllama ? obj.eval_count : obj.usage?.completion_tokens;
    const cached = isOllama ? obj.prompt_eval_cached_count : obj.usage?.prompt_tokens_details?.cached_tokens;
    if (isOllama ? promptTokens !== undefined || cached !== undefined : obj.usage !== undefined) {
      ambiguousCache ||= conflictsWithCount(row.promptTokens, promptTokens) ||
        conflictsWithCount(cacheCount, cached) || !unambiguousCounters(data, isOllama);
      if (validCount(cached)) cacheCount = cached;
    }
    if (validCount(promptTokens)) row.promptTokens = promptTokens;
    if (validCount(outputTokens)) row.outputTokens = outputTokens;
    if (isOllama && validCount(obj.load_duration)) row.loadMs = round(obj.load_duration / 1e6);
    const reason = isOllama ? obj.done_reason : choice?.finish_reason;
    if (reason != null && (typeof reason !== "string" || !reason.trim())) throw Error("invalid-payload");
    if (choice && Object.hasOwn(choice, "finish_reason")) announcedFinish = true;
    if (reason) finished = true;
    if (reason && reason !== "stop") truncated = true;
    if (isOllama) {
      if (obj.done != null && typeof obj.done !== "boolean") throw Error("invalid-payload");
      if (reason && obj.done !== true) throw Error("invalid-payload");
      if (obj.done === true) done = true;
    } else if (!sse && reason) done = true;
  }
  const frames = streamReader(sse, packet);
  for await (const chunk of res) {
    bytes += Buffer.byteLength(chunk);
    if (bytes > 512 * 1024) throw Error("response-too-large");
    if (stream) frames.push(chunk);
    else buffer += chunk;
  }
  if (stream) frames.end();
  else packet(buffer);
  const content = answer.result();
  if (cfg.keepAnswers && row.index >= 0) {
    row.answer = content.slice(0, 4096);
    row.answerClipped = content.length > 4096;
  }
  // Some loopback adapters emit [DONE] alone. A stream that starts reporting
  // finish_reason must supply the actual reason before its terminal marker.
  if (!done || (sse && announcedFinish && !finished)) return "incomplete";
  if (!identified) return "identity-missing";
  if (truncated) return "truncated";
  if (!content) return "empty";
  // One observation per completed request, including warm-up. No inference
  // from first-token latency, an earlier request or a missing denominator.
  if (!ambiguousCache && cacheCount !== null && row.promptTokens !== null && cacheCount <= row.promptTokens)
    row.cachedTokens = cacheCount;
  // Check the raw JSON shape as well: JSON.parse silently accepts repeated keys.
  const match = /^\{[ \t\r\n]*"amount"[ \t\r\n]*:[ \t\r\n]*(0|[1-9]\d*)(?:\.0+)?[ \t\r\n]*\}$/.exec(content);
  row.correct = match !== null && match[1] === String(publicTask(row.index, cfg.recipe.id).amount);
  return "success";
}

async function attempt(cfg, row, now, signal) {
  const { recipe, model } = cfg;
  const fields = recipe.api === "ollama"
    ? { think: false, options: { temperature: recipe.temperature, num_predict: recipe.maxTokens } }
    : { temperature: recipe.temperature, max_tokens: recipe.maxTokens };
  const { prompt } = publicTask(row.index, recipe.id);
  row.inputChars = Array.from(prompt).length;
  row.inputBytes = Buffer.byteLength(prompt);
  row.thinkingRequested = recipe.api === "ollama" ? false : null;
  const body = JSON.stringify({ model, stream: true, ...fields,
    messages: [{ role: "user", content: prompt }] });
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
  if (row.timely && row.correct) { delete row.answer; delete row.answerClipped; }
  if (["cancelled", "timeout", "connection-error", "incomplete"].includes(row.status))
    row.serverCancellation = "unknown";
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
  const sources = { observed: 0, upstream: 0, replay: 0, "non-stream": 0 };
  for (const row of ok) if (row.source) sources[row.source]++;
  const tokens = ok.map(row => row.promptTokens).filter(validCount);
  const firstDelta = ok.filter(row => row.firstDeltaMs != null).map(row => round(row.firstDeltaMs - row.plannedMs));
  return {
    planned: rows.length, dispatched: sent.length, succeeded: ok.length,
    correct: ok.filter(row => row.correct).length, timely: onTime.length, correctTimely: good.length,
    timeouts, cancelled, failed: sent.length - ok.length - timeouts - cancelled, unsent: rows.length - sent.length,
    queueFull: rows.filter(row => row.status === "queue-full").length,
    serverCancellationUnknown: sent.filter(row => row.serverCancellation === "unknown").length,
    queued: rows.filter(row => row.waiting).length,
    sources, firstDeltaP50Ms: percentile(firstDelta, .5),
    promptTokensMin: tokens.length ? Math.min(...tokens) : null,
    promptTokensMax: tokens.length ? Math.max(...tokens) : null,
    durationMs, p50Ms: percentile(elapsed, .5), p95Ms: percentile(elapsed, .95, 20),
    p99Ms: percentile(elapsed, .99, 100), firstVisibleP50Ms: percentile(firstVisible, .5),
    firstVisibleCount: firstVisible.length, queueP50Ms: percentile(sent.map(row => row.queueMs), .5),
    serviceGoodputRps: durationMs > 0 ? round(onTime.length * 1000 / durationMs) : null,
    businessGoodputPerMin: durationMs > 0 ? round(good.length * 60000 / durationMs) : null,
  };
}

function newRow(index) {
  return { index, status: "unsent", source: undefined, inputBytes: /** @type {number|undefined} */ (undefined), plannedMs: null, enqueuedMs: null, dispatchedMs: null,
    firstDeltaMs: null, firstVisibleMs: null, endedMs: null, queueMs: null, serviceMs: null,
    elapsedMs: null, promptTokens: null, outputTokens: null, cachedTokens: null, reasoningObserved: null,
    loadMs: null, serverCancellation: null, correct: false, timely: false };
}

async function measure(cfg, level, window, rate, signal, guard) {
  const { requests, queue } = cfg.recipe;
  const rows = Array.from({ length: requests }, (_, i) => newRow(i));
  const active = new Set(), waiting = [];
  // Freeze future arrivals and queued work on the first transport failure.
  // Already dispatched requests drain under their own deadlines. Wrong but
  // complete answers remain part of the measured workload.
  const halt = new AbortController();
  const admission = AbortSignal.any([signal, halt.signal]);
  let failure;
  let maxInFlight = 0;
  let inFlightAtStop = null;
  // Capture admission closing synchronously. An aborted client cannot
  // establish whether any corresponding server work was actually cancelled.
  const onStop = () => { inFlightAtStop = active.size; };
  admission.addEventListener("abort", onStop, { once: true });
  const start = performance.now();
  const now = () => round(performance.now() - start);
  guard.track(now);
  function dispatch(row) {
    const p = attempt(cfg, row, now, signal).finally(() => {
      active.delete(p);
      if (row.status !== "success" && !admission.aborted) {
        failure = { index: row.index, status: row.status, ...(row.httpStatus && { httpStatus: row.httpStatus }) };
        halt.abort();
      }
      if (!admission.aborted && waiting.length) dispatch(waiting.shift());
    });
    active.add(p);
    maxInFlight = Math.max(maxInFlight, active.size);
  }
  if (rate) {
    // All arrivals are fixed before the window starts. A busy server cannot silently lower the offered load.
    for (const row of rows) row.plannedMs = round(row.index * 1000 / rate);
    for (const row of rows) {
      while (row.plannedMs > now() && !admission.aborted)
        await sleep(Math.ceil(row.plannedMs - now()), null, { signal: admission }).catch(() => {});
      if (admission.aborted) break;
      if (active.size < level) {
        row.enqueuedMs = now();
        dispatch(row);
      } else if (waiting.length < queue) {
        row.enqueuedMs = now();
        row.waiting = true;
        waiting.push(row);
      } else {
        row.status = "queue-full";
        row.endedMs = now();
      }
    }
  } else {
    for (const row of rows) {
      if (active.size >= level) await Promise.race(active);
      if (admission.aborted) break;
      row.plannedMs = row.enqueuedMs = now();
      dispatch(row);
    }
  }
  while (active.size) await Promise.all(active);
  const endMs = now();
  const durationMs = rate && !admission.aborted ? Math.max(endMs, round(requests * 1000 / rate)) : endMs;
  if (durationMs > endMs) await sleep(Math.ceil(durationMs - endMs), null, { signal }).catch(() => {});
  const incomplete = admission.aborted;
  admission.removeEventListener("abort", onStop);
  const measuredMs = signal.aborted ? now() : durationMs;
  const pressureWindow = guard.finishWindow(measuredMs, !signal.aborted);
  const scheduleMs = rate ? round(requests * 1000 / rate) : null;
  const drainMs = !rate || incomplete ? null : round(Math.max(0, endMs - scheduleMs));
  const summary = {
    mode: rate ? "rate" : "closed", level, window, rate, maxInFlight, incomplete, scheduleMs, drainMs,
    ...(failure && { failure }),
    ...(pressureWindow ? { pressureWindow, inFlightAtStop } : {}),
    ...summarize(rows, measuredMs),
  };
  if (workloadOf(cfg.recipe.id) !== "short") {
    // Per public exercise, not model answers: on time (pass / wrong), late
    // (correct / wrong), or not completed. Keep the original planned order.
    summary.outcomes = rows.map(r => r.status !== "success" ? "-" :
      r.timely ? (r.correct ? "P" : "W") : (r.correct ? "L" : "X")).join("");
  }
  if (workloadOf(cfg.recipe.id) === "control") {
    summary.conditions = Array.from({ length: 4 }, (_, index) => {
      const group = rows.filter(row => conditionAt(row.index) === index && row.correct);
      return { correct: group.length, onTime: group.filter(row => row.timely).length };
    });
  }
  if (workloadOf(cfg.recipe.id) === "mixed") {
    // Keep the planned denominator even when a task was dropped or never dispatched.
    const group = parity => rows.filter(r => r.index % 2 === parity && r.correct && r.timely).length;
    summary.correctTimelyByLength = { short: group(0), long: group(1) };
  }
  if (incomplete) summary.serviceGoodputRps = summary.businessGoodputPerMin = null;
  return { summary, rows };
}

// The controller is the only machine we can observe. Do not infer a remote server's pressure.
export function readPressure() {
  try {
    if (platform() === "darwin") {
      const value = Number(execFileSync("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"],
        { timeout: 500, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
      const level = ({ 1: "normal", 2: "warning", 4: "critical" })[value];
      if (level) return { sensor: "darwin-vm", level };
    } else if (["linux", "win32"].includes(platform())) {
      const available = platform() === "win32" ? freemem()
        : Number(readFileSync("/proc/meminfo", "utf8").match(/^MemAvailable:\s+(\d+) kB/m)?.[1]) * 1024;
      const ratio = available / totalmem();
      if (Number.isFinite(ratio) && ratio >= 0 && ratio <= 1)
        return { sensor: "available-ratio", level: ratio <= .03 ? "critical" : ratio <= .08 ? "warning" : "normal" };
    }
  } catch { /* An unavailable sensor is not a healthy reading. */ }
  return null;
}

function watchPressure(limit, sample, strict) {
  const abort = new AbortController();
  const pressure = { sensor: null, peak: null, missing: false, limit };
  const severity = ["normal", "warning", "critical"];
  // Window pressure is deliberately constant-space. Missing intervals are
  // contiguous runs of failed polls, not a duration inferred between samples.
  let current = null, now = () => 0, gap = false;
  function startWindow() {
    current = { first: null, last: null, peak: null, readings: 0, missingIntervals: 0 };
    gap = false;
    now = () => 0;
    poll();
  }
  function record(level) {
    if (!current) return;
    if (!level) {
      if (!gap) current.missingIntervals++;
      gap = true;
      return;
    }
    gap = false;
    const point = { level, atMs: now() };
    current.readings++;
    current.first ??= point;
    current.last = point;
    if (!current.peak || severity.indexOf(level) > severity.indexOf(current.peak.level)) current.peak = point;
  }
  function finishWindow(duration, withBoundary) {
    if (!current) return null;
    // Boundary probes run outside the request clock. Clamp a timer firing
    // during the final scheduled sleep to the reported window boundary.
    now = () => duration;
    if (withBoundary) poll();
    const result = current;
    current = null;
    for (const mark of [result.first, result.last, result.peak]) {
      if (mark) mark.atMs = Math.min(mark.atMs, duration);
    }
    return result;
  }
  function poll() {
    let next;
    try { next = sample(); } catch { /* Treat a read error as a missing sample. */ }
    if (!severity.includes(next?.level) || !["darwin-vm", "available-ratio"].includes(next?.sensor)) next = null;
    record(next?.level);
    if (!next) { pressure.missing = true; if (strict) abort.abort(); return; }
    pressure.sensor = next.sensor;
    if (severity.indexOf(next.level) > severity.indexOf(pressure.peak)) pressure.peak = next.level;
    if (severity.indexOf(next.level) >= severity.indexOf(limit)) abort.abort();
  }
  poll();
  const timer = setInterval(poll, 750);
  timer.unref();
  return { signal: abort.signal, pressure, poll, startWindow, track(clock) { now = clock; },
    finishWindow, close: () => clearInterval(timer) };
}

export async function check(input, stop = new AbortController().signal, sample = readPressure) {
  const guard = watchPressure(input.recipe.pressureLimit ?? "critical", sample, input.requireLocalGuard);
  try {
    return await runCheck(input, stop, guard);
  } finally { guard.close(); }
}

// Only finished, closed-loop windows can authorize a higher load. Check
// unrounded rates, including unsuccessful requests in the original budget.
export function clearsWindow(s, recipe) {
  if (s.mode !== "closed" || s.incomplete || s.maxInFlight !== s.level || s.durationMs <= 0) return false;
  const g = recipe.goals;
  if (!g) return s.correctTimely === s.planned;
  return ((s.planned - s.correctTimely) * 100 / s.planned <= g.maxMissPct &&
    s.correctTimely * 60000 / s.durationMs >= g.minGoodput &&
    (g.firstP50Ms === null || (s.succeeded > 0 && recipe.timing === "auto" &&
      s.firstVisibleCount === s.succeeded && s.firstVisibleP50Ms !== null && s.firstVisibleP50Ms <= g.firstP50Ms)));
}

async function runCheck(cfg, stop, guard) {
  const { recipe } = cfg;
  const runId = randomUUID();
  const startedAt = new Date().toISOString();
  const controller = {
    platform: platform(), release: release(), arch: arch(),
    chip: cpus()[0]?.model?.trim().slice(0, 100) || null,
    memoryGiB: round(totalmem() / 2 ** 30), node: process.versions.node,
  };
  const execution = { source: cfg.local ? "user-declared-local" : cfg.remote ? "user-declared-remote" : "unknown" };
  const stages = [], details = [];
  const budget = AbortSignal.timeout(recipe.maxSeconds * 1000);
  const signal = AbortSignal.any([stop, budget, guard.signal]);
  const warmup = newRow(-1);
  const begin = performance.now();
  const v2 = cfg.receiptVersion !== 1;
  const before = await catalogEntry(cfg, signal);
  const prior = await observeResidency(cfg, signal, before, true);
  const residencyBeforeWarmup = prior.identity === "digest" ? "resident" :
    prior.status === "not-resident" ? "not-resident" : "unknown";
  const mismatch = (cfg.requireLocalGuard && !before) || (cfg.expectedArtifact && !isDeepStrictEqual(before, cfg.expectedArtifact));
  if (!signal.aborted && !mismatch) {
    const warm = performance.now();
    warmup.plannedMs = warmup.enqueuedMs = 0;
    await attempt(cfg, warmup, () => round(performance.now() - warm), signal);
  }
  // Probe immediately after warm-up, before any measured request, using
  // the same pre-warmup reference digest even if the catalog subsequently changes.
  const residency = v2 ? { before: prior, after: await observeResidency(cfg, signal, before, warmup.status === "success") } : null;
  let stopped = mismatch ? "artifact-mismatch" : warmup.status !== "success" ? "warmup-failed" : null;
  const plans = recipe.levels.map(level => ({ level, rate: null }));
  if (recipe.rate) plans.push({ level: recipe.levels.at(-1), rate: recipe.rate });
  outer: for (const { level, rate } of plans) {
    for (let window = 1; window <= recipe.windows; window++) {
      if (signal.aborted || stopped) break outer;
      if (v2) guard.startWindow();
      else if (window === 1 && (rate || level > 1)) guard.poll();
      if (signal.aborted) break outer;
      // A serial schedule cannot put a second request in flight. Keep
      // low-risk serial runs possible on systems without a pressure sensor.
      if ((rate || level > 1) && (v2 || window === 1) &&
          ((level > 1 && guard.pressure.missing) ||
          (guard.pressure.peak !== null && guard.pressure.peak !== "normal"))) {
        stopped = "unsafe-escalation";
        break outer;
      }
      const { summary, rows } = await measure(cfg, level, window, rate, signal, guard);
      stages.push(summary);
      details.push({ mode: summary.mode, level, window, rows });
      if (summary.incomplete || summary.failed) stopped = "stage-failed";
      else if (!rate && (level < recipe.levels.at(-1) || recipe.rate) && !clearsWindow(summary, recipe))
        stopped = "window-below-target";
    }
  }
  const after = before && !signal.aborted && !mismatch ? await catalogEntry(cfg, signal) : null;
  const artifact = !before || !after ? { status: "unknown" } :
    JSON.stringify(before) !== JSON.stringify(after) ? { status: "changed" } :
    { status: "catalog-match", ...after };
  if (signal.aborted) stopped = guard.signal.aborted ?
    (guard.pressure.peak === "critical" || guard.pressure.peak === guard.pressure.limit ? "memory-pressure" : "pressure-unavailable")
    : budget.aborted ? "budget" : "cancelled";
  return {
    summary: {
      schema: v2 ? "local-llm-lab.device-check.v2" : "local-llm-lab.device-check.v1", runId, startedAt, controller, execution,
      ...(v2 ? { residency } : {}),
      recipe, recipeSha256: recipeHash(recipe), modelHash: sha(cfg.model),
      residencyBeforeWarmup, pressure: guard.pressure,
      ...(cfg.repeat ? { repeat: cfg.repeat } : {}),
      ...(cfg.verifyArtifact ? { artifact } : {}),
      warmup, stages, stopped, elapsedMs: round(performance.now() - begin),
    },
    details: {
      runId, recipeSha256: recipeHash(recipe), stages: details,
      inputLanguage: recipe.inputLanguage ?? "zh", workloadId: recipe.id,
      tasksSha256: recipe.tasksSha256, modelHash: sha(cfg.model),
    },
  };
}

async function main() {
  const cfg = options(process.argv.slice(2));
  if (!cfg) return console.log(usage);
  const outputFiles = [cfg.out, cfg.details, cfg.saveRecipe].filter(f => f !== undefined);
  const targets = outputFiles.map(file => {
    const dir = realpathSync(dirname(file));
    accessSync(dir, constants.W_OK);
    return resolve(dir, basename(file));
  });
  if (targets.some(file => existsSync(file)) || new Set(targets).size !== targets.length)
    throw Error("Choose separate new output files for --out, --details and --save-recipe.");
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());
  const { summary, details } = await check(cfg, stop.signal);
  const json = value => JSON.stringify(value, null, 2) + "\n";
  if (cfg.out) writeFileSync(cfg.out, json(summary), { flag: "wx", mode: 0o600 });
  else process.stdout.write(json(summary));
  if (cfg.details) writeFileSync(cfg.details, json(details), { flag: "wx", mode: 0o600 });
  if (cfg.saveRecipe && summary.stopped !== "artifact-mismatch")
    writeFileSync(cfg.saveRecipe, json(portableRecipe(summary)), { flag: "wx", mode: 0o600 });
  if (cfg.out) for (const s of summary.stages) {
    const first = s.firstVisibleCount === s.succeeded && s.succeeded ? s.firstVisibleP50Ms : null;
    console.error(s.mode === "closed" ? "In flight " + s.level : s.rate + " req/s",
      "window", s.window, "| on-time correct", s.correctTimely + "/" + s.planned,
      "| tasks/min", s.businessGoodputPerMin ?? "n/a", "| visible P50 ms", first ?? "n/a");
  }
  if (summary.stopped) {
    const failure = summary.stages.at(-1)?.failure;
    console.error("Stopped:", summary.stopped, "Warmup:", summary.warmup.status,
      ...(failure ? ["First failure:", failure.status, failure.httpStatus ?? "", "Item:", failure.index + 1] : []));
    process.exitCode = summary.stopped === "cancelled" ? 130 : 2;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
