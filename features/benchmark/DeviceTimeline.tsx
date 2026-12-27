"use client";

import { useDeviceReportText } from "./device-report-copy";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useRef, useState } from "react";
import { countJsonMembers } from "@/lib/agent/benchmark-personal-json";
import dynamic from "next/dynamic";
import { DeviceBudget } from "./DeviceBudget";
import { LatencyBreakdown, WindowMisses } from "./DeviceBreakdown";
import { checkLatency, elapsed, matchesRow, slowest, type RowFilter, type DeviceRow as Row } from "./device-breakdown";
import { explainReceiptAnswer } from "./receipt-answer";
import { workloadOf, publicTasks, receiptAmount } from "./device-tasks";
import { conditionAt, stageFailures, type Receipt } from "./device-receipt";

// Keep the cache inspector out of the initial bundle and the receipt-only Node path.
const ConcurrencyControl = dynamic(() => import("./ConcurrencyControl").then(m => m.ConcurrencyControl), { ssr: false });
const DeviceRecovery = dynamic(() => import("./DeviceRecovery").then(m => m.DeviceRecovery), { ssr: false });
const DeviceCache = dynamic(() => import("./DeviceCache").then(module => module.DeviceCache), { ssr: false });

function formatMs(locale: string) {
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  return (n?: number | null) => n == null ? "—" : number.format(n) + " ms";
}
const sources = { observed: "观察到流式内容", upstream: "上游流", replay: "切片回放", "non-stream": "非流式" };
const statusText = {
  success: "成功", cancelled: "客户端取消", "queue-full": "队满", unsent: "未派发",
  ...stageFailures,
};

function status(r: Row, id: string, message: (value: string) => string) {
  if (r.status !== "success") return message(statusText[r.status]);
  if (!r.correct && r.answer) {
    const note = explainReceiptAnswer(r.answer, receiptAmount(id, r.index), r.answerClipped);
    return (r.timely ? "" : message("迟到") + " · ") + message(note);
  }
  return message(r.correct ? (r.timely ? "按时答对" : "迟到") : (r.timely ? "答错" : "迟到且答错"));
}

const time = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

