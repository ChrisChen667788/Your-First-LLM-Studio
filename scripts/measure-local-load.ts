// Explicit CLI probes only. The service and its runner are user-managed.
// Run with --dry-run before opting into a larger plan.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { loadEnvironmentSchema, type LoadReading } from "../features/benchmark/load-environment";
import { captureResponse, stableGeneration } from "./load-observations";
import { observationSchema, outputLimit, orderedRequests, type SampleObservation } from "../features/benchmark/load-observations";
import { probeService, sampleEnvironment } from "./load-environment";
import { totalmem } from "node:os";
import { performance } from "node:perf_hooks";
import { sampleResidentContext } from "./load-residency";
import { planLoad, taskAt, classifyAnswer } from "./local-load-plan";
import { localLoadSchema, failedLoad, loadReportPayload, type LoadBatch, type LoadRow, type LocalLoad } from "../features/benchmark/local-load";
import { parseLocalLoad } from "../features/benchmark/local-load-import";
import { BENCHMARK_DEFAULT_SYSTEM_PROMPT } from "../features/benchmark/contracts";
import { loadLoopback } from "../features/runtime/private-loopback";
import { readServiceCatalog } from "../features/runtime/user-managed-catalog";
import { listUserManagedTargets, EndpointRefreshConflict } from "../features/runtime/user-managed-endpoints";
import { runUserManagedChat } from "../features/runtime/user-managed-chat";
import { resolveEvaluationTarget } from "../features/benchmark/evaluation-targets";

const usage = "tsx scripts/measure-local-load.ts lm-studio|ollama|vllm MODEL_ID [port] [--probe-only] [--format v1|v2|v3 (default v3)] [--environment NEW.json] [--dry-run] " +
  "[--widths 1,2] [--rounds 1] [--warmups 1] [--deadline-ms 5000] [--timeout-ms 300000] [--budget-ms 900000] [--workload arithmetic|json]";

function exportLegacy(report: LocalLoad, reasons: Map<LoadRow,string>) {
  if (report.warmup.length !== 1 || failedLoad(report.warmup[0]) || !report.batches.length ||
      report.status === "budget" || report.status === "cancelled") throw Error("Incomplete legacy run");
  function old(r: LoadRow) {
    return { index:r.index, ms:r.ms, firstMs:r.firstMs, tokens:r.tokens ?? 0,
      finish: reasons.get(r), ok:!failedLoad(r), correct:r.outcome === "correct" };
  }
  const { service, protocol, quantization, loadedContext, node, platform, arch, measuredAt } = report;
  return { schema:"studio.local-load.v1", service, protocol, requestedContext:2048, quantization:quantization ?? undefined,
    loadedContext:loadedContext ?? undefined, node, platform, arch, measuredAt, warmup:old(report.warmup[0]),
    batches:report.batches.map(b => ({
      width:b.width, wallMs:b.wallMs, planned:4, completed:b.rows.filter(r => !failedLoad(r)).length,
      correct:b.rows.filter(r => r.outcome === "correct").length, rows:b.rows.map(old),
    })),
  };
}

