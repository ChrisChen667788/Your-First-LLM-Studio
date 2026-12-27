import {
  batchMetrics, failedLoad, latencyDistribution, loadDifferences, localLoadSchema,
  sameObservations, type LoadRow, type LocalLoad,
} from "./local-load";
import { loadClocks, loadLevel } from "./load-pairs";

export const goals = ["visible", "answer", "accuracy", "joint", "perMinute"] as const;
export type Goal = typeof goals[number];
export type TargetFields = Record<Goal, string>;
export type CapacityTargets = {
  visible: number | null;
  answer: number;
  accuracy: number;
  joint: number;
  perMinute: number | null;
};
export type Preference = "least" | "near" | "fastest";

export function targetDefaults(report: LocalLoad): TargetFields {
  return {
    visible: String(Math.min(1000, report.plan.deadlineMs)),
    answer: String(report.plan.deadlineMs),
    accuracy: "100", joint: "95", perMinute: "",
  };
}

export function readTargets(fields: TargetFields) {
  const invalid = goals.filter(key => {
    const text = fields[key];
    if ((key === "visible" || key === "perMinute") && text === "") return false;
    const max = key === "accuracy" || key === "joint" ? 100 : key === "perMinute" ? 60000 : 300000;
    return !/^[1-9]\d{0,5}$/.test(text) || Number(text) > max;
  });
  const reversed = !invalid.length && Number(fields.visible) > Number(fields.answer);
  if (reversed) invalid.push("visible");
  const targets: CapacityTargets | null = invalid.length ? null : {
    visible: fields.visible === "" ? null : Number(fields.visible),
    answer: Number(fields.answer), accuracy: Number(fields.accuracy), joint: Number(fields.joint),
    perMinute: fields.perMinute === "" ? null : Number(fields.perMinute),
  };
  return { invalid, reversed, targets };
}

export const traceKinds = ["good", "wrong", "first", "end", "missing", "failed", "unsent", "wave"] as const;
export type TraceKind = typeof traceKinds[number];

function request(row: LoadRow | undefined, index: number, target: CapacityTargets, waveOK: boolean) {
  const flags: TraceKind[] = [];
  const delivered = !!row && !failedLoad(row);
  const visible = delivered ? loadClocks(row).visible : null;
  const onScreen = target.visible === null || visible === null ? null : visible <= target.visible;
  const onTime = delivered && row.ms <= target.answer;
  const correct = delivered && row.outcome === "correct";
  if (!row) flags.push("unsent");
  else if (!delivered) flags.push("failed");
  else {
    if (!correct) flags.push("wrong");
    if (onScreen === false) flags.push("first");
    if (target.visible !== null && visible === null && row.outcome !== "empty") flags.push("missing");
    if (!onTime) flags.push("end");
    if (!flags.length) flags.push("good");
  }
  // An unobserved first text matters to joint attainment only if the
  // other objectives passed. It must not make a wrong answer uncertain.
  const uncertain = correct && onTime && target.visible !== null && visible === null;
  const sole = flags.length === 1 ? flags[0] : null;
  if (!waveOK && row) flags.push("wave");
  return {
    index, task: index % 4 + 1, round: Math.floor(index / 4) + 1,
    row, flags, onScreen, onTime, correct, visible, uncertain, sole,
    good: flags.includes("good"),
  };
}

// The runner waits for the slowest call in each wave before starting the next.
// A peak anywhere in the level does not validate the rest of its full waves.
export function validateWaves(rows: LoadRow[], width: number, planned: number) {
  const waves = [];
  const indexed = new Map(rows.map(r => [r.index, r]));
  for (let i = 0; i < planned; i += width) {
    const expected = Math.min(width, planned - i);
    const group = Array.from({ length: expected }, (_, k) => indexed.get(i + k))
      .filter((r): r is LoadRow => !!r);
    const measured = group.length === expected && group.every(r => r.startMs !== null && r.ms > 0);
    const common = measured ? Math.max(0, Math.min(...group.map(r => r.startMs! + r.ms)) -
      Math.max(...group.map(r => r.startMs!))) : null;
    waves.push({ number: waves.length + 1, expected, common, verified: common !== null && common > 0 });
  }
  const full = waves.filter(w => w.expected === width);
  return {
    waves, expected: full.length, verified: full.filter(w => w.verified).length,
    tail: planned % width, strict: full.length > 0 && waves.every(w => w.verified),
    fullMs: full.some(w => w.common === null) || !full.length ? null :
      full.reduce((total, w) => total + w.common!, 0),
  };
}

function warmup(report: LocalLoad) {
  const rows = report.warmup;
  const ok = rows.length === report.plan.warmups && !rows.some(failedLoad);
  const last = rows.at(-1);
  return {
    planned: report.plan.warmups, sent: rows.length,
    wrong: rows.filter(r => !failedLoad(r) && r.outcome !== "correct").length,
    ok, ms: !ok || !last || last.startMs === null ? null : last.startMs + last.ms,
  };
}

const required = (target: number, planned: number) => Math.ceil(target * planned / 100);
export type LevelIssue = "unplanned" | "incomplete" | "concurrency" | "timing" | "accuracy" | "joint" | "volume";

