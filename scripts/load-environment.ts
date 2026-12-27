import { existsSync } from "node:fs";
import { parseProviderJson, requestProviderText } from "../lib/agent/provider-response";
import { loadLoopback } from "../features/runtime/private-loopback";
import { reportsRemote } from "../features/runtime/remote-flags";
import { readServiceCatalog, validModelId } from "../features/runtime/user-managed-catalog";
import { safeVersion, serviceProbeSchema, type ServiceProbe, type LoadReading } from "../features/benchmark/load-environment";
import type { planLoad } from "./local-load-plan";
import { residentContext } from "./load-residency";

type Options = ReturnType<typeof planLoad>;
const limit = (n:unknown) => typeof n==="number" && Number.isSafeInteger(n) && n>0 && n<=1e9 ? n : null;
const unknown = {resident:"unknown", loadedContext:null, others:null} as const;
export function residence(models:unknown, {service,model}:Pick<Options,"service"|"model">, revision?:string) {
  if (!Array.isArray(models) || models.length>100000 || models.some(r=>!r || reportsRemote(r) || reportsRemote(r.details))) return unknown;
  if (service==="ollama") {
    const names = models.map(r=>r.model ?? r.name);
    if (!names.every(validModelId) || new Set(names).size!==names.length ||
      models.some(r=>r.model!=null && r.name!=null && r.model!==r.name)) return unknown;
    const match = models.find(r=>(r.model ?? r.name)===model);
    if (!match) return {...unknown, resident:"absent",others:names.length} as const;
    if (!revision || typeof match.digest!=="string" || match.digest.toLowerCase().replace(/^sha256:/,"")!==revision) return unknown;
    return { resident:"loaded", loadedContext:residentContext(models,model,revision),others:names.length-1 } as const;
  }
  if (service!=="lm-studio" || models.some(r=>!validModelId(r.key) || !Array.isArray(r.loaded_instances))) return unknown;
  const matches = models.filter(r=>r.key===model || r.selected_variant===model || r.loaded_instances.some((x:{id?:unknown})=>x?.id===model));
  if (matches.length!==1) return unknown;
  const target=matches[0];
  const all = models.flatMap(r=>r.loaded_instances);
  if (all.length>100000 || !all.every(r=>validModelId(r?.id)) || new Set(all.map(r=>r.id)).size!==all.length) return unknown;
  const others=models.filter(r=>r!==target && r.loaded_instances.length>0).length;
  if (!target.loaded_instances.length) return {...unknown,resident:"absent",others} as const;
  const exact=target.loaded_instances.find((r:{id:string})=>r.id===model);
  const instance=exact ?? (target.loaded_instances.length===1 ? target.loaded_instances[0] : null);
  return {resident:"loaded",loadedContext:limit(instance?.config?.context_length),others} as const;
}

export async function sampleEnvironment(options:Options, signal:AbortSignal, revision?:string, catalogLimit?:number):Promise<LoadReading> {
  const {service,port}=options;
  const transport=loadLoopback(port);
  const read=async(path:string) => {
    try {
      const {response,text}=await requestProviderText("http://127.0.0.1:"+port+path,
        {method:"GET",signal,cache:"no-store"},{timeoutMs:1500,transport});
      if (response.ok) {
        const payload=parseProviderJson(text);
        if (!reportsRemote(payload)) return payload;
      }
    } catch { /* A failed optional reading is never an empty catalog. */ }
    return null;
  };
  const [info,status]=await Promise.all([
    service==="lm-studio" ? null : read(service==="ollama"?"/api/version":"/version"),
    service==="vllm" ? null : read(service==="ollama"?"/api/ps":"/api/v1/models"),
  ]);
  const version=typeof info?.version==="string" && safeVersion.test(info.version) ? info.version : null;
  return {version,catalogLimit:limit(catalogLimit),...residence(status?.models,options,revision)};
}

export async function probeService(options:Options):Promise<ServiceProbe> {
  const {service,port,model}=options;
  const [major,minor]=process.versions.node.split(".").map(Number);
  const nodeSupported=major===22 && minor>=13;
  const projectRoot=["scripts/measure-local-load.ts","package.json","node_modules/tsx/package.json"].every(p=>existsSync(p));
  const base={schema:serviceProbeSchema,service,port,nodeSupported,projectRoot,version:null} as const;
  if (!nodeSupported || !projectRoot) return {...base,state:"setup"};
  const signal=AbortSignal.timeout(8000);
  const transport=loadLoopback(port);
  let refused=false;
  try {
    const snapshot=await readServiceCatalog("http://127.0.0.1:"+port+"/v1",service==="vllm"?"compatible":service,signal,
      async (url, init)=>{
        if ((init.method ?? "GET")!=="GET") throw Error("GET only");
        try { return await transport(url,init); }
        catch (err) { refused=(err as NodeJS.ErrnoException).code==="ECONNREFUSED"; throw err; }
      });
    if (!snapshot.models.includes(model)) return {...base,state:"missing"};
    const item=snapshot.artifacts?.find(a=>a.model===model);
    const reading=await sampleEnvironment(options,signal,item?.artifactRevision,item?.maxContext);
    return {...base,state:reading.resident,version:reading.version};
  } catch {
    return {...base,state:refused?"refused":"protocol"};
  }
}
