export type ScenarioSample = {
  candidate: string;
  label: string;
  condition: string;
  task: number;
  critical: boolean;
  resident: "absent" | "resident" | "unknown";
  duration: number | null;
  first?: number | null;
  gap?: number | null;
  pass: boolean | null;
  previousFail?: boolean;
  fresh: boolean;
  attempt?: string;
};
export type ScenarioLimits = { share: number; end: number; first: number | null };
type State = "absent" | "resident";
type Side = "A" | "B";

type Grade = "A" | "B" | "tie" | "unknown";
const sides = ["A", "B"] as const;
const states = ["absent", "resident"] as const;
export const scenarioKey = "studio.scenario-limits.v1";
const valid = (n: unknown, max = 86_400_000): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= max;

export function validScenario(values: ScenarioLimits) {
  return valid(values.share, 100) && valid(values.end) && (values.first === null || valid(values.first));
}
export function scenarioPreferences(
  action: "save" | "restore" | "clear",
  limits: ScenarioLimits,
  storage?: Pick<Storage, "setItem" | "getItem" | "removeItem">,
) {
  try {
    const store = storage ?? localStorage;
    if (action === "clear") {
      store.removeItem(scenarioKey);
      return true;
    }
    if (action === "save") {
      if (!validScenario(limits)) return;
      store.setItem(scenarioKey, JSON.stringify([limits.share, limits.end, limits.first]));
      return true;
    }
    const raw = store.getItem(scenarioKey);
    if (!raw || raw.length > 48) return;
    const data = JSON.parse(raw);
    if (!Array.isArray(data) || data.length !== 3) return;
    const result = { share: data[0], end: data[1], first: data[2] };
    return validScenario(result) ? result : undefined;
  } catch {
    return;
  }
}

const observed = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 86400000;
function comparable(v: ScenarioSample) {
  return v.candidate.trim() !== "" && v.condition.trim() !== "" && valid(v.task) && v.task > 0;
}
function signature(v: ScenarioSample) {
  return JSON.stringify([
    v.candidate,
    v.condition,
    v.task,
    v.critical,
    v.resident,
    v.duration,
    v.first,
    v.pass,
    v.fresh,
  ]);
}
function normalized(samples: readonly ScenarioSample[]) {
  const executions = new Map<string, ScenarioSample>();
  const conflicts = new Set<string>();
  let duplicates = 0;
  const unique: ScenarioSample[] = [];
  for (const point of samples) {
    const key = point.attempt;
    if (!key) {
      unique.push(point);
      continue;
    }
    const prior = executions.get(key);
    if (!prior) executions.set(key, point);
    else if (signature(point) !== signature(prior)) conflicts.add(key);
    else {
      duplicates++;
      if (point.previousFail && !prior.previousFail) executions.set(key, { ...prior, previousFail: true });
    }
  }
  for (const [id, row] of executions) {
    if (!conflicts.has(id)) unique.push(row);
  }
  return { unique, duplicates, conflicts };
}

const average = (items: number[]) => (items.length ? items.reduce((a, b) => a + b, 0) / items.length : null);
const usableDuration = (s: ScenarioSample) =>
  observed(s.duration) && (s.first == null || (observed(s.first) && s.first <= s.duration));
function score(points: ScenarioSample[], state: State, target: ScenarioLimits) {
  const group = points.filter((p) => p.resident === state);
  const rows = group.filter((p) => p.fresh === true);
  const durations: number[] = [];
  let timely = 0;
  let wrong = 0,
    late = 0,
    missing = 0,
    ungraded = 0;
  for (const row of rows) {
    const invalid = !usableDuration(row);
    const over =
      !invalid &&
      (row.duration! > target.end || (target.first !== null && observed(row.first) && row.first > target.first));
    if (row.pass === false) wrong++;
    if (row.pass == null) ungraded++;
    if (row.pass === true && !invalid) durations.push(row.duration!);
    if (over) late++;
    if (row.pass === false || over) continue;
    if (row.pass !== true || invalid || (target.first !== null && row.first == null)) missing++;
    else timely++;
  }
  return {
    total: rows.length,
    wrong,
    late,
    ungraded,
    recovered:
      points.some((p) => p.previousFail) && rows.some((p) => p.pass === true) && wrong === 0 && ungraded === 0,
    passed: timely,
    missing: rows.length ? missing : 1,
    offline: group.length !== rows.length || points.some((p) => p.resident === "unknown") || rows.length > 0,
    time: durations.length === rows.length ? average(durations) : null,
    low: rows.length ? timely / rows.length : 0,
    high: rows.length ? (timely + missing) / rows.length : 1,
  };
}
type Cell = ReturnType<typeof score>;
type Task = {
  task: number;
  critical: boolean;
  old: boolean;
  absent: Record<Side, Cell>;
  resident: Record<Side, Cell>;
};
const weight = (state: State, share: number) => (state === "absent" ? share : 100 - share) / 100;

