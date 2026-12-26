"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useMemo, useRef, useState } from "react";
import { recipeDifferences, type Receipt, type Stage } from "./device-receipt";
import { useDeviceReportText } from "./device-report-copy";
import { compareWindow, pressurePoints, type WindowKey } from "./device-window-compare";

type Pair = { first: Receipt; second: Receipt };

export function RecipeDifferences({ first, second }: Pair) {
  const { t, locale } = useDeviceReportText();
  const differences = recipeDifferences(first.recipe, second.recipe);
  if (!differences.length) return null;
  const terms: Record<string, string> = {
    short: t("短收据"), mixed: t("长短混合"), control: t("四组对照"),
    auto: t("自动计时"), buffered: t("整段计时"), ollama: "Ollama", openai: t("OpenAI 兼容接口"),
    warning: t("警告"), critical: t("严重"),
  };
  const display = new Intl.DisplayNames([locale], { type: "language" });
  return <section className="analysis-pane device-diff" aria-label={t("配方差异")}>
    <h3 className="analysis-title"><StudioIcon name="tune" size={16} />{t("配方差异")}</h3>
    <dl>{differences.map(({ label, left, right, unit }) =>
      <div key={label}>
        <dt>{t(label)}</dt>
        {[left, right].map((value, index) => <dd key={index}>
          <b>{index === 0 ? "A" : "B"}</b>
          {value == null ? label === "首字 P50 上限" && value === null ? t("不限首字") : "—" :
            label === "输入语言" ? display.of(String(value)) :
              typeof value === "number" ? value + (unit ? " " + unit : "") : terms[value] ?? value}
        </dd>)}
      </div>)}</dl>
  </section>;
}

const sources = { missing: "首字计时不全", legacy: "未记录来源", observed: "观察到流式内容", upstream: "上游流", mixed: "多种来源" } as const;
const labels = {
  planned: "计划", correctTimely: "按时且答对", perMinute: "有效任务/分", first: "首字 P50", elapsed: "总耗时 P50",
  wrong: "按时答错", late: "答对但迟到", both: "迟到且答错", failed: "派发后未完成", full: "队满", unsent: "其他未派发",
  queued: "入队请求", queue: "排队 P50", schedule: "投递时长", drain: "排空时长", drainPercent: "排空占比",
  countReserve: "按时答对余量", firstReserve: "首字余量",
} as const satisfies Record<WindowKey, string>;
const cause = { W: "按时答错", L: "答对但迟到", X: "迟到且答错", "-": "未完成" } as const;

function CopyWindow({ payload }: { payload: string }) {
  const { t } = useDeviceReportText();
  const [state, setState] = useState<"ready" | "ok" | "manual">("ready");
  const request = useRef(0);
  const caption = state === "ok" ? t("已复制本窗数值") : t("复制本窗数值");
  return <>
    <button type="button" className="analysis-action" aria-label={caption} onClick={async () => {
      const id = ++request.current;
      try {
        await navigator.clipboard.writeText(payload);
        if (request.current === id) setState("ok");
      } catch { if (request.current === id) setState("manual"); }
    }}>
      <StudioIcon name={state === "ok" ? "check" : "copy"} size={15}/>
      <span aria-live="polite">{caption}</span>
    </button>
    {state === "manual" && <label className="device-copy-manual">
      <span role="status">{t("请选中下方数据手动复制。")}</span>
      <textarea aria-label={t("本窗指标")} readOnly rows={4} onFocus={e => e.target.select()} value={payload}/>
    </label>}
  </>;
}

