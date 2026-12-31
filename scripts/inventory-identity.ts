import {createHash} from "node:crypto";
import {parseBoundedJson} from "../features/benchmark/local-load-import";
import {reportsRemote} from "../features/runtime/remote-flags";
import {InventoryConflict} from "./inventory-conflict";
import type {CatalogArtifact} from "../features/runtime/user-managed-catalog";
import type {loadLoopback} from "../features/runtime/private-loopback";
import {requestProviderText} from "../lib/agent/provider-response";
import type {planLoad} from "./local-load-plan";
import {residentContext} from "./load-residency";

type Target=ReturnType<typeof planLoad>;
type Transport=ReturnType<typeof loadLoopback>;
export const fingerprint=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
const digest=(v:unknown)=>typeof v==="string"&&/^(?:sha256:)?[a-f0-9]{64}$/i.test(v)
  ?v.toLowerCase().replace(/^sha256:/,""):null;
export const identityPreview={
  schema:"studio.stock-identity.v1",tasks:"inventory.zh.1",suffix:"-identity.json",
  binding:"source",fields:["service","modelHash","catalog","reply","resident","quantizationHash",
    "variantHash","maxContext","loadedContext"],
};
export const identityPreviewV2={
  ...identityPreview,schema:"studio.stock-identity.v2",
  fields:[...identityPreview.fields,"instanceHash","replyModelHash","revisionHash","serviceVersion",
    "serviceVersionHash","templateHash","temperature","maxTokens","topP","stopHash"],
};

// Distinguish an old server without /api/ps from a conflicting observation.
// Only the selected model matters. Another loaded model need not be local.
async function sampleOllama(model:string,port:number,transport:Transport,signal:AbortSignal){
  const maxBytes=512*1024;
  const {response,text}=await requestProviderText("http://127.0.0.1:"+port+"/api/ps",
    {method:"GET",signal,cache:"no-store"},{transport,timeoutMs:1500,maxBytes});
  if([404,405,501].includes(response.status))return null;
  if(!response.ok)throw Error("Cannot read local model list");
  let body:unknown;
  try {body=parseBoundedJson(text,maxBytes);} catch {throw new InventoryConflict("resident-invalid");}
  if(reportsRemote(body))throw new InventoryConflict("remote");
  if(!body||typeof body!=="object"||"error" in body||!("models" in body)||!Array.isArray(body.models))
    throw new InventoryConflict("resident-invalid");
  const matches=body.models.filter(item=>item?.model===model||item?.name===model);
  if(!matches.length)return null;
  const [entry]=matches;
  if(matches.some(row=>reportsRemote(row)||reportsRemote(row.details)))throw new InventoryConflict("remote");
  if(matches.length!==1||[entry.name,entry.model].some(v=>v!=null&&v!==model))throw new InventoryConflict("resident-invalid");
  const revision=digest(entry.digest);
  return revision?{revision,context:residentContext(matches,model,revision)}:null;
}

// The three sources stay separate even if all their values happen to match.
// In particular a catalog or /api/ps reading never supplies missing reply data.
export function trackInventoryIdentity({service,model,port}:Pick<Target,"service"|"model"|"port">,transport:Transport){
  let pin:string|null=null,resident:string|null=null,context:number|null=null;
  let catalog:CatalogArtifact={model};
  const replies:(string|null)[]=[];
  function observe(value:string|null,reason:"catalog-changed"|"resident-changed"|"reply-evidence"){
    if(pin&&value&&pin!==value)throw new InventoryConflict(reason);
    pin??=value;
  }
  async function check(current:CatalogArtifact,signal:AbortSignal){
    observe(digest(current.artifactRevision),"catalog-changed");
    if(service==="ollama"){
      const sample=await sampleOllama(model,port,transport,signal);
      if((resident&&!sample)||(context!==null&&context!==sample?.context))throw new InventoryConflict("resident-changed");
      if(sample){
        if(current.maxContext&&sample.context&&sample.context>current.maxContext)throw new InventoryConflict("resident-invalid");
        observe(sample.revision,"resident-changed");
        resident=sample.revision;
        context=sample.context;
      }
    }
    catalog=current;
  }
  function reply(value:string|undefined){
    const revision=digest(value);
    observe(revision,"reply-evidence");
    replies.push(revision);
  }
  function snapshot(count:number){
    // Timeouts and cancelled requests can reach the parser before the row is
    // accepted. Only count observations attached to the recorded prefix.
    const saved=replies.slice(0,count);
    return {
      service,modelHash:fingerprint(model),catalog:digest(catalog.artifactRevision),
      reply:count&&saved.length===count&&saved.every(Boolean)?saved[0]:null,resident,
      quantizationHash:catalog.quantizationLabel?fingerprint(catalog.quantizationLabel.toLowerCase()):null,
      variantHash:catalog.selectedVariant?fingerprint(catalog.selectedVariant):null,
      maxContext:catalog.maxContext??null,loadedContext:catalog.loadedContext??context,
    };
  }
  return {check,reply,snapshot};
}
