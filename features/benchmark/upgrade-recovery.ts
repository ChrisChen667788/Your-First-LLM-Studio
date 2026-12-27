import { judgementCases, pilotCalls } from "./private-judgement";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  closeSync,
  openSync,
  readSync,
  existsSync,
  createReadStream,
  readdirSync,
  realpathSync,
  statSync,
  statfsSync,
} from "node:fs";
import path from "node:path";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "./contracts";
import { PERSONAL_JSON_EVALUATOR_VERSION } from "@/lib/agent/benchmark-personal-json";
import { getLocalAgentDataDir } from "@/lib/agent/data-dir";
import type { ResolvedTarget } from "@/lib/agent/types";
import type { UpgradePlan } from "./upgrade-planner";
import type { UpgradeSettings } from "./upgrade-session";

export class UpgradeRecoveryConflict extends Error {}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export type UpgradeRecoveryManifest = {
  ollamaStandard?: true;
  fingerprint: string;
  volumes: string[];
  requiredBytes: number;
  targets: {
    targetId: string;
    canReuse: boolean;
    runtime?: string;
    template?: string;
    files?: string;
    adapter?: string;
  }[];
};
type Disk = { id: string; freeBytes: number };
export function probeRecoveryDisk(location: string): Disk {
  let current = path.resolve(location);
  const external = /^\/Volumes\/[^/]+(?:\/|$)/.exec(current);
  if (external && !existsSync(external[0])) throw new UpgradeRecoveryConflict("外置卷尚未挂载。");
  while (!existsSync(current) && current !== path.dirname(current)) current = path.dirname(current);
  current = realpathSync(current);
  const mount = /^\/Volumes\/[^/]+/.exec(current)?.[0];
  const fs = statfsSync(current);
  let id = String(statSync(current).dev);
  if (mount) {
    try {
      const details = execFileSync("/usr/sbin/diskutil", ["info", mount], {
        timeout: 3000,
        encoding: "utf8",
      });
      const uuid = /^\s*Volume UUID:\s*(\S+)\s*$/im.exec(details)?.[1];
      const reportedMount = /^\s*Mount Point:\s*(.+)\s*$/im.exec(details)?.[1].trim();
      if (!uuid || reportedMount !== mount) throw new Error();
      id = uuid;
    } catch {
      throw new UpgradeRecoveryConflict("无法验证外置盘卷身份，请重新挂载原卷。");
    }
  }
  return { id: digest(id), freeBytes: fs.bavail * fs.bsize };
}
const contents = new Map<string, { stamp: string; value: string }>();
const inflight = new Map<string, Promise<void>>();
function fileStamp(file: string) {
  const s = statSync(file, { bigint: true });
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join("/");
}
function remember(file: string, stamp: string, value: string) {
  if (fileStamp(file) !== stamp) throw new UpgradeRecoveryConflict("计算指纹时文件发生变化，请重试。");
  if (contents.size >= 2048 && !contents.has(file)) contents.delete(contents.keys().next().value!);
  contents.set(file, { stamp, value });
}
function localFiles(root?: string) {
  if (!root || !path.isAbsolute(root)) return { weights: [], templates: [] };
  if (!existsSync(root)) throw new UpgradeRecoveryConflict("模型目录不可用，请挂载原卷后继续。");
  const names = readdirSync(root).sort();
  const weights = names.filter(
    (n) => /\.(safetensors|gguf)$/.test(n) || n === "model.safetensors.index.json" || n === "config.json",
  );
  const templates = names.filter((n) =>
    /^tokenizer.*\.json$|^tokenizer\.model$|^chat_template.*\.jinja$|^generation_config\.json$|^special_tokens_map\.json$/.test(
      n,
    ),
  );
  return { weights, templates };
}
// Warm large hashes asynchronously before entering the durable record lock.
export async function prepareRecoveryFiles(targets: ResolvedTarget[]) {
  const files = new Set<string>();
  for (const t of targets) {
    if (t.runtimeOwnership === "user-managed") continue;
    if (t.sourcePath) {
      const { weights, templates } = localFiles(t.sourcePath);
      for (const n of [...weights, ...templates]) files.add(path.join(t.sourcePath, n));
    }
    if (t.adapterPath)
      for (const n of ["adapter_config.json", "adapters.safetensors"])
        files.add(path.join(t.adapterPath, n));
  }
  await prepareFileDigests(files);
}
export async function prepareFileDigests(files: Iterable<string>) {
  for (const file of files) {
    const stamp = fileStamp(file);
    if (contents.get(file)?.stamp === stamp) continue;
    const key = file + "|" + stamp;
    if (!inflight.has(key))
      inflight.set(
        key,
        (async () => {
          const hash = createHash("sha256");
          for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 }))
            hash.update(chunk);
          remember(file, stamp, hash.digest("hex"));
        })().finally(() => inflight.delete(key)),
      );
    await inflight.get(key);
  }
}
export function fileDigest(file: string) {
  const stamp = fileStamp(file);
  const known = contents.get(file);
  if (known?.stamp === stamp) return known.value;
  const hash = createHash("sha256");
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let n;
    while ((n = readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, n));
  } finally {
    closeSync(fd);
  }
  const value = hash.digest("hex");
  remember(file, stamp, value);
  return value;
}
function installedFiles(root?: string) {
  const { weights, templates } = localFiles(root);
  const fingerprint = (names: string[]) => digest(names.map((n) => [n, fileDigest(path.join(root!, n))]));
  return {
    files: weights.some((n) => /\.(safetensors|gguf)$/.test(n)) ? fingerprint(weights) : undefined,
    template: templates.length ? fingerprint(templates) : undefined,
  };
}
function installedAdapter(root: string) {
  const hash = createHash("sha256");
  for (const n of ["adapter_config.json", "adapters.safetensors"])
    hash.update(Buffer.from(fileDigest(path.join(root, n)), "hex"));
  return hash.digest("hex");
}
export function captureUpgradeRecovery(
  plan: UpgradePlan,
  settings: UpgradeSettings,
  targets: ResolvedTarget[],
  disk = probeRecoveryDisk,
  useStandard = true,
): UpgradeRecoveryManifest {
  const directories = [
    ...new Set(
      targets
        .flatMap((t) => [t.sourcePath, t.adapterPath])
        .filter((p): p is string => Boolean(p && path.isAbsolute(p))),
    ),
  ];
  const storeDisk = disk(getLocalAgentDataDir());
  const volumes = [storeDisk.id, ...directories.map((p) => disk(p).id)];
  const bytes =
    65536 +
    (plan.totalCalls + (plan.input?.judgement ? pilotCalls(plan) : 0)) * (12288 + settings.maxTokens * 16) +
    Buffer.byteLength(JSON.stringify(plan)) * 3;
  if (storeDisk.freeBytes < bytes)
    throw new UpgradeRecoveryConflict("答卷盘可用空间不足。请释放空间后重试。");
  const descriptors = describeRecoveryTargets(targets);
  const ollamaStandard = useStandard && settings.thinkingMode === "standard" &&
    targets.some(t => "catalogService" in t && t.catalogService === "ollama");
  const fingerprint = digest({
    version: 1,
    plan: plan.selected,
    ...(plan.input?.judgement && { judgement: plan.input.judgement, pilot: judgementCases(plan) }),
    rounds: plan.rounds,
    settings,
    volumes,
    descriptors,
    generation: {
      systemPrompt: BENCHMARK_DEFAULT_SYSTEM_PROMPT,
      profile: "balanced",
      sampling: "runtime-default",
      ...(ollamaStandard && { ollamaReasoningEffort: "none" }),
      jsonEvaluatorVersion: PERSONAL_JSON_EVALUATOR_VERSION,
      ...(plan.selected.some(row=>row.choiceRule) && {choiceEvaluatorVersion:"choice-v1", timingProbeVersion:"synthetic-median-v1"}),
    },
    targets: targets.map((t) => [
      t.id,
      t.resolvedBaseUrl,
      t.resolvedModel,
      t.artifactRevision,
      t.quantizationLabel,
      t.adapterId,
    ]),
  });
  return { fingerprint, volumes, requiredBytes: bytes, targets: descriptors, ...(ollamaStandard && {ollamaStandard:true}) };
}

