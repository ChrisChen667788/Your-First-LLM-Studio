// Shared by the pre-install doctor, both launchers, storage and offline recovery.
// Built-ins only. Selection must never create, move or modify files.
import { accessSync, constants, lstatSync, readdirSync, realpathSync, statSync, statfsSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export function supportsLocalNode(version = process.versions.node) {
  const match = /^22\.(\d+)\.\d+$/u.exec(version);
  return !!match && Number(match[1]) >= 13;
}

function checkedPath(input) {
  if (!input.trim() || /[\0\r\n]/u.test(input)) throw new Error("Invalid data directory.");
  const dir = resolve(input);
  // Don't let mkdir -p silently turn a disconnected disk into local storage.
  // A stale, empty mount point on the parent filesystem isn't a mounted drive.
  const mount = /^\/(?:Volumes|mnt|media|run\/media)\/[^/]+/u.exec(dir)?.[0];
  if (mount) {
    const device = statSync(dirname(mount)).dev;
    if (statSync(mount).dev === device && !lstatSync(mount).isSymbolicLink()) {
      // Linux desktop volumes can also be mounted at /[run/]media/user/disk.
      const nested = /^\/(?:run\/)?media\/[^/]+\/[^/]+/u.exec(dir)?.[0];
      if (!nested || statSync(nested).dev === device) throw new Error("Reconnect the original data drive.");
    }
  }
  return dir;
}

function nearestDirectory(dir) {
  let parent = dir;
  // lstat stops at dangling symlinks. stat then rejects them instead of using
  // a writable ancestor and accidentally selecting an empty second history.
  while (!lstatSync(parent, {throwIfNoEntry:false})) {
    if (dirname(parent) === parent) throw new Error("Missing data drive.");
    parent = dirname(parent);
  }
  if (!statSync(parent).isDirectory()) throw new Error("Invalid data directory.");
  return parent;
}

export function storageAvailable(dir) {
  try {
    const parent = nearestDirectory(checkedPath(dir));
    accessSync(parent, constants.R_OK | constants.W_OK | constants.X_OK);
    return statfsSync(parent).bavail > 0;
  } catch { return false; }
}

function canonical(dir) {
  const parent = nearestDirectory(dir);
  return resolve(realpathSync(parent), relative(parent, dir));
}

function inside(parent, dir) {
  const rel = relative(parent, dir);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
}

// Reject served files, throwaway build output and aliases of either one.
// Separate from storageAvailable because offline recovery has no web root.
export function outsideWebOutput(dir, workspace, env = process.env) {
  try {
    const base = canonical(resolve(workspace));
    const data = canonical(checkedPath(dir));
    if (inside(base, data) && /^(?:public|\.next(?:[-.].*)?)$/iu.test(relative(base, data).split(sep)[0])) return false;
    const outputs = new Set(["public", env.NEXT_BUILD_DIST_DIR || ".next-build",
      env.NEXT_DEV_DIST_DIR || ".next-local-dev", env.NEXT_DIST_DIR || ".next"]);
    for (const output of outputs) {
      if (inside(canonical(resolve(base, output)), data)) return false;
    }
    return true;
  } catch { return false; }
}

function hasData(dir) {
  return nearestDirectory(dir) === dir && readdirSync(dir).some(name => name !== ".DS_Store");
}

export function resolveLocalDataRoot(explicit, { platform = process.platform, home = homedir(), env = process.env } = {}) {
  if (explicit !== undefined) return {dir:checkedPath(explicit), source:"argument"};
  if (env.LOCAL_AGENT_DATA_DIR) return {dir:checkedPath(env.LOCAL_AGENT_DATA_DIR), source:"environment"};

  const suffix = join("local-agent-lab", "observability");
  const legacy = checkedPath(join(home, "Library", "Application Support", suffix));
  if (platform === "darwin") return {dir:legacy, source:"system"};
  const base = platform === "win32"
    ? (isAbsolute(env.LOCALAPPDATA || "") ? env.LOCALAPPDATA : join(home, "AppData", "Local"))
    : (isAbsolute(env.XDG_DATA_HOME || "") ? env.XDG_DATA_HOME : join(home, ".local", "share"));
  const current = checkedPath(join(base, suffix));
  if (hasData(legacy)) {
    if (hasData(current) && realpathSync(current) !== realpathSync(legacy)) {
      throw Object.assign(new Error("Both data directories contain files. Choose one with --data-dir or LOCAL_AGENT_DATA_DIR."),
        {code:"ambiguous_history"});
    }
    return {dir:legacy, source:"legacy"};
  }
  return {dir:current, source:"system"};
}
