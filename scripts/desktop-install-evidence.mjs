// Install checks run against disposable profiles. Export only known event codes;
// node logs and child-supplied JSON can contain prompts, full paths or credentials.
import { createHash } from "node:crypto";
import { closeSync, constants, createReadStream, fstatSync, mkdirSync, mkdtempSync,
  openSync, readSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

function tail(file, limit) {
  let fd;
  try {
    fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    if (!stat.isFile()) return "";
    const bytes = Buffer.alloc(Math.min(stat.size, limit));
    const count = readSync(fd, bytes, 0, bytes.length, stat.size - bytes.length);
    return bytes.toString("utf8", 0, count);
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

function startup(profile, name, port) {
  try {
    const raw = JSON.parse(tail(join(profile, "desktop-startup-" + name + ".json"), 2048));
    if (raw.schema !== 1 || raw.port !== port ||
        !["port","previous","log","pid","spawn","child-exit","timeout","ready","attached"].includes(raw.stage))
      return null;
    const safe = {stage:raw.stage};
    for (const key of ["launcherExit","elapsedMs","spawnMs","firstHttpMs","attempts","lastHttp","spawnError","childExit","childSignal"]) {
      if (!Number.isSafeInteger(raw[key]) || raw[key] < -1 || raw[key] > 86_400_000) return null;
      safe[key] = raw[key];
    }
    if ((name === "ready") !== (safe.launcherExit === 0)) return null;
    return safe;
  } catch {
    return null;
  }
}

export async function saveInstallEvidence({directory, profile, dmg, build, stage, result, seconds, port, routes}) {
  const allowedStages = ["port","verify","mount","copy","signature","launch","routes","shutdown","post-signature","complete"];
  const integer = (x, max) => Number.isSafeInteger(x) && x >= 0 && x <= max ? x : null;
  const log = tail(join(profile, "desktop-server.log"), 16384);
  const issue = /\b(EADDRINUSE|EACCES|ENOSPC|EDQUOT|EROFS|EPERM|MODULE_NOT_FOUND|ERR_MODULE_NOT_FOUND|ERR_DLOPEN_FAILED|EMFILE|ENOMEM|EADDRNOTAVAIL)\b/.exec(log);
  const hash = createHash("sha256");
  let digest = null;
  try {
    for await (const chunk of createReadStream(dmg)) hash.update(chunk);
    digest = hash.digest("hex");
  } catch { /* Invalid or unreadable DMG. The check still needs a failure receipt. */ }
  const event = {
    schema: "desktop.install-check.v1",
    recordedAt: new Date().toISOString(),
    build: typeof build === "string" && /^[0-9a-f]{16}$/.test(build) ? build : null,
    dmgSha256: digest,
    port: integer(port,65535),
    stage: allowedStages.includes(stage) ? stage : "unknown",
    exitCode: integer(result,255),
    elapsedSeconds: integer(seconds,86400),
    routesPassed: integer(routes,17),
    startup: startup(profile,"failure",port) ?? startup(profile,"ready",port),
    serverError: issue?.[1] ?? null,
  };
  mkdirSync(directory, {recursive:true,mode:0o700});
  const file = join(mkdtempSync(join(directory, "install-")), "summary.json");
  writeFileSync(file, JSON.stringify(event,null,2)+"\n", {flag:"wx",mode:0o600});
  return file;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , directory, profile, dmg, build, stage, result, seconds, port, routes] = process.argv;
  saveInstallEvidence({directory,profile,dmg,build,stage,
    result:Number(result),seconds:Number(seconds),port:Number(port),routes:Number(routes)}).then(file=>console.log(file)).catch(()=>{ process.exitCode = 1; });
}