// Check before dispatch and before committing a returned answer. statfs avoids
// invoking diskutil on every sample; mount identity was checked at claim time.
export function guardUpgradeStorage(manifest: UpgradeRecoveryManifest, targets: ResolvedTarget[]) {
  const data = getLocalAgentDataDir();
  const sources = [
    ...new Set(
      targets
        .flatMap((t) => [t.sourcePath, t.adapterPath])
        .filter((p): p is string => Boolean(p && path.isAbsolute(p))),
    ),
  ];
  const directories = [data, ...sources].map((dir) => ({ dir, device: statSync(dir).dev }));
  return () => {
    if (directories.some(({ dir, device }) => statSync(dir, { throwIfNoEntry: false })?.dev !== device))
      throw new UpgradeRecoveryConflict("运行所需的卷或模型目录已断开，重新挂载原卷后可继续。");
    const stats = statfsSync(data);
    if (stats.bavail * stats.bsize < manifest.requiredBytes)
      throw new UpgradeRecoveryConflict("答卷盘空间不足，本次运行已停止，可释放空间后继续。");
  };
}

export function describeRecoveryTargets(targets: ResolvedTarget[]) {
  return targets.map((t) => {
    const local = installedFiles(t.runtimeOwnership === "user-managed" ? undefined : t.sourcePath);
    let adapter: string | undefined;
    if (t.adapterPath) {
      try {
        adapter = installedAdapter(t.adapterPath);
      } catch {
        throw new UpgradeRecoveryConflict("适配器权重缺失，无法验证冻结配置。");
      }
      if (t.adapterDigest && t.adapterDigest !== adapter)
        throw new UpgradeRecoveryConflict("适配器已变化，请刷新模型目录并新建比较。");
    }
    return {
      targetId: t.id,
      ...local,
      adapter,
      runtime: t.runtimeFingerprint,
      canReuse: Boolean(
        local.files &&
        local.template &&
        t.runtimeFingerprint &&
        t.artifactRevision &&
        (!t.adapterId || adapter === t.adapterDigest),
      ),
    };
  });
}
