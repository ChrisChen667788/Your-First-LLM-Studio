import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React from "react";
import type { UpgradeDetail } from "./upgrade-session";
import { retryScope } from "./answer-repair";
import { callState, measuredWait, ruleGrade, sides, type CallState, type ScenarioAccounting } from "./upgrade-accounting";
import type { UpgradePair } from "./upgrade-report";

function copy(isEnglish:boolean, locale?: AppLocale) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const labels = { baseline: t("当前", "Baseline", "當前", "현재", "現行"), candidate: t("候选", "Candidate", "候選", "후보", "候補") };
  const stateText: Record<CallState, string> = {
    completed: t("已完成", "Completed", "已完成", "완료", "完了"), reused: t("复用旧答", "Reused", "復用舊答", "이전 답변 재사용", "過去の回答を再利用"), timeout: t("超时", "Timeout", "超時", "시간 초과", "タイムアウト"), oom: t("内存不足", "Out of memory", "記憶體不足", "메모리 부족", "メモリ不足"),
    cancelled: t("已取消", "Cancelled", "已取消", "취소됨", "キャンセル済み"), failed: t("调用失败", "Request failed", "呼叫失敗", "호출 실패", "呼び出し失敗"), skipped: t("未派发", "Not sent", "未派發", "미전송", "未送信"), missing: t("缺记录", "Missing", "缺記錄", "기록 누락", "記録なし"), unknown: t("派发未核实", "Dispatch unverified", "派發未覈實", "전송 미확인", "送信未確認"),
  };
  const ms = (n: number | null) => n == null ? t("未知", "Unknown", "未知", "알 수 없음", "不明") : n.toLocaleString(locale ?? (isEnglish ? "en" : "zh-CN"), { maximumFractionDigits: 2 }) + " ms";

  return { t, labels, ms, stateText };
}

