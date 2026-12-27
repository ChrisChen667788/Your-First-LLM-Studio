// Fixed public tasks only. No URL input, credentials, saved targets or fallback.
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "../features/benchmark/contracts";
import { resolveEvaluationTarget } from "../features/benchmark/evaluation-targets";
import { extractionPrompt } from "../features/benchmark/extraction-contract";
import {
  extractionLimit, extractionSchema, gradeExtraction, parseExtraction, type ExtractionReport,
} from "../features/benchmark/extraction-probe";
import { jsonProbeSchema, parseProbe, probeSlot, type ProbeError, type ProbeReport } from "../features/benchmark/json-probe";
import { outputLimit } from "../features/benchmark/load-observations";
import { loadLoopback } from "../features/runtime/private-loopback";
import { readServiceCatalog } from "../features/runtime/user-managed-catalog";
import { runUserManagedChat } from "../features/runtime/user-managed-chat";
import { EndpointRefreshConflict, listUserManagedTargets } from "../features/runtime/user-managed-endpoints";
import { captureResponse, stableGeneration } from "./load-observations";
import { classifyAnswer, planLoad, taskAt } from "./local-load-plan";
import { reserveProbeOutput } from "./probe-output";

const profiles = {
  total: { script:"compare-json-output", prefix:"total-pairs-", defaultRounds:2, maxRounds:4 },
  receipt: { script:"extraction-probe", prefix:"extraction-", defaultRounds:1, maxRounds:2 },
} as const;
type Kind = keyof typeof profiles;
type Report = ProbeReport | ExtractionReport;

function options(args:string[], kind:Kind) {
  const { prefix, defaultRounds, maxRounds } = profiles[kind];
  const flagStart = args.findIndex((s,i)=>i>=2 && s.startsWith("--"));
  const base = flagStart<0 ? args : args.slice(0,flagStart);
  const flags = args.slice(base.length);
  const valid = [...base,"--deadline-ms","1"];
  let run=false, rounds=false;
  let out:string|undefined;
  while (flags.length) {
    const key=flags.shift()!;
    if (key==="--out") {
      const name=flags.shift();
      if (out || !name?.startsWith(prefix) || !/^[a-z0-9-]{1,70}\.json$/.test(name.slice(prefix.length))) throw Error();
      out=name;
      continue;
    }
    if (key==="--run" && !run) { run=true; continue; }
    if (!["--rounds","--timeout-ms","--budget-ms"].includes(key)) throw Error();
    if (key==="--rounds") rounds=true;
    valid.push(key,flags.shift()??"");
  }
  if (!rounds) valid.push("--rounds",String(defaultRounds));
  const parsed=planLoad(valid);
  if (parsed.plan.rounds>maxRounds || (out && !run)) throw Error();
  return { ...parsed,run,out };
}

