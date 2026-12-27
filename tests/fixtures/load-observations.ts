import { loadFixture } from "./local-load";
import { loadReportPayload } from "../../features/benchmark/local-load";
import { orderedRequests, outputLimit, observationSchema, type SampleObservation } from "../../features/benchmark/load-observations";

export function diagnosticFixture() {
  const report=loadFixture();
  const sample=report.batches[1].rows[0];
  sample.outcome="truncated";
  sample.visibleMs=null;
  const observations=orderedRequests(report).map(({width,row}):SampleObservation=>{
    const fence=row.outcome==="format";
    const cut=row.outcome==="truncated";
    return {width,index:row.index,source:"observed",finish:cut?"length":"stop",
      shape:cut?"none":fence?"fence":"integer",mode:null,reasoning:cut,echoed:!cut,
      unfenced:fence?"correct":null,catalogMs:8,prompt:28,cached:width===2?13:null};
  });
  return {...loadReportPayload(report),schema:observationSchema,diagnostics:{outputLimit,observations}};
}
