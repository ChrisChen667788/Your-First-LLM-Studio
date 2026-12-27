"use client";
import { useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { useDeviceReportText } from "./device-report-copy";
import { recoverySummary, startupReview, windowEvidence, recoveryExport } from "./device-recovery";
import type { DeviceRow } from "./device-breakdown";
import type { Receipt } from "./device-receipt";
import pane from "./DeviceInsight.module.css";
import css from "./DeviceRecovery.module.css";

type Props = {
  report: Receipt;
  index: number;
  rows?: DeviceRow[][];
  choose?: (i: number) => void;
  jump?: (i: number) => void;
};
export function DeviceRecovery(props: Props) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  return (
    <details
      className={`analysis-pane ${css.panel} ${pane.pane}`}
      data-recovery=""
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        {props.report.stopped
          ? t(
              "中止位置与可复查结果",
              "Where the run stopped and what remains usable",
              "中止位置與可覆核結果",
              "중단 지점과 검토할 수 있는 결과",
              "中断箇所と確認できる結果",
            )
          : t(
              "窗口覆盖与首次等待",
              "Window coverage and initial wait",
              "視窗涵蓋與首次等候",
              "구간별 측정 및 첫 대기",
              "区間の計測状況と初回の待ち時間",
            )}
      </summary>
      {open && <Inspection {...props} />}
    </details>
  );
}

