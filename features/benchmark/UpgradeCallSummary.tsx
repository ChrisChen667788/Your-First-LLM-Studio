import React from "react";
import type { UpgradeDetail } from "./upgrade-session";
import { retryScope } from "./answer-repair";
import { callState, measuredWait, ruleGrade, sides, type CallState, type ScenarioAccounting } from "./upgrade-accounting";
import type { UpgradePair } from "./upgrade-report";

function copy(isEnglish:boolean) {
  const t = (zh:string, english:string) => isEnglish ? english : zh;
  const labels = { baseline: t("当前","Baseline"), candidate: t("候选","Candidate") };
  const stateText: Record<CallState, string> = {
    completed: t("已完成", "Completed"), reused: t("复用旧答", "Reused"), timeout: t("超时", "Timeout"), oom: t("内存不足", "Out of memory"),
    cancelled: t("已取消", "Cancelled"), failed: t("调用失败", "Request failed"), skipped: t("未派发", "Not sent"), missing: t("缺记录", "Missing"), unknown: t("派发未核实", "Dispatch unverified"),
  };
  const ms = (n: number | null) => n == null ? t("未知", "Unknown") : n.toLocaleString(isEnglish ? "en" : "zh-CN", { maximumFractionDigits: 2 }) + " ms";

  return { t, labels, ms, stateText };
}

