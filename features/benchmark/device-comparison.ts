import { evalDeviceGoals } from "./device-goals";
import { comparisonBlockers, type Receipt, type Stage } from "./device-receipt";

export const deviceOrigins = {
  unspecified: "仅核对摘要",
  same: "同一台设备复测",
  distinct: "分别在两台设备运行",
  protocol: "含模拟数据，仅检查协议",
} as const;

export type DeviceOrigin = keyof typeof deviceOrigins;

function hardwareDetails(a: Receipt, b: Receipt) {
  const x = a.controller,
    y = b.controller;
  const chip = (c: string | null) => c?.trim().replace(/\s+/g, " ").toLowerCase();
  // The OS, runtime architecture (including emulation), and a recipe origin ID
  // are not machine identifiers. Compare only the hardware fields we have.
  const different =
    (chip(x.chip) && chip(y.chip) && chip(x.chip) !== chip(y.chip)) ||
    (x.memoryGiB > 0 && y.memoryGiB > 0 && x.memoryGiB !== y.memoryGiB);
  const complete = chip(x.chip) && chip(y.chip) && x.memoryGiB > 0 && y.memoryGiB > 0;
  return { different: Boolean(different), complete: Boolean(complete) };
}

function hardware(a: Receipt, b: Receipt, origin: DeviceOrigin) {
  if (a.runId === b.runId) return "同一运行编号";
  if (origin === "protocol") return "仅协议验证";
  if ([a, b].some((r) => r.execution.source !== "user-declared-local")) return "执行设备未确认";
  const { different, complete } = hardwareDetails(a, b);
  if (origin === "same") return different ? "同机复测（自报）· 硬件记录有差异" : "同机复测（自报）";
  if (origin === "distinct")
    return different
      ? "两台设备（自报）· 硬件配置不同"
      : complete
        ? "两台设备（自报）· 硬件配置相同"
        : "两台设备（自报）· 硬件信息不全";
  return different ? "硬件配置不同" : complete ? "硬件配置相同，设备身份未知" : "硬件信息不全，设备身份未知";
}

type Median = "firstVisibleP50Ms" | "p50Ms";
function medianRange(rows: Stage[], key: Median) {
  const values: number[] = [];
  for (const row of rows) {
    const v = row[key];
    if (
      row.incomplete ||
      !row.succeeded ||
      v === null ||
      !Number.isFinite(v) ||
      (key === "firstVisibleP50Ms" && row.firstVisibleCount !== row.succeeded)
    )
      return null;
    values.push(v);
  }
  return values.length ? { min: Math.min(...values), max: Math.max(...values) } : null;
}

export function loadSummary(rows: Stage[]) {
  const total = (key: "planned" | "correct" | "timely" | "correctTimely" | "durationMs") =>
    rows.reduce((sum, row) => sum + row[key], 0);
  const duration = total("durationMs");
  return {
    planned: total("planned"),
    correct: total("correct"),
    timely: total("timely"),
    correctTimely: total("correctTimely"),
    goodput: duration && rows.every((s) => !s.incomplete) ? (total("correctTimely") * 60000) / duration : null,
    first: medianRange(rows, "firstVisibleP50Ms"),
    elapsed: medianRange(rows, "p50Ms"),
  };
}

function windowCheck(report: Receipt) {
  const { recipe, stages } = report;
  const planned = (recipe.levels.length + Number(recipe.rate !== null)) * recipe.windows;
  if (
    stages.length !== planned ||
    stages.some((s, i) => {
      const group = Math.floor(i / recipe.windows);
      const timed = group === recipe.levels.length;
      return (
        s.incomplete ||
        s.window !== (i % recipe.windows) + 1 ||
        s.mode !== (timed ? "rate" : "closed") ||
        s.rate !== (timed ? recipe.rate : null) ||
        s.level !== recipe.levels[Math.min(group, recipe.levels.length - 1)] ||
        s.planned !== recipe.requests ||
        !s.durationMs
      );
    })
  )
    return "计划档位或窗口不完整";
  if (report.warmup.status !== "success") return "预热未完成";
}

const firstMissing = (s: Stage) =>
  !s.succeeded || s.firstVisibleCount !== s.succeeded || s.firstVisibleP50Ms === null;