// A local log can explain an existing receipt, never create or change a verdict.
export async function readDetails(file: File, report: Receipt): Promise<Row[][]> {
  if (file.size > 32 * 1024 * 1024) throw Error();
  const raw = await file.text();
  let members = 0;
  const log = JSON.parse(raw, (_key, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) members += Object.keys(value).length;
    return value;
  });
  if (members !== countJsonMembers(raw, true)) throw Error();
  if (log.runId !== report.runId || log.recipeSha256 !== report.recipeSha256 ||
      !Array.isArray(log.stages) || log.stages.length !== report.stages.length) throw Error();
  // Older Chinese-only logs contain just runId, recipeSha256 and stages.
  const hasIdentity = ["inputLanguage", "workloadId", "tasksSha256", "modelHash"].some(key => Object.hasOwn(log, key));
  if (report.recipe.inputLanguage || hasIdentity) {
    if (log.inputLanguage !== (report.recipe.inputLanguage ?? "zh") || log.workloadId !== report.recipe.id ||
        log.tasksSha256 !== report.recipe.tasksSha256 || log.modelHash !== report.modelHash) throw Error();
  }
  const sizes = hasIdentity && publicTasks(report.recipe).slice(1).map(({prompt}) => ({
    chars: Array.from(prompt).length, bytes: new TextEncoder().encode(prompt).byteLength,
  }));
  return report.stages.map((s, i) => {
    const stage = log.stages[i];
    if (s.mode !== stage.mode || s.level !== stage.level || s.window !== stage.window ||
        !Array.isArray(stage.rows) || stage.rows.length !== s.planned) throw Error();
    const rows: Row[] = stage.rows;
    if (s.failure && (rows[s.failure.index]?.status !== s.failure.status ||
        rows[s.failure.index]?.httpStatus !== s.failure.httpStatus)) throw Error();
    for (const [index, row] of rows.entries()) {
      if (sizes && row.dispatchedMs !== null &&
          (row.inputChars !== sizes[index].chars || row.inputBytes !== sizes[index].bytes)) throw Error();
      const times = [row.plannedMs, row.dispatchedMs, row.firstDeltaMs, row.firstVisibleMs, row.endedMs];
      const observed = times.filter(n => n !== null);
      if (s.outcomes && s.outcomes[index] !== (row.status !== "success" ? "-" :
          row.timely ? (row.correct ? "P" : "W") : (row.correct ? "L" : "X"))) throw Error();
      if (row.index !== index || !Object.hasOwn(statusText, row.status) ||
          !observed.every((n,j) => time(n) && (!j || n >= observed[j - 1])) ||
          ![row.promptTokens, row.inputChars ?? null, row.cachedTokens ?? null].every(n => n === null || (time(n) && Number.isSafeInteger(n))) ||
          typeof row.timely !== "boolean" || typeof row.correct !== "boolean" ||
          (row.dispatchedMs === null) !== (row.status === "unsent" || row.status === "queue-full") ||
          (row.dispatchedMs !== null && (row.endedMs === null || row.plannedMs === null)) ||
          (row.status !== "success" && (row.timely || row.correct)) ||
          (row.status === "success" && row.timely !== (Math.round((row.endedMs! - row.plannedMs!) * 1000) <= report.recipe.deadlineMs * 1000)) ||
          (row.answerClipped !== undefined && (typeof row.answerClipped !== "boolean" || row.answer === undefined)) ||
          (row.answer !== undefined && (typeof row.answer !== "string" || row.answer.length > 4096 || row.correct && row.timely))) throw Error();
    }
    if (s.conditions?.some((group, key) => {
      const correct = rows.filter(r => conditionAt(r.index) === key && r.correct);
      return correct.length !== group.correct || correct.filter(r => r.timely).length !== group.onTime;
    })) throw Error();
    if ((s.correctTimelyByLength && rows.filter(r => r.index % 2 === 1 && r.timely && r.correct).length !== s.correctTimelyByLength.long) ||
        rows.filter(r => r.status === "success").length !== s.succeeded ||
        rows.filter(r => r.status === "queue-full").length !== s.queueFull ||
        rows.filter(r => r.dispatchedMs !== null).length !== s.dispatched ||
        rows.filter(r => r.status === "cancelled").length !== s.cancelled ||
        rows.filter(r => r.status === "timeout").length !== s.timeouts ||
        rows.filter(r => r.timely).length !== s.timely || rows.filter(r => r.correct).length !== s.correct ||
        rows.filter(r => r.timely && r.correct).length !== s.correctTimely) throw Error();
    checkLatency(rows, s, report.recipe.timing);
    return rows;
  });
}

function LengthSplit({ report, rows }: { report: Receipt; rows?: Row[][] }) {
  const { t } = useDeviceReportText();
  if (workloadOf(report.recipe.id) === "control" && report.stages.length) {
    const planned = report.stages.reduce((n, stage) => n + stage.planned / 4, 0);
    return <section className="space-y-3" aria-label={t("作废金额对照")}>
      <h3 className="font-semibold">{t("作废记录对金额提取的影响")}</h3>
      <table className="w-full text-right text-sm tabular-nums">
        <thead><tr><th className="py-2 text-left">{t("作废记录")}</th><th>{t("答对")}</th><th>{t("按时答对")}</th></tr></thead>
        <tbody>{[t("1 条 · 货架编号"), t("1 条 · 标价"), t("24 条 · 货架编号"), t("24 条 · 标价")].map((name, i) => {
          const sum = (field: "correct" | "onTime") => report.stages.reduce((n, stage) => n + stage.conditions![i][field], 0);
          return <tr className="border-t border-slate-200" key={name}>
            <th className="py-2 text-left font-normal">{name}</th>
            <td>{sum("correct")} / {planned}</td><td>{sum("onTime")} / {planned}</td>
          </tr>;
        })}</tbody>
      </table>
      <p className="text-xs leading-5">{t("每组使用相同的实付金额。横向比较是否超时，纵向比较记录数量和标价干扰。各轮重复同一批金额，不能当作独立样本。")}</p>
    </section>;
  }
  if (workloadOf(report.recipe.id) !== "mixed" || (!rows && report.stages.some(s => !s.correctTimelyByLength))) return null;
  const groups = [t("短收据"), t("长收据")].map((name, i) => {
    const planned = report.stages.reduce((n, s) => n + Math.floor((s.planned + 1 - i) / 2), 0);
    const count = report.stages.reduce((n, s, window) => n + (s.correctTimelyByLength
      ? s.correctTimelyByLength[i ? "long" : "short"]
      : rows![window].filter(row => row.index % 2 === i && row.timely && row.correct).length), 0);
    return { name, planned, count };
  });
  return <div className="grid gap-3 sm:grid-cols-2">
    {groups.map(({name,planned,count}) => <div key={name} className="rounded-xl bg-slate-50 px-4 py-3">
      <div className="flex justify-between"><span>{name} {t("· 按时答对")}</span>
        <strong className="tabular-nums text-slate-900">{count} / {planned}</strong>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded bg-slate-200">
        <div className="h-full rounded bg-teal-600" style={{ width: count / planned * 100 + "%" }}/>
      </div>
    </div>)}
    <p className="text-xs leading-5 sm:col-span-2">{t("各窗口重复使用同一组题，以上为请求数。长收据插入 24 条作废记录，结果同时受输入长度和干扰内容影响。")}</p>
  </div>;
}

