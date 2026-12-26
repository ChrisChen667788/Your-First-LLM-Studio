"use client";

import { useRef, useState } from "react";
import { explainReceiptAnswer } from "./receipt-answer";
import { workloadOf, publicTasks, receiptAmount } from "./device-tasks";
import { conditionAt, stageFailures, type Receipt, type Stage } from "./device-receipt";

const ms = (n?: number | null) => n == null ? "—" : n.toLocaleString("zh-CN", { maximumFractionDigits: 3 }) + " ms";
const sources = { observed: "观察到流式内容", upstream: "上游流", replay: "切片回放", "non-stream": "非流式" };
const statusText = {
  success: "成功", cancelled: "客户端取消", "queue-full": "队满", unsent: "未派发",
  ...stageFailures,
};

type Row = {
  index: number;
  status: keyof typeof statusText;
  httpStatus?: number;
  correct: boolean;
  timely: boolean;
  plannedMs: number | null;
  dispatchedMs: number | null;
  firstDeltaMs: number | null;
  firstVisibleMs: number | null;
  endedMs: number | null;
  promptTokens: number | null;
  inputChars?: number;
  inputBytes?: number;
  cachedTokens?: number | null;
  answer?: string;
  answerClipped?: boolean;
};

function status(r: Row, id: string) {
  if (r.status !== "success") return statusText[r.status];
  if (!r.correct && r.answer) {
    const note = explainReceiptAnswer(r.answer, receiptAmount(id, r.index), r.answerClipped);
    return r.timely ? note : "迟到 · " + note;
  }
  return r.correct ? (r.timely ? "按时答对" : "迟到") : (r.timely ? "答错" : "迟到且答错");
}

const time = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

// A local log can explain an existing receipt, never create or change a verdict.
export async function readDetails(file: File, report: Receipt): Promise<Row[][]> {
  if (file.size > 32 * 1024 * 1024) throw Error();
  const log = JSON.parse(await file.text());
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
    return rows;
  });
}

function windowName(s: Stage) {
  return (s.mode === "rate" ? s.rate + " 次/秒" : s.level + " 个在途") + " · 第 " + s.window + " 窗";
}

function LengthSplit({ report, rows }: { report: Receipt; rows?: Row[][] }) {
  if (workloadOf(report.recipe.id) === "control" && report.stages.length) {
    const planned = report.stages.reduce((n, stage) => n + stage.planned / 4, 0);
    return <section className="space-y-3" aria-label="作废金额对照">
      <h3 className="font-semibold">作废记录对金额提取的影响</h3>
      <table className="w-full text-right text-sm tabular-nums">
        <thead><tr><th className="py-2 text-left">作废记录</th><th>答对</th><th>按时答对</th></tr></thead>
        <tbody>{["1 条 · 货架编号", "1 条 · 标价", "24 条 · 货架编号", "24 条 · 标价"].map((name, i) => {
          const sum = (field: "correct" | "onTime") => report.stages.reduce((n, stage) => n + stage.conditions![i][field], 0);
          return <tr className="border-t border-slate-200" key={name}>
            <th className="py-2 text-left font-normal">{name}</th>
            <td>{sum("correct")} / {planned}</td><td>{sum("onTime")} / {planned}</td>
          </tr>;
        })}</tbody>
      </table>
      <p className="text-xs leading-5">每组使用相同的实付金额。横向比较是否超时，纵向比较记录数量和标价干扰。各轮重复同一批金额，不能当作独立样本。</p>
    </section>;
  }
  if (workloadOf(report.recipe.id) !== "mixed" || (!rows && report.stages.some(s => !s.correctTimelyByLength))) return null;
  const groups = ["短收据", "长收据"].map((name, i) => {
    const planned = report.stages.reduce((n, s) => n + Math.floor((s.planned + 1 - i) / 2), 0);
    const count = report.stages.reduce((n, s, window) => n + (s.correctTimelyByLength
      ? s.correctTimelyByLength[i ? "long" : "short"]
      : rows![window].filter(row => row.index % 2 === i && row.timely && row.correct).length), 0);
    return { name, planned, count };
  });
  return <div className="grid gap-3 sm:grid-cols-2">
    {groups.map(({name,planned,count}) => <div key={name} className="rounded-xl bg-slate-50 px-4 py-3">
      <div className="flex justify-between"><span>{name} · 按时答对</span>
        <strong className="tabular-nums text-slate-900">{count} / {planned}</strong>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded bg-slate-200">
        <div className="h-full rounded bg-teal-600" style={{ width: count / planned * 100 + "%" }}/>
      </div>
    </div>)}
    <p className="text-xs leading-5 sm:col-span-2">各窗口重复使用同一组题，以上为请求数。长收据插入 24 条作废记录，结果同时受输入长度和干扰内容影响。</p>
  </div>;
}

