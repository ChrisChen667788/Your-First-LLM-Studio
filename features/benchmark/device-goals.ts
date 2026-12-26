export type DeviceGoals = {
  minGoodput: number;
  maxMissPct: number;
  firstP50Ms: number | null;
};

type Measurement = {
  mode: "closed" | "rate";
  level: number;
  window: number;
  maxInFlight: number;
  incomplete: boolean;
  planned: number;
  succeeded: number;
  correctTimely: number;
  durationMs: number;
  firstVisibleCount: number;
  firstVisibleP50Ms: number | null;
};

type GoalReceipt = {
  recipe: {
    api: string;
    goals?: DeviceGoals;
    levels: number[];
    windows: number;
    requests: number;
    timing: string;
  };
  execution: { source: string };
  artifact?: { status: string };
  pressure?: { missing: boolean; peak?: string|null };
  warmup: { status: string };
  stopped: string | null;
  stages: Measurement[];
};

type Status = "pass" | "fail" | "unknown";

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function isDeviceGoals(value: unknown): value is DeviceGoals {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const g = value as Partial<DeviceGoals>;
  return integer(g.minGoodput, 1, 60000) && integer(g.maxMissPct, 0, 99) &&
    (g.firstP50Ms === null || integer(g.firstP50Ms, 1, 300000));
}

function evaluateWindow(s: Measurement, recipe: GoalReceipt["recipe"], goals: DeviceGoals | null) {
  // Unsent, incorrect, failed and late requests all consume the planned budget.
  // Recompute from counts and elapsed time. Never use a rounded rate supplied by a client.
  const valid = s.planned === recipe.requests && integer(s.planned, 1, 120) &&
    integer(s.succeeded, 0, s.planned) && integer(s.correctTimely, 0, s.succeeded);
  const missPct = valid ? (s.planned - s.correctTimely) * 100 / s.planned : null;
  const goodput = valid && !s.incomplete && Number.isFinite(s.durationMs) && s.durationMs > 0
    ? s.correctTimely * 60000 / s.durationMs : null;
  const first = s.firstVisibleP50Ms;
  const firstP50Ms = recipe.timing === "auto" && s.succeeded > 0 && s.firstVisibleCount === s.succeeded &&
    first !== null && Number.isFinite(first) && first >= 0 ? first : null;
  const reasons: string[] = [];
  let status: Status = "unknown";
  if (goals) {
    if (goodput === null) reasons.push("未完成有效计时");
    if (s.maxInFlight !== s.level) reasons.push("未达到计划在途数");
    if (goals.firstP50Ms !== null && firstP50Ms === null) reasons.push("成功请求的首字计时不完整");
    const measurable = !reasons.length;
    if (missPct !== null && missPct > goals.maxMissPct) reasons.push("未按时答对比例超标");
    if (goodput !== null && goodput < goals.minGoodput) reasons.push("有效任务量不足");
    if (goals.firstP50Ms !== null && firstP50Ms !== null && firstP50Ms > goals.firstP50Ms)
      reasons.push("首字等待超标");
    if (measurable) status = reasons.length ? "fail" : "pass";
  }
  return { window: s.window, status, reasons, goodput, missPct, firstP50Ms };
}

/** Use after receipt validation. Only predeclared goals and fixed in-flight windows count. */
export function evalDeviceGoals(receipt: GoalReceipt) {
  const { recipe, artifact, execution, warmup, stages } = receipt;
  const goals = isDeviceGoals(recipe.goals) ? recipe.goals : null;
  const reasons: string[] = [];
  if (!goals) reasons.push("缺少有效的预设目标，请先设置目标后重测。");
  if (recipe.windows < 3) reasons.push("每档至少需要 3 个完整窗口。");
  if (warmup.status !== "success") reasons.push("预热未完成。");
  // Legacy scorecards did not record a pressure sensor. Preserve their
  // historical window scores, but never promote a failed sensor reading.
  if (receipt.pressure?.missing) reasons.push("内存压力读数不完整，请检查传感器后重测。");
  if (receipt.pressure?.peak === "warning" || receipt.pressure?.peak === "critical")
    reasons.push("运行中出现内存压力警告或超限。仅列观测值，请在压力恢复正常后重测。");
  if (execution.source !== "user-declared-local") reasons.push("尚未确认模型在本机执行。");
  if (recipe.api !== "ollama" || artifact?.status !== "catalog-match")
    reasons.push(artifact?.status === "changed" ? "测试前后的模型或引擎记录不同。" : "缺少测试前后的一致目录记录。");

  let highestLevel: number | null = null;
  const eligible = !reasons.length;
  const levels: {
    level: number;
    status: Status;
    reasons: string[];
    windows: ReturnType<typeof evaluateWindow>[];
  }[] = [];
  for (const level of recipe.levels) {
    const windows = stages.filter(s => s.mode === "closed" && s.level === level)
      .map(s => evaluateWindow(s, recipe, goals));
    const notes: string[] = [];
    if (!windows.length) notes.push("未测");
    else if (windows.length !== recipe.windows || windows.some((w, i) => w.window !== i + 1))
      notes.push("计划窗口未完整测量");
    if (windows.some(w => w.status === "unknown")) notes.push("窗口证据不足");
    const failed = windows.some(w => w.status === "fail");
    if (failed) notes.push("部分窗口未达标");
    const inSequence = level === (highestLevel === null ? 1 : highestLevel * 2);
    if (!inSequence && eligible) notes.push("缺少连续达标的前一档");
    let status: Status = "unknown";
    if (eligible && failed) status = "fail";
    else if (eligible && !notes.length && [1, 2, 4].includes(level)) {
      status = "pass";
      highestLevel = level;
    }
    levels.push({ level, status, reasons: notes, windows });
  }
  // An interrupted later level need not erase observations of completed levels.
  // Without a matching post-run catalog the entire receipt stays observation-only.
  if (receipt.stopped) reasons.push("测试提前结束，仅统计已测窗口。");
  const summary = highestLevel !== null
    ? (recipe.windows >= 5 && recipe.requests >= 24 ? "本次加长测试" : "本次短测") +
      "连续达标至 " + highestLevel + " 个在途请求。"
    : levels.some(l => l.status === "fail")
      ? "未找到从 1 档开始连续达标的负载。"
      : "仅供观察，暂时无法确定达标档位。";
  return { highestLevel, summary, reasons, levels };
}
