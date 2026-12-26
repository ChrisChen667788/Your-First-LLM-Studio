import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import {
  copyFile,
  lstat,
  readFile,
  realpath,
  rename,
  unlink,
  mkdir,
} from "node:fs/promises";
import path from "node:path";
import { withDurableFileLock } from "@/features/persistence/durable-json-store";
import {
  physicalVolumeEvidence,
  readExternalStorageMigrationEvidence,
  MODEL_EXTERNAL_STORAGE_SCHEMA_VERSION,
} from "./external-storage-migration";
import { sha256File } from "./model-acquisition";
import { assertModelFilesReady } from "./transfer-integrity";

type FileEntry = { relative: string; bytes: number; sha256: string };
type CopyRecord = {
  id: string;
  sourcePath: string;
  destinationPath: string;
  sourceDigest: string;
  volume: { volumeUuid: string };
};
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const manifestName = ".first-llm-storage-owner.json";
async function inspectFile(root: string, relative: string) {
  const parts = relative.split(path.sep);
  if (parts.some((p) => !p || p === ".." || p === "."))
    throw Error("副本清单包含无效文件名。");
  let file = root;
  for (const [i, part] of parts.entries()) {
    file = path.join(file, part);
    const stat = await lstat(file).catch((e) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    if (!stat) return null;
    if (
      stat.isSymbolicLink() ||
      (i < parts.length - 1
        ? !stat.isDirectory()
        : !stat.isFile() || stat.nlink !== 1)
    )
      throw Error("检测到链接或非普通文件，已停止。");
  }
  return sha256File(file);
}

// Only files covered by the original locally retained receipt may be replaced.
export async function checkOwnedCopy(
  record: CopyRecord,
  verifyVolume: () => void,
  approvedScan?: string,
) {
  const { sourcePath: source, destinationPath: target, sourceDigest } = record;
  verifyVolume();
  const sourceRoot = await realpath(source);
  if ((await realpath(target)) !== target || sourceRoot === target)
    throw Error("副本位置已改变。");
  const ownerPath = path.join(target, manifestName);
  const ownerStat = await lstat(ownerPath);
  if (!ownerStat.isFile() || ownerStat.size > 16 * 1024 * 1024)
    throw Error("副本清单无效。");
  const owner = JSON.parse(await readFile(ownerPath, "utf8"));
  if (
    owner.schemaVersion !== MODEL_EXTERNAL_STORAGE_SCHEMA_VERSION ||
    owner.sourcePath !== source ||
    owner.destinationPath !== target ||
    owner.volume?.volumeUuid !== record.volume.volumeUuid ||
    owner.sourceDigest !== sourceDigest ||
    !Array.isArray(owner.files) ||
    !owner.files.length ||
    hash(owner.files) !== sourceDigest
  )
    throw Error("副本与原始迁移记录不一致。");
  const files: FileEntry[] = owner.files;
  const changed: Array<{
    relative: string;
    before: string | null;
    sha256: string;
  }> = [];
  for (const { relative, sha256 } of files) {
    const before = await inspectFile(target, relative);
    if (before !== sha256) changed.push({ relative, before, sha256 });
  }
  verifyVolume();
  const scan = hash({
    receipt: record.id,
    sourceRoot,
    target,
    volumeUuid: record.volume.volumeUuid,
    sourceDigest,
    changed,
  });
  if (approvedScan !== undefined) {
    if (approvedScan !== scan || !changed.length)
      throw Error("文件状态已变化，请重新检查副本。");
    // Verify all source files needed before writing any part of the destination.
    for (const row of changed)
      if ((await inspectFile(source, row.relative)) !== row.sha256)
        throw Error("原文件缺失或内容有变，已停止修复。");
    assertModelFilesReady(source, files);
    for (const row of changed) {
      verifyVolume();
      const file = path.join(target, row.relative);
      if ((await inspectFile(target, row.relative)) !== row.before)
        throw Error("目标文件发生变化，请重新检查。");
      await mkdir(path.dirname(file), { recursive: true });
      const stage = file + ".repair-" + randomUUID();
      await copyFile(
        path.join(source, row.relative),
        stage,
        constants.COPYFILE_EXCL,
      );
      try {
        if (
          (await sha256File(stage)) !== row.sha256 ||
          (await inspectFile(target, row.relative)) !== row.before
        )
          throw Error("文件核对失败，已保留原副本。");
        verifyVolume();
        await rename(stage, file);
      } finally {
        await unlink(stage).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        });
      }
    }
    for (const file of files)
      if ((await inspectFile(target, file.relative)) !== file.sha256)
        throw Error("回读时文件有变，请重新检查。");
    verifyVolume();
  }
  if (approvedScan || !changed.length) assertModelFilesReady(target, files);
  return {
    scan,
    files: files.length,
    damaged: approvedScan ? [] : changed.map((f) => f.relative),
    repaired: approvedScan ? changed.length : 0,
  };
}

export function reviewExternalCopy(id: string, approvedScan?: string) {
  const evidence = readExternalStorageMigrationEvidence();
  const record = evidence.receipts.find(
    (r) => r.id === id && r.mode === "physical-volume" && r.status === "pass",
  );
  if (
    !record?.sourcePath ||
    !record.destinationPath ||
    !record.volume ||
    !record.sourceDigest ||
    record.destinationDigest !== record.sourceDigest ||
    record.sourceRemoved
  )
    throw Error("原始目录或迁移记录不可用。");
  const { sourcePath, destinationPath, sourceDigest, volume } = record;
  return withDurableFileLock(
    evidence.path + ".check-" + hash(destinationPath),
    () =>
      checkOwnedCopy(
        { id, sourcePath, destinationPath, sourceDigest, volume },
        () => {
          const current = physicalVolumeEvidence(destinationPath);
          if (
            !current.external ||
            current.volumeUuid !== volume.volumeUuid ||
            (approvedScan && !current.writable)
          )
            throw Error("请接回原外置盘并检查写入权限。");
        },
        approvedScan,
      ),
  );
}