function PrivateRows({ report }: { report: Receipt }) {
  const [rows, setRows] = useState<Row[][]>();
  const [index, setIndex] = useState(0);
  const [error, setError] = useState(false);
  const version = useRef(0);
  async function load(file: File) {
    const id = ++version.current;
    setError(false);
    setRows(undefined);
    try {
      const data = await readDetails(file, report);
      if (version.current === id) { setIndex(0); setRows(data); }
    } catch { if (version.current === id) setError(true); }
  }
  return <div className="space-y-3 border-t border-slate-200 pt-3">
    <LengthSplit report={report} rows={rows} />
    <div className="flex flex-wrap items-center gap-3">
      <label className="cursor-pointer font-medium text-teal-800 underline underline-offset-4 focus-within:ring-2">
        导入本机逐题明细
        <input className="sr-only" type="file" accept=".json,application/json" onChange={e => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void load(file);
        }} />
      </label>
      {rows ? <>
        <select value={index} aria-label="查看窗口" className="rounded-md border p-1" onChange={e => setIndex(Number(e.target.value))}>
          {report.stages.map((s, i) => <option key={i} value={i}>{windowName(s)}</option>)}
        </select>
        <button type="button" className="underline" onClick={() => { version.current++; setRows(undefined); }}>移除明细</button>
      </> : <span>用 --details private.json 保存。如需查看失败原答，另加 --failure-answers。仅在本机读取，切勿分享。</span>}
    </div>
    {error && <p role="alert" className="text-amber-800">请检查明细是否来自同一次运行，计数、时序和配方是否一致。</p>}
    {rows && <details className="space-y-2"><summary className="cursor-pointer text-teal-800">逐题时间线与失败原答</summary>
      <p>时间以窗口开始为零点。计划到派发包含迟发和排队。未确认的服务端取消不能当成任务已停止。</p>
      {rows[index].some(r => r.answer && !r.correct) && <p>金额与格式提示只用于排查。带代码块的回答仍按失败计。</p>}
      <div className="overflow-auto">
        <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
          <thead><tr>{["题号","结果","输入字符","输入 token","缓存 token","计划","派发","首增量","首字","结束","原答"].map(k => <th className="p-2" key={k}>{k}</th>)}</tr></thead>
          <tbody>{rows[index].map(r => <tr className="border-t" key={r.index}>
            {[r.index + 1,status(r, report.recipe.id),r.inputChars ?? "—",r.promptTokens ?? "—",r.cachedTokens ?? "—",
              ms(r.plannedMs),ms(r.dispatchedMs),ms(r.firstDeltaMs),ms(r.firstVisibleMs),ms(r.endedMs)].map((v,i) => <td className="p-2" key={i}>{v}</td>)}
            <td>{r.answer ? <details><summary className="cursor-pointer text-teal-800">查看</summary>
              <p className="text-left">实付金额应为 {receiptAmount(report.recipe.id, r.index)}</p>
              <p className="w-60 whitespace-pre-wrap break-all text-left">{r.answer}{r.answerClipped ? "（已截断）" : ""}</p>
            </details> : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>}
  </div>;
}

export function DeviceTimeline({ report }: { report: Receipt }) {
  const { warmup: w, pressure, stages, residencyBeforeWarmup, repeat } = report;
  const state = residencyBeforeWarmup === "resident" ? "预热前已驻留" : residencyBeforeWarmup === "not-resident" ? "预热前未驻留" : "预热前驻留未知";
  const peak = pressure?.peak ? { normal: "正常", warning: "警告", critical: "严重" }[pressure.peak] : "未测";
  const unknown = stages.reduce((n,s) => n + (s.serverCancellationUnknown ?? 0), w.serverCancellation ? 1 : 0);
  const tokenRanges = stages.flatMap(s => s.promptTokensMin == null ? [] : [s.promptTokensMin, s.promptTokensMax!]);
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-6 text-slate-600 sm:p-6">
    <h2 className="text-lg font-semibold text-slate-900">预热与计时来源</h2>
    {repeat && <p>从 {repeat.originRunId.slice(0, 8)} {repeat.restart ? "中断后重测" : "复测"}，已单独开窗，不合并旧请求。</p>}
    <p>{state} · 加载 {ms(w.loadMs)} · 首增量 {ms(w.firstDeltaMs)} · 首字 {ms(w.firstVisibleMs)} · 预热总耗时 {ms(w.elapsedMs)}</p>
    <p>控制机内存压力峰值 {peak}{pressure?.missing ? "（部分或全部读数缺失）" : ""}。
      {pressure?.sensor === "available-ratio" && "按可用内存比例估算，≤8% 警告，≤3% 严重。"}
      {unknown > 0 && <strong className="text-amber-800">有 {unknown} 项未确认服务端是否停止，重测前请先核对。</strong>}
    </p>
    {stages.some(s => s.sources) && <p>
      {Object.entries(sources).map(([key, name]) =>
        name + " " + stages.reduce((n,s) => n + (s.sources?.[key as keyof typeof sources] ?? 0), 0)).join(" · ")}。
      {tokenRanges.length > 0 && `已上报输入 ${Math.min(...tokenRanges)}–${Math.max(...tokenRanges)} token。`}
      {w.thinkingRequested === false ? "已请求关闭思考。" : "思考开关未知。"}未上报的指标留空，回放和非流式只计总耗时。
    </p>}
    {stages.length > 0 && <PrivateRows key={report.runId + report.recipeSha256} report={report} />}
  </section>;
}