export function capacityLevel(report: LocalLoad, width: number, targets: CapacityTargets) {
  const level = loadLevel(report, width);
  const { batch, planned, sent, scored, complete } = level;
  const metrics = batch ? batchMetrics(batch, report.plan) : null;
  const wave = validateWaves(sent, width, planned);
  const indexed = new Map(sent.map(r => [r.index, r]));
  const rows = Array.from({ length: planned }, (_, i) =>
    request(indexed.get(i), i, targets, wave.waves[Math.floor(i / width)].verified));
  const good = rows.filter(r => r.good);
  const unknown = rows.filter(r => r.uncertain).length;
  const correct = rows.filter(r => r.correct).length;
  const firstMet = targets.visible === null ? null : rows.filter(r => r.onScreen).length;
  const endMet = rows.filter(r => r.onTime).length;
  const needCorrect = required(targets.accuracy, planned);
  const needGood = required(targets.joint, planned);
  const wall = batch?.wallMs ?? 0;
  const qualified = complete && wall > 0 && wave.strict && metrics?.peak === width;
  const exact = qualified && !unknown;
  // Only rows meeting every objective contribute tokens. In legacy usage
  // snapshots the provider may substitute zero for an unavailable counter.
  const tokenCounts = good.flatMap(r => r.row?.tokens && r.row.tokens > 0 ? [r.row.tokens] : []);
  const perMinute = exact ? good.length * 60000 / wall : null;
  const tokensPerSecond = exact && good.length && tokenCounts.length === good.length
    ? tokenCounts.reduce((n, count) => n + count, 0) * 1000 / wall : null;
  const issues: LevelIssue[] = [];
  if (!level.scheduled) issues.push("unplanned");
  else if (!complete) issues.push("incomplete");
  else {
    if (!qualified) issues.push("concurrency");
    if (unknown) issues.push("timing");
    if (correct < needCorrect) issues.push("accuracy");
    if (good.length + unknown < needGood) issues.push("joint");
    if (perMinute !== null && targets.perMinute !== null && perMinute < targets.perMinute) issues.push("volume");
  }
  const visible = latencyDistribution(rows.map(r => r.visible));
  const end = latencyDistribution(scored.map(r => r.ms));
  const worst = (values: (number | null)[]) => {
    const times = values.filter((n): n is number => n !== null);
    return times.length ? Math.max(...times) : null;
  };
  const rounds = Array.from({ length: Math.ceil(planned / 4) }, (_, i) => {
    const slice = rows.slice(i * 4, i * 4 + 4);
    return { round: i + 1, good: slice.filter(r => r.good).length };
  });
  const warm = warmup(report);
  return {
    width, scheduled: level.scheduled, planned, sent: sent.length, failures: level.failures,
    unsent: level.unsent, completed: scored.length,
    complete, issues, pass: issues.length === 0, wave, rows, correct, endMet, firstMet,
    visible: { ...visible, worst: worst(rows.map(r => r.visible)) },
    end: { ...end, worst: worst(scored.map(r => r.ms)) },
    needCorrect, needGood, attained: good.length, unknown, wall, perMinute, tokensPerSecond, tokensKnown: tokenCounts.length,
    fullFraction: wall && wave.fullMs !== null ? wave.fullMs / wall : null,
    warm, withWarmup: exact && warm.ms !== null && warm.ms > 0 ? good.length * 60000 / (wall + warm.ms) : null,
    onlyFirst: rows.filter(r => r.sole === "first").length, onlyEnd: rows.filter(r => r.sole === "end").length,
    worstRound: exact && rounds.length > 1 ? rounds.reduce((a,b) => a.good <= b.good ? a : b) : null,
  };
}

export type CapacityLevel = ReturnType<typeof capacityLevel>;
export function capacityReview(reports: LocalLoad[], targets: CapacityTargets, preference: Preference) {
  const [a,b] = reports;
  if (!a || reports.length > 2 || reports.some(r => r.schema !== localLoadSchema)) return null;
  // A single measurement can inform a next trial. Never treat two copies or
  // different settings as repeated support, even if one level looks identical.
  const blocked = b ? loadDifferences(a,b) : [];
  const widths = [...new Set(reports.flatMap(r => r.plan.widths))].sort((x,y) => x - y);
  const levels = widths.map(width => {
    const samples = reports.map(r => capacityLevel(r,width,targets));
    const left = a.batches.find(r => r.width === width);
    const right = b?.batches.find(r => r.width === width);
    const duplicate = !!left && !!right && sameObservations(left,right);
    const pass = !blocked.length && !duplicate && samples.every(r => r.pass);
    const limiting = pass ? samples.reduce((x,y) => x.perMinute! <= y.perMinute! ? x : y) : null;
    return { width, samples, duplicate, pass, floor: limiting?.perMinute ?? null, limiting };
  });
  const passing = levels.filter(r => r.pass);
  // No rounding before comparisons. Widths are ascending, so ties go smaller.
  const peak = passing.reduce<typeof passing[number] | null>((best,level) =>
    best && best.floor! >= level.floor! ? best : level, null);
  // Compare integer counts and milliseconds directly. Two rounded divisions
  // can otherwise turn an exact 90% boundary into e.g. 89.99999999999999%.
  const best = peak?.limiting;
  const near = best && passing.find(({limiting: r}) =>
    r && r.attained * best.wall * 10 >= best.attained * r.wall * 9);
  const stopped = reports.some(r => r.status !== "complete" || !warmup(r).ok);
  const selected = preference === "least" ? passing[0] : preference === "fastest" ? peak : near;
  const pick = stopped ? null : selected ?? null;
  return {
    levels, blocked, stopped, pick, peak: stopped ? null : peak, passing: passing.length,
    retained: pick && peak ? 100 * pick.floor! / peak.floor! : null,
    repeated: !!b && !blocked.length,
  };
}
