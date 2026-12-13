import { callState, measuredWait, ruleGrade, sides, type CallState, type ScenarioAccounting } from "./upgrade-accounting";
import type { UpgradePair } from "./upgrade-report";

const labels = { baseline: "当前", candidate: "候选" };
const stateText: Record<CallState, string> = {
  completed: "已完成", reused: "复用旧答", timeout: "超时", oom: "内存不足",
  cancelled: "已取消", failed: "调用失败", skipped: "未派发", missing: "缺记录", unknown: "派发未核实",
};
const ms = (n: number | null) => n == null ? "未知" : n.toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " ms";

export function UpgradeCallSummary({ accounting }: { accounting: ScenarioAccounting }) {
  return <div className="grid gap-3 sm:grid-cols-2">
    {sides.map(side => {
      const a = accounting[side];
      const uncertain = a.unknown + a.missing;
      const rows = [
        ["计划 / 确认派发 / 本次成功", [a.planned, a.attempted, a.completed].join(" / ")],
        ["失败 / 未派发 / 复用旧答", [a.failed, a.skipped, a.reused].join(" / ")],
        ...(uncertain ? [["缺记录 / 派发未核实", [a.missing, a.unknown].join(" / ")]] : []),
        ...(a.failed ? [["其中超时 / 内存不足 / 取消", [a.timeouts, a.oom, a.cancelled].join(" / ")]] : []),
        ...(a.rulePlanned ? [
          ["答对 / 可判规则题", a.scored ? a.strictPassed + " / " + a.scored : "无可判结果"],
          ["严格通过 / 全部规则题", a.strictPassed + " / " + a.rulePlanned],
        ] : []),
        ["成功请求合计", a.completed ? ms(a.successfulRequestMs) : "—"],
        ["失败等待合计", a.failed ? ms(a.failedRequestMs) : uncertain ? "未知" : "—"],
        ["全部请求等待", a.attempted || uncertain ? ms(a.attemptedRequestMs) : "—"],
      ];
      return <div key={side} className="rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm">
        <p className="mb-2 font-semibold text-slate-100">{labels[side]}</p>
        <dl className="space-y-1">{rows.map(([label, value]) =>
          <div className="flex flex-wrap justify-between gap-x-2" key={label}>
            <dt className="text-slate-300">{label}</dt>
            <dd className="font-medium tabular-nums">{value}</dd>
          </div>)}</dl>
      </div>;
    })}
  </div>;
}

export function UpgradeCallDetails({ accounting, pairs }: { accounting: ScenarioAccounting; pairs: UpgradePair[] }) {
  const issues = pairs.flatMap((pair, i) => sides.flatMap(side => {
    const sample = pair[side];
    const state = callState(sample);
    const grade = ruleGrade(pair, side);
    const waiting = measuredWait(sample, state);
    const answered = state === "completed" || state === "reused";
    if (answered && grade !== "unverified" && grade !== "wrong" && (state === "reused" || waiting !== null)) return [];
    const reason = answered && grade === "wrong" ? "规则未通过" : answered && grade === "unverified"
      ? "身份或评分未核实" : stateText[state];
    return [<li key={side + i} className="border-t border-white/10 py-2">
      <span className="font-medium text-amber-100">{labels[side]} · {pair.caseId} · 第 {pair.round} 轮 · {reason}</span>
      {state === "reused" ? " · 复用旧答" : state !== "skipped" && <> · 等待 {ms(waiting)}</>}
      <p className="mt-1 line-clamp-2 break-all text-slate-300">{pair.prompt}</p>
    </li>];
  }));
  return <div className="my-3 space-y-3">
    <UpgradeCallSummary accounting={accounting} />
    <p className="text-xs leading-5 text-slate-300">严格通过包含旧错例，缺答仍计入规则题总数。偏好题另按投票判定。等待为本次各请求耗时之和，不含加载和复用旧答。缺少派发记录或计时不全时，总等待显示未知。</p>
    {!!issues.length && <details>
      <summary className="cursor-pointer text-amber-200">查看 {issues.length} 条失败、错答与待核实记录</summary>
      <ul className="mt-2 max-h-72 overflow-y-auto break-words text-sm">{issues}</ul>
    </details>}
  </div>;
}
