import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Receipt, Stage } from "../../features/benchmark/device-receipt";
import { publicTasks } from "../../features/benchmark/device-tasks";

const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

export function legacyLoad(side = "a"): Receipt {
  return JSON.parse(readFileSync("docs/assets/verified-goals-2026-12-13/load-" + side + ".json", "utf8"));
}

// Synthetic windows for checking the contract and interactions. They never
// represent a second physical machine or real measured performance.
export function fixtureLoad(id = 1): Receipt {
  const original = legacyLoad();
  const recipe = { ...original.recipe, id: "zh-receipt-amount-mixed.v1", deadlineMs: 1000, rate: 2 };
  recipe.tasksSha256 = sha(publicTasks(recipe));
  const stages: Stage[] = [];
  function stage(level: number, window: number, scheduled: boolean): Stage {
    const slow = level === 4 && window === 2;
    const d = scheduled ? 4500 : 4800 / level;
    const outcome = scheduled ? "P-PPLWPP" : level === 1 ? "PPWPPPPP" : slow ? "PPWWPPPW" : "PPWWPPPP";
    const count = (codes: string) => [...outcome].filter((x) => codes.includes(x)).length;
    const round = (n: number) => Math.round(n * 1000) / 1000;
    const n = count("PWLX");
    const good = count("P");
    return {
      ...original.stages[0],
      level,
      window,
      maxInFlight: level,
      mode: scheduled ? "rate" : "closed",
      rate: scheduled ? 2 : null,
      queueFull: scheduled ? 1 : 0,
      unsent: scheduled ? 1 : 0,
      scheduleMs: scheduled ? 4000 : null,
      drainMs: scheduled ? 500 : null,
      planned: 8,
      dispatched: n,
      succeeded: n,
      correct: count("PL"),
      timely: count("PW"),
      correctTimely: good,
      firstVisibleCount: n,
      firstDeltaP50Ms: 90,
      firstVisibleP50Ms: slow ? 260 : 100,
      p50Ms: 300,
      queueP50Ms: scheduled ? 12 : 1,
      durationMs: d,
      serverCancellationUnknown: 0,
      sources: { observed: n, upstream: 0, replay: 0, "non-stream": 0 },
      promptTokensMin: 60,
      promptTokensMax: 600,
      queued: scheduled ? 2 : 0,
      serviceGoodputRps: round((count("PW") * 1000) / d),
      businessGoodputPerMin: round((good * 60000) / d),
      outcomes: outcome,
      correctTimelyByLength: {
        short: [...outcome].filter((v, i) => v === "P" && i % 2 === 0).length,
        long: [...outcome].filter((v, i) => v === "P" && i % 2 === 1).length,
      },
    };
  }
  recipe.goals = { minGoodput: 80, maxMissPct: 25, firstP50Ms: 250 };
  for (const n of [1, 2, 4]) for (const w of [1, 2, 3]) stages.push(stage(n, w, false));
  for (const w of [1, 2, 3]) stages.push(stage(4, w, true));
  return {
    ...original,
    // Distinct synthetic runs must not share the exact same start and measurements.
    startedAt: new Date(Date.parse(original.startedAt) + (id - 1) * 60_000).toISOString(),
    runId: "00000000-0000-4000-a000-" + String(id).padStart(12, "0"),
    recipe,
    recipeSha256: sha(recipe),
    warmup: { ...original.warmup, timely: false },
    elapsedMs: 45000,
    controller: { ...original.controller, chip: "Fixture only" },
    pressure: { sensor: "darwin-vm", peak: "normal", limit: "critical", missing: false },
    stages,
  };
}