async function measure() {
  if (process.argv[2] === "--help") { console.log(usage); return; }
  let options: ReturnType<typeof planLoad>;
  try { options = planLoad(process.argv.slice(2)); }
  catch { console.error(usage); process.exitCode = 2; return; }
  const { service, model, port, plan, legacy } = options;
  const protocol = service === "vllm" ? "compatible" : service;
  if (options.probeOnly) {
    const result = await probeService(options);
    console.log(JSON.stringify(result,null,2));
    if (!["loaded","unknown"].includes(result.state)) process.exitCode = 1;
    return;
  }
  if (options.dry) {
    const timedCalls = 4 * plan.rounds * plan.widths.length;
    console.log(JSON.stringify({ dryRun:true, format:options.format, service, protocol, plan,
      timedCalls, maxCalls:timedCalls+plan.warmups, peak:Math.max(...plan.widths) }, null, 2));
    return;
  }
  if (options.environment && existsSync(options.environment)) {
    console.error("Environment file exists. Choose a new JSON path.");
    process.exitCode = 2;
    return;
  }
  const baseUrl = "http://127.0.0.1:" + port + "/v1";
  const transport = loadLoopback(port);
  const started = performance.now();
  const budget = AbortSignal.timeout(plan.budgetMs);
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  const control = AbortSignal.any([budget,cancel.signal]);
  const stopped = () => {
    if (performance.now()-started >= plan.budgetMs && !control.aborted) return true;
    return control.aborted;
  };
  try {
    // No workspace registry reads, writes or registration side effects.
    const sameGeneration=stableGeneration(model);
    const snapshot = await readServiceCatalog(baseUrl, protocol, control, transport);
    const item = listUserManagedTargets([{baseUrl, service:protocol, ...snapshot}]).find(m => m.modelDefault === model);
    if (!item) throw Error("Missing model");
    const target = resolveEvaluationTarget(item,"standard");
    if (target.resolvedBaseUrl !== baseUrl || target.resolvedModel !== model) throw Error("Unverified target");
    const artifact = snapshot.artifacts?.find(a => a.model === model);
    const revision = artifact?.artifactRevision?.toLowerCase().replace(/^sha256:/,"");
    const reasons = new Map<LoadRow,string>();
    const observations = new Map<LoadRow,SampleObservation>();
    const warmup: LoadRow[] = [];
    const batches: LoadBatch[] = [];
    async function sample(index: number, clock: () => number, width=0): Promise<LoadRow> {
      const startMs = clock();
      const timeout = AbortSignal.timeout(plan.timeoutMs);
      const signal = AbortSignal.any([control,timeout]);
      const task = taskAt(index,plan.workload);
      try {
        let reasoning=false;
        const reply = await runUserManagedChat({
          onReasoningSignal:options.format==="v3" ? ()=>{reasoning=true;} : undefined,
          target, maxTokens:outputLimit, signal, standardBenchmark:true, probeTransport:transport,
          beforeProbe:() => { signal.throwIfAborted(); },
          messages:[{role:"system", content:BENCHMARK_DEFAULT_SYSTEM_PROMPT}, {role:"user",content:task.prompt}],
        });
        signal.throwIfAborted();
        if (!sameGeneration(reply)) throw new EndpointRefreshConflict("Model changed");
        const ms = clock()-startMs;
        const first = reply.firstTokenLatencyMs;
        const firstMs = first !== null && first >= 0 && first <= ms ? first : null;
        const visible = reply.firstVisibleTokenLatencyMs;
        const visibleMs = firstMs !== null && visible !== null && visible >= firstMs && visible <= ms ? visible : null;
        const row: LoadRow = { index, startMs, ms, firstMs, visibleMs,
          tokens:options.format==="v3" ? reply.usage?.nativeUsage?.[0]?.fields.completion_tokens ?? null : reply.usage?.completionTokens ?? null,
          outcome:classifyAnswer(reply.content,reply.finishReason,task.expected,plan.workload) };
        reasons.set(row,reply.finishReason);
        if(options.format==="v3") observations.set(row,captureResponse(reply,row,width,reasoning,task.expected,plan.workload));
        return row;
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        const outcome = cancel.signal.aborted ? "cancelled" : budget.aborted ? "budget" : timeout.aborted ? "timeout"
          : error instanceof EndpointRefreshConflict || /differs from the selected|conflicting model identities/.test(message) ? "identity"
          : /out of memory/i.test(message) ? "memory" : /HTTP (429|503)/.test(message) ? "busy" : "transport";
        return { index, startMs, ms:clock()-startMs, firstMs:null, visibleMs:null, tokens:null, outcome };
      }
    }

    const clock = () => {
      const zero = performance.now();
      return () => Math.round(performance.now()-zero);
    };
    const warmClock = clock();
    for (let i=0; i<plan.warmups && !stopped(); i++) {
      const row = await sample(-i-1,warmClock);
      warmup.push(row);
      if (failedLoad(row)) break;
    }
    // Poll outside timed waves. Any unknown or changed reading prevents a
    // cross-run delta. Do not substitute the advertised context limit.
    let loadedContext = artifact?.loadedContext ?? null;
    const observe = !legacy && service === "ollama" && revision?.length === 64
      ? () => sampleResidentContext(port, model, revision, control, transport) : null;
    // A null slot means the poll could not run. Empty model lists are different.
    const readings: (LoadReading|null)[] = [];
    const poll = async () => {
      const value = stopped() ? null : await sampleEnvironment(options,control,revision,artifact?.maxContext);
      readings.push(value);
      return value?.loadedContext ?? null;
    };
    if (warmup.length === plan.warmups && !warmup.some(failedLoad)) {
      if (options.environment) {
        const current = await poll();
        if (observe) loadedContext = current;
      } else if (observe && !stopped()) loadedContext = await observe();
      outer: for (const width of plan.widths) {
        const rows: LoadRow[] = [];
        const elapsed = clock();
        for (let i=0; i<plan.rounds*4 && !stopped(); i+=width) {
          const group = await Promise.all(Array.from({length:Math.min(width,plan.rounds*4-i)},(_,k) => sample(i+k,elapsed,width)));
          rows.push(...group);
          if (group.some(failedLoad)) break;
        }
        if (rows.length) batches.push({width, wallMs:elapsed(), rows});
        if (rows.length && options.environment) {
          const current = await poll();
          if (observe && current !== loadedContext) loadedContext = null;
        }
        if (rows.some(failedLoad) || stopped()) {
          if (observe) loadedContext = null;
          break outer;
        }
        if (!options.environment && observe && loadedContext !== null && await observe() !== loadedContext) loadedContext = null;
      }
    }
    const complete = batches.length === plan.widths.length && batches.every(b => b.rows.length === plan.rounds*4 && !b.rows.some(failedLoad));
    const status = complete ? "complete" : cancel.signal.aborted ? "cancelled" : stopped() ? "budget" : "failed";
    const report: LocalLoad = {
      schema:localLoadSchema, service, protocol, node:process.version, platform:process.platform, arch:process.arch,
      memoryGiB:Math.max(1,Math.round(totalmem()/1024**3)), measuredAt:new Date().toISOString(), status,
      modelKey:createHash("sha256").update(model).digest("hex"),
      artifact:revision && revision.length === 64 ? revision : null,
      loadedContext, quantization:item.quantizationLabel ?? null,
      plan, warmup, batches,
    };
    const data = legacy ? exportLegacy(report,reasons) : options.format==="v2" ? loadReportPayload(report) : {
      ...loadReportPayload(report),schema:observationSchema,
      diagnostics:{outputLimit,observations:orderedRequests(report).map(({row})=>observations.get(row) ?? null)},
    };
    const output = JSON.stringify(data,null,2);
    parseLocalLoad(output);
    const bytes = Buffer.from(output+"\n","utf8");
    process.stdout.write(bytes);
    if (options.environment) {
      const metadata = {schema:loadEnvironmentSchema,service,
        reportSha256:createHash("sha256").update(bytes).digest("hex"),
        readings:readings.length ? readings : [null]};
      try {
        await writeFile(options.environment, JSON.stringify(metadata,null,2)+"\n",{flag:"wx",mode:0o600});
      } catch {
        console.error("Report written to stdout. Could not create a new environment file.");
        process.exitCode=1;
      }
    }
    if (!complete) process.exitCode = status === "cancelled" ? 130 : 1;
  } finally {
    process.off("SIGINT",stop);
    process.off("SIGTERM",stop);
  }
}
measure().catch(() => {
  console.error("No verified report. Check the selected local model, service protocol and time budget.");
  process.exitCode=1;
});
