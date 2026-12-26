import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

export function storageIdentity(destination: string) {
  const resolved = path.resolve(destination);
  if (process.platform === "darwin" && resolved.startsWith("/Volumes/")) {
    const volume = resolved.split("/")[2];
    const mount = path.join("/Volumes", volume);
    if (!existsSync(mount) || lstatSync(mount).isSymbolicLink())
      throw Error("请接回原下载磁盘。");
    const info = execFileSync("/usr/sbin/diskutil", ["info", mount], {
      encoding: "utf8",
      timeout: 8000,
    });
    const uuid = info.match(/^\s*Volume UUID:\s*([0-9a-f-]{36})\s*$/imu)?.[1];
    const point = info.match(/^\s*Mount Point:\s*(.+)$/mu)?.[1].trim();
    if (!uuid || point !== mount)
      throw Error("无法确认下载磁盘，请核对挂载位置。");
    return createHash("sha256")
      .update("volume:" + uuid)
      .digest("hex");
  }
  let parent = path.dirname(resolved);
  while (!existsSync(parent) && parent !== path.dirname(parent))
    parent = path.dirname(parent);
  return createHash("sha256")
    .update("device:" + statSync(parent).dev)
    .digest("hex");
}

// Keep the canonical location even when the destination folder has yet to be created.
export function canonicalDestination(file: string) {
  let dir = path.dirname(file);
  while (!existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  return path.resolve(realpathSync(dir), path.relative(dir, file));
}

export function fileStamp(file: string) {
  const st = lstatSync(file, { bigint: true });
  if (!st.isFile() || st.nlink !== BigInt(1))
    throw Error("文件不是独立的普通文件，请选择新目录。");
  return [st.ino, st.size, st.mtimeNs, st.ctimeNs].join(":");
}

// A checksum can match every selected file while omitting part of a model.
// Check only the inventory that will actually travel with this copy.
export function assertModelFilesReady(root: string, entries: ReadonlyArray<{ relative: string; bytes: number }>) {
  const files = new Map(entries.map(({ relative, bytes }) => [path.normalize(relative), bytes]));
  const groups = new Map<string, { total: number; indices: Set<number> }>();
  for (const [name, size] of files) {
    if (/\.(?:part|incomplete|crdownload|download)$/i.test(name))
      throw Error(`下载尚未完成，请先续传或选择完整目录。文件 ${name}`);
    if (/\.(?:safetensors|gguf|bin)$/i.test(name) && !size)
      throw Error(`模型文件为空，请重新下载。文件 ${name}`);
    const shard = name.match(/^(.+)-(\d{5})-of-(\d{5})(\.(?:safetensors|gguf|bin))$/i);
    if (shard) {
      const [, prefix, number, count, extension] = shard;
      const key = prefix + extension;
      const group = groups.get(key) ?? { total: Number(count), indices: new Set<number>() };
      if (group.total !== Number(count) || Number(number) < 1 || Number(number) > group.total)
        throw Error(`分片编号不一致，请核对模型版本。文件 ${name}`);
      group.indices.add(Number(number));
      groups.set(key, group);
    }
    if (!/\.(?:safetensors|bin)\.index\.json$/i.test(name)) continue;
    const indexPath = path.join(root, name);
    if (path.isAbsolute(name) || name.split(path.sep).includes("..") || size > 16 * 1024 * 1024 ||
        !lstatSync(indexPath).isFile() || lstatSync(indexPath).size !== size)
      throw Error("请检查权重索引的位置和大小。");
    let map: unknown;
    try {
      map = JSON.parse(readFileSync(indexPath, "utf8")).weight_map;
    } catch {
      throw Error("无法读取权重索引，请重新下载索引文件。");
    }
    if (!map || typeof map !== "object" || Array.isArray(map) || !Object.keys(map).length)
      throw Error("权重索引缺少文件清单，请重新下载索引文件。");
    for (const part of new Set(Object.values(map))) {
      if (typeof part !== "string" || !part || path.isAbsolute(part) || part.split(/[\\/]/).includes(".."))
        throw Error("权重索引包含无效路径，请检查文件来源。");
      if (!files.get(path.join(path.dirname(name), part)))
        throw Error(`权重索引引用的分片缺失或为空，请补齐后重试。文件 ${part}`);
    }
  }
  for (const [key, { total, indices }] of groups) {
    if (indices.size !== total)
      throw Error(`分片不完整（${indices.size}/${total}），请补齐后重试。模型 ${key}`);
  }
}
