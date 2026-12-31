import type { ObservationRow } from "./observation-files";
import type { SavedObservation } from "./observation-receipt";
import type { NativeStats } from "./portable-native-stats";
import type { ScenarioSample } from "./observation-scenario";
import type { PortablePlan } from "./portable-types";
import type { ScoredReply } from "./portable-review";
import { assessHistory } from "./portable-history";
import { comparePaths } from "./portable-context";
import { machineLifetime } from "./portable-machine";

export function serviceBreakdown(s: NativeStats) {
  const { totalNs, loadNs, promptNs, outputNs } = s;
  const counters = [totalNs, loadNs, promptNs, outputNs];
  if (
    s.invalid ||
    totalNs === null ||
    totalNs <= 0 ||
    counters.some((v) => v !== null && (!Number.isSafeInteger(v) || v < 0)) ||
    (loadNs ?? 0) + (promptNs ?? 0) + (outputNs ?? 0) > totalNs
  )
    return;
  return {
    total: totalNs / 1e6,
    load: loadNs === null ? null : loadNs / 1e6,
    other: loadNs === null ? null : (totalNs - loadNs) / 1e6,
    share: loadNs === null ? null : (100 * loadNs) / totalNs,
    prompt: promptNs === null ? null : promptNs / 1e6,
    output: outputNs === null ? null : outputNs / 1e6,
  };
}
export function states(r?: SavedObservation) {
  const before = r && r.beforeAge !== null && r.beforeAge < machineLifetime ? r.before : "unknown";
  const after = r && r.afterAge !== null && r.afterAge < machineLifetime ? r.after : "unknown";
  const shared = after === "unknown" ? null : (r?.shared ?? null);
  const change =
    before === "unknown" || after === "unknown"
      ? "unknown"
      : after === "changed"
        ? "changed"
        : before === "resident" && after === "absent"
          ? "evicted"
          : before === "absent" && after === "resident"
            ? "loaded"
            : "same";
  return { before, after, shared, change } as const;
}
export function differences(a: SavedObservation, b: SavedObservation) {
  const fields = [
    "prompt",
    "template",
    "artifact",
    "quant",
    "bytes",
    "engine",
    "session",
    "context",
    "maxOutput",
    "temperature",
    "think",
    "json",
    "keepAlive",
    "afterContext",
  ] as const;
  return fields.map((field) => ({
    field,
    state:
      a[field] === null || b[field] === null
        ? ("unknown" as const)
        : a[field] === b[field]
          ? ("same" as const)
          : ("different" as const),
  }));
}
export function scenarioCondition(r: SavedObservation) {
  const { before, after, shared } = states(r);
  if (
    !r.session ||
    !r.template ||
    before === "unknown" ||
    shared !== false ||
    after !== "resident" ||
    r.context !== r.afterContext ||
    (before === "resident" && r.beforeContext !== r.context)
  )
    return "";
  return JSON.stringify([
    r.recipe,
    r.prompt,
    r.template,
    r.engine,
    r.session,
    r.context,
    r.maxOutput,
    r.temperature,
    r.think,
    r.json,
    r.keepAlive,
  ]);
}
export function observationSamples(rows: ObservationRow[]): ScenarioSample[] {
  return rows.flatMap(({ receipt: r, timing: t, pass }) => {
    if (!r || !t) return [];
    return [
      {
        candidate: JSON.stringify([r.artifact, r.quant, r.bytes]),
        label: r.model,
        task: 1,
        critical: true,
        condition: scenarioCondition(r),
        resident: states(r).before,
        attempt: t.request,
        fresh: t.cache === "fresh",
        duration: t.ended - t.started,
        pass,
        first: t.visible,
        gap: t.pauses?.unknown ? null : (t.pauses?.peak?.high ?? null),
      },
    ];
  });
}
// In a private worksheet we can recover the outcome of a previously failed
// requirement. Never infer a load state, sampler or artifact from a display name.
export function pastMistakes(plan: PortablePlan, rows: ScoredReply[]): ScenarioSample[] {
  const result: ScenarioSample[] = [];
  for (const { task, rounds } of assessHistory(plan, rows).tasks) {
    for (const side of ["A", "B"] as const) {
      // Imports may arrive in reverse order. A later round for B alone does not
      // supersede A. Keep disputed failures visible without claiming a repair.
      const slots = rounds.map((r) => r[side]).filter((slot) => slot.entries.length);
      const latest = slots.at(-1);
      if (!latest) continue;
      const failure = slots.filter((s) => s.entries.some((e) => e.observation.verdict === "fail")).at(-1);
      if (!failure) continue;
      let pass: boolean | null = null;
      if (!latest.conflict && !latest.drift && !latest.path.issue) {
        if (latest.answer?.verdict === "fail") pass = false;
        else if (
          latest.answer?.verdict === "pass" &&
          latest.answer.reply.cache !== "hit" &&
          failure.answer?.verdict === "fail" &&
          !failure.drift &&
          comparePaths(failure.path, latest.path).status === "aligned"
        ) pass = true;
      }
      result.push({
        candidate: side,
        label: side,
        condition: "",
        task: task.line,
        critical: task.draft.critical,
        resident: "unknown",
        duration: null,
        pass,
        previousFail: true,
        fresh: false,
      });
    }
  }
  return result;
}

export function summarizeRows(rows: ObservationRow[]) {
  const groups = new Map<string, { model: string; state: string; values: number[]; keys: number[] }>();
  for (const { receipt: r, timing: t, key, pass } of rows) {
    if (!r || !t || !pass) continue;
    const basis = scenarioCondition(r);
    if (!basis) continue;
    const state = states(r).before;
    const id = JSON.stringify([basis, r.artifact, r.quant, r.bytes, state]);
    const group = groups.get(id) ?? { model: r.model, state, values: [], keys: [] };
    group.values.push(t.ended - t.started);
    group.keys.push(key);
    groups.set(id, group);
  }
  return Array.from(groups.values()).map(({ model, state, values, keys }) => {
    const n = values.length,
      ordered = [...values].sort((a, b) => a - b);
    return {
      model,
      state,
      keys,
      delta: n === 2 ? values[1] - values[0] : null,
      range:
        n >= 3
          ? [ordered[0], (ordered[Math.floor((n - 1) / 2)] + ordered[Math.floor(n / 2)]) / 2, ordered[n - 1]]
          : null,
    };
  });
}
