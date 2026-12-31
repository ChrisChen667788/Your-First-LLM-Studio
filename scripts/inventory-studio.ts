import {loadLoopback} from "../features/runtime/private-loopback";
import {reportsRemote} from "../features/runtime/remote-flags";
import {InventoryConflict} from "./inventory-conflict";
import {readServiceCatalog,validModelId,type CatalogObservation} from "../features/runtime/user-managed-catalog";
import type {InventoryTarget} from "./inventory-settings";

export class StudioSelectionConflict extends InventoryConflict {
  constructor(reason:"instance-selection"|"instance-changed"|"catalog-missing"|"catalog-invalid"|"remote"="instance-selection"){
    super(reason,"Choose a listed LM Studio instance and check its quantization and template.");
  }
}
type Row=Record<string,unknown>;
function object(value:unknown):Row {
  return value&&typeof value==="object"&&!Array.isArray(value)?value as Row:{};
}
function limit(value:unknown) {
  if(value==null)return null;
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<=0)throw new StudioSelectionConflict("catalog-invalid");
  return value;
}

// A legacy command can still address an exact instance ID. A bare family
// key shared by several loaded instances, however, is not a selection.
export function guardStudioFamily(catalog:CatalogObservation,model:string){
  for(const value of catalog.native){
    const row=object(value);
    if((row.key===model||row.selected_variant===model)&&Array.isArray(row.loaded_instances)&&row.loaded_instances.length>1)
      throw new StudioSelectionConflict();
  }
}

// Resolve the selected native family on the very same snapshot as the
// compatible list. A native ID is not necessarily a routable chat model.
export function studioInstances(catalog:CatalogObservation,model:string) {
  const conflict=()=>new StudioSelectionConflict("catalog-invalid");
  const matches=catalog.native.map(object).filter(row=>row.key===model||row.selected_variant===model||
    (Array.isArray(row.loaded_instances)&&row.loaded_instances.some(v=>object(v).id===model)));
  const [entry]=matches;
  if(!matches.length)throw new StudioSelectionConflict("catalog-missing");
  if(matches.length!==1||entry.type!=="llm"||!validModelId(entry.key))throw conflict();
  if(reportsRemote(entry)||reportsRemote(entry.details)||/(?:-|:)cloud(?::latest)?$/i.test(entry.key))
    throw new StudioSelectionConflict("remote");
  const instances=entry.loaded_instances;
  if(instances!=null&&!Array.isArray(instances))throw conflict();
  const maxContext=limit(entry.max_context_length);
  const seen=new Set<string>(),available=new Set(catalog.available);
  const choices=(instances??[]).map((value:unknown)=>{
    const row=object(value),config=object(row.config),id=row.id;
    if(!validModelId(id)||seen.has(id))throw conflict();
    if(reportsRemote(row)||reportsRemote(row.details)||reportsRemote(config)||/(?:-|:)cloud(?::latest)?$/i.test(id))
      throw new StudioSelectionConflict("remote");
    seen.add(id);
    const loadedContext=limit(config.context_length);
    if(maxContext&&loadedContext&&loadedContext>maxContext)throw conflict();
    return {id,loadedContext,selectable:available.has(id)};
  });
  // A service may expose only instance aliases. Do not revive a family ID
  // that was explicitly advertised but excluded by the compatibility filter.
  if(!available.has(model)){
    if(catalog.compatible.some(v=>object(v).id===model))throw conflict();
    if(!choices.some(v=>v.selectable))throw new StudioSelectionConflict("catalog-missing");
  }
  return {maxContext,manual:instances==null,choices};
}

export function selectStudioInstance(catalog:CatalogObservation,target:InventoryTarget) {
  const list=studioInstances(catalog,target.model);
  const {instance,model}=target;
  const selected=instance?list.choices.find(c=>c.id===instance):list.choices[0];
  if(instance?!selected?.selectable:list.choices.length>1)throw new StudioSelectionConflict();
  if(instance&&instance!==model&&list.choices.some(c=>c.id===model)&&
    !catalog.native.some(v=>object(v).key===model||object(v).selected_variant===model))throw new StudioSelectionConflict();
  if(!catalog.available.includes(instance??model))throw new StudioSelectionConflict();
  return selected??null;
}

// User-requested local listing only. Never include these IDs in the score
// report or the identity attachment, and never issue a generation here.
export async function listStudioInstances({port,model}:InventoryTarget,signal:AbortSignal) {
  let result:ReturnType<typeof studioInstances>|undefined;
  await readServiceCatalog("http://127.0.0.1:"+port+"/v1","lm-studio",signal,loadLoopback(port),
    snapshot=>{result=studioInstances(snapshot,model);});
  if(!result)throw new StudioSelectionConflict();
  return result;
}
