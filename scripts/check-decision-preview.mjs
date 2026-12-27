// Verify against a previously recorded ZIP digest, never a path from the manifest.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const data of createReadStream(file)) hash.update(data);
  return hash.digest("hex");
}

export async function checkPreview(directory, expectedZip, checkImage = true) {
  if (!/^[a-f0-9]{64}$/.test(expectedZip ?? "")) throw Error("请指定已锁定的 ZIP SHA-256。");
  const read = file => JSON.parse(readFileSync(join(directory, file), "utf8"));
  const manifest = read("release-manifest.json");
  if (manifest.schemaVersion !== "desktop.release-manifest.v1" ||
      !/^\d+\.\d+\.\d+(?:-dev\.[1-9]\d*)?-decision-preview$/.test(manifest.version) ||
      manifest.package?.zipSha256 !== expectedZip) throw Error("候选版本或 ZIP 摘要不匹配。");
  const entries = readdirSync(directory, {withFileTypes:true});
  const find = ext => {
    const files = entries.filter(f => f.isFile() && f.name.endsWith("."+ext));
    if (files.length !== 1) throw Error("需要唯一的 "+ext+" 文件。");
    return join(directory, files[0].name);
  };
  if (await sha256(find("zip")) !== expectedZip) throw Error("ZIP 内容与已锁定候选不同。");
  if (checkImage && await sha256(find("dmg")) !== manifest.package.dmgSha256) throw Error("DMG 摘要不一致。");
  const result = { version: manifest.version, zipSha256: expectedZip, dmgSha256: checkImage ? manifest.package.dmgSha256 : null };
  const embedded = JSON.parse(execFileSync("/usr/bin/unzip", ["-p",find("zip"),
    "First LLM Studio.app/Contents/Resources/app/data/desktop-release-manifest.json"],
    {encoding:"utf8",maxBuffer:64*1024}));
  if (embedded.version !== manifest.version || embedded.buildId !== manifest.buildId ||
      embedded.lockSha256 !== manifest.lockSha256 || !embedded.package?.embeddedApp)
    throw Error("包内版本、构建编号或依赖摘要不匹配。");
  if (!manifest.buildId) return {...result, buildId:null};
  if (!/^[a-f0-9]{16}$/.test(manifest.buildId) || !/^[a-f0-9]{64}$/.test(manifest.lockSha256))
    throw Error("无法核对构建编号或依赖版本。");
  return { ...result, buildId:manifest.buildId, lockSha256:manifest.lockSha256 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , directory, digest] = process.argv;
  console.log(JSON.stringify(await checkPreview(directory, digest),null,2));
}