async function measure(result:Report, opts:ReturnType<typeof options>) {
  const { service, model, port }=opts;
  const protocol=service==="vllm" ? "compatible" : service;
  const baseUrl="http://127.0.0.1:"+port+"/v1";
  const transport=loadLoopback(port);
  const cancel=new AbortController(), budget=AbortSignal.timeout(result.budgetMs);
  const stop=()=>cancel.abort();
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  const control=AbortSignal.any([cancel.signal,budget]);

  function failure(e:unknown,timeout?:AbortSignal):ProbeError {
    const msg=e instanceof Error?e.message:"";
    if (cancel.signal.aborted) return "cancelled";
    if (budget.aborted) return "budget";
    if (timeout?.aborted) return "timeout";
    if (e instanceof EndpointRefreshConflict || /differs from the selected|conflicting model identities/.test(msg)) return "identity";
    if (/out of memory/i.test(msg)) return "memory";
    if (/HTTP (429|503)/.test(msg)) return "busy";
    if (/HTTP (400|415|422)/.test(msg)) return "rejected";
    return "transport";
  }

  try {
    const sameGeneration=stableGeneration(model);
    const snapshot=await readServiceCatalog(baseUrl,protocol,control,transport);
    const item=listUserManagedTargets([{baseUrl,service:protocol,...snapshot}]).find(m=>m.modelDefault===model);
    if (!item) throw new EndpointRefreshConflict("Missing model");
    const target=resolveEvaluationTarget(item,"standard");
    if (target.resolvedBaseUrl!==baseUrl || target.resolvedModel!==model) throw new EndpointRefreshConflict("Target changed");
    for (let index=0;index<result.rounds*8;index++) {
      control.throwIfAborted();
      const slot=probeSlot(index);
      const timeout=AbortSignal.timeout(result.timeoutMs), signal=AbortSignal.any([control,timeout]);
      const start=performance.now(), elapsed=()=>Math.round(performance.now()-start);
      try {
        let reasoning=false;
        const sum=result.schema===jsonProbeSchema ? taskAt(slot.task-1,"json") : undefined;
        const reply=await runUserManagedChat({
          target, signal, standardBenchmark:true, maxTokens:result.outputLimit,
          beforeProbe:()=>signal.throwIfAborted(), probeTransport:transport,
          ...(sum ? {syntheticTotalSchema:slot.arm==="schema",onReasoningSignal:()=>{reasoning=true;}}
            : {syntheticReceiptSchema:slot.arm==="schema"}),
          messages:[{role:"system",content:BENCHMARK_DEFAULT_SYSTEM_PROMPT},
            {role:"user",content:sum?.prompt ?? extractionPrompt(slot.task)}],
        });
        signal.throwIfAborted();
        if (!sameGeneration(reply)) throw new EndpointRefreshConflict("Changed model");
        if (result.schema===jsonProbeSchema && sum) {
          const outcome=classifyAnswer(reply.content,reply.finishReason,sum.expected,"json");
          const ms=elapsed();
          const detail=captureResponse(reply,{index,ms,firstMs:null,visibleMs:null,startMs:null,tokens:null,outcome},
            1,reasoning,sum.expected,"json");
          result.rows.push({...slot,ms,outcome,detail});
        } else if (result.schema===extractionSchema) {
          const grade=gradeExtraction(reply.content,slot.task,reply.finishReason,reply.runtimeEvidence.inputTruncated);
          result.rows.push({...slot,ms:elapsed(),grade,echoed:!!reply.actualModel});
        }
      } catch (e) {
        result.stopped=failure(e,timeout);
        if (result.schema===jsonProbeSchema) result.rows.push({...slot,ms:elapsed(),outcome:result.stopped,detail:null});
        else result.rows.push({...slot,ms:elapsed(),grade:null,echoed:false});
        break;
      }
    }
  } catch (e) {
    result.stopped=failure(e);
  } finally {
    process.off("SIGINT",stop);
    process.off("SIGTERM",stop);
  }
}

async function main(kind:Kind) {
  const { script, prefix, maxRounds }=profiles[kind];
  const usage="tsx scripts/"+script+".ts lm-studio|ollama|vllm MODEL_ID [port] [--rounds 1.."+maxRounds+
    "] [--timeout-ms N] [--budget-ms N] [--run [--out "+prefix+"NAME.json]]";
  if (process.argv[2]==="--help") { console.log(usage); return; }
  let opts:ReturnType<typeof options>;
  try { opts=options(process.argv.slice(2),kind); }
  catch { console.error(usage); process.exitCode=2; return; }

  const { service,plan:{rounds,timeoutMs,budgetMs} }=opts;
  // Receipt previews and reports intentionally omit even the service family.
  const plan={rounds,timeoutMs,budgetMs};
  const result:Report=kind==="total"
    ? {schema:jsonProbeSchema,service,...plan,outputLimit,rows:[],stopped:null}
    : {schema:extractionSchema,...plan,outputLimit:extractionLimit,rows:[],stopped:null};
  if (!opts.run) {
    const preview={...plan,outputLimit:result.outputLimit,preview:true,pairs:rounds*4,requests:rounds*8,peak:1};
    console.log(JSON.stringify(result.schema===jsonProbeSchema ? {service,...preview} : preview));
    return;
  }
  let write:(text:string)=>void;
  try { write=reserveProbeOutput(opts.out); }
  catch { console.error("Choose an unused local report filename. No requests sent."); process.exitCode=2; return; }
  await measure(result,opts);
  const parse=result.schema===jsonProbeSchema ? parseProbe : parseExtraction;
  write(JSON.stringify(parse(JSON.stringify(result)),null,2));
  if (result.stopped) process.exitCode=1;
}

export function runStructuredProbe(kind:Kind) {
  return main(kind).catch(()=>{ console.error("Could not validate comparison."); process.exitCode=1; });
}