export function UpgradeCallSummary({ accounting, isEnglish = false }: { accounting: ScenarioAccounting; isEnglish?:boolean }) {
  const { t, labels, ms } = copy(isEnglish);
  return <div className="grid gap-3 sm:grid-cols-2">
    {sides.map(side => {
      const a = accounting[side];
      const uncertain = a.unknown + a.missing;
      const rows = [
        [a.priorCount ? t("计划 / 累计派发 / 累计成功", "Planned / total attempts / total successes") : t("计划 / 确认派发 / 本次成功", "Planned / sent / completed"), [a.planned, a.attempted, a.completed].join(" / ")],
        [a.priorCount ? t("累计失败 / 未派发 / 复用旧答", "All failures / not sent / reused") : t("失败 / 未派发 / 复用旧答", "Failed / not sent / reused"), [a.failed, a.skipped, a.reused].join(" / ")],
        ...(uncertain ? [[t("缺记录 / 派发未核实", "Missing / uncertain dispatch"), [a.missing, a.unknown].join(" / ")]] : []),
        ...(a.failed ? [[t("其中超时 / 内存不足 / 取消", "Timeouts / out of memory / cancelled"), [a.timeouts, a.oom, a.cancelled].join(" / ")]] : []),
        ...(a.rulePlanned ? [
          [t("答对 / 可判规则题", "Passed / scored rule tasks"), a.scored ? a.strictPassed + " / " + a.scored : t("无可判结果", "No scored results")],
          [t("严格通过 / 全部规则题", "Strict passes / all rule tasks"), a.strictPassed + " / " + a.rulePlanned],
        ] : []),
        [t("成功请求合计", "Successful requests"), a.completed ? ms(a.successfulRequestMs) : "—"],
        [t("失败等待合计", "Failed request wait"), a.failed ? ms(a.failedRequestMs) : uncertain ? t("未知", "Unknown") : "—"],
        [t("全部请求等待", "Total request wait"), a.attempted || uncertain ? ms(a.attemptedRequestMs) : "—"],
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

export function UpgradeCallDetails({ accounting, pairs, isEnglish=false }: { isEnglish?: boolean; accounting: ScenarioAccounting; pairs: UpgradePair[] }) {
  const { t, labels, ms, stateText } = copy(isEnglish);
  const issues = pairs.flatMap((pair, i) => sides.flatMap(side => {
    const sample = pair[side];
    const state = callState(sample);
    const grade = ruleGrade(pair, side);
    const waiting = measuredWait(sample, state);
    const answered = state === "completed" || state === "reused";
    const history = sample?.priorAttempts ?? [];
    const retried = history.some(h => h.state !== "completed") || (history.length && state === "completed");
    if (!retried && answered && grade !== "unverified" && grade !== "wrong" && (state === "reused" || waiting !== null)) return [];
    const reason = answered && grade === "wrong" ? t("规则未通过", "Rule failed") : answered && grade === "unverified"
      ? t("身份或评分未核实", "Unverified model or grade") : stateText[state];
    return [<li key={side + i} className="border-t border-white/10 py-2">
      <span className="font-medium text-amber-100">{labels[side]} · {pair.caseId} · {isEnglish ? "Round " + pair.round : "第 " + pair.round + " 轮"} · {reason}</span>
      {state === "reused" ? t(" · 复用旧答", " · Reused") : state !== "skipped" && <> · {t("等待", "Wait")} {ms(waiting)}</>}
      {history.length > 0 && <ol className="ml-4 list-decimal text-xs leading-5 text-slate-300">
        {history.map((h, index) => <li key={index}>{stateText[h.state]} · {t("等待", "Wait")} {ms(h.elapsedMs)}</li>)}
        {state !== "reused" && state !== "skipped" && <li>{t("最近一次", "Latest")} · {stateText[state]} · {t("等待", "Wait")} {ms(waiting)}</li>}
      </ol>}
      <p className="mt-1 line-clamp-2 break-all text-slate-300">{pair.prompt}</p>
    </li>];
  }));
  return <div className="my-3 space-y-3">
    <UpgradeCallSummary isEnglish={isEnglish} accounting={accounting} />
    <p className="text-xs leading-5 text-slate-300">{t("严格通过包含旧错例，缺答仍计入规则题总数。偏好题另按投票判定。等待累计各次请求耗时，包含重试前的失败，不含加载。复用旧答不增加等待，重试不增加题数。缺少派发记录或计时不全时，总等待显示未知。", "Rule tasks include previous failures and missing answers. Preferences use separate votes. Total wait includes failed attempts before retries and excludes load time. Checkpoints add no wait and retries add no tasks. Missing dispatch or timing records make the total unknown.")}</p>
    {!!issues.length && <details>
      <summary className="cursor-pointer text-amber-200">{isEnglish ? "Failures, retries, wrong answers and unresolved cases · " + issues.length : "查看 " + issues.length + " 条失败、重试、错答与待核实记录"}</summary>
      <ul className="mt-2 max-h-72 overflow-y-auto break-words text-sm">{issues}</ul>
    </details>}
  </div>;
}

export function UpgradeRetryFailures({ detail, busy, onRetry, isEnglish=false, buttonRef }: {
  buttonRef?: React.Ref<HTMLButtonElement>;
  isEnglish?: boolean;
  detail: UpgradeDetail; busy: boolean; onRetry: (previousRunId: string) => void;
}) {
  const { t } = copy(isEnglish);
  const { session } = detail;
  const scope = retryScope(detail);
  if (!scope?.count) return null;
  const unavailable = scope.blocked;
  return <div className="w-full rounded-xl border border-amber-200/30 p-3 text-sm">
    <button type="button" className="rounded-lg border border-amber-200/50 px-4 py-2 text-amber-100 disabled:opacity-50"
      ref={buttonRef} disabled={busy || unavailable} onClick={() => onRetry(scope.runId)}>{isEnglish ? "Retry failed requests only · " + scope.count : "只重试 " + scope.count + " 次失败请求"}</button>
    <p className="mt-2 text-slate-300">{unavailable
      ? t("旧答缺少可验证的模型或模板信息。请使用继续评测，重新生成缺少回执的样本。", "Model or template unverified. Resume evaluation to regenerate samples without receipts.")
      : t("只补已派发的失败项。答错、未派发和缺记录的题目保持原状。原判定和投票会单独保存，新报告需重新盲评。", "Only failed requests are retried. Incorrect, unsent and missing answers stay unchanged. Votes and decisions are archived separately. Review the new report again.")}
      {!unavailable && session.plan.input.budget.kind === "minutes" && <>{isEnglish ? " Additional time limit (minutes) · " + session.plan.input.budget.minutes : " 本次最多再用 " + session.plan.input.budget.minutes + " 分钟。"}</>}
    </p>
  </div>;
}
