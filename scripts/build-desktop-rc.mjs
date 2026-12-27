import { desktopServerSource, writeDesktopInterface, writeInstallGuide } from "./desktop-interface.mjs";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const preview = process.argv.includes("--decision-preview");
const sourceVersion = readFileSync(path.join(root,"VERSION"),"utf8").trim();
// Keep the SemVer developer label in the two manifests. Finder needs a numeric version.
const previewVersion = /^(\d+\.\d+\.\d+)(?:-dev\.([1-9]\d*))?$/.exec(sourceVersion);
if (preview && (!previewVersion || Number(previewVersion[2]) > 255)) throw new Error("Unsupported desktop source version.");
const version = preview ? sourceVersion+"-decision-preview" : "1.1.0-rc.2";
const nodeVersion = process.env.FIRST_LLM_DESKTOP_NODE_VERSION || "22.23.1";
const distDirName = process.env.NEXT_BUILD_DIST_DIR?.trim() || ".next-build";
if (path.isAbsolute(distDirName) || distDirName.split(path.sep).includes("..")) {
  throw new Error("NEXT_BUILD_DIST_DIR must be a repository-relative build directory.");
}
const distDir = path.join(root, distDirName);
const releaseRoot =
  process.env.FIRST_LLM_DESKTOP_RELEASE_ROOT || path.join(root, "output", "desktop-release");
// Label each packaging attempt, even when a native-only fix reuses the web build.
const buildId = preview ? randomBytes(8).toString("hex") : "";
const identity = preview ? { buildId, lockSha256: sha256File(path.join(root, "package-lock.json")) } : {};
const artifactName = preview ? version + "-" + buildId : version;
const outputDir = path.join(releaseRoot, version);
const appPath = path.join(outputDir, "First LLM Studio.app");
const zipPath = path.join(outputDir, `First-LLM-Studio-${artifactName}-darwin-arm64.zip`);
const dmgPath = path.join(outputDir, `First-LLM-Studio-${artifactName}-darwin-arm64.dmg`);
const cacheDir = path.join(os.homedir(), ".cache", "first-llm-studio-desktop");
const runtimeArchive = path.join(cacheDir, `node-v${nodeVersion}-darwin-arm64.tar.gz`);
const runtimeExtractRoot = path.join(cacheDir, `node-v${nodeVersion}-darwin-arm64`);
const observabilityDir =
  process.env.LOCAL_AGENT_DATA_DIR ||
  path.join(os.homedir(), "Library", "Application Support", "local-agent-lab", "observability");

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function run(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    timeout: options.timeout || 15 * 60_000,
    ...options,
  });
}

async function download(url, destination) {
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Download failed (${response.status}): ${url}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  writeFileSync(destination, bytes);
}

async function prepareRuntime() {
  mkdirSync(cacheDir, { recursive: true });
  const archiveName = path.basename(runtimeArchive);
  const baseUrl = `https://nodejs.org/dist/v${nodeVersion}`;
  const checksumsPath = path.join(cacheDir, `SHASUMS256-v${nodeVersion}.txt`);
  if (!existsSync(checksumsPath)) await download(`${baseUrl}/SHASUMS256.txt`, checksumsPath);
  if (!existsSync(runtimeArchive)) await download(`${baseUrl}/${archiveName}`, runtimeArchive);
  const expectedLine = readFileSync(checksumsPath, "utf8")
    .split(/\r?\n/)
    .find((line) => line.endsWith(`  ${archiveName}`));
  if (!expectedLine) throw new Error(`Official Node checksum is missing for ${archiveName}.`);
  const expected = expectedLine.split(/\s+/)[0];
  const actual = sha256File(runtimeArchive);
  if (actual !== expected) throw new Error(`Node runtime checksum mismatch: expected ${expected}, received ${actual}.`);
  if (!existsSync(path.join(runtimeExtractRoot, "bin", "node"))) {
    rmSync(runtimeExtractRoot, { recursive: true, force: true });
    run("/usr/bin/tar", ["-xzf", runtimeArchive, "-C", cacheDir]);
  }
  return { expectedSha256: expected, archivePath: runtimeArchive };
}

function findServerRoot(directory) {
  const direct = path.join(directory, "server.js");
  if (existsSync(direct)) return directory;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = findServerRoot(path.join(directory, entry.name));
    if (candidate) return candidate;
  }
  return null;
}

function listFiles(directory, base = directory) {
  const files = [];
  for (const entry of readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(absolute, base));
    else if (entry.isFile()) {
      const stat = statSync(absolute);
      files.push({ path: path.relative(base, absolute), bytes: stat.size, sha256: sha256File(absolute) });
    } else if (entry.isSymbolicLink()) {
      throw new Error(`Release bundle contains an unexpected symbolic link: ${absolute}`);
    }
  }
  return files;
}

