"use client";
import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { ClientReadings, ms } from "./PortableClientClock";
import { analyzeWait, waitSummary, type WaitTotals } from "./portable-wait";
import { waitText } from "./portable-wait-text";
import type { TimedAttempt } from "./portable-wait-binding";
import type { Scope } from "./portable-scope";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

import { waitChoices as choices } from "./capture-limits";
import { CaptureLimits, CapturePauses, PauseReview } from "./CapturePauses";
const action = "analysis-action";
const range = (p: WaitTotals, n = p.total) => {
  if (!n) return "—";
  const upper = p.upper + n - p.total;
  return (p.lower === upper ? String(p.lower) : p.lower + "–" + upper) + " / " + n;
};

export function PortableWaitReport({
  runs,
  active,
  update,
}: {
  runs: TimedAttempt[];
  active: Scope;
  update: (v: TimedAttempt[]) => void;
}) {
  const t = useInterfaceText(),
    c = waitText(t);
  const [first, limitFirst] = useState(2000),
    [end, limitEnd] = useState(10000),
    [pause, limitPause] = useState(1000);
  const attempts = useMemo(() => new Map(runs.map((r) => [r.request, r])), [runs]);
  const report = useMemo(() => analyzeWait(runs, first, end), [runs, first, end]);
  const [failed, feedback] = useState(false);
  const [confirm, check] = useState<TimedAttempt[]>();
  const status = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(status);
  const onTime = t("按时可用", "Usable on time", "按時可用", "기한 내 사용 가능", "期限内に合格");
  const outcome = {
    yes: onTime,
    no: t("未达标", "Missed", "未達標", "미달", "未達"),
    unknown: t("时间待核", "Timing unknown", "時間待核", "시간 미확인", "時間未確認"),
  };
  const hints = {
    logs: t(
      "先补齐日志或核对时钟",
      "Check logs and clocks first",
      "先補齊記錄或核對時鐘",
      "먼저 로그와 시계를 확인하세요",
      "先にログと時計を確認",
    ),
    retry: t("可单题复测", "Retry this task", "可單題複測", "이 문항만 재실행 가능", "この設問を再テスト"),
    none: "",
  };
  const slow = t(
    "超时且失败的必答题",
    "Slow failed requirement",
    "逾時且失敗的必答題",
    "시간 초과로 실패한 필수 문항",
    "必須設問で失敗し期限超過",
  );
  const label = t("等待与重试", "Waits and retries", "等待與重試", "대기 및 재시도", "待ち時間と再試行");
  const options = choices.map((n) => (
    <option value={n} key={n}>
      {ms(n)}
    </option>
  ));
  const count = t("已计时", "Timed", "已計時", "측정 완료", "計測済み");
  const slowest = report.slowest;
  const remove = t("移除本次计时", "Remove this timing", "移除此筆計時", "이 시간 기록 삭제", "この計測を削除");
  const summary = waitSummary(report, active);
  return (
    <div data-wait="">
      <div className={css.title} ref={status} role="status" tabIndex={-1} data-wait-count="">
        <strong>
          {label} · {runs.length}
        </strong>
      </div>
      {!!runs.length && (
        <>
          <p className={css.note}>
            {t(
              "仅在当前补测面板试算。先见到正文，再收到通过个人规则的完整原答，两项都须按时。更改上限不会改分。",
              "For this open retest only. Both first text and a complete passing answer must meet their deadlines. Scores stay unchanged.",
              "僅在目前補測面板試算。首段正文與符合個人規則的完整原答都須按時。變更上限不改分。",
              "현재 재검사에서 첫 본문과 통과한 전체 원문이 각각 기한 내 도착해야 합니다. 점수는 바뀌지 않습니다.",
              "現在の再テスト内で試算します。本文開始と合格した原文の受信がともに期限内であることが条件です。点数は変わりません。",
            )}
          </p>
          <div className={css.sourceGrid}>
            <label>
              {t("首字上限", "First text limit", "首字上限", "첫 본문 기한", "本文開始の期限")}
              <select data-wait-first="" value={first} onChange={(e) => limitFirst(+e.target.value)}>
                {options}
              </select>
            </label>
            <label>
              {t("完成上限", "Completion limit", "完成上限", "완료 기한", "完了の期限")}
              <select data-wait-end="" value={end} onChange={(e) => limitEnd(+e.target.value)}>
                {options}
              </select>
            </label>
            <label>
              {t("正文间隔上限", "Text gap limit", "正文間隔上限", "본문 간격 한도", "本文の間隔上限")}
              <select data-wait-pause="" value={pause} onChange={(e) => limitPause(+e.target.value)}>
                {options}
              </select>
            </label>
          </div>
          <CaptureLimits
            values={[first, end, pause]}
            restore={([a, b, c]) => {
              limitFirst(a);
              limitEnd(b);
              limitPause(c);
            }}
          />
          <PauseReview runs={runs} first={first} pause={pause} />
          <div className={css.sourceGrid} aria-live="polite">
            {(["A", "B"] as const).map((side) => {
              const stats = report[side],
                n = active[side].length;
              return (
                n > 0 && (
                  <div className={css.tile} key={side}>
                    {side} · {onTime}
                    <strong data-wait-range={side}>{range(stats, n)}</strong>
                    <div className={css.waitFacts}>
                      {[
                        [count, stats.total + " / " + n],
                        [c.usable, stats.passed],
                        [c.fixed, stats.repaired],
                        [c.cache.fresh, stats.fresh],
                        [c.cache.hit, stats.hit],
                        [c.cache.unknown, stats.unknown],
                        [c.status.blocked, stats.preflight],
                      ].map(([name, value]) => (
                        <span key={name}>
                          {name} <b>{value}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                )
              );
            })}
          </div>
          <p>
            {t(
              "分母含所选范围内的失败和超时。缺少计时的题按全部未达标至全部达标给出范围。",
              "The scope includes failures and timeouts. Missing timings bound the range from all missed to all on time.",
              "分母含所選範圍的失敗和逾時。缺少計時的題以全未達標至全達標呈現。",
              "실패와 시간 초과를 포함합니다. 측정값이 없는 문항은 모두 미달인 경우부터 모두 충족인 경우까지 표시합니다.",
              "失敗と時間切れも含みます。未計測分は全件未達から全件達成までの幅で示します。",
            )}
          </p>
          <p data-wait-pairs="">
            {t(
              "同题、同输入档位的新运行配对",
              "Fresh pairs in the same input band",
              "同題、同輸入級距的新執行配對",
              "같은 문항과 입력 구간의 새 실행 쌍",
              "同じ設問・入力帯の新規実行ペア",
            )}{" "}
            · {report.pairs}
            {report.delta != null && (
              <>
                {" "}
                ·{" "}
                {t(
                  "平均可用时间差",
                  "Mean usable time difference",
                  "平均可用時間差",
                  "평균 사용 가능 시간 차",
                  "合格までの平均時間差",
                )}{" "}
                (B − A) {ms(report.delta)}
              </>
            )}
          </p>
          {slowest && (
            <details className={css.panel} data-wait-exclude="">
              <summary>
                {t(
                  "试算移除最慢题",
                  "What if the slowest task were removed?",
                  "試算移除最慢題",
                  "가장 느린 문항 제외 시",
                  "最も遅い設問を除くと",
                )}{" "}
                · #{slowest.line}
              </summary>
              {(["A", "B"] as const).map(
                (side) =>
                  active[side].length > 0 && (
                    <p key={side}>
                      {side} · {count} {report[side].total} → {slowest[side].total} · {onTime}{" "}
                      {range(slowest[side], active[side].filter((line) => line !== slowest.line).length)}
                    </p>
                  ),
              )}
            </details>
          )}
          {report.rows.map((row) => (
            <details key={row.side + row.line} data-wait-row={row.side + row.line} className={css.panel}>
              <summary>
                {row.side} · #{row.line} · {outcome[row.onTime]} · {ms(row.usable)}{" "}
                {row.slowCritical && " · " + slow}
                {row.action !== "none" && " · " + hints[row.action]}
              </summary>
              {row.conflict ? (
                <p>
                  {t(
                    "时钟或标识不一致，无法合计。",
                    "Clock or ID mismatch. No combined time.",
                    "時鐘或識別碼不一致，無法合計。",
                    "시계 또는 ID가 달라 합산할 수 없습니다.",
                    "時計または ID が一致しないため集計できません。",
                  )}
                </p>
              ) : (
                <>
                  <p>
                    {c.text} {ms(row.first)} ·{" "}
                    {row.firstUsable != null && row.firstUsable !== row.first && (
                      <>
                        {t(
                          "首份合格原答的首字",
                          "First text of first pass",
                          "首份合格原答的首字",
                          "첫 통과 답변의 본문 시작",
                          "最初に合格した回答の本文開始",
                        )}{" "}
                        {ms(row.firstUsable)} ·{" "}
                      </>
                    )}
                    {c.usable} {ms(row.usable)}
                    {row.runs.some((v) => v.repaired) && (
                      <>
                        {" "}
                        · {c.fixed} {ms(row.repaired)}
                      </>
                    )}
                  </p>
                  <p>
                    {t(
                      "合并重叠后的等待",
                      "Wait excluding overlap",
                      "合併重疊後的等待",
                      "중복을 뺀 대기",
                      "重複を除いた待機",
                    )}{" "}
                    {ms(row.active)} · {t("失败等待", "Failed waits", "失敗等待", "실패 대기", "失敗時の待機")}{" "}
                    {ms(row.failed)}
                    {row.manual != null && (
                      <>
                        {" "}
                        · {c.manual} {ms(row.manual)}
                      </>
                    )}
                  </p>
                </>
              )}
              {row.runs.map((v, i) => {
                const entry = attempts.get(v.request)!;
                return (
                  <details key={entry.request} className={css.card} data-wait-run={i}>
                    <summary>
                      #{i + 1} · {c.status[entry.status]} ·{" "}
                      {ms(entry.ended == null ? null : entry.ended - entry.started)}
                    </summary>
                    <p>
                      <bdi>{entry.request}</bdi> · <bdi>{entry.clock}</bdi>
                    </p>
                    <ClientReadings run={entry} />
                    <CapturePauses key={entry.digest} run={entry} first={first} pause={pause} />
                    <button
                      type="button"
                      className={action}
                      data-wait-remove=""
                      onClick={() => {
                        update(runs.filter((x) => x !== entry));
                        focus();
                      }}
                    >
                      {remove}
                    </button>
                  </details>
                );
              })}
            </details>
          ))}
          <details className={css.panel} data-wait-share="">
            <summary>{t("只分享计数", "Share counts only", "只分享計數", "집계만 공유", "集計のみ共有")}</summary>
            <pre dir="ltr">{summary}</pre>
            <button
              type="button"
              className={action}
              data-wait-save=""
              onClick={() => {
                try {
                  saveLocal(summary, "wait-counts.json");
                  feedback(false);
                } catch {
                  feedback(true);
                }
              }}
            >
              {t("下载摘要", "Download summary", "下載摘要", "요약 다운로드", "概要を保存")}
            </button>
            {failed && (
              <p role="alert">
                {t(
                  "保存失败，请重试。",
                  "Could not save. Try again.",
                  "儲存失敗，請重試。",
                  "저장하지 못했습니다. 다시 시도하세요.",
                  "保存できません。もう一度お試しください。",
                )}
              </p>
            )}
          </details>
          <label className={css.confirm}>
            <input
              data-wait-check=""
              type="checkbox"
              checked={confirm === runs}
              onChange={(e) => check(e.target.checked ? runs : undefined)}
            />
            {t(
              "仅清空分析中的计时，保留答卷。",
              "Clear analyzed timings only. Keep answers.",
              "僅清除分析中的計時，保留答卷。",
              "분석 시간만 삭제하고 답안은 유지합니다.",
              "分析中の計測だけを消去し、解答は残します。",
            )}
          </label>
          <button
            type="button"
            className={action}
            data-wait-clear=""
            disabled={confirm !== runs}
            onClick={() => {
              update([]);
              check(undefined);
              focus();
            }}
          >
            {t("清空计时", "Clear timings", "清除計時", "시간 기록 지우기", "計測を消去")}
          </button>
        </>
      )}
    </div>
  );
}