// Each matched task has equal weight even when one task has many retries.
// Missing-state bounds describe possible on-time pass fractions, not confidence intervals.
function evaluate(tasks: Task[], share: number) {
  function side(k: Side) {
    let low = 0,
      high = 0,
      wrong = 0,
      unknown = 0,
      late = 0,
      eligible = 0,
      elapsed = 0;
    let complete = true;
    for (const task of tasks) {
      for (const state of states) {
        const w = weight(state, share);
        if (!w) continue;
        const cell = task[state][k];
        low += cell.low * w;
        high += cell.high * w;
        eligible += cell.total;
        if (cell.time == null) complete = false;
        else elapsed += cell.time * w;
        wrong += cell.wrong;
        late += cell.late;
        unknown += cell.missing;
      }
    }
    const n = tasks.length;
    return {
      low: n ? low / n : 0,
      high: n ? high / n : 1,
      wrong,
      unknown,
      late,
      eligible,
      time: n && complete ? elapsed / n : null,
    };
  }
  const A = side("A"),
    B = side("B");
  const grade: Grade =
    A.low - B.high > 1e-10
      ? "A"
      : B.low - A.high > 1e-10
        ? "B"
        : A.low === A.high && B.low === B.high
          ? "tie"
          : "unknown";
  return { A, B, grade };
}

type Check = {
  state: State;
  side: Side;
  task: number;
  critical: boolean;
  old: boolean;
  action: "verify" | "collect";
  min: number | null;
};
export function compareScenario(
  samples: readonly ScenarioSample[],
  left: string,
  right: string,
  limits: ScenarioLimits,
  budgetMs: number,
) {
  if (!left || !right || left === right || !validScenario(limits) || !valid(budgetMs)) return;
  const selected = samples.filter((r) => r.candidate === left || r.candidate === right);
  if (!selected.some((p) => p.candidate === left) || !selected.some((p) => p.candidate === right)) return;
  const { unique, duplicates, conflicts } = normalized(selected);
  const tasks: Task[] = [];
  const groups = new Map<number, ScenarioSample[]>();
  let excluded = 0;
  let requiredExcluded = false;
  const all = new Set(selected.map((p) => p.task));
  for (const row of unique) {
    if (!comparable(row)) continue;
    const list = groups.get(row.task) ?? [];
    list.push(row);
    groups.set(row.task, list);
  }
  const minByState: Record<State, Record<Side, number | null>> = {
    absent: { A: null, B: null },
    resident: { A: null, B: null },
  };
  for (const n of all) {
    const records = groups.get(n) ?? [];
    const leftKeys = new Set(records.filter((v) => v.candidate === left).map((v) => v.condition));
    const matched = new Set(
      records.filter((v) => v.candidate === right && leftKeys.has(v.condition)).map((v) => v.condition),
    );
    const common = records.filter((v) => matched.has(v.condition));
    if (matched.size !== 1 || common.some((v) => v.critical !== common[0].critical)) {
      excluded++;
      if (selected.some((r) => r.task === n && r.critical)) requiredExcluded = true;
      continue;
    }
    const a = common.filter((v) => v.candidate === left),
      b = common.filter((v) => v.candidate === right);
    const cells = (s: State) => ({ A: score(a, s, limits), B: score(b, s, limits) });
    tasks.push({
      task: n,
      critical: common[0].critical,
      old: common.some((v) => v.previousFail),
      absent: cells("absent"),
      resident: cells("resident"),
    });
    for (const row of common) {
      if (!row.fresh || row.resident === "unknown" || !usableDuration(row)) continue;
      const side = row.candidate === left ? "A" : "B";
      const low = minByState[row.resident][side];
      minByState[row.resident][side] = low === null ? row.duration : Math.min(low, row.duration!);
    }
  }
  tasks.sort(
    (a, b) => Number(b.critical) - Number(a.critical) || Number(b.old) - Number(a.old) || a.task - b.task,
  );
  const mixed = evaluate(tasks, limits.share),
    absent = evaluate(tasks, 100),
    resident = evaluate(tasks, 0);
  const reversal =
    (absent.grade === "A" && resident.grade === "B") || (absent.grade === "B" && resident.grade === "A");
  const latencyReversal =
    absent.A.time !== null &&
    absent.B.time !== null &&
    resident.A.time !== null &&
    resident.B.time !== null &&
    (absent.A.time - absent.B.time) * (resident.A.time - resident.B.time) < 0;
  const blocked = tasks.some(
    (task) =>
      task.critical &&
      states.some((state) => weight(state, limits.share) > 0 && sides.some((side) => task[state][side].wrong > 0)),
  );
  const gaps: Check[] = [];
  for (const row of tasks)
    for (const state of states) {
      if (weight(state, limits.share) === 0) continue;
      for (const side of sides) {
        const cell = row[state][side];
        if (!cell.missing && !cell.ungraded) continue;
        // If the score intervals are already separated, a missing non-critical
        // outcome cannot change the order. Required answers always gate quality.
        if (!row.critical && (mixed.grade !== "unknown" || blocked || requiredExcluded || !cell.missing)) continue;
        const offline = cell.offline || !!conflicts.size;
        gaps.push({
          task: row.task,
          state,
          side,
          critical: row.critical,
          old: row.old,
          action: offline ? "verify" : "collect",
          min: offline ? 0 : minByState[state][side],
        });
      }
    }
  gaps.sort(
    (a, b) =>
      Number(a.action === "collect") - Number(b.action === "collect") ||
      Number(b.critical) - Number(a.critical) ||
      Number(b.old) - Number(a.old) ||
      (a.min ?? Infinity) - (b.min ?? Infinity),
  );
  const plan: Check[] = [];
  let min = 0,
    unknown = 0,
    deferred = 0;
  for (const gap of gaps) {
    if (gap.action === "verify") {
      plan.push(gap);
      continue;
    }
    if (gap.min === null) {
      unknown++;
      continue;
    }
    if (!budgetMs || min + gap.min > budgetMs) {
      deferred++;
      continue;
    }
    min += gap.min;
    plan.push(gap);
  }
  const hold = blocked || requiredExcluded || conflicts.size > 0 || gaps.some((g) => g.critical) || !tasks.length;
  return {
    tasks,
    excluded,
    requiredExcluded,
    duplicates,
    conflicts: conflicts.size,
    absent,
    resident,
    mixed,
    reversal,
    latencyReversal,
    blocked,
    hold,
    gaps,
    plan,
    min,
    unknown,
    deferred,
    calls: plan.filter((x) => x.action === "collect").length,
    checks: plan.filter((x) => x.action === "verify").length,
  };
}

