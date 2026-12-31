import {parseBoundedJson} from "../features/benchmark/local-load-import";
import {reportsRemote} from "../features/runtime/remote-flags";
import type {loadLoopback} from "../features/runtime/private-loopback";
import type {CatalogObservation} from "../features/runtime/user-managed-catalog";
import {EndpointRefreshConflict} from "../features/runtime/user-managed-endpoints";
import {requestProviderText} from "../lib/agent/provider-response";
import {StudioSelectionConflict,selectStudioInstance} from "./inventory-studio";
import {InventoryConflict} from "./inventory-conflict";
import type {InventoryTarget} from "./inventory-settings";

function version(value:unknown) {
  return typeof value==="string"&&value.length<=80&&/^\d{1,8}(?:\.\d{1,8}){1,3}(?:[-+][0-9A-Za-z.-]{1,47})?$/.test(value)
    ?value:null;
}
function revision(value:unknown,invalid:"catalog-invalid"|"reply-evidence") {
  if(value==null)return null;
  if(typeof value!=="string"||!value.trim()||value.length>1024||/[\p{Cc}]/u.test(value))throw new InventoryConflict(invalid);
  // Treat declared non-digest revision labels as opaque and case-sensitive.
  return /^(?:sha256:)?[a-f0-9]{7,64}$/i.test(value)?value.toLowerCase().replace(/^sha256:/,""):value;
}

async function reportedVersion(target:InventoryTarget,transport:ReturnType<typeof loadLoopback>,signal:AbortSignal,required:boolean) {
  const path=target.service==="ollama"?"/api/version":"/version";
  const maxBytes=8192;
  try {
    const {response,text}=await requestProviderText("http://127.0.0.1:"+target.port+path,
      {method:"GET",signal,cache:"no-store"},{transport,timeoutMs:1500,maxBytes});
    if(!response.ok){
      if(required)throw Error("Version check failed");
      return null;
    }
    let body:unknown;
    try {body=parseBoundedJson(text,maxBytes);}
    catch {return null;}
    if(reportsRemote(body))throw new InventoryConflict("remote");
    if(body&&typeof body==="object"&&!("error" in body)&&"version" in body)return version(body.version);
  } catch(error) {
    signal.throwIfAborted();
    if(required||error instanceof EndpointRefreshConflict)throw error;
  }
  return null;
}

export function inventoryEnvironment(target:InventoryTarget,transport:ReturnType<typeof loadLoopback>,hash:(v:string)=>string){
  const {service,model,settings,instance,alias}=target;
  const requestModel=instance??model;
  let seenInstance:string|null=null,seenReply:string|null=null;
  let serviceVersion:string|null=null,probe=true;
  let catalogRevision:string|null=null,replyRevision:string|null=null;
  let firstRevisionAt=Infinity,answers=0;

  function inspect(catalog:CatalogObservation){
    let selected=null;
    if(service==="lm-studio"){
      try {selected=selectStudioInstance(catalog,target);}
      catch(error){
        if(seenInstance&&error instanceof StudioSelectionConflict&&error.reason==="instance-selection")
          throw new StudioSelectionConflict("instance-changed");
        throw error;
      }
    }
    if(seenInstance&&seenInstance!==selected?.id)throw new StudioSelectionConflict("instance-changed");
    seenInstance=selected?.id??null;
    if(service==="vllm"){
      const revisions=new Set(catalog.compatible.flatMap(row=>row&&typeof row==="object"&&"id" in row&&row.id===model
        ?[revision("artifact_revision" in row?row.artifact_revision:null,"catalog-invalid")]:[]));
      if(!revisions.size)throw new InventoryConflict("catalog-missing");
      if(revisions.size!==1)throw new InventoryConflict("catalog-invalid");
      const [label]=revisions;
      if((catalogRevision&&label!==catalogRevision)||(label&&replyRevision&&label!==replyRevision))
        throw new InventoryConflict("catalog-changed");
      catalogRevision=label;
    }
    return {context:selected?.loadedContext,version:version(catalog.serviceVersion)};
  }
  async function check(label:string|null,signal:AbortSignal){
    // An unavailable optional endpoint is not queried on every task. A
    // previously *observed* version, however, must still be reproducible.
    let current=label;
    if(!current&&probe&&service!=="lm-studio"){
      current=await reportedVersion(target,transport,signal,serviceVersion!==null);
      probe=current!==null;
    }
    if(serviceVersion&&serviceVersion!==current)throw new InventoryConflict("service-version");
    serviceVersion=current;
  }
  function reply(name:string,rawRevision?:string){
    if((name!==requestModel&&name!==alias)||(seenReply&&seenReply!==name))throw new InventoryConflict("reply-model");
    const rev=revision(rawRevision,"reply-evidence");
    if((replyRevision&&rev!==replyRevision)||(rev&&catalogRevision&&catalogRevision!==rev))
      throw new InventoryConflict("reply-evidence");
    seenReply=name;
    answers++;
    if(rev&&!replyRevision)firstRevisionAt=answers;
    replyRevision=rev;
  }
  function snapshot(count:number){
    if(!settings)return {};
    const {sampling,system}=settings;
    const rev=catalogRevision??(firstRevisionAt<=count?replyRevision:null);
    return {
      instanceHash:seenInstance?hash(seenInstance):null,
      replyModelHash:count&&seenReply?hash(seenReply):null,
      revisionHash:rev&&!/^[a-f0-9]{64}$/.test(rev)?hash(rev):null,
      serviceVersion,serviceVersionHash:serviceVersion?hash(serviceVersion):null,
      templateHash:hash(system),temperature:sampling.temperature,maxTokens:sampling.max_tokens,
      topP:sampling.top_p??null,stopHash:sampling.stop?hash(JSON.stringify(sampling.stop)):null,
    };
  }
  return {inspect,check,reply,snapshot,instance:()=>seenInstance};
}
