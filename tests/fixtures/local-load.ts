import { defaultLoadPlan, localLoadSchema, loadReportPayload, type LocalLoad } from "../../features/benchmark/local-load";

export function loadFixture(delta = 0) {
  const plan = { ...defaultLoadPlan, deadlineMs:350 };
  const arrived = (index:number, startMs:number, ms:number) => ({
    index,startMs,ms,firstMs:10,visibleMs:20,tokens:3,
    outcome:index===3 ? "format" as const : "correct" as const,
  });
  const report: LocalLoad = {
    schema:localLoadSchema, service:"lm-studio", protocol:"lm-studio",
    node:"v22.11.0",platform:"darwin",arch:"arm64",memoryGiB:32,
    measuredAt:"2026-12-26T14:00:00.000Z", modelKey:"a".repeat(64), artifact:"b".repeat(64),
    loadedContext:4096, quantization:"Q4_0", plan, status:"complete",
    warmup:[arrived(-1,0,6800)], batches:[1,2].map(width=>({
      width, wallMs:Math.ceil(4 / width)*(500+delta),
      rows:[0,1,2,3].map(i=>arrived(i,Math.floor(i/width)*(500+delta),[130,201,370,164][i]+delta)),
    })),
  };
  return loadReportPayload(report);
}

export const oldLoad = () => ({
  schema:"studio.local-load.v1",service:"vllm",protocol:"compatible",requestedContext:2048,
  node:"v22.22.2",platform:"darwin",arch:"arm64", measuredAt:"2026-12-26T14:00:00.000Z",
  warmup:{index:-1,ms:3314,firstMs:208,tokens:2,finish:"stop",ok:true,correct:true},
  batches:[1,2].map(width=>({width,wallMs:400/width,planned:4,completed:4,correct:3,
    rows:[0,1,2,3].map(index=>({index,ms:100,firstMs:null,tokens:0,finish:"stop",ok:true,correct:index<3}))})),
});

export function repeatedFixture() {
  const report = loadFixture();
  report.plan.rounds = 2;
  for (const batch of report.batches) {
    const later = batch.rows.map((r,i) => ({
      ...r, index: i+4, startMs: batch.wallMs + r.startMs!,
      outcome: i===0 ? "value" as const : "correct" as const,
      ms: [240,401,350,310][i],
    }));
    batch.rows.push(...later);
    batch.wallMs *= 2;
  }
  return loadReportPayload(report);
}

export function interruptedWarmup() {
  const report = loadFixture();
  report.plan.warmups = 2;
  report.status = "failed";
  report.warmup[0].outcome = "value";
  report.warmup.push({index:-2, startMs:6800, ms:300000, firstMs:null, visibleMs:null, tokens:null, outcome:"timeout"});
  report.batches = [];
  return report;
}
