// Local preview only. No release state updates, machine identifiers or default data directory.
import { createHash, verify as verifySignature } from "node:crypto";
import {
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { release } from "node:os";
import { pathToFileURL } from "node:url";

const hash = (data) => createHash("sha256").update(data).digest("hex");
const digest = (obj) => hash(JSON.stringify(obj));
const isHash = (value) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
function requireValue(ok, message) {
  if (!ok) throw Error(message);
}
function fileHash(file) {
  const info = lstatSync(file);
  requireValue(info.isFile(), "只接受普通文件，不能使用符号链接。");
  const fd = openSync(file, "r");
  try {
    const result = createHash("sha256");
    const buffer = Buffer.allocUnsafe(128 * 1024);
    let read;
    while ((read = readSync(fd, buffer))) result.update(buffer.subarray(0, read));
    const after = fstatSync(fd);
    requireValue(
      info.dev === after.dev &&
        info.ino === after.ino &&
        info.size === after.size &&
        info.mtimeMs === after.mtimeMs,
      "读取期间文件已变化。",
    );
    return result.digest("hex");
  } finally {
    closeSync(fd);
  }
}

function read(file, max = 16 * 1024 * 1024) {
  const info = lstatSync(file);
  requireValue(info.isFile() && info.size <= max, "文件过大或类型不支持。");
  return readFileSync(file);
}

const sourceFiles = [
  "package-lock.json",
  "package.json",
  "VERSION",
  "release-state.json",
  "middleware.ts",
  "next.config.mjs",
  "tailwind.config.ts",
  "postcss.config.mjs",
  "tsconfig.json",
  ".nvmrc",
];
const sourceDirs = [
  "app",
  "components",
  "features",
  "lib",
  "pages",
  "public",
  "scripts",
  "types",
  "data/fine-tune",
];
function inventory(dir, source = false) {
  const files = [];
  function walk(name) {
    const current = join(dir, name);
    const info = lstatSync(current);
    if (info.isDirectory()) {
      for (const leaf of readdirSync(current).sort()) {
        if (source && [".DS_Store", "__pycache__"].includes(leaf)) continue;
        walk(name ? name + "/" + leaf : leaf);
      }
    } else {
      files.push([name, info.size, fileHash(current)]);
    }
  }
  if (source) {
    for (const name of [...sourceDirs, ...sourceFiles]) {
      if (existsSync(join(dir, name))) {
        requireValue(realpathSync(join(dir, name)) === join(dir, name), "源目录包含符号链接。");
        walk(name);
      }
    }
  } else walk("");
  return files;
}
function runtime() {
  return {
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
    node: process.versions.node,
  };
}
function snapshot(root) {
  const files = inventory(root, true);
  const pkg = JSON.parse(read(join(root, "package.json")));
  const lock = JSON.parse(read(join(root, "package-lock.json")));
  const version = read(join(root, "VERSION"), 128).toString().trim();
  requireValue(
    /^\d+\.\d+\.\d+([-.][a-zA-Z0-9.-]+)?$/.test(version) &&
      pkg.version === version &&
      lock.packages?.[""]?.version === version,
    "VERSION、包和锁文件版本不一致。",
  );
  requireValue(
    files.some(([name]) => name.startsWith("app/")),
    "缺少应用源文件。",
  );
  const env = [".env", ".env.local", ".env.production", ".env.production.local"].filter((name) =>
    existsSync(join(root, name)),
  );
  requireValue(!env.length, "请使用不含 .env 配置的独立构建目录。");
  const next = join(root, "node_modules/next/package.json");
  return {
    version,
    runtime: runtime(),
    next: existsSync(next)
      ? JSON.parse(read(next)).version
      : (lock.packages?.["node_modules/next"]?.version ?? null),
    lockSha256: files.find(([name]) => name === "package-lock.json")[2],
    files,
  };
}
function freeze(root) {
  const source = snapshot(root);
  const frozen = { schema: "first-llm.preview.inputs.v1", frozenAt: new Date().toISOString(), source };
  return { ...frozen, inputSha256: digest(frozen) };
}
function save(file, value) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
function parse(args) {
  const options = {};
  while (args.length) {
    const key = args.shift();
    const value = args.shift();
    requireValue(
      /^--[a-z][-a-z0-9]*$/.test(key) &&
        value &&
        !value.startsWith("--") &&
        !Object.hasOwn(options, key.slice(2)),
      "选项缺失或重复。",
    );
    options[key.slice(2)] = value;
  }
  return options;
}
export async function main([command, ...args]) {
  const options = parse(args);
  if (command === "freeze") {
    knownKeys(options, ["root", "out"]);
    requireValue(options.root && options.out, "freeze --root DIR --out FILE");
    outside(options.out, options.root);
    const frozen = freeze(realpathSync(options.root));
    save(options.out, frozen);
    return { inputSha256: frozen.inputSha256, files: frozen.source.files.length };
  }
  return dispatch(command, options);
}
function outside(file, root) {
  // Resolve a possibly nonexistent output through its nearest existing ancestor.
  let parent = resolve(file);
  while (!existsSync(parent)) parent = dirname(parent);
  const diff = relative(realpathSync(root), realpathSync(parent));
  requireValue(
    diff === ".." || diff.startsWith(".." + sep) || /^[A-Za-z]:/.test(diff),
    "记录必须放在候选目录之外。",
  );
}

function checkManifest(file, schema, key) {
  const object = JSON.parse(read(file));
  const expected = object[key];
  delete object[key];
  requireValue(object.schema === schema && digest(object) === expected, "清单类型或摘要不匹配。");
  return { ...object, [key]: expected };
}
function getSeal(options) {
  const seal = checkManifest(options.seal, "first-llm.preview.seal.v1", "candidateSha256");
  requireValue(!options.pin || seal.candidateSha256 === options.pin, "候选与预先锁定的摘要不同。");
  return seal;
}
async function artifactInfo(artifact, frozenAt, source) {
  const meta = lstatSync(artifact);
  let anchor;
  let result;
  if (meta.isDirectory()) {
    const files = inventory(artifact);
    const server = files.some(([name]) => name === "server.js");
    const anchors = files.filter(([name]) =>
      server ? /^\.next[-.\w]*\/BUILD_ID$/.test(name) : name === "BUILD_ID",
    );
    requireValue(
      anchors.length === 1 &&
        files.some(([name]) => name === (server ? dirname(anchors[0][0]) + "/" : "") + "build-manifest.json"),
      "请选择已组装的 Next standalone 或生产构建目录。",
    );
    anchor = join(artifact, anchors[0][0]);
    if (server && source.files) {
      const resources = source.files.filter(([name]) => name.startsWith("public/"));
      const actual = new Map(files.map(([name, , sha]) => [name, sha]));
      requireValue(
        resources.every(([name, , sha]) => actual.get(name) === sha) &&
          files.some(([name]) => name.startsWith(dirname(anchors[0][0]) + "/static/")),
        "请完整复制 public 和 Next 静态资源后再封存。",
      );
    }
    const buildId = read(anchor, 256).toString().trim();
    requireValue(/^[\w-]{1,128}$/.test(buildId), "构建编号无效。");
    result = {
      kind: server ? "standalone" : "next-build",
      buildId,
      sha256: digest(files),
      files: files.length,
      bytes: files.reduce((sum, row) => sum + row[1], 0),
    };
  } else {
    requireValue(
      meta.isFile() && artifact.endsWith(".zip"),
      "桌面候选请指定 ZIP 与同目录的 DMG 及 release-manifest.json。",
    );
    const { checkPreview } = await import("./check-decision-preview.mjs");
    const checked = await checkPreview(dirname(artifact), fileHash(artifact));
    requireValue(
      checked.lockSha256 === source.lockSha256 && checked.version === source.version + "-decision-preview",
      "桌面包依赖或版本不一致。",
    );
    anchor = artifact;
    result = {
      kind: "desktop-preview",
      buildId: checked.buildId,
      sha256: checked.zipSha256,
      bytes: meta.size,
      dmgSha256: checked.dmgSha256,
    };
  }
  // Establish freshness when sealing. A filesystem transfer can round a copied
  // timestamp. Verification of an already pinned candidate compares its bytes.
  if (frozenAt) requireValue(lstatSync(anchor).mtimeMs >= Date.parse(frozenAt), "产物早于冻结时间，请重新构建。");
  return result;
}
async function sealPreview(options) {
  const input = checkManifest(options.input, "first-llm.preview.inputs.v1", "inputSha256");
  const source = snapshot(realpathSync(options.root));
  requireValue(digest(source) === digest(input.source), "源文件、依赖锁或构建环境已变化。重新冻结并构建。");
  outside(options.out, options.artifact);
  const artifact = await artifactInfo(options.artifact, input.frozenAt, source);
  const { files, ...build } = source;
  const seal = {
    schema: "first-llm.preview.seal.v1",
    inputSha256: input.inputSha256,
    frozenAt: input.frozenAt,
    sealedAt: new Date().toISOString(),
    source: { ...build, fileCount: files.length },
    artifact,
  };
  const result = { ...seal, candidateSha256: digest(seal) };
  save(options.out, result);
  return result;
}
async function verifyArtifact(options) {
  const seal = getSeal(options);
  const current = await artifactInfo(options.artifact, null, seal.source);
  requireValue(digest(current) === digest(seal.artifact), "候选产物已变化，不能沿用上次验收。");
  return seal;
}
const titles = {
  install: "首装",
  upgrade: "升级",
  start: "启动",
  restore: "恢复",
  inference: "新推理",
  strict: "严格对照",
  decision: "选型",
  reuse: "同题复测",
  failureRecovery: "异常恢复",
  rollback: "回退",
  legacy: "旧档回放",
};
const states = { pass: "通过", fail: "失败", unknown: "未验" };
const platforms = { darwin: "macOS", win32: "Windows", linux: "Linux" };
const proofKeys = ["recipeSha256", "scorerSha256", "modelSha256"];
const allowed = {
  mode: ["developer", "fixture", "external"],
  surface: ["web", "cli", "desktop"],
  environment: ["native", "container", "wsl"],
  backend: ["none", "mlx", "ollama", "lm-studio", "llama.cpp", "other"],
  execution: ["local", "remote", "unknown", "none"],
};
function knownKeys(object, keys) {
  requireValue(
    object &&
      typeof object === "object" &&
      !Array.isArray(object) &&
      Object.keys(object).every((key) => keys.includes(key)),
    "记录包含未知字段。仅保留约定的脱敏字段。",
  );
}
function validation(value, platform) {
  knownKeys(value, [
    ...Object.keys(allowed),
    "checks",
    "differentDevice",
    "independentOperator",
    ...proofKeys,
  ]);
  for (const [key, values] of Object.entries(allowed)) {
    requireValue(values.includes(value[key]), "请核对 " + key + "，可用 " + values.join(", "));
  }
  requireValue(value.environment !== "wsl" || platform === "linux", "WSL 记录请在 WSL 内生成。");
  knownKeys(value.checks, Object.keys(titles));
  const checks = value.checks;
  requireValue(
    Object.values(checks).every((status) => typeof status === "string" && Object.hasOwn(states, status)) &&
      Object.values(checks).some((status) => status !== "unknown"),
    "至少记录一项通过或失败。",
  );
  requireValue(
    checks.inference !== "pass" || (value.execution !== "none" && value.backend !== "none"),
    "已推理需要记录后端与执行位置。",
  );
  requireValue(
    checks.strict !== "pass" ||
      (checks.inference === "pass" &&
        ["local", "remote"].includes(value.execution) &&
        proofKeys.every((key) => isHash(value[key]))),
    "严格对照须有成功的新推理、实际执行位置与完整配方、判分器、制品摘要。",
  );
  for (const key of proofKeys)
    requireValue(!Object.hasOwn(value, key) || isHash(value[key]), "配方、判分器和模型须使用摘要。");
  for (const key of ["differentDevice", "independentOperator"]) {
    requireValue(
      !Object.hasOwn(value, key) || (value.mode === "external" && typeof value[key] === "boolean"),
      "只有外部操作者可声明设备和操作者关系。",
    );
  }
  return value;
}
async function record(options) {
  const seal = await verifyArtifact(options);
  outside(options.out, options.artifact);
  const observation = validation(JSON.parse(read(options.checks, 8192)), process.platform);
  if (observation.surface === "desktop")
    requireValue(seal.artifact.kind === "desktop-preview", "网页构建不能认证桌面包。");
  requireValue(
    lstatSync(options.evidence).size > 0 && lstatSync(options.evidence).mtimeMs >= Date.parse(seal.sealedAt),
    "请使用本候选锁定后产生的非空实测记录。",
  );
  const receipt = {
    schema: "first-llm.preview.receipt.v1",
    candidateSha256: seal.candidateSha256,
    recordedAt: new Date().toISOString(),
    runtime: runtime(),
    observation,
    evidenceSha256: fileHash(options.evidence),
  };
  const result = { ...receipt, receiptSha256: digest(receipt) };
  save(options.out, result);
  return result;
}

function collect(options, seal) {
  const key = options.key ? read(options.key, 16384) : null;
  if (key || options["key-sha256"])
    requireValue(
      key && hash(key) === options["key-sha256"] && options.pin === seal.candidateSha256,
      "签名回读须另行核实候选及独立操作者公钥摘要。",
    );
  const seen = new Set();
  const rows = [];
  for (const name of readdirSync(options.receipts).sort()) {
    if (!name.endsWith(".json")) continue;
    const file = join(options.receipts, name);
    const row = checkManifest(file, "first-llm.preview.receipt.v1", "receiptSha256");
    knownKeys(row, [
      "schema",
      "candidateSha256",
      "recordedAt",
      "runtime",
      "observation",
      "evidenceSha256",
      "receiptSha256",
    ]);
    requireValue(
      row.candidateSha256 === seal.candidateSha256 && Date.parse(row.recordedAt) >= Date.parse(seal.sealedAt),
      "混入其他候选或早于锁定的记录。",
    );
    requireValue(isHash(row.evidenceSha256) && !seen.has(row.evidenceSha256), "凭据缺失或重复。");
    seen.add(row.evidenceSha256);
    knownKeys(row.runtime, ["platform", "arch", "osRelease", "node"]);
    requireValue(
      Object.hasOwn(platforms, row.runtime.platform) &&
        [row.runtime.arch, row.runtime.osRelease, row.runtime.node].every(
          (value) => typeof value === "string" && /^[\w.+-]{1,128}$/.test(value),
        ),
      "运行环境字段无效。",
    );
    const obs = validation(row.observation, row.runtime.platform);
    requireValue(
      obs.surface !== "desktop" || seal.artifact.kind === "desktop-preview",
      "混用了网页与桌面包。",
    );
    let signed = false;
    if (existsSync(file + ".sig")) {
      requireValue(
        key &&
          obs.mode === "external" &&
          verifySignature("RSA-SHA256", read(file), key, read(file + ".sig", 8192)),
        "外部签名未验证。",
      );
      signed = true;
    }
    rows.push({ ...row, signed });
  }
  return rows;
}

function level(row, rows) {
  const obs = row.observation;
  if (obs.mode === "fixture") return "L1 模拟";
  if (obs.mode === "developer") return "L2 开发机";
  if (!row.signed) return "外部自报，未签收";
  const match = rows.some(
    ({ observation: other }) =>
      other.mode === "developer" &&
      other.checks.inference === "pass" &&
      obs.surface === other.surface &&
      obs.backend === other.backend &&
      proofKeys.every((key) => obs[key] && obs[key] === other[key]),
  );
  const device = obs.differentDevice ? "L3 异机声明" : "未证异机";
  return (
    device +
    (match &&
    obs.independentOperator &&
    obs.checks.inference === "pass" &&
    obs.checks.decision === "pass" &&
    obs.checks.reuse === "pass"
      ? " · L4 签名复跑"
      : " · 未证独立复跑")
  );
}
function report(options) {
  const seal = getSeal(options);
  outside(options.out, options.receipts);
  const rows = collect(options, seal);
  const checks = Object.keys(titles);
  const headers = [
    "平台 / 架构",
    "环境 / 入口",
    "范围",
    "后端",
    "执行位置",
    ...Object.values(titles),
    "凭据前缀",
  ];
  const lines = [
    "# 单一候选验收",
    "",
    "版本 " + seal.source.version + " · " + seal.artifact.kind + " · " + seal.artifact.buildId,
    "",
    "候选 SHA-256 `" + seal.candidateSha256 + "`",
    "",
    "产物 SHA-256 `" + seal.artifact.sha256 + "`",
    "",
    "| " + headers.join(" | ") + " |",
    "|" + headers.map(() => "---").join("|") + "|",
  ];
  const cells = (row) => lines.push("| " + row.join(" | ") + " |");
  const scopes = new Set(["darwin/native", "win32/native", "linux/native", "linux/wsl", "linux/container"]);
  let failures = 0;
  for (const row of rows) {
    const { platform, arch, osRelease } = row.runtime;
    const obs = row.observation;
    if (obs.mode !== "fixture" && (obs.mode === "developer" || row.signed))
      scopes.delete(platform + "/" + obs.environment);
    failures += Object.values(obs.checks).filter((v) => v === "fail").length;
    cells([
      platforms[platform] + " " + osRelease + " / " + arch,
      obs.environment + " / " + obs.surface,
      level(row, rows),
      obs.backend,
      obs.execution,
      ...checks.map((key) => states[obs.checks[key] ?? "unknown"]),
      row.evidenceSha256.slice(0, 12),
    ]);
  }
  for (const scope of scopes) {
    const [platform, environment] = scope.split("/");
    cells([platforms[platform], environment, "未验", "—", "—", ...checks.map(() => "未验"), "—"]);
  }
  lines.push(
    "",
    "记录 " +
      rows.length +
      " 份，失败项 " +
      failures +
      " 个。缺失项一律未验。模拟只验证程序分支，开发机只代表该环境。",
    "",
    "外部签名只确认已核对的公钥签署了该记录。异机由签署人声明。独立复跑另要求签署人声明独立操作，配方、判分器及制品与开发机一致，且完成新推理、选型和复测。差异与原始结果需按凭据另行复核。",
    "",
    "本页仅汇总本次预览。网页启动不能证明桌面安装可用，同题复测不计为用户自然复访。未授权正式发行。",
    "",
  );
  save(options.out, lines.join("\n"));
  return { candidateSha256: seal.candidateSha256, records: rows.length, failures, releaseAuthorized: false };
}

const help = `单一候选回归（Node 22.13+）
在根目录运行 node scripts/verify-preview-candidate.mjs <操作>。所有路径均需显式指定。
D 为无 .env 的隔离构建目录，B 是 D 外的空记录目录。输出已存在时拒绝覆盖。

freeze --root D --out B/input.json
  使用锁文件安装依赖后执行。冻结源码、脚本、静态资源、版本、依赖锁及 Node、Next、系统版本。
  构建并组装 D/.next-build/standalone（含 public 和 .next-build/static）作为 A。
seal --root D --input B/input.json --artifact A --out B/seal.json
  A 也可指向完整生产构建目录或同目录具备 DMG 和 release-manifest.json 的桌面 ZIP。
  保存候选 candidateSha256 为 PIN，另行交给验收人。验收须使用这份 A。
verify --seal B/seal.json --artifact A [--pin PIN]
  核实候选，修改后重新冻结，不沿用旧记录。
record --seal B/seal.json --artifact A --checks B/checks.json --evidence B/result.json --out B/receipts/run.json [--pin PIN]
  result.json 是实测输出，记录中只保留摘要。每份凭据只录一次。checks.json 示例
  {"mode":"developer","surface":"web","environment":"native","backend":"none","execution":"unknown","checks":{"start":"pass","restore":"fail"}}
  ${Object.entries(allowed)
    .map(([name, values]) => name + " = " + values.join(" / "))
    .join("\n  ")}
  checks 项为 ${Object.keys(titles).join(" / ")}，填 pass、fail 或 unknown，未验可省略。
  严格对照需 recipeSha256、scorerSha256、modelSha256 各 64 位小写十六进制。
  外部验收可填 differentDevice 和 independentOperator 布尔值，各自独立。
report --seal B/seal.json --receipts B/receipts --out B/report.md [--pin PIN] [--key trusted.pem --key-sha256 SHA256]
  只读指定目录的 .json，独立签收需另行确认公钥文件和候选摘要，并在 .json 旁放同名 .json.sig。
  独立操作者可用 openssl dgst -sha256 -sign PRIVATE.pem -out run.json.sig run.json 对原件签名。
  请勿共享私钥、实测原始数据或输入清单。报告不替代正式桌面独立验收。`;
async function dispatch(command, options) {
  if (!command || command === "--help" || command === "help") return help;
  const fields = {
    seal: ["root", "input", "artifact", "out"],
    verify: ["seal", "artifact"],
    record: ["seal", "artifact", "checks", "evidence", "out"],
    report: ["seal", "receipts", "out"],
  };
  requireValue(
    Object.hasOwn(fields, command) && fields[command].every((field) => options[field]),
    "参数缺失或操作无效。请运行 --help。",
  );
  knownKeys(options, [
    ...fields[command],
    ...(command === "seal" ? [] : ["pin"]),
    ...(command === "report" ? ["key", "key-sha256"] : []),
  ]);
  if (command === "seal") return sealPreview(options);
  if (command === "verify") return verifyArtifact(options);
  if (command === "record") return record(options);
  return report(options);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((result) => console.log(typeof result === "string" ? result : JSON.stringify(result, null, 2)))
    .catch((error) => {
      console.error(error.code || (error instanceof SyntaxError ? "JSON 格式无效。" : error.message));
      process.exitCode = 1;
    });
}