function PrivateRows({ report }: { report: Receipt }) {
  const { t } = useDeviceReportText();
  const [rows, setRows] = useState<Row[][]>();
  const [logId, setLogId] = useState(0);
  const [index, setIndex] = useState(() => Math.max(0, report.stages.findIndex(s => s.planned > s.correctTimely)));
  const windowChoice = useRef<HTMLSelectElement>(null);
  const selected = report.stages[index];
  const otherMisses = report.stages.flatMap((s, i) => s.planned > s.correctTimely && i !== index ? [i] : []);
  const next = otherMisses.find(i => i > index) ?? otherMisses[0];
  const [error, setError] = useState(false);
  const [reading, setReading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  async function load(file: File) {
    const id = ++version.current;
    setError(false);
    setReading(true);
    try {
      const data = await readDetails(file, report);
      if (version.current === id) { setRows(data); setLogId(id); }
    } catch { if (version.current === id) setError(true); }
    finally { if (version.current === id) setReading(false); }
  }
  return <div className="space-y-3 border-t border-slate-200 pt-3">
    <DeviceRecovery report={report} rows={rows} index={index} choose={setIndex} jump={n => {
      setIndex(n);
      windowChoice.current?.focus();
      windowChoice.current?.scrollIntoView({ block: "center" });
    }} />
    <LengthSplit report={report} rows={rows} />
    <div className="latency-toolbar">
      <select ref={windowChoice} value={index} aria-label={t("查看窗口")} className="max-w-full rounded-md border p-1" onChange={e => setIndex(Number(e.target.value))}>
        {report.stages.map((s, i) => <option key={i} value={i}>{s.mode === "rate" ? t("{0} 次/秒", s.rate) : t("{0} 个在途", s.level)} · {t("第 {0} 窗", s.window)}</option>)}
      </select>
      {next !== undefined && <button type="button" className="analysis-action" onClick={() => setIndex(next)}>{t("查看未达标窗口")}</button>}
    </div>
    <WindowMisses stage={selected} hasDetails={Boolean(rows)} />
    <div className="latency-toolbar">
      <label className="analysis-action latency-file">
        <StudioIcon name="input" size={16} />
        {t("导入本机逐题明细")} <input ref={fileInput} className="sr-only" type="file" accept=".json,application/json" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void load(file);
        }} />
      </label>
      {rows ? <button type="button" className="analysis-action" onClick={() => {
        version.current++;
        setReading(false);
        setError(false);
        setRows(undefined);
        fileInput.current?.focus();
      }}><StudioIcon name="close" size={14} />{t("移除明细")}</button>
        : <span className="analysis-note">{t("用 --details private.json 保存。如需查看失败原答，另加 --failure-answers。仅在本机读取，切勿分享。")}</span>}
      {reading && <span role="status">{t("正在核对明细…")}</span>}
    </div>
    {error && <div role="alert" className="latency-feedback"><StudioIcon name="alert" size={16} />
      <div><p>{t("请检查明细是否来自同一次运行，计数、时序和配方是否一致。")}</p>
        {rows && <strong>{t("仍显示上次导入的明细。")}</strong>}
      </div>
    </div>}
    <ConcurrencyControl key={"control:" + logId} report={report} logs={rows} />
    {rows && !selected.incomplete && <LatencyBreakdown rows={rows[index]} deadline={report.recipe.deadlineMs} />}
    {rows && !selected.incomplete && <DeviceBudget key={"budget:" + logId} stage={selected} recipe={report.recipe} rows={rows[index]} />}
    {rows && !selected.incomplete && <DeviceCache key={"cache:" + logId + ":" + index} report={report} logs={rows} index={index} />}
    {rows && <details key={logId} className="latency-tasks space-y-2">
      <summary>{t("逐题时间线与失败原答")}</summary>
      <TaskTimeline key={index} report={report} rows={rows[index]} />
    </details>}
  </div>;
}