export function UpgradeCallSummary({ locale, accounting, isEnglish = false }: { locale?: AppLocale; accounting: ScenarioAccounting; isEnglish?:boolean }) {
  const { t, labels, ms } = copy(isEnglish, locale);
  return <div className="grid gap-3 sm:grid-cols-2">
    {sides.map(side => {
      const a = accounting[side];
      const uncertain = a.unknown + a.missing;
      const rows = [
        [a.priorCount ? t("计划 / 累计派发 / 累计成功", "Planned / total attempts / total successes", "計劃 / 累計派發 / 累計成功", "계획 / 총 시도 / 총 성공", "予定 / 累計送信 / 累計成功") : t("计划 / 确认派发 / 本次成功", "Planned / sent / completed", "計劃 / 確認派發 / 本次成功", "계획 / 전송 확인 / 이번 성공", "予定 / 送信確認 / 今回の成功"), [a.planned, a.attempted, a.completed].join(" / ")],
        [a.priorCount ? t("累计失败 / 未派发 / 复用旧答", "All failures / not sent / reused", "累計失敗 / 未派發 / 復用舊答", "누적 실패 / 미전송 / 재사용", "累計失敗 / 未送信 / 再利用") : t("失败 / 未派发 / 复用旧答", "Failed / not sent / reused", "失敗 / 未派發 / 復用舊答", "실패 / 미전송 / 재사용", "失敗 / 未送信 / 再利用"), [a.failed, a.skipped, a.reused].join(" / ")],
        ...(uncertain ? [[t("缺记录 / 派发未核实", "Missing / uncertain dispatch", "缺記錄 / 派發未覈實", "기록 누락 / 전송 미확인", "記録なし / 送信未確認"), [a.missing, a.unknown].join(" / ")]] : []),
        ...(a.failed ? [[t("其中超时 / 内存不足 / 取消", "Timeouts / out of memory / cancelled", "其中超時 / 記憶體不足 / 取消", "시간 초과 / 메모리 부족 / 취소", "タイムアウト / メモリ不足 / キャンセル"), [a.timeouts, a.oom, a.cancelled].join(" / ")]] : []),
        ...(a.rulePlanned ? [
          [t("答对 / 可判规则题", "Passed / scored rule tasks", "答對 / 可判規則題", "정답 / 채점 가능한 규칙 문제", "正解 / 採点可能なルール問題"), a.scored ? a.strictPassed + " / " + a.scored : t("无可判结果", "No scored results", "無可判結果", "채점 결과 없음", "採点できる結果なし")],
          [t("严格通过 / 全部规则题", "Strict passes / all rule tasks", "嚴格通過 / 全部規則題", "엄격 통과 / 전체 규칙 문제", "厳密合格 / すべてのルール問題"), a.strictPassed + " / " + a.rulePlanned],
        ] : []),
        [t("成功请求合计", "Successful requests", "成功請求合計", "성공 요청 시간 합계", "成功時の合計時間"), a.completed ? ms(a.successfulRequestMs) : "—"],
        [t("失败等待合计", "Failed request wait", "失敗等待合計", "실패 대기 합계", "失敗時の合計待ち時間"), a.failed ? ms(a.failedRequestMs) : uncertain ? t("未知", "Unknown", "未知", "알 수 없음", "不明") : "—"],
        [t("全部请求等待", "Total request wait", "全部請求等待", "전체 요청 대기", "全リクエストの待ち時間"), a.attempted || uncertain ? ms(a.attemptedRequestMs) : "—"],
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

export function UpgradeCallDetails({ locale, accounting, pairs, isEnglish=false }: { locale?: AppLocale; isEnglish?: boolean; accounting: ScenarioAccounting; pairs: UpgradePair[] }) {
  const { t, labels, ms, stateText } = copy(isEnglish, locale);
  const issues = pairs.flatMap((pair, i) => sides.flatMap(side => {
    const sample = pair[side];
    const state = callState(sample);
    const grade = ruleGrade(pair, side);
    const waiting = measuredWait(sample, state);
    const answered = state === "completed" || state === "reused";
    const history = sample?.priorAttempts ?? [];
    const retried = history.some(h => h.state !== "completed") || (history.length && state === "completed");
    if (!retried && answered && grade !== "unverified" && grade !== "wrong" && (state === "reused" || waiting !== null)) return [];
    const reason = answered && grade === "wrong" ? t("规则未通过", "Rule failed", "規則未通過", "규칙 미통과", "ルール不合格") : answered && grade === "unverified"
      ? t("身份或评分未核实", "Unverified model or grade", "身份或評分未覈實", "신원 또는 채점 미확인", "識別または採点が未確認") : stateText[state];
    return [<li key={side + i} className="border-t border-white/10 py-2">
      <span className="font-medium text-amber-100">{labels[side]} · {pair.caseId} · {t("第 " + pair.round + " 轮", "Round " + pair.round, "第 " + pair.round + " 輪", pair.round + "회차", "第 " + pair.round + " 回")} · {reason}</span>
      {state === "reused" ? t(" · 复用旧答", " · Reused", " · 復用舊答", " · 이전 답변 재사용", " · 過去の回答を再利用") : state !== "skipped" && <> · {t("等待", "Wait", "等待", "대기", "待ち時間")} {ms(waiting)}</>}
      {history.length > 0 && <ol className="ml-4 list-decimal text-xs leading-5 text-slate-300">
        {history.map((h, index) => <li key={index}>{stateText[h.state]} · {t("等待", "Wait", "等待", "대기", "待ち時間")} {ms(h.elapsedMs)}</li>)}
        {state !== "reused" && state !== "skipped" && <li>{t("最近一次", "Latest", "最近一次", "최근 시도", "直近の試行")} · {stateText[state]} · {t("等待", "Wait", "等待", "대기", "待ち時間")} {ms(waiting)}</li>}
      </ol>}
      <p className="mt-1 line-clamp-2 break-all text-slate-300">{pair.prompt}</p>
    </li>];
  }));
  return <div className="my-3 space-y-3">
    <UpgradeCallSummary locale={locale} isEnglish={isEnglish} accounting={accounting} />
    <p className="text-xs leading-5 text-slate-300">{t("严格通过包含旧错例，缺答仍计入规则题总数。偏好题另按投票判定。等待累计各次请求耗时，包含重试前的失败，不含加载。复用旧答不增加等待，重试不增加题数。缺少派发记录或计时不全时，总等待显示未知。", "Rule tasks include previous failures and missing answers. Preferences use separate votes. Total wait includes failed attempts before retries and excludes load time. Checkpoints add no wait and retries add no tasks. Missing dispatch or timing records make the total unknown.", "嚴格通過包含舊錯例，缺答仍計入規則題總數。偏好題另按投票判定。等待累計各次請求耗時，包含重試前的失敗，不含載入。復用舊答不增加等待，重試不增加題數。缺少派發記錄或計時不全時，總等待顯示未知。", "엄격 통과는 이전 오답을 포함하고 누락 답변도 규칙 문제 수에 포함합니다. 선호 문제는 별도 투표로 판정합니다. 총 대기는 재시도 전 실패를 포함한 요청 시간의 합이며 로드 시간은 제외합니다. 재사용은 대기를, 재시도는 문제 수를 늘리지 않습니다. 전송 기록이나 시간이 누락되면 총 대기를 알 수 없음으로 표시합니다.", "厳密合格は過去の誤答を含み、未回答もルール問題の総数に含めます。好みの問題は投票で別に判定します。待ち時間は再試行前の失敗も含むリクエスト時間の合計で、読み込みを除きます。再利用で時間は増えず、再試行で問題は増えません。送信記録や時間が欠ける場合は合計を不明と表示します。")}</p>
    {!!issues.length && <details>
      <summary className="cursor-pointer text-amber-200">{t("查看 " + issues.length + " 条失败、重试、错答与待核实记录", "Failures, retries, wrong answers and unresolved cases · " + issues.length, "檢視 " + issues.length + " 筆失敗、重試、錯答與待核實記錄", "실패, 재시도, 오답 및 미확인 기록 · " + issues.length, "失敗、再試行、誤答と未確認の記録 · " + issues.length)}</summary>
      <ul className="mt-2 max-h-72 overflow-y-auto break-words text-sm">{issues}</ul>
    </details>}
  </div>;
}

export function UpgradeRetryFailures({ locale, detail, busy, onRetry, isEnglish=false, buttonRef }: {
  locale?: AppLocale;
  buttonRef?: React.Ref<HTMLButtonElement>;
  isEnglish?: boolean;
  detail: UpgradeDetail; busy: boolean; onRetry: (previousRunId: string) => void;
}) {
  const { t } = copy(isEnglish, locale);
  const { session } = detail;
  const scope = retryScope(detail);
  if (!scope?.count) return null;
  const unavailable = scope.blocked;
  return <div className="w-full rounded-xl border border-amber-200/30 p-3 text-sm">
    <button type="button" className="rounded-lg border border-amber-200/50 px-4 py-2 text-amber-100 disabled:opacity-50"
      ref={buttonRef} disabled={busy || unavailable} onClick={() => onRetry(scope.runId)}>{t("只重试 " + scope.count + " 次失败请求", "Retry failed requests only · " + scope.count, "只重試 " + scope.count + " 次失敗請求", "실패한 요청만 재시도 · " + scope.count, "失敗したリクエストのみ再試行 · " + scope.count)}</button>
    <p className="mt-2 text-slate-300">{unavailable
      ? t("旧答缺少可验证的模型或模板信息。请使用继续评测，重新生成缺少回执的样本。", "Model or template unverified. Resume evaluation to regenerate samples without receipts.", "舊答缺少可驗證的模型或模板資訊。請使用繼續評測，重新生成缺少回執的樣本。", "이전 답변에 모델 또는 템플릿 정보가 부족합니다. 평가를 계속하여 기록이 누락된 샘플을 다시 생성하세요.", "過去の回答のモデルまたはテンプレート情報を確認できません。評価を再開し、記録のないサンプルを再生成してください。")
      : t("只补已派发的失败项。答错、未派发和缺记录的题目保持原状。原判定和投票会单独保存，新报告需重新盲评。", "Only failed requests are retried. Incorrect, unsent and missing answers stay unchanged. Votes and decisions are archived separately. Review the new report again.", "只補已派發的失敗項。答錯、未派發和缺記錄的題目保持原狀。原判定和投票會單獨儲存，新報告需重新盲評。", "전송된 실패 항목만 다시 시도합니다. 오답, 미전송 및 기록 누락 문제는 유지합니다. 원래 판정과 투표는 따로 저장되며 새 보고서는 다시 익명 평가해야 합니다.", "送信して失敗した項目だけ再試行します。誤答、未送信、記録なしの問題は保持します。元の判定と投票は別に保存し、新しいレポートは再度匿名で評価します。")}
      {!unavailable && session.plan.input.budget.kind === "minutes" && <>{t(" 本次最多再用 " + session.plan.input.budget.minutes + " 分钟。", " Additional time limit (minutes) · " + session.plan.input.budget.minutes, " 本次最多再用 " + session.plan.input.budget.minutes + " 分鐘。", " 추가 제한 시간(분) · " + session.plan.input.budget.minutes, " 追加制限時間（分） · " + session.plan.input.budget.minutes)}</>}
    </p>
  </div>;
}