function Inspection({ report, index, rows, choose, jump }: Props) {
  const t = useInterfaceText();
  const { t: m } = useDeviceReportText();
  const { locale } = useLocale();
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const ms = (x: number | null) => (x == null ? "—" : format.format(x) + " ms");
  const s = recoverySummary(report);
  const c = startupReview(report, rows?.[0]);
  const selected = report.stages[index];
  const evidence = windowEvidence(selected);
  const p = selected?.pressureWindow;
  const body = JSON.stringify(recoveryExport(report), null, 2);
  const parts = [
    [m("成功"), s.totals.success, "var(--good)"],
    [
      t("派发后未成功", "Sent without success", "送出後未成功", "전송 후 미완료", "送信後に未完了"),
      s.totals.unsuccessful,
      "var(--warning)",
    ],
    [
      t("已开窗未派发", "Not sent in started windows", "已開窗未送出", "시작한 구간에서 미전송", "開始区間で未送信"),
      s.totals.unsent,
      "var(--blue)",
    ],
    [
      t("窗口未开始", "Windows not started", "視窗未開始", "시작 전 구간", "未開始区間"),
      s.totals.unopened,
      "color-mix(in srgb,var(--body) 45%,var(--paper))",
    ],
  ] as const;
  const status = {
    unopened: t("未开始", "Not started", "未開始", "시작 전", "未開始"),
    partial: t("中止", "Stopped", "中止", "중단", "中断"),
    complete: t("已完成", "Complete", "已完成", "완료", "完了"),
  };
  const reason = {
    unopened: t(
      "没有正式窗口。",
      "No measured window.",
      "沒有正式視窗。",
      "측정 구간이 없습니다.",
      "計測区間はありません。",
    ),
    partial: t(
      "中止窗口只复查单条请求，不计算性能分位数。",
      "For stopped windows, inspect individual requests only. Percentiles are withheld.",
      "中止視窗僅覆核個別請求，不計算效能百分位數。",
      "중단된 구간은 백분위수 없이 개별 요청만 검토합니다.",
      "中断区間では個別のリクエストのみを確認し、パーセンタイルは表示しません。",
    ),
    empty: t(
      "没有成功响应。",
      "No successful responses.",
      "沒有成功回應。",
      "성공한 응답 없음.",
      "成功した応答はありません。",
    ),
    unsourced: t(
      "缺少首字计时来源。",
      "First-text source missing.",
      "缺少首字計時來源。",
      "첫 글자 측정 출처 없음.",
      "初字の計測元が不明です。",
    ),
    "no-first": t(
      "没有实测首字。",
      "No measured first text.",
      "沒有實測首字。",
      "첫 글자 실측값 없음.",
      "初字の実測値なし。",
    ),
    "missing-first": t(
      "首字仅覆盖部分响应。",
      "First text covers only some responses.",
      "首字僅涵蓋部分回應。",
      "일부 응답의 첫 글자만 측정됨.",
      "初字は一部の応答でのみ計測。",
    ),
    underfilled: t(
      "实际并发未达目标。",
      "Requested concurrency was not reached.",
      "實際並行數未達目標。",
      "목표 동시성 미달.",
      "目標の同時数に達していません。",
    ),
    details: t(
      "导入本次逐题明细以核对首个正式请求。",
      "Import details from this run to inspect its first request.",
      "匯入本次逐題明細以檢查首個正式請求。",
      "첫 요청을 확인하려면 이번 실행의 세부 정보를 가져오세요.",
      "最初のリクエストを確認するには、この実行の明細を読み込んでください。",
    ),
    failed: t(
      "首个请求未成功，不用后续响应替代。",
      "The first request failed. Later responses cannot substitute for it.",
      "首個請求未成功，不以後續回應替代。",
      "첫 요청이 실패해 후속 응답으로 대체하지 않습니다.",
      "最初のリクエストが失敗したため、後続の応答で代用しません。",
    ),
    clock: t(
      "首个请求缺少可核对的首字计时。",
      "The first request lacks a verified first-text time.",
      "首個請求缺少可覆核的首字計時。",
      "첫 요청의 첫 글자 측정값 없음.",
      "最初のリクエストに有効な初字の計測値がありません。",
    ),
    tooFew: t(
      "后续请求没有同来源的首字计时。",
      "No later first-text measurements from the same source.",
      "後續請求沒有同來源的首字計時。",
      "같은 출처의 후속 측정값 없음.",
      "同じ計測元の後続データがありません。",
    ),
  };
  const residence = {
    resident: t("已驻留", "Resident", "已駐留", "상주 중", "常駐中"),
    "not-resident": t("未驻留", "Not resident", "未駐留", "비상주", "非常駐"),
    unavailable: t("服务不可见", "Service unavailable", "服務不可見", "서비스 확인 불가", "サービス確認不可"),
    unsupported: t("接口不支持", "Unsupported", "介面不支援", "미지원", "非対応"),
    "not-run": t("未执行", "Not run", "未執行", "미실행", "未実行"),
    "not-requested": t("未检查", "Not checked", "未檢查", "미확인", "未確認"),
    unknown: t("未知", "Unknown", "未知", "알 수 없음", "不明"),
  };
  function state(v: keyof typeof residence, identity: string) {
    return (
      residence[v] +
      (identity === "name"
        ? " · " + t("仅同名", "Name only", "僅同名", "이름만 일치", "名前のみ")
        : identity === "digest"
          ? " · " + t("摘要匹配", "Digest match", "摘要相符", "다이제스트 일치", "ダイジェスト一致")
          : "")
    );
  }
  const clock = (point: NonNullable<typeof p>["peak"]) =>
    point
      ? { normal: m("正常"), warning: m("警告"), critical: m("严重") }[point.level] + " · " + ms(point.atMs)
      : "—";
  const download = () => {
    const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "window-review.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };
  return (
    <div className={css.stack}>
      <div className={css.bar} aria-hidden="true">
        {parts.map(([label, count, color]) =>
          count > 0 ? <i key={label} style={{ flexGrow: count, backgroundColor: color }} /> : null,
        )}
      </div>
      <div className={pane.flex}>
        {parts.map(([label, count, color]) => (
          <span key={label}>
            <i className={css.key} style={{ backgroundColor: color }} />
            {label} <strong data-recovery-count="">{count}</strong>
          </span>
        ))}
      </div>
      <div className={pane.flex}>
        <p>
          {t("计划请求", "Planned requests", "計畫請求", "계획 요청", "予定リクエスト")} {s.planned} ·{" "}
          {t("最后完整窗", "Last complete window", "最後完整視窗", "마지막 완료 구간", "最後の完了区間")}{" "}
          {s.last < 0 ? "—" : "#" + (s.last + 1)}
        </p>
        {s.discrepancy !== 0 && (
          <p role="alert">
            {t("未核平的请求数", "Unreconciled requests", "未核對的請求數", "불일치 요청 수", "不一致件数")}{" "}
            {s.discrepancy}
          </p>
        )}
        {s.interrupted >= 0 && (
          <button className="analysis-action" type="button" data-stop-window="" onClick={() => jump?.(s.interrupted)}>
            {t("定位中止窗口", "Go to stopped window", "定位中止視窗", "중단 구간으로 이동", "中断区間へ")} #
            {s.interrupted + 1}
          </button>
        )}
      </div>
      {s.interrupted >= 0 && (
        <>
          <dl className={css.metrics}>
            <div>
              <dt>{t("中止时在途", "In flight at stop", "中止時在途", "중단 시 진행 중", "中断時に処理中")}</dt>
              <dd data-stop-inflight="">{s.inFlight ?? "—"}</dd>
            </div>
            <div>
              <dt>
                {t(
                  "客户端取消",
                  "Client cancellations",
                  "用戶端取消",
                  "클라이언트 취소",
                  "クライアント側のキャンセル",
                )}
              </dt>
              <dd>{s.cancelled}</dd>
            </div>
            <div>
              <dt>
                {t(
                  "服务端停止未确认",
                  "Server stop unconfirmed",
                  "伺服端停止未確認",
                  "서버 중단 미확인",
                  "サーバーの停止未確認",
                )}
              </dt>
              <dd>{s.unknownStop ?? "—"}</dd>
            </div>
          </dl>
          <p>
            {t(
              "仅统计中止窗口。横线表示未知。客户端取消不保证服务已停止。",
              "Stopped window only. A dash means unknown. Client cancellation does not confirm a server stop.",
              "只統計中止視窗。橫線表示未知。用戶端取消無法確認服務已停止。",
              "중단 구간만 집계합니다. 대시는 미확인이며 클라이언트 취소로 서버 중단을 확인할 수 없습니다.",
              "中断区間のみを集計します。横線は不明です。クライアント側のキャンセルではサーバーの停止は確認できません。",
            )}
          </p>
        </>
      )}
      <div className={css.list}>
        {s.slots.map(({ stage, window, level, rate, index: n }) => {
          const kind = !stage ? "unopened" : stage.incomplete ? "partial" : "complete";
          return (
            <button
              key={n}
              type="button"
              data-recovery-slot={n}
              disabled={!stage}
              data-state={kind}
              aria-pressed={!!stage && n === index}
              onClick={() => choose?.(n)}
            >
              <span>
                #{n + 1} · {rate == null ? m("目标并发 {0}", level) : m("目标每秒 {0} 次", rate)}
              </span>
              <span>
                {m("第 {0} 窗", window)} · {status[kind]}
              </span>
            </button>
          );
        })}
      </div>
      {selected && (
        <div role="status" className={css.stack}>
          <h3 className={css.heading}>
            #{index + 1} ·{" "}
            {t(
              "本窗可复查项",
              "Available for this window",
              "本視窗可覆核項目",
              "이 구간에서 확인 가능",
              "この区間で確認できる内容",
            )}
          </h3>
          {evidence.state === "complete" && (
            <dl className={css.metrics} data-window-evidence="">
              <div>
                <dt>{m("按时且正确")}</dt>
                <dd>
                  {evidence.quality.onTime} / {evidence.quality.planned}
                </dd>
              </div>
              <div>
                <dt>
                  {m("首字 P50")} · {evidence.first.count}/{selected.succeeded}
                </dt>
                <dd>{ms(evidence.first.median)}</dd>
              </div>
              <div>
                <dt>
                  {m("总耗时 P50")} · {evidence.elapsed.count}/{selected.succeeded}
                </dt>
                <dd>{ms(evidence.elapsed.median)}</dd>
              </div>
            </dl>
          )}
          {evidence.reasons.map((v) => (
            <p className={css.notice} key={v}>
              {reason[v]}
            </p>
          ))}
          {p && (
            <>
              <p>
                {t(
                  "压力读数 · 相对本窗开始",
                  "Pressure · From window start",
                  "壓力讀數 · 相對本視窗開始",
                  "압력 · 구간 시작부터",
                  "圧力 · 区間開始から",
                )}{" "}
                · n={p.readings} · {t("缺测区间", "Gaps", "缺測區間", "누락 구간", "欠測区間")} {p.missingIntervals}
              </p>
              <dl className={css.metrics}>
                {(
                  [
                    [t("首次", "First", "首次", "첫 측정", "最初"), p.first],
                    [t("最高", "Peak", "最高", "최고", "最大"), p.peak],
                    [t("最后", "Last", "最後", "마지막", "最後"), p.last],
                  ] as const
                ).map(([label, point]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{clock(point)}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          {!p && (
            <p>
              {t(
                "没有逐窗压力记录，不能用全程峰值推断本窗。",
                "No pressure readings for this window. The run peak cannot identify it.",
                "沒有逐窗壓力記錄，無法用全程峰值推斷本視窗。",
                "구간별 압력 기록이 없어 전체 최고값으로 추정하지 않습니다.",
                "区間の圧力記録がなく、実行全体のピークからは推定できません。",
              )}
            </p>
          )}
        </div>
      )}
      <details className={css.section} data-startup-review="">
        <summary>
          {t(
            "预热前后与首个正式请求",
            "Residency and first measured request",
            "預熱前後與首個正式請求",
            "예열 전후 및 첫 측정 요청",
            "ウォームアップ前後と最初の計測",
          )}
        </summary>
        <dl className={css.metrics}>
          <div>
            <dt>{m("预热总耗时")}</dt>
            <dd>{ms(c.wait)}</dd>
          </div>
          <div>
            <dt>
              {t(
                "服务报告加载时间",
                "Reported load time",
                "服務回報載入時間",
                "서비스 보고 로드 시간",
                "サービス報告の読込時間",
              )}
            </dt>
            <dd>{ms(c.load)}</dd>
          </div>
          <div>
            <dt>{t("预热前", "Before warm-up", "預熱前", "예열 전", "予熱前")}</dt>
            <dd>{state(c.before, c.beforeIdentity)}</dd>
          </div>
          <div>
            <dt>{t("预热后", "After warm-up", "預熱後", "예열 후", "予熱後")}</dt>
            <dd>{state(c.after, c.afterIdentity)}</dd>
          </div>
        </dl>
        <p>
          {t(
            "其他驻留模型数变化",
            "Change in other resident models",
            "其他駐留模型數變化",
            "다른 상주 모델 수 변화",
            "他の常駐モデル数の変化",
          )}{" "}
          {c.otherModelsDelta ?? "—"}
        </p>
        <p>
          {t(
            "使用第一窗，不随上方选择变化。首字从计划时刻计时，后续请求只取同一实测来源。",
            "Window 1, independent of selection. First text is measured from scheduled arrival. Later requests must use the same measurement source.",
            "使用第一窗，不隨上方選擇變化。首字從計畫時刻計時，後續請求只取同一實測來源。",
            "선택과 무관하게 첫 구간을 사용합니다. 첫 글자는 예정 시점부터 측정하고 같은 출처만 비교합니다.",
            "上の選択によらず第1区間を使用します。初字は予定時刻から測り、同じ計測元のみ比較します。",
          )}
        </p>
        {c.reason ? (
          <p className={css.notice}>{reason[c.reason]}</p>
        ) : (
          <dl className={css.metrics} data-startup-delta="">
            <div>
              <dt>{t("首个请求", "First request", "首個請求", "첫 요청", "最初のリクエスト")}</dt>
              <dd>{ms(c.first)}</dd>
            </div>
            <div>
              <dt>
                {t("后续", "Later", "後續", "후속", "後続")} P50 · {c.valid}/{c.rest}
              </dt>
              <dd>{ms(c.other)}</dd>
            </div>
            <div>
              <dt>{t("首个减后续", "First minus later", "首個減後續", "처음 − 후속", "最初 − 後続")}</dt>
              <dd>{ms(c.difference)}</dd>
            </div>
          </dl>
        )}
        {c.observed > 0 && (
          <p>
            {t("输入长度", "Input length", "輸入長度", "입력 길이", "入力長")} ·{" "}
            {c.input === "different"
              ? t("有变化", "Varies", "有變化", "다름", "変化あり")
              : c.input === "equal"
                ? t("相同", "Same", "相同", "같음", "同じ")
                : residence.unknown}{" "}
            ·{" "}
            {t(
              "可核对缓存的请求",
              "Known cache counts",
              "可核對快取的請求",
              "캐시 수 확인 가능",
              "キャッシュ数が判明",
            )}{" "}
            {c.known}/{c.observed} · {t("命中", "Hits", "命中", "적중", "ヒット")} {c.known ? c.hits : "—"}
          </p>
        )}
        <p>
          {t(
            "输入、缓存和排队都会改变等待时间。仅凭耗时不能判定冷启动。",
            "Input, caching and queuing affect wait time. Timing alone cannot establish a cold start.",
            "輸入、快取和排隊都會改變等候時間。僅憑耗時無法判定冷啟動。",
            "입력, 캐시, 대기가 시간에 영향을 줍니다. 시간만으로 콜드 스타트를 판단할 수 없습니다.",
            "入力、キャッシュ、待ち行列も影響するため、時間だけでコールドスタートとは判定できません。",
          )}
        </p>
      </details>
      <details className={css.section} data-review-share="">
        <summary>
          {t(
            "查看可分享的复查清单",
            "Preview review checklist",
            "檢視可分享的覆核清單",
            "공유할 검토 목록 미리보기",
            "確認項目の共有プレビュー",
          )}
        </summary>
        <pre>{body}</pre>
        <button className="analysis-action" type="button" onClick={download}>
          {t("下载清单", "Download checklist", "下載清單", "목록 다운로드", "一覧を保存")} · JSON
        </button>
      </details>
    </div>
  );
}
