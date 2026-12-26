"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useDeviceReportText } from "./device-report-copy";
import { latencyPhases, misses, overdue, type DeviceRow } from "./device-breakdown";
import type { Stage } from "./device-receipt";

export function WindowMisses({ stage, hasDetails }: { stage: Stage; hasDetails: boolean }) {
  const { t } = useDeviceReportText();
  const counts = misses(stage);
  const items = [
    [t("按时答错"), counts.wrong],
    [t("答对但迟到"), counts.late],
    [t("迟到且答错"), counts.both],
    [t("派发后未完成"), counts.failed],
    [t("队满"), counts.full],
    [t("其他未派发"), counts.unsent],
  ] as const;
  const note = stage.serverCancellationUnknown
    ? t("先确认服务端已停止，再用单请求复测。")
    : counts.failed || counts.unsent || stage.incomplete
    ? t("先检查服务状态和停止原因，再单独重测。")
    : counts.full ? t("队列已满。降低投递速率，另开窗口复测。")
    : counts.wrong || counts.both ? t("先核对金额和格式，再调整负载。")
    : counts.late && !hasDetails ? t("导入逐题明细，检查哪些阶段超过时限。") : null;
  const allOnTime = stage.correctTimely === stage.planned;
  return <div className="latency-outcome" aria-live="polite" aria-atomic="true">
    <div className="latency-toolbar">
      <strong className="analysis-badge" data-tone={allOnTime ? "good" : "warn"}>
        <StudioIcon name={allOnTime ? "check" : "alert"} size={14} />
        {t("本窗按时答对 {0} / {1}", stage.correctTimely, stage.planned)}
      </strong>
      {items.map(([label, count]) => count > 0 && <span key={label}>{label} <b>{count}</b></span>)}
    </div>
    {note && <p className="analysis-note">{note}</p>}
  </div>;
}

export function LatencyBreakdown({ rows, deadline }: { rows: DeviceRow[]; deadline: number }) {
  const { t, locale } = useDeviceReportText();
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const phases = latencyPhases(rows);
  if (!phases.total.count) return <p role="status" className="analysis-note">
    {t("本窗没有完成的请求。请在逐题时间线中查看失败原因。")}
  </p>;
  const counts = overdue(rows, deadline);
  const labels = {
    dispatch: t("计划至派发"),
    first: t("派发至首字"),
    tail: t("首字至结束"),
    service: t("派发至结束"),
    total: t("计划至结束"),
  };
  const crossing = {
    dispatch: t("派发前"),
    first: t("等待首字"),
    tail: t("首字之后"),
    service: t("派发后未分段"),
  };
  const late = (Object.keys(counts) as (keyof typeof counts)[]).filter(key => counts[key] > 0);
  const percentiles = ["p50", "p95", "p99"] as const;
  const missingFirst = phases.first.count < phases.total.count;
  return <div className="analysis-pane latency-panel" role="region" aria-label={t("分段等待时间")}>
    <div className="analysis-head">
      <h3 className="analysis-title"><StudioIcon name="clock" size={16} />{t("分段等待时间")}</h3>
      {missingFirst && <span className="analysis-badge" data-tone="warn">{t("首字计时不全")}</span>}
    </div>
    <dl className="latency-overview">
      {(["first", "total"] as const).map(key => {
        const median = phases[key].p50;
        return <div key={key}>
          <dt>{labels[key]} <span>P50</span></dt>
          <dd>{median === null || (key === "first" && missingFirst)
            ? "—" : <>{number.format(median)} <small>ms</small></>}</dd>
        </div>;
      })}
    </dl>
    {late.length > 0 && <div className="latency-toolbar latency-crossing">
      <strong>{t("超过 {0} ms 时所在阶段", number.format(deadline))}</strong>
      {late.map(key => <span key={key}>{crossing[key]} <b>{counts[key]}</b></span>)}
    </div>}
    {/* Keep the column and row semantics when the narrow layout reflows by phase. */}
    <table className="latency-table" role="table">
      <caption className="sr-only">{t("分段等待时间")} (ms)</caption>
      <thead role="rowgroup"><tr role="row">
        {[t("阶段") + " (ms)", t("请求数"), "P50", "P95", "P99"].map(name =>
          <th key={name} scope="col" role="columnheader">{name}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{(Object.keys(phases) as (keyof typeof phases)[]).map(key => {
        const p = phases[key];
        const partial = p.count < phases.total.count;
        return <tr role="row" data-phase={key} key={key}>
          <th scope="row" role="rowheader">{labels[key]}</th>
          <td role="cell"><span aria-hidden="true">{t("请求数")}</span>{number.format(p.count)}</td>
          {percentiles.map(field => {
            const value = p[field];
            const reason = partial ? t("首字计时不全") : value === null ? t("样本不足") : null;
            return <td role="cell" key={field}>
              <span aria-hidden="true">{field.toUpperCase()} (ms)</span>
              {reason || value === null
                ? <span className="latency-unavailable" title={reason ?? undefined}>
                    <span aria-hidden="true">—</span><span className="sr-only">{reason}</span>
                  </span>
                : number.format(value)}
            </td>;
          })}
        </tr>;
      })}</tbody>
    </table>
    <p className="analysis-note">{t("仅统计已完成请求。首字计时不全时隐藏对应分段。P95、P99 至少需 20、100 条。各段分位数不能相加。")}</p>
  </div>;
}
