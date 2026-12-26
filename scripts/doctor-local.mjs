#!/usr/bin/env node
// Pre-install checks for a source checkout. Deliberately uses built-ins only.
// No .env parsing, credential lookup, install, model loading or inference.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { outsideWebOutput, resolveLocalDataRoot, storageAvailable, supportsLocalNode } from "../lib/agent/local-data-root.mjs";
import { createServer } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";
import http from "node:http";
import https from "node:https";
import { parseArgs } from "node:util";

const usage = "node scripts/doctor-local.mjs [--lang en|zh] [--json] [--port 3011] [--data-dir PATH] [--endpoint http://127.0.0.1:11434/v1 | --mlx]";
const root = fileURLToPath(new URL("../",import.meta.url));
const text = lang => (en, zh) => lang === "zh" ? zh : en;

function endpoint(value) {
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
      || url.username || url.password || url.search || url.hash || !/^\/(v1\/?)?$/u.test(url.pathname))
    throw new Error("endpoint");
  if (url.hostname === "localhost") url.hostname = "127.0.0.1";
  return url;
}

async function catalog(url, path) {
  // Pinned loopback literal, fresh non-proxy agent, fixed paths, no redirects.
  const transport = url.protocol === "https:" ? https : http;
  const agent = new transport.Agent({keepAlive: false});
  try {
    const request = transport.get(new URL(path, url.origin), {
      agent, signal: AbortSignal.timeout(2500), headers: {Accept:"application/json"},
    });
    const response = await new Promise((resolve, reject) => {
      request.once("response", resolve);
      request.once("error", reject);
    });
    if (response.statusCode !== 200) {
      response.destroy();
      throw new Error("status");
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of response) {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) throw new Error("size");
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { agent.destroy(); }
}

function portAvailable(port) {
  return new Promise(resolve => {
    const server = createServer(socket => socket.destroy());
    server.once("error", () => resolve(false));
    server.listen({port,host:"127.0.0.1",exclusive:true}, () => server.close(() => resolve(true)));
  });
}

// Pass the exact checked path to the launcher without including it in reports.
export async function diagnose(args, onDataRoot) {
  const {values} = parseArgs({args, options:{
    lang:{type:"string"}, json:{type:"boolean"}, endpoint:{type:"string"}, mlx:{type:"boolean"},
    "data-dir":{type:"string"}, port:{type:"string",default:"3011"}, help:{type:"boolean"},
  }});
  const lang = values.lang ?? (/^zh/i.test(process.env.LANG || "") ? "zh" : "en");
  const t = text(lang);
  const port = Number(values.port);
  if (!["en","zh"].includes(lang) || !/^\d{1,5}$/u.test(values.port) || port < 1 || port > 65535 ||
      (values.endpoint !== undefined && values.mlx) || values["data-dir"]?.trim() === "") throw new Error("usage");
  if (values.help) return {exitCode:0, usage};
  const mode = values.mlx ? "mlx" : values.endpoint !== undefined ? "http" : "preview";
  const url = mode === "preview" ? null : endpoint(values.endpoint ?? (process.env.LOCAL_AGENT_BASE_URL || "http://127.0.0.1:4000/v1"));
  const checks = [];
  function check(id, success, summary, remediation) {
    checks.push({id,status:success ? "pass" : "blocked",summary,...(!success && {remediation})});
  }
  const nodeReady = supportsLocalNode();
  check("node", nodeReady, "Node " + process.versions.node,
    t("Select Node 22.13 or later in the 22.x line, then rerun this check.","请切换到 Node 22.13 或更新的 22.x 小版本后重试。"));
  let sqlite = false;
  try {
    const db = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(":memory:");
    try { sqlite = db.prepare("SELECT 1 AS ok").get().ok === 1; } finally { db.close(); }
  } catch { /* Older and stripped runtimes may omit SQLite. */ }
  check("sqlite",sqlite,t("In-memory history database","内存历史数据库"),
    t("Use an official Node 22.x build with node:sqlite enabled.","请安装带有 node:sqlite 的官方 Node 22.x 运行时。"));
  check("dependencies",existsSync(resolve(root,"node_modules/next/dist/bin/next")),
    t("Next.js dependency","Next.js 依赖"), t("Run npm ci in the project directory.","在项目根目录执行 npm ci。"));
  let storageSource = null;
  let storageReady = false;
  let conflict = false;
  let webOutput = false;
  try {
    const {dir, source} = resolveLocalDataRoot(values["data-dir"]);
    storageSource = source;
    storageReady = storageAvailable(dir);
    webOutput = storageReady && !outsideWebOutput(dir, root);
    if (webOutput) storageReady = false;
    if (storageReady) onDataRoot?.(dir);
  } catch (error) { conflict = error.code === "ambiguous_history"; }
  const storageSummary = conflict
    ? t("Both data directories contain files.", "新旧数据目录均有记录。")
    : storageSource === "legacy"
      ? t("Previous data directory detected. Studio will reuse it without moving files.",
        "已找到原数据目录，将沿用此目录，文件保留原位。")
      : t("Data directory or writable parent","数据目录或最近一级现有目录的写入权限");
  check("storage", storageReady, storageSummary, webOutput
    ? t("Keep data outside public and build output.", "请将数据目录放在 public 和构建缓存之外。")
    : conflict
    ? t("Choose one directory with --data-dir PATH or LOCAL_AGENT_DATA_DIR. No files were moved.",
      "请用 --data-dir 路径 或 LOCAL_AGENT_DATA_DIR 选择其中一处。文件均保留原位。")
    : t("Reconnect the original drive or set LOCAL_AGENT_DATA_DIR to a writable local folder with free space.",
      "重新连接原盘，或将 LOCAL_AGENT_DATA_DIR 指向空间充足的本机可写目录。"));
  check("port",await portAvailable(port),t("Local web port ","本机网页端口 ") + port,
    t("Check whether Studio is already open. Try --port with an unused port and launch on that port.",
      "检查工作台是否已运行，或用 --port 选择空闲端口并在该端口启动。"));
  const canStartWeb = checks.every(item => item.status !== "blocked");
  let models = null;
  if (mode === "mlx") {
    check("platform",process.platform === "darwin" && process.arch === "arm64",t("Apple Silicon for MLX","MLX 的 Apple Silicon 环境"),
      t("Use --endpoint with an existing local service instead.","可改用 --endpoint 连接已有本机服务。"));
  }
  if (url && nodeReady) {
    try {
      if (mode === "mlx") {
        const health = await catalog(url,"/health");
        if (!Array.isArray(health?.available_models) || health.runtime_import_error) throw new Error("health");
      }
      const payload = await catalog(url,"/v1/models");
      if (!Array.isArray(payload?.data) || !payload.data.every(m =>
        typeof m?.id === "string" && m.id.trim() && m.id.length <= 1024)) throw new Error("catalog");
      models = new Set(payload.data.map(m => m.id)).size;
      checks.push({id:"catalog",status:models>=2 ? "pass" : "incomplete",
        summary:t("Distinct catalog entries","目录中不同的模型编号") + " · " + models,
        ...(models < 2 && {remediation:t("Make two models visible in the local service, then check again.",
          "在本机服务中提供两款可选模型，再次检查。")})});
    } catch {
      check("catalog",false,t("Local model catalog unavailable","本机模型目录不可用"),
        mode==="mlx" ? t("Check scripts/start-local-gateway.sh and the MLX runtime, then retry --mlx.",
          "检查 scripts/start-local-gateway.sh 和 MLX 运行环境，再用 --mlx 重试。")
        : t("Start the local service and check that /v1/models returns model IDs without redirects.",
          "启动本机服务，确认 /v1/models 能直接返回模型编号，无需跳转。"));
    }
  }
  const exitCode = checks.some(item=>item.status==="blocked") ? 1 : models!==null && models<2 ? 3 : 0;
  return {
    schema:"doctor-local.v1",mode,exitCode,canStartWeb,storageSource,models,checks,
    next: !canStartWeb
      ? t("Resolve the web checks first.","先修复网页启动条件。")
      : t("Start Studio and open /benchmarks/upgrade. ",
        "启动工作台后打开 /benchmarks/upgrade。") + (mode === "preview"
          ? t("No model service was contacted. View the offline example or check a local server with --endpoint or the MLX gateway with --mlx.",
            "当前未访问模型服务。可先看离线示例，或用 --endpoint 检查已有服务、--mlx 检查 MLX 网关。")
          : t("Model discovery does not verify inference.", "模型可用性仍需试跑验证。")) ,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2);
  let result;
  try { result=await diagnose(args); }
  catch {
    const t=text(args.includes("zh") ? "zh" : "en");
    result={exitCode:2,error:t("Check options. Use a loopback URL without credentials, query or fragment.",
      "请检查参数，服务地址只接受本机回环地址，不能包含凭据、查询参数或片段。"), usage};
  }
  if (args.includes("--json")) console.log(JSON.stringify(result));
  else if (result.usage) console.log([result.error,result.usage].filter(Boolean).join("\n"));
  else {
    for (const row of result.checks) console.log("["+row.status+"] "+row.summary + (row.remediation ? "\n  "+row.remediation : ""));
    console.log(result.next);
  }
  process.exitCode=result.exitCode;
}
