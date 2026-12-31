import { publicWaitPlan } from "@/features/benchmark/capture-sample";
import { timingDigest } from "@/features/benchmark/portable-client-clock";
import { encodeObservation, type SavedObservation } from "@/features/benchmark/observation-receipt";

export async function observationSample(i = 1, duration = 300, overrides: Partial<SavedObservation> = {}) {
  const model = overrides.model ?? "test:1b";
  const raw =
    [
      { model, response: '{"left":', done: false },
      {
        model,
        response: "5}",
        done: true,
        done_reason: "stop",
        total_duration: 120_000_000,
        load_duration: 30_000_000,
        prompt_eval_duration: 10_000_000,
        eval_duration: 70_000_000,
        prompt_eval_count: 8,
        eval_count: 2,
      },
    ]
      .map((item) => JSON.stringify(item))
      .join("\n") + "\n".repeat(i);
  const response = await timingDigest(raw);
  const clock = JSON.stringify({
    format: "studio.client-clock.v1",
    unit: "ms",
    digest: response,
    request: "req-" + i,
    clock: "clock-" + i,
    started: 0,
    sent: 2,
    firstByte: 10,
    ended: duration,
    frames: [
      { seq: 1, at: 20 },
      { seq: 2, at: duration - 1 },
    ],
    cache: "fresh",
  });
  const record: SavedObservation = {
    format: "studio.public-observation.v1",
    origin: "click-ms",
    recipe: "publicWait.v1",
    response,
    timing: await timingDigest(clock),
    prompt: await timingDigest(publicWaitPlan().tasks[0].prompt),
    session: "d".repeat(64),
    template: "c".repeat(64),
    model,
    artifact: "a".repeat(64),
    bytes: 1_000_000_000,
    quant: "Q8_0",
    engine: "0.31.1",
    context: 1024,
    maxOutput: 48,
    temperature: 0,
    think: false,
    json: true,
    keepAlive: "2m",
    before: "absent",
    beforeAge: 5,
    beforeContext: overrides.before === "resident" ? 1024 : null,
    after: "resident",
    afterContext: 1024,
    afterAge: 5,
    shared: false,
    rendered: 22,
    graded: duration + 5,
    ready: duration + 10,
    status: "pass",
    ...overrides,
  };
  const receipt = await encodeObservation(record);
  return { raw, clock, receipt, record, files: [raw, clock, receipt] };
}
