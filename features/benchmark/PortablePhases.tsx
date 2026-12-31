"use client";
import { useId, useMemo, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import type { AttemptEvent } from "./portable-attempts";
import { phaseAnalysis, nextGeneration } from "./portable-phases";
import css from "./PortableReview.module.css";

function range(value: ReturnType<typeof nextGeneration>) {
  if (!value) return "—";
  return (value.minMs === value.maxMs ? value.minMs : value.minMs + "–" + value.maxMs) + " ms × " + value.count;
}

export function PortablePhases({ events }: { events: readonly AttemptEvent[] }) {
  const t = useInterfaceText();
  const [preview, setPreview] = useState<string>();
  const [result, setResult] = useState<{ raw: string; saved: boolean }>();
  const content = useId();
  const { samples, overview, raw } = useMemo(() => phaseAnalysis(events), [events]);
  const names = {
    preflight: t("预检", "Preflight", "預檢", "사전 점검", "事前確認"),
    operator: t("等待操作", "Operator wait", "等待操作", "조작 대기", "操作待ち"),
    load: t("加载模型", "Model load", "載入模型", "모델 로딩", "モデル読み込み"),
    generation: t("生成", "Generation", "生成", "생성", "生成"),
    saved: t("已保存", "Saved", "已儲存", "저장됨", "保存済み"),
    failed: t("失败或被阻止", "Failed or blocked", "失敗或已攔截", "실패 또는 차단", "失敗・停止"),
    open: t("未结束", "Unresolved", "未結束", "미완료", "未確定"),
    conflict: t("有争议", "Disputed", "有爭議", "충돌", "不一致"),
  };
  return (
    <details data-attempt-phases="" className={css.panel}>
      <summary>
        {t(
          "等待时间与阶段记录",
          "Wait time and stage coverage",
          "等待時間與階段記錄",
          "대기 시간 및 단계 기록",
          "待ち時間と段階別記録",
        )}
      </summary>
      {!events.length ? (
        <p>
          {t(
            "打开含阶段耗时的尝试记录。",
            "Open attempt records with stage timings.",
            "開啟包含階段耗時的嘗試記錄。",
            "단계별 시간이 담긴 시도 기록을 여세요.",
            "段階別の時間を含む試行記録を開いてください。",
          )}
        </p>
      ) : (
        <>
          <p className={css.note}>
            {t(
              "各阶段显示范围和样本数。缺失或矛盾的耗时记为未知。只合并同一来源与时钟的重叠区间。",
              "Each stage shows a range and sample count. Missing or inconsistent timings stay unknown. Intervals merge only within one source and clock.",
              "各階段顯示範圍及樣本數。缺少或矛盾的時間為未知。僅合併同來源、同時鐘的重疊區間。",
              "단계별 범위와 표본 수입니다. 누락·충돌한 시간은 알 수 없습니다. 출처와 시계가 같은 구간만 병합합니다.",
              "段階別の範囲と件数を表示します。欠損や矛盾は不明とし、同じ出所・時計の重複区間のみ統合します。",
            )}
          </p>
          <p>
            {names.saved} {overview.saved} · {names.failed} {overview.failed} · {names.open} {overview.open} ·{" "}
            {names.conflict} {overview.conflicts}
          </p>
          <p>
            {t(
              "缺少尝试编号的记录",
              "Records without attempt ID",
              "缺少嘗試編號的記錄",
              "시도 ID 없는 기록",
              "試行 ID のない記録",
            )}{" "}
            {overview.anonymous}
          </p>
          <div className={css.scores}>
            {overview.phases.map((row) => (
              <div key={row.key} className={css.tile} data-attempt-duration={row.key}>
                <b>{names[row.key]}</b>
                {(["saved", "failed", "open"] as const).map((status) => (
                  <div key={status}>
                    {names[status]} · {range(row[status])}
                  </div>
                ))}
              </div>
            ))}
          </div>
          <p data-attempt-coverage="">
            {t(
              "有时间区间的尝试",
              "Timed attempts",
              "有時間區間的嘗試",
              "시간 구간이 있는 시도",
              "区間を記録した試行",
            )}{" "}
            {overview.timed} / {overview.samples} ·{" "}
            {t("其中重叠", "Overlapping", "其中重疊", "중복 구간", "うち重複")} {overview.overlapping}
          </p>
          <p>
            {t("区间覆盖时间", "Time covered", "區間涵蓋時間", "구간 소요 시간", "区間の合計時間")} ·{" "}
            {overview.clocks > 1
              ? t(
                  "时钟不同，未合计",
                  "Different clocks, no total",
                  "時鐘不同，未加總",
                  "시계가 달라 합산 불가",
                  "時計が異なるため合計なし",
                )
              : overview.coveredMs === null
                ? "—"
                : overview.coveredMs + " ms"}
          </p>
          {!!samples.length && (
            <details>
              <summary>
                {t(
                  "逐次核对与单题复测参考",
                  "Review attempts and single-request estimates",
                  "逐次核對與單題複測參考",
                  "시도별 검토와 단일 재시험 예상 시간",
                  "試行別の確認と再試行の目安",
                )}
              </summary>
              <p>
                {t(
                  "参考值只含同侧、相同配置和输入档位下，已保存且未观察到重叠的生成时间。",
                  "Estimates use saved, non-overlapping generation times on the same side, configuration and input band.",
                  "參考值只含同側、相同設定及輸入區間下，已儲存且未觀察到重疊的生成時間。",
                  "같은 측면, 설정 및 입력 구간에서 중복이 관찰되지 않은 저장된 생성 시간만 참조합니다.",
                  "同じ側・設定・入力範囲のうち、重複が観測されず保存された生成時間のみ参照します。",
                )}
              </p>
              {samples.map((s, i) => {
                const estimate = nextGeneration(samples, s);
                return (
                  <div className={css.card} data-attempt-cost={s.result} key={i}>
                    <b>
                      {s.event.side} · #{s.event.line} · <bdi>{s.event.attempt}</bdi> · {names[s.result]}
                    </b>
                    <p>
                      {overview.phases.map(({ key }) => (
                        <span key={key}>
                          {names[key]} {s.durations[key] === undefined ? "—" : s.durations[key] + " ms"}{" "}
                        </span>
                      ))}
                    </p>
                    {s.result !== "conflict" && (
                      <p>
                        {t("若复测", "If retried", "若複測", "재시도 시", "再試行時")} ·{" "}
                        {t("1 个请求", "1 request", "1 個請求", "요청 1건", "1 件")}
                        {estimate && " · " + range(estimate)}
                      </p>
                    )}
                  </div>
                );
              })}
            </details>
          )}
          <button
            type="button"
            className="analysis-action"
            aria-expanded={preview === raw}
            aria-controls={content}
            data-phases-preview=""
            onClick={() => setPreview(preview === raw ? undefined : raw)}
          >
            {t("预览阶段摘要", "Preview stage summary", "預覽階段摘要", "단계 요약 미리 보기", "段階別の概要を確認")}
          </button>
          <div hidden={preview !== raw} id={content}>
            {preview === raw && (
              <>
                <pre dir="ltr" data-phases-content="">
                  {raw}
                </pre>
                <button
                  type="button"
                  className="analysis-action"
                  data-phases-save=""
                  onClick={() => {
                    try {
                      saveLocal(raw, "stage-coverage.json");
                      setResult({ raw, saved: true });
                    } catch {
                      setResult({ raw, saved: false });
                    }
                  }}
                >
                  {t("下载此摘要", "Download this summary", "下載此摘要", "요약 다운로드", "この概要を保存")}
                </button>
                {result?.raw === raw && (
                  <p role={result.saved ? "status" : "alert"}>
                    {result.saved
                      ? t(
                          "已请求下载",
                          "Download requested",
                          "已請求下載",
                          "다운로드 요청됨",
                          "ダウンロードを要求しました",
                        )
                      : t("无法保存", "Save failed", "無法儲存", "저장 실패", "保存できませんでした")}
                  </p>
                )}
              </>
            )}
          </div>
        </>
      )}
    </details>
  );
}
