import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { ResolvedTarget } from "@/lib/agent/types";
import { describeRecoveryTargets, fileDigest, prepareFileDigests, prepareRecoveryFiles,
  type UpgradeRecoveryManifest } from "./upgrade-recovery";

type Frozen = UpgradeRecoveryManifest["targets"][number];
function deny(): never { throw Error("LOCAL_SCOPE_BLOCKED:ARTIFACT"); }

async function regular(root:string, file:string, maxBytes?:number) {
  const stat = await lstat(file);
  if (!stat.isFile() || !stat.size || (maxBytes && stat.size > maxBytes)
    || !(await realpath(file)).startsWith(root + path.sep)) deny();
  return stat.size;
}

// An Ollama tag's digest describes the manifest, not the bytes of its layers.
// Hash the installed blobs, including the template, draft and vision projector.
export async function verifyOllamaFiles(model:string, digest:string) {
  const match = /^([a-z0-9_][a-z0-9_.-]*(?:\/[a-z0-9_][a-z0-9_.-]*){0,2})(?::([a-z0-9_][a-z0-9_.-]*))?$/i.exec(model);
  if (!match || !/^[a-f0-9]{64}$/.test(digest)) deny();
  const location = process.env.OLLAMA_MODELS || path.join(homedir(),".ollama","models");
  if (!path.isAbsolute(location)) deny();
  const root=await realpath(location);
  const parts=match[1].split("/");
  if(parts.length===1) parts.unshift("library");
  if(parts.length===2) parts.unshift("registry.ollama.ai");
  const manifest=path.join(root,"manifests",...parts,match[2] || "latest");
  await regular(root,manifest,1024*1024);
  const raw=await readFile(manifest);
  if(createHash("sha256").update(raw).digest("hex")!==digest) deny();
  const parsed=JSON.parse(raw.toString("utf8"));
  if(parsed.schemaVersion!==2 || !Array.isArray(parsed.layers) || parsed.layers.length>512 ||
     !parsed.layers.some((v:{mediaType?:string})=>v?.mediaType==="application/vnd.ollama.image.model")) deny();
  const files = new Map<string,string>();
  for(const row of [parsed.config,...parsed.layers]) {
    if(typeof row?.digest!=="string" || !/^sha256:[a-f0-9]{64}$/.test(row.digest)) deny();
    const file=path.join(root,"blobs",row.digest.replace(":","-"));
    if(await regular(root,file)!==row.size) deny();
    files.set(file,row.digest.slice(7));
  }
  await prepareFileDigests(files.keys());
  for(const [file,expected] of files) if(fileDigest(file)!==expected) deny();
}

export async function verifyPrivateFiles(target:ResolvedTarget, expected?:Frozen) {
  try {
    if(target.runtimeOwnership==="user-managed") {
      if(!target.artifactRevision) deny();
      await verifyOllamaFiles(target.resolvedModel,target.artifactRevision);
      return;
    }
    if(!expected?.files || !expected.template || expected.targetId!==target.id) deny();
    await prepareRecoveryFiles([target]);
    const [actual]=describeRecoveryTargets([target]);
    if(!actual.canReuse || actual.files!==expected.files || actual.template!==expected.template ||
       actual.adapter!==expected.adapter || actual.runtime!==expected.runtime) deny();
  } catch { deny(); }
}
