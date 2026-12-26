#!/usr/bin/env node
// Opt-in equivalent of scripts/run-next.sh dev. Next owns its normal config
// and .env handling. This launcher never reads those files or launches MLX.
import { spawn } from "node:child_process";
import { lstatSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { diagnose } from "./doctor-local.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const host = "127.0.0.1";
const usage = "node scripts/start-web-local.mjs [--port 3011] [--data-dir PATH] [--lang en|zh]";

function validCache(dist) {
  const build=process.env.NEXT_BUILD_DIST_DIR || ".next-build";
  if (!/^\.next(?:[-.][a-zA-Z0-9_-]+)*$/u.test(dist) ||
      dist.toLowerCase() === ".next-build" || dist.toLowerCase() === build.toLowerCase()) return false;
  try { return !lstatSync(join(root,dist), {throwIfNoEntry:false})?.isSymbolicLink(); }
  catch { return false; }
}

async function launch() {
  const { values }=parseArgs({ options:{
    port:{type:"string"}, lang:{type:"string"}, "data-dir":{type:"string"}, help:{type:"boolean"},
  }});
  if (values.help) { console.log(usage); return; }
  const lang=values.lang ?? (/^zh/i.test(process.env.LANG || "") ? "zh" : "en");
  const port=values.port ?? (process.env.PORT || "3011");
  let data;
  const dist=process.env.NEXT_DIST_DIR || process.env.NEXT_DEV_DIST_DIR || ".next-local-dev";
  const args=["--port",port,"--lang",lang];
  if (values["data-dir"] !== undefined) args.push("--data-dir",values["data-dir"]);
  const report=await diagnose(args, dir => { data=dir; });
  if (!report.canStartWeb) {
    for (const check of report.checks) if (check.status==="blocked")
      console.error(check.summary+" · "+check.remediation);
    process.exitCode=1;
    return;
  }
  if (report.storageSource==="legacy") console.log(report.checks.find(check => check.id==="storage").summary);
  if (!data || !validCache(dist)) {
    console.error(lang==="zh" ? "请检查开发缓存目录，并将数据目录放在 public 和构建缓存之外。"
      : "Check the development cache and keep data outside public and build output.");
    process.exitCode=1;
    return;
  }

  // Windows treats process environment keys case-insensitively. Keep both
  // conventional spellings on Unix so neither fetch nor a local client leaks
  // loopback requests into an outbound proxy.
  const bypass=[process.env.NO_PROXY,process.env.no_proxy,"localhost,127.0.0.1,[::1],::1"].filter(Boolean).join(",");
  const proxy=process.env.HTTP_PROXY || process.env.HTTPS_PROXY || process.env.ALL_PROXY ||
    process.env.http_proxy || process.env.https_proxy || process.env.all_proxy;
  const enable=proxy && process.allowedNodeEnvironmentFlags.has("--use-env-proxy");
  // Update only this short-lived process. Its child inherits the standard
  // environment without this script enumerating or copying unrelated keys.
  Object.assign(process.env,{
    FIRST_LLM_WEB_HOST:host, HOSTNAME:host, PORT:port,
    FIRST_LLM_WORKSPACE_ROOT:process.env.FIRST_LLM_WORKSPACE_ROOT || root,
    LOCAL_AGENT_DATA_DIR:data, NEXT_DIST_DIR:dist, NEXT_TELEMETRY_DISABLED:"1",
    NO_PROXY:bypass, no_proxy:bypass, NODE:process.execPath, NODE_BINARY:process.execPath,
    npm_node_execpath:process.execPath, PATH:dirname(process.execPath)+delimiter+(process.env.PATH || ""),
    ...(enable && {NODE_USE_ENV_PROXY:"1"}),
  });
  const cli=join(root,"node_modules","next","dist","bin","next");
  console.log((lang==="zh" ? "就绪后打开 " : "Open when ready ") + "http://" + host + ":" + port + "/benchmarks/upgrade");
  const child=spawn(process.execPath,[...(enable ? ["--use-env-proxy"] : []),cli,"dev","-H",host,"-p",port],
    {cwd:root,stdio:"inherit",shell:false});
  const stop=signal=>{ if (child.exitCode===null && !child.killed) child.kill(signal); };
  process.once("SIGTERM",()=>stop("SIGTERM"));
  process.once("SIGINT",()=>stop("SIGINT"));
  child.once("error",()=>{
    console.error(lang==="zh" ? "未能启动 Next.js，请检查 Node 版本和 npm ci 安装结果。" :
      "Could not launch Next.js. Check the Node version and npm ci installation.");
    process.exitCode=1;
  });
  child.once("exit",(code,signal)=>{ process.exitCode=code ?? (signal==="SIGINT" ? 130 : 1); });
}

launch().catch(()=>{console.error(usage);process.exitCode=2;});