function TaskTimeline({ report, rows }: { report: Receipt; rows: Row[] }) {
  const { t, message, locale } = useDeviceReportText();
  const ms = formatMs(locale);
  const [filter, setFilter] = useState<RowFilter>("all");
  const body = useRef<HTMLTableSectionElement>(null);
  const selector = useRef<HTMLSelectElement>(null);
  const previous = useRef<HTMLButtonElement | null>(null);
  const filtered = rows.filter(r => matchesRow(r, filter));
  const missed = filtered.find(r => matchesRow(r, "missed"));
  const longest = slowest(filtered);
  function jump(row: Row, button: HTMLButtonElement) {
    previous.current = button;
    const item = body.current?.querySelector<HTMLElement>(`[data-index="${row.index}"]`);
    item?.focus({ preventScroll: true });
    const region = body.current?.closest('[role="region"]');
    if (region) region.scrollLeft = 0;
    item?.scrollIntoView({ block: "center", inline: "nearest" });
  }
  const filters = [["all", t("全部请求")], ["missed", t("未按时答对")], ["late", t("迟到")],
    ["wrong", t("答错")], ["unfinished", t("未完成请求")]] as const;
  return <>
      <p className="analysis-note">{t("时间以窗口开始为零点。计划到派发包含迟发和排队。未确认的服务端取消不能当成任务已停止。")}</p>
      {rows.some(r => r.answer && !r.correct) && <p className="analysis-note">{t("金额与格式提示只用于排查。带代码块的回答仍按失败计。")}</p>}
      <div className="latency-toolbar">
        <select ref={selector} aria-label={t("逐题筛选")} className="max-w-full rounded-md border p-1" value={filter}
          onChange={e => setFilter(e.target.value as RowFilter)}>
          {filters.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
        <span role="status">{t("符合筛选的请求 {0} / {1}", filtered.length, rows.length)}</span>
        {missed && <button className="analysis-action" type="button" onClick={event => jump(missed, event.currentTarget)}>{t("定位首个未达标请求")}</button>}
        {longest && <button className="analysis-action" type="button" onClick={event => jump(longest, event.currentTarget)}>{t("定位最慢完成项")}</button>}
      </div>
      {!filtered.length ? <div className="latency-toolbar">
        <span>{t("没有匹配的请求")}</span>
        <button type="button" className="analysis-action" onClick={() => {
          setFilter("all");
          selector.current?.focus();
        }}>{t("清除筛选条件")}</button>
      </div> : <div className="latency-events" role="region" tabIndex={0} aria-label={t("逐题时间线与失败原答")}>
        <table className="w-full">
          <thead><tr>{[t("题号"),t("结果"),t("输入字符"),t("输入 token"),t("缓存 token"),t("计划"),t("派发"),t("首增量"),t("首字"),t("结束"),t("计划至结束"),t("原答")].map(k => <th scope="col" key={k}>{k}</th>)}</tr></thead>
          <tbody ref={body}>{filtered.map(r => <tr data-index={r.index} tabIndex={-1} key={r.index}
            onKeyDown={event => {
              if (event.key === "Escape" && event.target === event.currentTarget) {
                event.stopPropagation();
                previous.current?.focus();
              }
            }}>
            <th scope="row">{r.index + 1}</th>
            <td data-status={r.timely && r.correct ? "good" : r.correct ? "warn" : "bad"}>{status(r, report.recipe.id, message)}</td>
            {[r.inputChars ?? "—",r.promptTokens ?? "—",r.cachedTokens ?? "—",
              ms(r.plannedMs),ms(r.dispatchedMs),ms(r.firstDeltaMs),ms(r.firstVisibleMs),ms(r.endedMs),ms(r.status === "success" ? elapsed(r) : null)].map((v,i) => <td className="p-2" key={i}>{v}</td>)}
            <td>{r.answer ? <details><summary className="cursor-pointer text-teal-800">{t("查看")}</summary>
              <p className="text-left">{t("实付金额应为")} {receiptAmount(report.recipe.id, r.index)}</p>
              <p className="w-60 whitespace-pre-wrap break-all text-left">{r.answer}{r.answerClipped ? t("（已截断）") : ""}</p>
            </details> : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </>;
}

export function DeviceTimeline({ report }: { report: Receipt }) {
  const { t, message, locale } = useDeviceReportText();
  const ms = formatMs(locale);
  const { warmup: w, pressure, stages, residencyBeforeWarmup, repeat } = report;
  const state = residencyBeforeWarmup === "resident" ? t("预热前已驻留") : residencyBeforeWarmup === "not-resident" ? t("预热前未驻留") : t("预热前驻留未知");
  const peak = pressure?.peak ? { normal: t("正常"), warning: t("警告"), critical: t("严重") }[pressure.peak] : t("未测");
  const unknown = stages.reduce((n,s) => n + (s.serverCancellationUnknown ?? 0), w.serverCancellation ? 1 : 0);
  const tokenRanges = stages.flatMap(s => s.promptTokensMin == null ? [] : [s.promptTokensMin, s.promptTokensMax!]);
  return <section className="latency-report space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 sm:p-6">
    <div className="analysis-head">
      <h2 className="text-lg font-semibold text-slate-900"><StudioIcon name="device" size={19} />{t("预热与计时来源")}</h2>
      <span className="analysis-badge">{state}</span>
    </div>
    {repeat && <p>{repeat.restart ? t("中断后重测") : t("复测")} · {repeat.originRunId.slice(0, 8)} {t("· 已单独开窗，不合并旧请求。")}</p>}
    <dl className="latency-warmup">
      <div><dt>{t("加载")}</dt><dd>{ms(w.loadMs)}</dd></div>
      <div><dt>{t("首增量")}</dt><dd>{ms(w.firstDeltaMs)}</dd></div>
      <div><dt>{t("首字")}</dt><dd>{ms(w.firstVisibleMs)}</dd></div>
      <div><dt>{t("预热总耗时")}</dt><dd>{ms(w.elapsedMs)}</dd></div>
    </dl>
    <p className="text-sm">{t("控制机内存压力峰值")} <strong className={pressure?.peak === "warning" || pressure?.peak === "critical" ? "text-amber-800" : undefined}>{peak}</strong>{pressure?.missing ? t("（部分或全部读数缺失）") : ""}
      {(pressure?.sensor === "available-ratio" || unknown > 0) && " · "}
      {pressure?.sensor === "available-ratio" && t("按可用内存比例估算，≤8% 警告，≤3% 严重。")}
      {unknown > 0 && pressure?.sensor === "available-ratio" && " "}{unknown > 0 && <strong className="text-amber-800">{t("有 {0} 项未确认服务端是否停止，重测前请先核对。", unknown)}</strong>}
    </p>
    {stages.some(s => s.sources) && <p className="analysis-note">
      {Object.entries(sources).map(([key, name]) =>
        message(name) + " " + stages.reduce((n,s) => n + (s.sources?.[key as keyof typeof sources] ?? 0), 0)).join(" · ")}{" · "}
      {tokenRanges.length > 0 && t("已上报输入 {0}–{1} token。", Math.min(...tokenRanges), Math.max(...tokenRanges)) + " "}
      {w.thinkingRequested === false ? t("已请求关闭思考。") : t("思考开关未知。")}{" "}{t("未上报的指标留空，回放和非流式只计总耗时。")}</p>}
    {!stages.length && <DeviceRecovery report={report} index={0} />}
    {stages.length > 0 && <PrivateRows key={report.runId + report.recipeSha256} report={report} />}
  </section>;
}
