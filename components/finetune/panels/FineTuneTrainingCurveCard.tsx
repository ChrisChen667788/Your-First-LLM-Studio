"use client";

import { metricLabel } from "@/features/finetune/report-copy";
import { trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import { useId, useMemo } from "react";
import { PanelFocus } from "@/components/layout/PanelFocus";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { AgentFineTuneJob } from "@/lib/agent/types";
import { buildTrainingChart, getFineTuneOverlayJobs } from "@/features/finetune/training-curve-model";
import type {
  TrainingChartHoverState,
  TrainingChartRangePreset,
  TrainingChartSmoothingMode,
} from "@/features/finetune/ui-cache-state";

type FineTuneTrainingCurveCardProps = {
  job: AgentFineTuneJob;
  jobs: AgentFineTuneJob[];
  text: Record<string, string>;
  isEnglish: boolean;
  chartRange: TrainingChartRangePreset;
  smoothingMode: TrainingChartSmoothingMode;
  selectedOverlayJobIds?: string[];
  hoverPoint: TrainingChartHoverState;
  formatNumber: (value?: number | null, digits?: number) => string;
  onChartRangeChange: (range: TrainingChartRangePreset) => void;
  onSmoothingModeChange: (mode: TrainingChartSmoothingMode) => void;
  onToggleOverlayJob: (jobId: string, defaults: string[]) => void;
  onHoverPointChange: (point: TrainingChartHoverState) => void;
};

const TRAINING_CHART_RANGE_PRESETS: TrainingChartRangePreset[] = ["all", "first-300", "last-300", "last-100"];

function formatRatio(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${value.toFixed(value > 0 && value < 0.1 ? 4 : 2)}×`;
}



export function FineTuneTrainingCurveCard({
  job,
  jobs,
  text,
  chartRange,
  smoothingMode,
  selectedOverlayJobIds,
  hoverPoint,
  formatNumber,
  onChartRangeChange,
  onSmoothingModeChange,
  onToggleOverlayJob,
  onHoverPointChange,
}: FineTuneTrainingCurveCardProps) {
  const t = useTrainingText();
  const hintId = useId();
  const overlayCandidates = useMemo(() => getFineTuneOverlayJobs(job, jobs), [job, jobs]);
  const selectedOverlayJobs = useMemo(
    () =>
      selectedOverlayJobIds
        ? overlayCandidates.filter((candidate) => selectedOverlayJobIds.includes(candidate.id))
        : overlayCandidates,
    [selectedOverlayJobIds, overlayCandidates],
  );
  const chart = useMemo(
    () => buildTrainingChart(job, chartRange, selectedOverlayJobs, smoothingMode),
    [job, chartRange, selectedOverlayJobs, smoothingMode],
  );
  const points = useMemo(
    () => (chart ? [...chart.trainPoints, ...chart.validPoints].sort((a, b) => a.step - b.step) : []),
    [chart],
  );
  if (!chart) return null;
  const activeIndex = hoverPoint
    ? points.findIndex((p) => p.step === hoverPoint.step && p.split === hoverPoint.split)
    : -1;
  const index = activeIndex < 0 ? points.length - 1 : activeIndex;
  const current = points[index];
  const formatStep = (step: number) => (t("第 " + step + " 步", "Step " + step, "第 " + step + " 步", step + "스텝", "ステップ " + step));
  const selectedLabel =
    (current.split === "train" ? text.chartSplitTrain : text.chartSplitValid) +
    " · " +
    formatStep(current.step) +
    " · " +
    formatNumber(current.rawLoss, 4) +
    " / " +
    formatRatio(current.normalizedLoss);
  const xPos = (x: number) => ((x - chart.plot.left) / chart.plotWidth) * 100 + "%";
  const yPos = (y: number) => ((y - chart.plot.top) / chart.plotHeight) * 100 + "%";
  const viewBox = [chart.plot.left, chart.plot.top, chart.plotWidth, chart.plotHeight].join(" ");
  const metrics = [
    { label: text.chartSplitTrain, kind: "train", first: chart.firstTrain, last: chart.latestTrain },
    { label: text.chartSplitValid, kind: "valid", first: chart.firstValid, last: chart.latestValid },
  ];
  const ticks = chart.xTicks;
  function selectIndex(next: number) {
    const point = points[Math.max(0, Math.min(points.length - 1, next))];
    if (point !== hoverPoint) onHoverPointChange(point);
  }
  // Use the rendered bounds rather than SVG units so touch and pointer hit testing
  // follow the curve even when the plot changes aspect ratio.
  function sampleAt(event: React.PointerEvent<HTMLDivElement>) {
    if (!chart) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    let distance = Infinity,
      nearest = 0;
    points.forEach((point, i) => {
      const dx = event.clientX - bounds.left - ((point.x - chart.plot.left) / chart.plotWidth) * bounds.width;
      const dy = event.clientY - bounds.top - ((point.y - chart.plot.top) / chart.plotHeight) * bounds.height;
      const d = dx * dx + dy * dy;
      if (d < distance) {
        nearest = i;
        distance = d;
      }
    });
    selectIndex(nearest);
  }
  const overlayRows = [
    {
      id: job.id,
      label: text.currentRun,
      status: job.status,
      latestStep: chart.visibleEndStep,
      train: chart.latestTrain,
      valid: chart.latestValid,
      current: true,
    },
    ...chart.overlaySeries.slice(0, 4).map((series) => ({
      id: series.jobId,
      label: series.label,
      status: series.status,
      latestStep: series.latestStep,
      train: series.latestTrain,
      valid: series.latestValid,
      current: false,
    })),
  ];
  const exportChartEvidence = () => {
    const payload = {
      kind: "first-llm-studio-finetune-chart-evidence",
      exportedAt: new Date().toISOString(),
      jobId: job.id,
      adapterName: job.adapterName,
      range: chartRange,
      smoothingMode,
      visibleWindow: {
        startStep: chart.visibleStartStep,
        endStep: chart.visibleEndStep,
      },
      bestCheckpoint: job.bestCheckpoint || null,
      checkpointEvents: job.checkpointEvents || [],
      overlayJobIds: selectedOverlayJobs.map((entry) => entry.id),
      curve: job.curve || [],
    };
    const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${job.id}-chart-evidence.json`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <section data-finetune-training-curve={job.id} className="loss-chart">
      <header className="loss-title">
        <h3>
          <StudioIcon name="device" />
          {text.trainingCurve}
        </h3>
        <span>
          {text.chartWindow} · {chart.visibleStartStep} – {chart.visibleEndStep}
        </span>
        <button type="button" onClick={exportChartEvidence} className="mw-action">
          <StudioIcon name="restore" size={15} />
          {t("导出图表证据", "Export chart evidence", "匯出圖表證據", "차트 기록 내보내기", "グラフの記録を出力")}
        </button>
          <PanelFocus panel=".loss-chart" title={text.trainingCurve} />
      </header>
      <div className="loss-options">
        <div className="loss-choice" role="group" aria-label={text.chartRange}>
          {TRAINING_CHART_RANGE_PRESETS.map((range) => (
            <button
              type="button"
              key={range}
              onClick={() => onChartRangeChange(range)}
              aria-pressed={chartRange === range}
            >
              {({all: text.chartRangeAll, "first-300": text.chartRangeFirst300, "last-300": text.chartRangeLast300, "last-100": text.chartRangeLast100})[range]}
            </button>
          ))}
        </div>
        <div className="loss-choice" role="group" aria-label={t("趋势", "Trend", "趨勢", "추세", "傾向")}>
          {(["raw", "smooth-5"] as const).map((mode) => (
            <button
              type="button"
              key={mode}
              onClick={() => onSmoothingModeChange(mode)}
              aria-pressed={smoothingMode === mode}
            >
              {mode === "raw" ? (t("原始", "Raw", "原始", "원본", "元の値")) : t("平滑 5", "Smooth 5", "平滑 5", "이동 평균 5", "移動平均 5")}
            </button>
          ))}
        </div>
      </div>
      {overlayCandidates.length > 0 && (
        <div className="loss-options">
          <span>{t("叠加历史任务", "Compare runs", "疊加歷史任務", "이전 작업 겹쳐 보기", "過去のジョブを重ねる")}</span>
          {overlayCandidates.map((candidate) => (
            <label key={candidate.id} title={candidate.id}>
              <input
                type="checkbox"
                checked={selectedOverlayJobs.includes(candidate)}
                onChange={() =>
                  onToggleOverlayJob(
                    candidate.id,
                    overlayCandidates.map((entry) => entry.id),
                  )
                }
              />
              {candidate.adapterName || candidate.id}
            </label>
          ))}
        </div>
      )}
      <div className="loss-metrics">
        {metrics.map((m) => (
          <div key={m.kind} data-series={m.kind}>
            <span>
              <i />
              {m.label} Loss
            </span>
            <strong>{formatNumber(m.last?.rawLoss, 4)}</strong>
            {m.first && m.last && (
              <small>
                {formatNumber(m.first.rawLoss, 4)} → {formatNumber(m.last.rawLoss, 4)}
              </small>
            )}
          </div>
        ))}
        <div data-series="best">
          <span>
            <i />
            {t("最佳检查点", "Best checkpoint", "最佳檢查點", "최적 체크포인트", "最良チェックポイント")}
          </span>
          <strong>{job.bestCheckpoint ? formatStep(job.bestCheckpoint.step) : "—"}</strong>
          {job.bestCheckpoint && (
            <small>
              {metricLabel(t, job.bestCheckpoint.metric)} · {formatNumber(job.bestCheckpoint.value, 4)}
            </small>
          )}
        </div>
      </div>
      <div className="loss-guide" id={hintId}>
        <span>
          {text.normalizedLossHint}
          {smoothingMode === "smooth-5" && (t(" · 读数为原始采样值", " · Raw sample values", " · 讀數為原始採樣值", " · 표시는 원래 샘플 값", " · 表示値は元のサンプル値"))}
        </span>
        <span>
          {activeIndex >= 0
            ? selectedLabel
            : t("移动指针、轻点或按方向键查看数值", "Hover, tap or use arrow keys", "移動指針、輕點或按方向鍵檢視數值", "포인터, 탭 또는 방향키로 값 확인", "ポインター、タップ、矢印キーで値を確認")}
        </span>
      </div>
      <div className="loss-frame">
        <div
          className="loss-plot"
          role="slider"
          tabIndex={0}
          aria-describedby={hintId}
          aria-label={t("查看损失采样点", "Inspect loss sample", "檢視損失採樣點", "손실 샘플 확인", "損失のサンプルを確認")}
          aria-valuemin={1}
          aria-valuemax={points.length}
          aria-valuenow={index + 1}
          aria-valuetext={selectedLabel}
          onKeyDown={(event) => {
            const next: Record<string, number> = {
              ArrowRight: index + 1,
              ArrowUp: index + 1,
              ArrowLeft: index - 1,
              ArrowDown: index - 1,
              Home: 0,
              End: points.length - 1,
              PageUp: index + 10,
              PageDown: index - 10,
            };
            if (Object.hasOwn(next, event.key)) {
              event.preventDefault();
              selectIndex(next[event.key]);
            }
          }}
          onFocus={() => selectIndex(index)}
          onBlur={() => onHoverPointChange(null)}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse" && document.activeElement !== e.currentTarget)
              onHoverPointChange(null);
          }}
          onPointerDown={(e) => {
            e.currentTarget.focus({ preventScroll: true });
            sampleAt(e);
          }}
          onPointerMove={sampleAt}
        >
          {chart.yTicks.map((tick) => (
            <div key={tick.y} className="loss-grid" style={{ top: yPos(tick.y) }}>
              <span>{formatRatio(tick.value)}</span>
            </div>
          ))}
          {ticks.map((tick, i) => (
            <span
              key={tick.step}
              data-compact={i === 0 || i === Math.floor(ticks.length / 2) || i === ticks.length - 1}
              className="loss-tick"
              style={{ left: xPos(tick.x) }}
            >
              {tick.step}
            </span>
          ))}
          <svg aria-hidden="true" viewBox={viewBox} preserveAspectRatio="none">
            {chart.saveMarkers.map((m, i) => (
              <line
                key={i}
                x1={m.x}
                x2={m.x}
                y1={chart.plot.top}
                y2={chart.plot.top + chart.plotHeight}
                stroke="var(--control)"
                strokeDasharray="3 5"
              />
            ))}
            {chart.overlaySeries.map((series) => (
              <g key={series.jobId} opacity=".58">
                <path d={series.trainPath} stroke="var(--train)" strokeDasharray="5 4" />
                <path d={series.validPath} stroke="var(--valid)" strokeDasharray="3 5" />
              </g>
            ))}
            <path d={chart.trainPath} stroke="var(--train)" strokeWidth="2.2" />
            <path d={chart.validPath} stroke="var(--valid)" strokeWidth="2.2" strokeDasharray="7 4" />
          </svg>
          {chart.validPathPoints.map((pt, i) => (
            <i key={i} data-series="valid" style={{ left: xPos(pt.x), top: yPos(pt.y) }} />
          ))}
          {chart.bestMarker && (
            <i data-series="best" style={{ left: xPos(chart.bestMarker.x), top: yPos(chart.bestMarker.y) }} />
          )}
          {activeIndex >= 0 && (
            <>
              <b className="loss-cursor" style={{ left: xPos(current.x) }} />
              <i
                data-series={current.split}
                className="loss-cursor-point"
                style={{ left: xPos(current.x), top: yPos(current.y) }}
              />
            </>
          )}
        </div>
      </div>
      <div className="loss-note">
        <span>
          {text.chartStep} · {chart.visibleStartStep} – {chart.visibleEndStep}
        </span>
        <span>
          {t("保存", "Saves", "儲存", "저장", "保存")} {chart.saveMarkers.length} · {t("验证", "Evaluations", "驗證", "검증", "検証")}{" "}
          {chart.evalMarkers.length}
        </span>
        {chart.overlaySeries.length > 0 && (
          <span>{t("浅色虚线为历史任务", "Faded lines show past runs", "淺色虛線為歷史任務", "옅은 점선은 이전 작업입니다", "薄い破線は過去のジョブです")}</span>
        )}
      </div>
      {job.bestCheckpoint?.path && (
        <details className="loss-path">
          <summary>{t("最佳检查点路径", "Best checkpoint path", "最佳檢查點路徑", "최적 체크포인트 경로", "最良チェックポイントのパス")}</summary>
          <code>{job.bestCheckpoint.path}</code>
        </details>
      )}
      {chart.overlaySeries.length > 0 && (
        <div className="loss-table">
          <table>
            <caption>{text.overlayRunTable}</caption>
            <thead>
              <tr>
                <th>{t("任务", "Task", "任務", "작업", "ジョブ")}</th>
                <th>{t("状态", "Status", "狀態", "상태", "状態")}</th>
                <th>{text.chartStep}</th>
                <th>{text.chartSplitTrain}</th>
                <th>{text.chartSplitValid}</th>
              </tr>
            </thead>
            <tbody>
              {overlayRows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" title={row.id}>
                    {row.label}
                  </th>
                  <td>{trainingStatus(t, row.status)}</td>
                  <td>{row.latestStep ?? "—"}</td>
                  <td>{formatRatio(row.train?.normalizedLoss)}</td>
                  <td>{formatRatio(row.valid?.normalizedLoss)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
