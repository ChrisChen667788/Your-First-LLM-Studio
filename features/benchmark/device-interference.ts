import { runCoverage } from "./device-insights";
import { conditionAt, receiptAmount, workloadOf } from "./device-tasks";
import type { Receipt } from "./device-receipt";

export const resultLabels: Record<string, string> = {
  P: "按时答对",
  W: "答错",
  X: "迟到且答错",
  L: "答对但迟到",
  "-": "未完成",
};

// A stopped control is an inventory of work. It cannot provide a hit rate.
export function unfinishedControl(report: Receipt) {
  const run = runCoverage(report);
  if (!report.stopped && run.completed === run.windows) return null;
  const unsent = run.unstarted + run.unsent;
  return {
    planned: run.timed,
    completed: run.timed - unsent - run.failed,
    unfinished: run.failed,
    unsent,
    passed: run.passed,
  };
}

export function diagnosticCommand(r: Receipt["recipe"]) {
  if (workloadOf(r.id) !== "mixed") return null;
  const language = r.inputLanguage ? ["--language", r.inputLanguage] : [];
  // Reuse the same set of paid amounts. The control recipe skips values
  // conflicting with void prices and has at most 30 groups per window.
  const requests = 4 * Math.min(30, Math.floor(r.requests / 2));
  return [
    "node scripts/local-device-check.mjs --model MODEL_ID",
    ...(r.api === "ollama" ? ["--verify-artifact"] : ["--api openai --base http://127.0.0.1:1234/v1"]),
    ...language,
    "--workload control --levels 1 --requests",
    requests,
    "--deadline-ms",
    r.deadlineMs,
    "--timeout-ms",
    r.timeoutMs,
    "--timing",
    r.timing,
    "--pressure-limit warning --out control.json",
  ].join(" ");
}

function explain(controls: string[] | null) {
  if (!controls) return "缺少同一实付金额的四组对照。";
  if (controls.includes("-")) return "对照有未完成请求，先核对服务状态。";
  if (controls.some((x) => x === "L" || x === "X")) return "对照存在迟到，先核对时限。";
  const [shortNum, shortPrice, longNum, longPrice] = controls;
  if (longPrice === "P") return "同金额长标价题已通过，本次未复现。";
  if (longNum === "P" && shortNum === "P")
    return shortPrice === "P"
      ? "仅长标价题出错，建议增加同类题。"
      : "标价题均错，编号题均对，建议复核标价干扰。";
  if (shortNum === "P" && shortPrice === "P" && longNum === "W") return "两道长题均错，建议复核记录长度。";
  return "多组结果异常，暂时无法区分原因。";
}

export function inspectInterference(mixed: Receipt, control?: Receipt) {
  if (workloadOf(mixed.recipe.id) !== "mixed") return null;
  const failures = mixed.stages.flatMap((stage, i) =>
    Array.from(stage.outcomes ?? "").flatMap((code, index) =>
      code === "P"
        ? []
        : [
            {
              code,
              index,
              window: stage.window,
              level: stage.level,
              mode: stage.mode,
              stage: i,
              amount: receiptAmount(mixed.recipe.id, index),
            },
          ],
    ),
  );
  const blockers: string[] = [];
  const longMisses = mixed.stages.some(
    (s) => s.correctTimelyByLength && s.correctTimelyByLength.long < Math.floor(s.planned / 2),
  );
  if (!control) return { failures, longMisses, blockers, matched: [] };
  const a = mixed.artifact,
    b = control.artifact;
  if (mixed.runId === control.runId || workloadOf(control.recipe.id) !== "control")
    blockers.push("需要另一份四组收据对照。");
  if (mixed.recipe.inputLanguage !== control.recipe.inputLanguage) blockers.push("输入语言不同。");
  if (
    a?.status !== "catalog-match" ||
    b?.status !== "catalog-match" ||
    a.digest !== b.digest ||
    a.version !== b.version ||
    a.quantization !== b.quantization ||
    mixed.modelHash !== control.modelHash
  )
    blockers.push("模型、量化或引擎版本不一致或未核实。");
  if (
    [mixed, control].some(
      (r) =>
        r.execution.source !== "user-declared-local" ||
        !r.pressure ||
        r.pressure.missing ||
        r.pressure.peak === "critical" ||
        !r.controller.chip,
    ) ||
    mixed.controller.chip !== control.controller.chip ||
    mixed.controller.memoryGiB !== control.controller.memoryGiB ||
    mixed.controller.platform !== control.controller.platform ||
    mixed.controller.arch !== control.controller.arch ||
    mixed.controller.release !== control.controller.release ||
    mixed.controller.node !== control.controller.node
  )
    blockers.push("请确认在同一设备执行，并核对环境与内存压力。");
  if (
    control.stopped ||
    control.recipe.levels.join(",") !== "1" ||
    control.recipe.rate !== null ||
    control.stages.length !== 1 ||
    control.stages[0].incomplete ||
    control.stages[0].maxInFlight !== 1
  )
    blockers.push("对照需要完整的单请求、单窗口记录。");
  if (
    mixed.recipe.timing !== control.recipe.timing ||
    mixed.recipe.deadlineMs !== control.recipe.deadlineMs ||
    mixed.recipe.timeoutMs !== control.recipe.timeoutMs
  )
    blockers.push("计时方式或时限不同。");
  if (!control.stages[0]?.outcomes || !mixed.stages.some((s) => s.outcomes))
    blockers.push("缺少逐题结果，请用新版命令重测。");
  const groups = new Map<number, string[]>();
  if (!blockers.length)
    Array.from(control.stages[0].outcomes!).forEach((code, index) => {
      const amount = receiptAmount(control.recipe.id, index);
      const group = groups.get(amount) ?? [];
      group[conditionAt(index)] = code;
      groups.set(amount, group);
    });
  const matched = failures
    .filter((f) => f.index % 2 === 1 && f.mode === "closed" && f.code !== "-" && !blockers.length)
    .map((row) => {
      const controls = groups.get(row.amount) ?? null;
      return {
        ...row,
        controls,
        explanation: row.code === "L" ? "原题已答对，先检查等待时间。" : explain(controls),
      };
    });
  return { failures, longMisses, blockers, matched };
}