function removePackageBinDirectories(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory() && entry.name === ".bin") {
      rmSync(absolute, { recursive: true, force: true });
    } else if (entry.isDirectory()) {
      removePackageBinDirectories(absolute);
    }
  }
}

function writeAppBundle(serverRoot) {
  if (preview && existsSync(outputDir)) throw new Error("预览目标目录已存在。请用 FIRST_LLM_DESKTOP_RELEASE_ROOT 指向新目录，保留原包以便回滚。");
  if (!preview) rmSync(outputDir, { recursive: true, force: true });
  const contents = path.join(appPath, "Contents");
  const macosDir = path.join(contents, "MacOS");
  const resourcesDir = path.join(contents, "Resources");
  const appDir = path.join(resourcesDir, "app");
  const runtimeDir = path.join(resourcesDir, "runtime");
  mkdirSync(macosDir, { recursive: true });
  writeDesktopInterface(resourcesDir);
  cpSync(serverRoot, appDir, { recursive: true, dereference: true });
  const sourceNodeModules = path.join(serverRoot, "node_modules");
  const bundledNodeModules = path.join(appDir, "node_modules");
  if (existsSync(sourceNodeModules) && lstatSync(sourceNodeModules).isSymbolicLink()) {
    rmSync(bundledNodeModules, { recursive: true, force: true });
    cpSync(realpathSync(sourceNodeModules), bundledNodeModules, { recursive: true, dereference: true });
  }
  removePackageBinDirectories(bundledNodeModules);
  for (const name of readdirSync(appDir)) {
    if (name==="output" || name==="outputs" || name==="work" || /^\.env(?:\.|$)/.test(name))
      rmSync(path.join(appDir,name),{recursive:true,force:true});
  }
  // The local release ledger includes machine paths and measurements from unrelated builds.
  if (preview) rmSync(path.join(appDir,"docs","release-evidence"),{recursive:true,force:true});
  mkdirSync(path.join(runtimeDir, "bin"), { recursive: true });
  cpSync(path.join(runtimeExtractRoot, "bin", "node"), path.join(runtimeDir, "bin", "node"));
  cpSync(path.join(runtimeExtractRoot, "LICENSE"), path.join(runtimeDir, "LICENSE"));

  const standaloneDist = path.join(appDir, distDirName);
  mkdirSync(standaloneDist, { recursive: true });
  const server = path.join(appDir, "server.js");
  writeFileSync(server, desktopServerSource(readFileSync(server, "utf8")));
  // A previously launched standalone server can have generated pages in these folders.
  for (const cache of ["server/route-cache", "cache"]) {
    rmSync(path.join(standaloneDist, cache), { recursive: true, force: true });
  }
  cpSync(path.join(distDir, "static"), path.join(standaloneDist, "static"), { recursive: true });
  if (existsSync(path.join(root, "public"))) cpSync(path.join(root, "public"), path.join(appDir, "public"), { recursive: true });
  const marker = "preview-" + buildId + ".txt";
  if (preview) writeFileSync(path.join(appDir,"public",marker),"First LLM Studio decision preview\n");
  mkdirSync(path.join(appDir, "scripts"), { recursive: true });
  for (const name of ["local_model_gateway.py", "start-local-gateway.sh", "local-device-check.mjs", "lora_retest.py"]) {
    cpSync(path.join(root, "scripts", name), path.join(appDir, "scripts", name));
  }
  mkdirSync(path.join(appDir, "data"), { recursive: true });
  writeFileSync(
    path.join(appDir, "data", "desktop-release-manifest.json"),
    `${JSON.stringify({
      schemaVersion: "desktop.embedded-release-manifest.v1",
      version,
      ...identity,
      generatedAt: new Date().toISOString(),
      platform: "darwin",
      architecture: "arm64",
      package: { embeddedApp: true, appPath: "First LLM Studio.app" },
      runtime: { bundled: true, nodeVersion, architecture: "darwin-arm64" },
      signature: { mode: "apple-adhoc-local-rc", verified: true, gaEligible: false },
    }, null, 2)}\n`,
    "utf8",
  );

  writeFileSync(
    path.join(contents, "Info.plist"),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleDisplayName</key><string>First LLM Studio</string>
  <key>CFBundleExecutable</key><string>first-llm-studio</string>
  <key>CFBundleIdentifier</key><string>cn.firstllm.studio${preview?".preview":""}</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleIconFile</key><string>Studio.icns</string>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  ${preview ? '<key>StudioBuild</key><string>' + buildId + '</string>' : ""}
  <key>CFBundleName</key><string>First LLM Studio</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${preview ? previewVersion[1] : "1.1.0"}</string>
  <key>CFBundleVersion</key><string>${preview ? sourceVersion.replace("-dev.", "d") : "11002"}</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>LSUIElement</key><false/>
</dict></plist>
`,
    "utf8",
  );

  run("/usr/bin/xcrun", [
    "clang",
    ...(preview ? ['-DSTUDIO_PREVIEW_MARKER="' + marker + '"'] : []),
    ...(preview ? ["-framework", "AppKit", "-fobjc-arc", path.join(root, "scripts", "desktop-window.m")] : []),
    "-Os",
    "-framework", "CoreFoundation",
    "-arch", "arm64",
    "-mmacosx-version-min=13.0",
    path.join(root, "scripts", "desktop-launcher.c"),
    "-o", path.join(macosDir, "first-llm-studio"),
  ]);
}

async function main() {
  if (!process.argv.includes("--skip-next-build")) run("/usr/bin/env", ["npm", "run", "build"], { timeout: 30 * 60_000 });
  const standaloneRoot = path.join(distDir, "standalone");
  if (!existsSync(standaloneRoot)) throw new Error(`Next standalone output is missing: ${standaloneRoot}`);
  const serverRoot = findServerRoot(standaloneRoot);
  if (!serverRoot) throw new Error("Could not locate server.js in the Next standalone output.");
  const runtime = await prepareRuntime();
  writeAppBundle(serverRoot);

  run("/usr/bin/codesign", ["--force", "--deep", "--sign", "-", appPath]);
  const verify = spawnSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", "--verbose=2", appPath], {
    encoding: "utf8",
  });
  if (verify.status !== 0) throw new Error((verify.stderr || verify.stdout || "Ad-hoc codesign verification failed.").trim());

  run("/usr/bin/ditto", ["-c", "-k", "--sequesterRsrc", "--keepParent", appPath, zipPath]);
  const dmgStage = path.join(outputDir, "dmg-stage");
  mkdirSync(dmgStage, { recursive: true });
  cpSync(appPath, path.join(dmgStage, path.basename(appPath)), { recursive: true });
  if (preview) {
    symlinkSync("/Applications", path.join(dmgStage, "Applications"));
    writeInstallGuide(dmgStage, buildId);
  }
  run("/usr/bin/hdiutil", ["create", "-quiet", "-fs", "HFS+", "-volname", preview ? "First LLM Studio " + buildId.slice(0,8) : "First LLM Studio", "-srcfolder", dmgStage, dmgPath]);
  rmSync(dmgStage, { recursive: true, force: true });

  const manifest = {
    schemaVersion: "desktop.release-manifest.v1",
    version,
    ...identity,
    generatedAt: new Date().toISOString(),
    platform: process.platform,
    architecture: process.arch,
    package: {
      appPath,
      appBytes: listFiles(appPath).reduce((sum, file) => sum + file.bytes, 0),
      zipPath,
      zipBytes: statSync(zipPath).size,
      zipSha256: sha256File(zipPath),
      dmgPath,
      dmgBytes: statSync(dmgPath).size,
      dmgSha256: sha256File(dmgPath),
    },
    runtime: {
      bundled: true,
      nodeVersion,
      architecture: "darwin-arm64",
      archiveSha256: runtime.expectedSha256,
      archivePath: runtime.archivePath,
    },
    signature: {
      mode: "apple-adhoc-local-rc",
      verified: true,
      gaEligible: false,
      warning: "Ad-hoc codesign validates bundle integrity locally; it is not Developer ID signing or Apple notarization.",
    },
    launcher: {
      terminalFree: true,
      defaultRoute: preview ? "/benchmarks/upgrade" : "/agent",
      defaultPort: preview ? 3411 : 3011,
      dataDirectory: preview ? "~/Library/Application Support/First LLM Studio Preview/observability" : "~/Library/Application Support/local-agent-lab/observability",
    },
    files: listFiles(appPath),
  };
  const manifestPath = path.join(outputDir, "release-manifest.json");
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  if (preview) {
    const sums = `${manifest.package.zipSha256}  ${path.basename(zipPath)}\n${manifest.package.dmgSha256}  ${path.basename(dmgPath)}\n`;
    writeFileSync(path.join(outputDir,"SHA256SUMS"), sums);
  }
  mkdirSync(observabilityDir, { recursive: true });
  writeFileSync(path.join(observabilityDir, "desktop-release-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ ok: true, manifestPath, package: manifest.package, signature: manifest.signature }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exitCode = 1;
});
