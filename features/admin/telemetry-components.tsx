import React, { useMemo, useId } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";
import { usePlotCursor } from "./PlotInspector";
import { metricPlot, nearestMetricIndex, type MetricPoint, type PlotSeries } from "./metric-plot";
import type { AgentMetricPercentiles } from "@/lib/agent/types";

type TelemetryTone = "cyan" | "amber" | "emerald" | "violet";

const STROKE_BY_TONE: Record<TelemetryTone, string> = {
  cyan: "var(--blue)",
  amber: "var(--warning)",
  emerald: "var(--good)",
  violet: "var(--plot-violet)",
};

export function formatCompactNumber(value: number) {
  return new Intl.NumberFormat(undefined, {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatBytes(value?: number | null) {
  if (typeof value !== "number" || Number.isNaN(value)) return "--";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let current = value;
  let index = 0;
  while (current >= 1024 && index < units.length - 1) {
    current /= 1024;
    index += 1;
  }
  return `${current.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function formatPercent(value?: number | null) {
  if (typeof value !== "number" || Number.isNaN(value)) return "--";
  return `${value.toFixed(1)}%`;
}

export function formatRecommendedContextBadge(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return `${Math.round(value / 1024)}K`;
}

function buildPolyline(values: number[], maxValue?: number) {
  if (!values.length) return "";
  const max = maxValue ?? Math.max(...values, 1);
  return values
    .map((value, index) => {
      const x = (index / Math.max(values.length - 1, 1)) * 100;
      const y = 100 - (value / max) * 100;
      return `${x},${y}`;
    })
    .join(" ");
}

export function RuntimeMetricSparkline({
  title,
  latest,
  values,
  tone,
  helper,
}: {
  title: string;
  latest: string;
  values: number[];
  tone: TelemetryTone;
  helper: string;
}) {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const hasValues = values.length > 0;
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-950/70 px-3.5 py-3.5 text-sm text-slate-300">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.08em] text-slate-500">{title}</p>
          <p className="mt-2 text-base font-semibold text-white">{latest}</p>
        </div>
        <span className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.08em] text-slate-400">
          {hasValues ? `${ui("采样", "Samples", "取樣", "표본", "標本")} · ${values.length}` : ui("暂无数据", "No data", "暫無資料", "데이터 없음", "データなし")}
        </span>
      </div>
      <div
        className={`mt-3 rounded-2xl border border-white/10 bg-black/20 p-2.5 ${hasValues ? "h-14" : "h-10"}`}
      >
        {values.length > 1 ? (
          <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
            <polyline
              fill="none"
              stroke={STROKE_BY_TONE[tone]}
              strokeWidth="1.8"
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={buildPolyline(values)}
            />
          </svg>
        ) : (
          <div className="flex h-full items-center justify-center text-[11px] text-slate-500">
            {hasValues ? ui("等待下一次采样", "Waiting for the next sample", "等待下一次取樣", "다음 표본 대기 중", "次の計測待ち") :
              ui("等待采样", "Waiting for samples", "等待取樣", "표본 대기 중", "計測待ち")}
          </div>
        )}
      </div>
      <p className="mt-2 text-[11px] leading-5 text-slate-400">{helper}</p>
    </div>
  );
}

export function SeriesCard({
  title,
  values,
  tone = "cyan",
  unit = "",
}: {
  title: string;
  values: MetricPoint[];
  tone?: TelemetryTone;
  unit?: string;
}) {
  const lines = useMemo(() => [{ label: title, values, tone }], [title, values, tone]);
  return <MultiSeriesCard title={title} lines={lines} unit={unit} />;
}

export function MultiSeriesCard({
  title,
  lines,
  unit = "",
}: {
  title: string;
  lines: PlotSeries[];
  unit?: string;
}) {
  const { locale } = useLocale();
  const t = interfaceText(locale);
  const { stamps, x, tracks, last, hasData, max } = useMemo(
    () => metricPlot(lines, unit === "%"),
    [lines, unit],
  );
  const multiple = tracks.length > 1;
  const { cursor, set } = usePlotCursor();
  const gradient = useId().replace(/:/g, "");
  const index = cursor ? stamps.indexOf(cursor.stamp) : -1;
  const selected = index < 0 ? last : index;
  const unmatched = !!cursor && index < 0;
  const release = () => set((old) => (old?.locked ? old : null));
  const pin = (stamp: number) =>
    set((old) => (old?.locked && old.stamp === stamp ? null : { stamp, locked: true }));
  const clock = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23",
      }),
    [locale],
  );
  const numbers = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]);
  const fmt = (v: number | null) =>
    v == null ? "—" : numbers.format(v) + (unit === "%" ? "%" : unit ? " " + unit : "");
  const time = (i: number) => (i >= 0 ? clock.format(stamps[i]) : "");
  const empty = t("暂无采样", "No readings", "尚無取樣", "샘플 없음", "サンプルなし");
  const valueText = tracks.map((l) => l.label + " " + fmt(l.values[selected])).join(", ");
  const choose = (event: React.PointerEvent<HTMLDivElement>, fix = false) => {
    if (!hasData || last < 1) return;
    const box = event.currentTarget.getBoundingClientRect();
    const stamp = stamps[nearestMetricIndex(x, (100 * (event.clientX - box.left)) / box.width)];
    if (fix) pin(stamp);
    else set((old) => (old?.locked || old?.stamp === stamp ? old : { stamp, locked: false }));
  };
  return (
    <figure className="metric-card" data-linked={index >= 0}>
      <figcaption>
        <strong>{title}</strong>
        {multiple ? (
          <time>{unmatched ? empty : time(selected)}</time>
        ) : (
          <b>{unmatched ? "—" : fmt(tracks[0]?.values[selected])}</b>
        )}
      </figcaption>
      {multiple && (
        <div className="plot-legend">
          {tracks.map((l, i) => (
            <span key={l.label}>
              <i
                style={{
                  borderColor: STROKE_BY_TONE[l.tone],
                  borderTopStyle: i === 1 ? "dashed" : i === 2 ? "dotted" : "solid",
                }}
              />
              {l.label}
              <b>{unmatched ? "—" : fmt(l.values[selected])}</b>
            </span>
          ))}
        </div>
      )}
      {hasData ? (
        <>
          <div className="plot-frame">
            <div className="plot-scale" aria-hidden="true">
              <span>{formatCompactNumber(max)}</span>
              <span>0</span>
            </div>
            <div
              className="metric-plot"
              role={last > 0 ? "slider" : "img"}
              aria-label={last > 0 ? title : valueText + " " + time(selected)}
              aria-valuemin={last > 0 ? 1 : undefined}
              aria-valuemax={last > 0 ? last + 1 : undefined}
              aria-valuenow={last > 0 ? selected + 1 : undefined}
              aria-valuetext={last > 0 ? (unmatched ? empty : time(selected) + " " + valueText) : undefined}
              tabIndex={last > 0 ? 0 : undefined}
              onPointerMove={(e) => {
                if (e.pointerType !== "touch") choose(e);
              }}
              onPointerUp={(e) => {
                if (e.button === 0 && e.isPrimary) {
                  e.currentTarget.focus({ preventScroll: true });
                  choose(e, true);
                }
              }}
              onPointerCancel={release}
              onPointerLeave={release}
              onBlur={release}
              onKeyDown={(event) => {
                if (event.ctrlKey || event.metaKey || event.altKey) return;
                const target: Record<string, number> = {
                  Home: 0,
                  End: last,
                  ArrowLeft: selected - 1,
                  ArrowRight: selected + 1,
                  ArrowDown: selected - 1,
                  ArrowUp: selected + 1,
                };
                if (event.key === "Escape" && cursor && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  set(null);
                }
                if (event.key === " " || event.key === "Enter") {
                  event.preventDefault();
                  pin(stamps[selected]);
                }
                if (Object.hasOwn(target, event.key)) {
                  event.preventDefault();
                  set({ stamp: stamps[Math.min(last, Math.max(0, target[event.key]))], locked: true });
                }
              }}
            >
              <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
                {!multiple && tracks[0]?.area && (
                  <>
                    <defs>
                      <linearGradient id={gradient} x2="0" y2="1">
                        <stop stopColor={STROKE_BY_TONE[tracks[0].tone]} stopOpacity=".15" />
                        <stop offset="1" stopColor={STROKE_BY_TONE[tracks[0].tone]} stopOpacity=".015" />
                      </linearGradient>
                    </defs>
                    <path d={tracks[0].area} fill={`url(#${gradient})`} />
                  </>
                )}
                {tracks.map(
                  (l, i) =>
                    l.path && (
                      <path
                        key={l.label}
                        d={l.path}
                        stroke={STROKE_BY_TONE[l.tone]}
                        vectorEffect="non-scaling-stroke"
                        strokeWidth="2"
                        strokeDasharray={i === 1 ? "7 4" : i === 2 ? "1 4" : undefined}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        fill="none"
                      />
                    ),
                )}
              </svg>
              {index >= 0 && <i className="plot-cross" style={{ left: x[selected] + "%" }} />}
              {tracks.map(
                (l) =>
                  !unmatched &&
                  l.heights[selected] != null && (
                    <span
                      key={l.label}
                      className="plot-mark"
                      style={{
                        left: x[selected] + "%",
                        top: l.heights[selected] + "%",
                        backgroundColor: STROKE_BY_TONE[l.tone],
                      }}
                    />
                  ),
              )}
            </div>
          </div>
          <div className="plot-times" aria-hidden="true">
            {last > 0 && <time>{time(0)}</time>}
            {!multiple && cursor && <time>{unmatched ? empty : time(selected)}</time>}
            <time>{time(last)}</time>
          </div>
        </>
      ) : (
        <p className="plot-empty">{empty}</p>
      )}
    </figure>
  );
}

export function PercentileRow({
  label,
  metrics,
  unit,
  disabled = false,
}: {
  label: string;
  metrics: AgentMetricPercentiles;
  unit?: string;
  disabled?: boolean;
}) {
  const suffix = unit ? ` ${unit}` : "";
  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3">
      <p className="text-xs uppercase tracking-[0.22em] text-slate-500">{label}</p>
      <div className="mt-2 grid grid-cols-3 gap-2 text-sm text-slate-200">
        <span>P50 {disabled ? "--" : `${metrics.p50.toFixed(2)}${suffix}`}</span>
        <span>P95 {disabled ? "--" : `${metrics.p95.toFixed(2)}${suffix}`}</span>
        <span>P99 {disabled ? "--" : `${metrics.p99.toFixed(2)}${suffix}`}</span>
      </div>
    </div>
  );
}
