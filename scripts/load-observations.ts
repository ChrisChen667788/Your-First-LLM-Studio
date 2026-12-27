import type { runUserManagedChat } from "../features/runtime/user-managed-chat";
import type { SampleObservation } from "../features/benchmark/load-observations";
import type { LoadRow, Workload } from "../features/benchmark/local-load";
import { countJsonMembers } from "../lib/agent/benchmark-personal-json";
import { classifyAnswer } from "./local-load-plan";

type Shape = Pick<SampleObservation,"shape"|"unfenced">;
export function describeAnswer(raw:string, work:Workload, expected:number, finish:string):Shape {
  const answer=raw.trim();
  const result=(shape:Shape["shape"]):Shape=>({shape,unfenced:null});
  if (!answer) return result("none");
  const wrapped=/^```(?:json|text)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(answer);
  if (wrapped && !wrapped[1].includes("```")) {
    const inner=classifyAnswer(wrapped[1],"stop",expected,work);
    return {shape:"fence",unfenced:classifyAnswer(raw,finish,expected,work)!=="format" ? null
      : inner==="correct" || inner==="value" ? inner : "format"};
  }
  if (work==="arithmetic") {
    if (/^-?(?:0|[1-9]\d*)$/.test(answer)) return result("integer");
    return result(/^-?(?:0|[1-9]\d*)\.\d+$/.test(answer) ? "decimal" : "other");
  }
  try {
    const obj=JSON.parse(answer);
    if (!obj || Array.isArray(obj) || typeof obj!=="object") return result("type");
    const keys=Object.keys(obj);
    if (countJsonMembers(answer)!==keys.length) return result("duplicate");
    if (!Object.hasOwn(obj,"total")) return result("key");
    if (keys.length>1) return result("extra");
    if (typeof obj.total!=="number") return result("type");
    return result(classifyAnswer(raw,"stop",expected,work)==="format"?"decimal":"object");
  } catch { return result("syntax"); }
}

export function captureResponse(reply:Awaited<ReturnType<typeof runUserManagedChat>>, row:LoadRow, width:number,
  reasoning:boolean, expected:number, work:Workload):SampleObservation {
  const native=reply.usage?.nativeUsage?.[0]?.fields;
  const bounded=(n?:number)=>n!=null && Number.isSafeInteger(n) && n>=0 && n<=1e6 ? n : null;
  const prompt=bounded(native?.prompt_tokens),cached=bounded(reply.usage?.cachedInputTokens);
  return {width,index:row.index,source:reply.runtimeEvidence.streamSource ?? "observed",
    finish:reply.finishReason as SampleObservation["finish"],
    mode:reply.runtimeEvidence.effectiveThinkingMode ?? null,
    reasoning,echoed:!!reply.actualModel,...describeAnswer(reply.content,work,expected,reply.finishReason),
    prompt,cached:prompt!==null && cached!==null && cached>prompt ? null : cached,
    catalogMs:reply.catalogMs>=0 && reply.catalogMs<=row.ms ? reply.catalogMs : null};
}

// A compatible catalog may expose only an alias. Preserve the first non-empty
// generation evidence for this run, even across intervening unknown readings.
export function stableGeneration(model:string) {
  let revision:string|undefined, quantization:string|undefined;
  return (reply:Pick<Awaited<ReturnType<typeof runUserManagedChat>>,"actualModel"|"runtimeEvidence">)=>{
    const rev=reply.runtimeEvidence.actualArtifactRevision?.toLowerCase().replace(/^sha256:/,"");
    const quant=reply.runtimeEvidence.actualQuantization?.toUpperCase();
    if ((reply.actualModel && reply.actualModel!==model) || (rev && revision && rev!==revision) ||
        (quant && quantization && quant!==quantization)) return false;
    revision??=rev;
    quantization??=quant;
    return true;
  };
}
