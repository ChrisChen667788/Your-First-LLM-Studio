import { z } from "zod";
import { extractionBytes, parseExtraction, type ExtractionReport } from "./extraction-probe";
import { parseProbe, probeByteLimit, type ProbeReport } from "./json-probe";
import { parseBoundedJson } from "./local-load-import";

export const totalV2="studio.total-pairs.v2";
export const receiptV2="studio.receipt-pairs.v2";
const size=z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable();
const catalog=z.strictObject({
  revision:z.boolean(),quantization:z.boolean(),variant:z.boolean(),loaded:size,maximum:size,
});
const observation=z.strictObject({
  revision:z.boolean(),quantization:z.boolean(),context:size,mode:z.enum(["standard","thinking"]).nullable(),
  submitted:size,inputCut:z.boolean().nullable(),
});
const meta=z.strictObject({
  batch:z.strictObject({id:z.string().regex(/^[0-9a-f]{24}$/),side:z.enum(["A","B"])}).nullable(),
  rejectedInput:z.boolean(),protocol:z.enum(["ollama","lm-studio","vllm"]),
  catalog:catalog.nullable(),observations:z.array(observation).max(32),
});
const envelope=z.strictObject({schema:z.enum([totalV2,receiptV2]),meta,report:z.unknown()});
export type StructuredMeta=z.infer<typeof meta>;
export type ReceiptFile={report:ExtractionReport;meta:StructuredMeta|null};
export type SumFile={report:ProbeReport;meta:StructuredMeta|null};

// Parse the original bytes first: JSON.stringify alone would silently collapse
// duplicate keys. The nested v1 report is always rechecked with its own parser.
function read<T extends ProbeReport|ExtractionReport>(raw:string,format:typeof totalV2|typeof receiptV2,
    limit:number,parse:(source:string)=>T):{report:T;meta:StructuredMeta|null} {
  const data=parseBoundedJson(raw,limit);
  if(!data || typeof data!=="object" || !("schema" in data) || data.schema!==format)
    return {report:parse(raw),meta:null};
  const wrapped=envelope.parse(data);
  const report=parse(JSON.stringify(wrapped.report)), info=wrapped.meta;
  const observations=info.observations;
  if(info.protocol==="lm-studio" && info.catalog?.loaded && info.catalog.maximum &&
    info.catalog.loaded>info.catalog.maximum) throw Error("Loaded context exceeds the catalog maximum.");
  const count=report.rows.filter(r=>"detail" in r ? !!r.detail : !!r.grade).length;
  if(observations.length!==count || (count && !info.catalog)) throw Error("Mismatched observation count");
  if(info.rejectedInput && (report.stopped!=="rejected" || !("service" in report) || !report.rows.length)) throw Error("Bad rejection");
  if("service" in report) {
    if(report.service!==info.protocol || observations.some((o,i)=>o.mode!==report.rows[i].detail?.mode || o.inputCut))
      throw Error("Inconsistent runtime evidence");
  } else if(observations.some((o,i)=>o.inputCut && report.rows[i].grade?.kind!=="truncated"))
    throw Error("Missing input truncation");
  return {report,meta:info};
}

export function parseReceiptFile(raw:string):ReceiptFile {
  return read(raw,receiptV2,extractionBytes,parseExtraction);
}
export function parseSumFile(raw:string):SumFile {
  return read(raw,totalV2,probeByteLimit,parseProbe);
}

export function observedValues<T extends number|string>(values:(T|null)[]) {
  return [...new Set(values.filter((x):x is T=>x!==null))];
}
export type MetaDifference="format"|"protocol"|"unlinked"|"order"|"loaded"|"maximum"|"effective"|"thinking"|"cut";
export function metaDifferences(a:StructuredMeta|null,b:StructuredMeta|null):MetaDifference[] {
  if(!a||!b) return a===b?[]:["format"];
  const issues:MetaDifference[]=[];
  if(a.protocol!==b.protocol) issues.push("protocol");
  if(a.batch?.id!==b.batch?.id) issues.push("unlinked");
  else if(a.batch && (a.batch.side!=="A"||b.batch?.side!=="B")) issues.push("order");
  for(const k of ["loaded","maximum"] as const){
    const x=a.catalog?.[k],y=b.catalog?.[k];
    if(x!=null&&y!=null&&x!==y) issues.push(k);
  }
  const all=[...a.observations,...b.observations];
  if(observedValues(all.map(o=>o.context)).length>1) issues.push("effective");
  if(observedValues(all.map(o=>o.mode)).length>1) issues.push("thinking");
  if(a.rejectedInput||b.rejectedInput||all.some(o=>o.inputCut)) issues.push("cut");
  return issues;
}