function goalGap(r: Receipt) {
  if (!r.recipe.goals) return "未设置目标，只能查看实测值。";
  if (r.pressure?.missing) return "内存压力读数缺失，请检查传感器后重测。";
  if (r.pressure && r.pressure.peak !== "normal") return "内存压力异常，仅列观测值。";
  if (r.recipe.windows < 3) return "每档至少测 3 个窗口才能判断达标档位。";
  if (r.recipe.levels.some((level, i) => level !== 2 ** i)) return "档位不连续，请从 1 档起依次测试。";
  const fixed = r.stages.filter((s) => s.mode === "closed");
  if (fixed.some((s) => s.maxInFlight !== s.level)) return "部分窗口未达到计划在途数。";
  if (r.recipe.goals.firstP50Ms !== null && fixed.some(firstMissing)) return "首字计时不完整，无法核对首字目标。";
}

function originHint(a: Receipt, b: Receipt) {
  if (a.repeat?.originRunId === b.runId) return "A 读取了 B 的配方。";
  if (b.repeat?.originRunId === a.runId) return "B 读取了 A 的配方。";
  if (a.repeat && a.repeat.originRunId === b.repeat?.originRunId) return "两次读取了同一来源的配方。";
  return "摘要未记录直接的配方复用关系。";
}

// Inputs must have passed parseDeviceReceipt; neither the same label nor an
// operator declaration can override a failed recipe or artifact check.
export function compareDevices(a: Receipt, b: Receipt, origin: DeviceOrigin = "unspecified", message: (text: string) => string = text => text) {
  const blocked = comparisonBlockers(a, b, message);
  const warnings: string[] = [];
  const gaps: string[] = [];
  const { different, complete } = hardwareDetails(a, b);
  if (origin === "same" && different)
    gaps.push(message("已选同机复测，但芯片或内存记录不同。请核对来源和设备配置。"));
  if (origin === "distinct" && !complete)
    gaps.push(message("设备信息不足，跨机复测需核对两端的芯片和内存。"));
  for (const [i, r] of [a, b].entries()) {
    const side = i === 0 ? "A" : "B";
    const incomplete = windowCheck(r);
    if (incomplete) blocked.push(side + " · " + message(incomplete) + message("。"));
    const missing = goalGap(r);
    if (missing) gaps.push(side + " · " + message(missing));
    if (r.stages.some(firstMissing)) warnings.push(side + message(" · 缺少完整首字计时的档位显示为未测。"));
    if (!r.pressure || r.pressure.missing) warnings.push(side + message(" · 内存压力数据不完整。"));
    if (r.stages.some((s) => !s.sources)) warnings.push(side + message(" · 旧摘要未注明首字计时来源。"));
  }
  if (a.controller.platform !== b.controller.platform || a.controller.release !== b.controller.release)
    warnings.push(message("操作系统或版本不同。"));
  if (a.controller.node !== b.controller.node || a.controller.arch !== b.controller.arch)
    warnings.push(message("Node 版本或运行架构不同。"));
  if (a.modelHash !== b.modelHash) warnings.push(message("模型名称摘要不同，请核对本地别名。"));
  if ([a, b].some((r) => !r.residencyBeforeWarmup || r.residencyBeforeWarmup === "unknown"))
    warnings.push(message("预热前的模型驻留状态不完整。"));
  else if (a.residencyBeforeWarmup !== b.residencyBeforeWarmup) warnings.push(message("预热前的模型驻留状态不同。"));
  const protocol = origin === "protocol";
  const comparable = !blocked.length && !protocol;
  const goalReady = comparable && !gaps.length;
  const goals = goalReady ? [evalDeviceGoals(a), evalDeviceGoals(b)] : null;
  const agreement = !goals ? null :
    goals[0].highestLevel !== goals[1].highestLevel ? "differ" :
      goals[0].highestLevel === null ? "neither" : "agree";
  const differences = goals
    ? goals[0].levels.flatMap((level, i) =>
        level.windows.flatMap((left, j) => {
          const right = goals[1].levels[i].windows[j];
          return left.status === right.status ? [] : [{ level: level.level, window: left.window, left, right }];
        }),
      )
    : [];
  const rows = comparable
    ? a.stages.flatMap((s, i) => {
        if (s.window !== 1) return [];
        const summarize = (r: Receipt) => loadSummary(r.stages.slice(i, i + r.recipe.windows));
        return [
          {
            label: s.rate === null ? s.level + message(" 个在途") : s.rate + message(" 次/秒"),
            first: summarize(a),
            second: summarize(b),
          },
        ];
      })
    : [];
  return {
    hardware: hardware(a, b, origin),
    originHint: originHint(a, b),
    blocked,
    warnings,
    comparable,
    protocol,
    gaps,
    agreement,
    differences,
    rows,
  };
}