export function DeviceWindowCompare({ first, second }: Pair) {
  const { t, locale } = useDeviceReportText();
  const { goals } = first.recipe;
  const points = useMemo(() => pressurePoints(second.stages, second.recipe.goals), [second]);
  const [index, setIndex] = useState(0);
  const selected = first.stages[index], other = second.stages[index];
  const paired = compareWindow(selected, other, goals);
  const isRate = selected.mode === "rate";
  const windowText = (s: Stage) =>
    (s.mode === "closed" ? t("{0} 个在途", s.level) : t("{0} 次/秒", s.rate)) + " · " + t("第 {0} 窗", s.window);
  const metrics: WindowKey[] = ["planned", "correctTimely", "perMinute", "first", "elapsed"];
  if (goals && !isRate) {
    metrics.push("countReserve");
    if (goals.firstP50Ms !== null) metrics.push("firstReserve");
  }
  for (const key of ["wrong", "late", "both", "failed", "full", "unsent"] as const) {
    if (paired.left.values[key] || paired.right.values[key]) metrics.push(key);
  }
  if (isRate) metrics.push("queued", "queue", "schedule", "drain", "drainPercent");
  const format = new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false });
  const delta = new Intl.NumberFormat(locale, { maximumFractionDigits: 3, signDisplay: "exceptZero", useGrouping: false });
  const columns = ["A", "B", "B − A"];
  const source = [t(sources[paired.left.source]), t(sources[paired.right.source])];
  const rows = metrics.map(key => {
    const unit = ["first", "elapsed", "queue", "schedule", "drain", "firstReserve"].includes(key) ? " (ms)" :
      key === "drainPercent" ? " (%)" : "";
    return {
      key, title: t(labels[key]) + unit,
      values: paired.values(key).map((v, i) => v === null ? "—" : (i === 2 ? delta : format).format(v)),
    };
  });
  // Only the selected load/window, timing source and displayed numbers are
  // copied. No identifiers, chip names, prompts, answers or private logs.
  const payload = [
    [windowText(selected), ...columns], ...rows.map(r => [r.title, ...r.values]),
    [t("首字来源"), ...source, "—"],
  ].map(fields => fields.join("\t")).join("\n");
  return <details className="analysis-pane device-paired">
    <summary><span className="analysis-title"><StudioIcon name="compare" size={16} />{t("逐窗变化")}</span></summary>
    <div className="latency-toolbar">
      <select aria-label={t("对照窗口")} value={index} onChange={e => setIndex(Number(e.target.value))}>
        {first.stages.map((s, i) => <option value={i} key={i}>{windowText(s)}</option>)}
      </select>
      {points.leastTasks !== null && <button type="button" className="analysis-action" onClick={() => setIndex(points.leastTasks!)}>
        {t("B · 答对余量最少")}
      </button>}
      {points.slowestFirst !== null && <button type="button" className="analysis-action" onClick={() => setIndex(points.slowestFirst!)}>
        {t("B · 首字最慢")}
      </button>}
    </div>
    <p className="analysis-note" role="status">{windowText(selected)} · {t("首字来源")} A {source[0]} · B {source[1]}</p>
    <table role="table" className="device-paired-table">
      <caption className="sr-only">{t("本窗指标")} · {windowText(selected)}</caption>
      <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{t("本窗指标")}</th>
        {columns.map(name => <th scope="col" role="columnheader" key={name}>{name}</th>)}
      </tr></thead>
      <tbody role="rowgroup">{rows.map(row => <tr key={row.key} role="row" data-metric={row.key}>
        <th scope="row" role="rowheader">{row.title}</th>
        {row.values.map((v, i) => <td key={i} role="cell"><small aria-hidden="true">{columns[i]}</small>{v}</td>)}
      </tr>)}</tbody>
    </table>
    {!paired.sameClock && <p className="analysis-note">{t("首字计时不全或来源无法统一，首字差值留空。")}</p>}
    {isRate ? <p className="analysis-note">{t("定时档按含排空的总时长计算，不用于判定连续达标档位。")}</p> :
      goals && <p className="analysis-note">{t("按实测窗长同时核对有效吞吐和未达标比例。余量为负表示还差多少。")}</p>}
    {[paired.left, paired.right].map((side, i) => side.unreachable && <p key={i} className="analysis-badge" data-tone="warn">
      {columns[i]} · {t("即使本窗全部按时答对，也无法达到吞吐目标。")}
    </p>)}
    {paired.changes ? <>
      <p className="analysis-note">{t("按同窗题号配对，列出未通过一侧的原因。")}</p>
      <div className="device-transitions">
        {([["lost", "不再按时答对"], ["gained", "新增按时答对"]] as const).map(([key, label]) => {
          const changes = paired.changes![key];
          const title = <span className="analysis-badge" data-tone={!changes.length ? undefined : key === "lost" ? "warn" : "good"}>
            {t(label)} · {changes.length}</span>;
          return changes.length ? <details key={key}>
            <summary>{title}</summary>
            <ol>{changes.map(({ task, cause: code }) =>
              <li key={task}>#{task} · {t(cause[code as keyof typeof cause])}</li>)}</ol>
          </details> : <div key={key}>{title}</div>;
        })}
      </div>
    </> : <p className="analysis-note">{t("缺少逐题标记，无法判断哪些题发生变化。")}</p>}
    <CopyWindow key={index + locale} payload={payload} />
  </details>;
}