export function scenarioFollowup(samples: readonly ScenarioSample[], limits: ScenarioLimits) {
  const { unique, conflicts } = normalized(samples);
  const tasks = unique
    .filter((r) => r.previousFail && valid(r.task) && r.task > 0)
    .map((row) => {
      const over =
        usableDuration(row) &&
        (row.duration! > limits.end || (limits.first !== null && observed(row.first) && row.first > limits.first));
      const sources: ("condition" | "residency" | "fresh" | "clock" | "grade")[] = [];
      if (!comparable(row)) sources.push("condition");
      if (row.resident === "unknown") sources.push("residency");
      if (row.fresh !== true) sources.push("fresh");
      if (!usableDuration(row) || (limits.first !== null && row.first == null)) sources.push("clock");
      if (row.pass == null) sources.push("grade");
      return { task: row.task, label: row.label, critical: row.critical, pass: row.pass, over, sources };
    })
    .sort(
      (a, b) =>
        Number(b.critical) - Number(a.critical) ||
        Number(a.pass !== false) - Number(b.pass !== false) ||
        a.task - b.task,
    );
  return { tasks, conflicts: conflicts.size };
}
export function followupCounts(old: ReturnType<typeof scenarioFollowup>) {
  return JSON.stringify(
    {
      format: "studio.old-answer-counts.v1",
      priorAttempts: old.tasks.length,
      failed: old.tasks.filter((r) => r.pass === false).length,
      recovered: old.tasks.filter((r) => r.pass === true).length,
      requiredFailures: old.tasks.filter((r) => r.critical && r.pass === false).length,
      late: old.tasks.filter((r) => r.over).length,
      incomplete: old.tasks.filter((r) => r.sources.length).length,
      conflicts: old.conflicts,
    },
    null,
    2,
  );
}
export function scenarioCounts(report: NonNullable<ReturnType<typeof compareScenario>>) {
  const { tasks, excluded, duplicates, conflicts, gaps, checks, calls, deferred, unknown } = report;
  return JSON.stringify(
    {
      format: "studio.scenario-counts.v1",
      paired: tasks.length,
      excluded,
      duplicates,
      conflicts,
      required: tasks.filter((t) => t.critical).length,
      priorErrors: tasks.filter((t) => t.old).length,
      unresolved: gaps.length,
      offlineChecks: checks,
      possibleProbes: calls,
      overBudget: deferred,
      unknownCost: unknown,
    },
    null,
    2,
  );
}
