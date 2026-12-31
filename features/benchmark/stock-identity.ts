import {z} from "zod";
import {sides,validateStockNumbers,type StockReport,type StockSide} from "./inventory";
import {parseBoundedJson} from "./local-load-import";
import {services} from "./local-load";

const limit=4096;
const digest=z.string().regex(/^[0-9a-f]{64}$/).length(64);
const context=z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable();
const lane=z.strictObject({
  service:z.enum(services),modelHash:digest,
  catalog:digest.nullable(),resident:digest.nullable(),reply:digest.nullable(),
  quantizationHash:digest.nullable(),variantHash:digest.nullable(),
  maxContext:context,loadedContext:context,
}).refine(row=>{
  // Disagreeing channels within one run cannot be used to establish a baseline.
  const known=[row.catalog,row.resident,row.reply].filter(value=>value!==null);
  return (row.service==="ollama"||row.resident===null)&&new Set(known).size<=1;
});
const legacy=z.strictObject({
  schema:z.literal("studio.stock-identity.v1"),tasks:z.literal("inventory.zh.1"),
  source:digest,A:lane,B:lane,
});
const extendedLane=lane.safeExtend({
  instanceHash:digest.nullable(),replyModelHash:digest.nullable(),revisionHash:digest.nullable(),
  serviceVersionHash:digest.nullable(),
  serviceVersion:z.string().max(80).regex(/^\d{1,8}(?:\.\d{1,8}){1,3}(?:[-+][0-9A-Za-z.-]{1,47})?$/).nullable(),
  templateHash:digest.nullable(),temperature:z.number().min(0).max(2).nullable(),
  topP:z.number().positive().max(1).nullable(),maxTokens:z.number().int().min(1).max(1024).nullable(),
  stopHash:digest.nullable(),
}).refine(row=>(row.service==="lm-studio"||row.instanceHash===null)&&
  (!!row.serviceVersion===!!row.serviceVersionHash)&&
  (!row.maxContext||!row.loadedContext||row.loadedContext<=row.maxContext));
const extended=legacy.extend({schema:z.literal("studio.stock-identity.v2"),A:extendedLane,B:extendedLane});
const attachment=z.discriminatedUnion("schema",[legacy,extended]);
export type StockIdentity=z.infer<typeof attachment>;
export function parseStockIdentity(text:string):StockIdentity {
  const raw=parseBoundedJson(text,limit);
  const value=attachment.parse(raw);
  if(value.schema==="studio.stock-identity.v1")validateStockNumbers(text);
  else {
    // Only the sampling fields can be fractional. Do not let the JSON decoder
    // round a malformed token into an apparently valid integer or probability.
    for(const [token] of text.matchAll(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu)){
      if(!token.startsWith('"') && (!/^\d+(?:\.\d{1,4})?$/.test(token)||String(Number(token))!==token))
        throw Error("Invalid configuration number");
    }
  }
  return value;
}
export async function readStockIdentity(file:Blob) {
  if(file.size>limit)throw Error("Oversize");
  const parsed=parseStockIdentity(new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer()));
  if(parsed.schema==="studio.stock-identity.v2"){
    for(const side of sides){
      const {serviceVersion,serviceVersionHash}=parsed[side];
      if(!serviceVersion)continue;
      const hash=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(serviceVersion));
      if(Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("")!==serviceVersionHash)
        throw Error("Invalid version label");
    }
  }
  return parsed;
}
type BoundReport=Pick<StockReport,"A"|"B"|"stop">;
export function bindingIssue(value:StockIdentity,report:BoundReport,source:string) {
  if(!source||value.source!==source)return "source";
  if(report.stop==="identity"||sides.some(k=>value[k].service!==report[k].service ||
    (!report[k].rows.length&&(value[k].reply!==null||
      (value.schema==="studio.stock-identity.v2"&&value[k].replyModelHash!==null)))))return "settings";
  return null;
}

const fields=["modelHash","catalog","resident","reply","quantizationHash","variantHash","maxContext","loadedContext"] as const;
const extra=["instanceHash","replyModelHash","revisionHash","serviceVersionHash","templateHash",
  "temperature","topP","maxTokens","stopHash"] as const;
export type IdentityField=typeof extra[number] | typeof fields[number] | "artifact" | "service";
type Finding={side:StockSide;field:IdentityField;state:"unknown"|"same"|"conflict"};
const revision=(v:StockIdentity["A"])=>v.reply??v.catalog??v.resident;
function differences(a:StockIdentity["A"],b:StockIdentity["B"],side:StockSide) {
  const rows:Finding[]=[];
  if(a.service!==b.service)rows.push({side,field:"service",state:"conflict"});
  for(const field of fields){
    if(field==="resident"&&a.service!=="ollama"&&b.service!=="ollama")continue;
    const x=a[field],y=b[field];
    rows.push({side,field,state:x===null||y===null?"unknown":x===y?"same":"conflict"});
  }
  if("instanceHash" in a||"instanceHash" in b){
    for(const field of extra){
      if(field==="instanceHash"&&a.service!=="lm-studio"&&b.service!=="lm-studio")continue;
      if(!("instanceHash" in a)||!("instanceHash" in b)){
        rows.push({side,field,state:"unknown"});
        continue;
      }
      const x=a[field],y=b[field];
      // On v2 only, one explicit override versus a server default changes
      // the submitted request. Two omitted values remain unverified.
      const override=(field==="topP"||field==="stopHash")&&x!==y;
      const differentLabel=field==="serviceVersionHash"&&a.serviceVersion&&b.serviceVersion&&a.serviceVersion!==b.serviceVersion;
      rows.push({side,field,state:override||differentLabel?"conflict":x===null||y===null?"unknown":x===y?"same":"conflict"});
    }
  }
  // Even when the original only has catalog metadata and the retry only
  // has response evidence, conflicting artifacts must prevent a score merge.
  const prior=revision(a),next=revision(b);
  if(prior&&next&&prior!==next&&!rows.some(r=>r.state==="conflict"&&
    (r.field==="reply"||r.field==="catalog"||r.field==="resident"))){
    rows.push({side,field:"artifact",state:"conflict"});
  }
  return rows;
}

// A redacted, non-identifying view. Never forward attachments or fingerprints
// to the shareable score summary. Matching metadata is not proof of execution.
export function compareStockIdentity(original:StockIdentity,retry:StockIdentity) {
  const rows=sides.flatMap(side=>differences(original[side],retry[side],side));
  const conflicts=rows.filter(r=>r.state==="conflict").length;
  const unknown=rows.filter(r=>r.state==="unknown").length;
  const reversed=(key:(lane:StockIdentity["A"])=>string|null)=>{
    const a=key(original.A),b=key(original.B);
    return !!a&&!!b&&a!==b&&a===key(retry.B)&&b===key(retry.A);
  };
  return {rows,conflicts,unknown,swapped:reversed(l=>l.modelHash)||reversed(revision)||
    reversed(v=>"instanceHash" in v?v.instanceHash:null),
    status:conflicts?"conflict" as const:unknown?"partial" as const:"consistent" as const};
}
