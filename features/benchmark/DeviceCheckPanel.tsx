"use client";

import { useRef, useState } from "react";
import { deviceLanguages, workloadOf, type DeviceLanguage } from "./device-tasks";
import { DeviceInterference } from "./DeviceInterference";
import { DeviceLaunch } from "./DeviceLaunch";
import { DeviceTimeline } from "./DeviceTimeline";
import { DeviceComparison, TransferCommand } from "./DeviceComparison";
import type { DeviceOrigin } from "./device-comparison";
import { GoalSetup, RunGoals, goalArgs } from "./DeviceGoalPanel";
import { parseDeviceReceipt, portableRecipe, stageFailures, type Receipt, type Stage } from "./device-receipt";
export { parseDeviceReceipt, comparisonBlockers } from "./device-receipt";

const feedback = "https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml";
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

function command(r?: Receipt["recipe"], language: DeviceLanguage = "zh") {
  const model = r?.api === "openai" ? "--api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID" : r ? "--model MODEL_ID" : "--model qwen3.5:0.8b";
  const inputLanguage = r ? r.inputLanguage ?? "zh" : language;
  const languageArgs = inputLanguage === "zh" ? "" : "--language " + inputLanguage + " ";
  const args = !r ? "" : [
    "--levels " + r.levels.join(","), "--requests " + r.requests, "--windows " + r.windows,
    r.rate && "--rate " + r.rate, r.queue !== 2 && "--queue " + r.queue,
    r.deadlineMs !== 5000 && "--deadline-ms " + r.deadlineMs,
    r.timeoutMs !== 30000 && "--timeout-ms " + r.timeoutMs,
    r.maxSeconds !== 180 && "--max-seconds " + r.maxSeconds,
    workloadOf(r.id) === "control" && "--workload control",
    workloadOf(r.id) === "mixed" && "--workload mixed",
    r.pressureLimit && "--pressure-limit " + r.pressureLimit,
    r.timing === "buffered" && "--timing buffered", goalArgs(r.goals),
  ].filter(Boolean).join(" ") + " ";
  return "node scripts/local-device-check.mjs " + model + " " + languageArgs + args +
    (r?.api === "openai" ? "" : "--verify-artifact ") + "--out summary.json";
}

const total = (rows: Stage[], key: keyof Stage) => rows.reduce((n, row) => n + Number(row[key]), 0);
function goodput(rows: Stage[]) {
  const duration = total(rows, "durationMs");
  return !duration || rows.some(s => s.incomplete) ? null : total(rows, "correctTimely") * 60000 / duration;
}
function ms(n: number | null) {
  return n === null ? "—" : Math.round(n).toLocaleString("zh-CN") + " ms";
}
function range(rows: Stage[], key: "firstVisibleP50Ms" | "p50Ms") {
  const values = rows.map(s => s[key]);
  if (!values.every(num) || (key === "firstVisibleP50Ms" && rows.some(s => s.firstVisibleCount !== s.succeeded))) return "—";
  const low = Math.round(Math.min(...values));
  const high = Math.round(Math.max(...values));
  return low === high ? ms(low) : low + "–" + high + " ms";
}
const label = (s: Stage) => s.mode === "closed" ? s.level + " 个在途" : s.rate + " 次/秒";
const card = "rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const hint = "text-sm leading-6 text-slate-600";

function Results({ report, protocol }: { report: Receipt; protocol: boolean }) {
  const { controller, recipe, stages, stopped } = report;
  const grouped = new Map<string, Stage[]>();
  for (const s of stages) {
    const key = label(s);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)!.push(s);
  }
  const groups = Array.from(grouped.values());
  const max = Math.max(1, ...groups.map(g => goodput(g) ?? 0));
  const os = ({ darwin: "macOS", win32: "Windows", linux: "Linux" } as Record<string, string>)[controller.platform] ?? controller.platform;
  const local = report.execution.source === "user-declared-local";
  const remote = report.execution.source === "user-declared-remote";
  const last = stages.at(-1);
  const cause = last?.failure;
  const paused = cause?.httpStatus === 429 || cause?.httpStatus === 503;
  const stop = stopped && ({ "unsafe-escalation": "压力读数缺失或出现内存警告，未升档",
    "pressure-unavailable": "内存压力读数中断，已停止派发",
    "window-below-target": recipe.goals ? "当前窗口未满足升档目标，未再加压" : "未设目标，只有全部按时答对才会继续升档",
    "memory-pressure": "控制机内存压力超限，已停止新请求", "artifact-mismatch": "本机模型摘要、量化或引擎版本不符或缺失，未发起推理", budget: "时间预算用尽", cancelled: "手动停止", "stage-failed": "窗口异常", "warmup-failed": "预热失败" } as Record<string, string>)[stopped];
  return <>
    <section className="rounded-2xl bg-slate-950 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{controller.chip ?? "未知芯片"} · {controller.memoryGiB.toFixed(0)} GiB</h2>
        <span className="rounded-full border border-teal-300/30 bg-teal-400/10 px-3 py-1 text-xs text-teal-200">
          {local ? "用户声明在本机推理" : remote ? "用户声明在远端推理 · 仅识别控制机" : "仅识别控制机 · 执行端未知"}
        </span>
      </div>
      <p className="mt-1 text-sm text-slate-300">{os} {controller.arch}　·　Node {controller.node}　·　{recipe.api === "ollama" ? "Ollama" : "OpenAI 兼容接口"}　·　{new Date(report.startedAt).toLocaleString("zh-CN", { hour12: false })}</p>
      <div className="mt-5 grid grid-cols-2 gap-5 border-t border-white/15 pt-5 md:grid-cols-4">
        {[
          ["计划请求", total(stages, "planned")], ["成功完成", total(stages, "succeeded")],
          ["按时且正确", total(stages, "correctTimely")], ["超时 / 未派发", total(stages, "timeouts") + " / " + total(stages, "unsent")],
        ].map(([key, value]) => <div key={key}><p className="text-sm text-slate-300">{key}</p><div className={"mt-1 text-3xl font-semibold tabular-nums " + (key === "按时且正确" ? "text-teal-300" : "")}>{value}</div></div>)}
      </div>
      {stop && <p className="mt-4 text-amber-200">{stop}。仅统计已开始的窗口，中断的窗口不折算吞吐量。</p>}
      {last && cause && <p className="mt-2 text-amber-200">
        {label(last)} · 第 {last.window} 窗第 {cause.index + 1} 题，{stageFailures[cause.status]}
        {cause.httpStatus && `（HTTP ${cause.httpStatus}）`}。已停止派发，未派发 {last.unsent} 项。
        {paused ? "请先确认服务已恢复，再用单请求复测。" : "请先核对模型和服务状态，再用原配方重测。"}
      </p>}
    </section>
    {!protocol && <RunGoals report={report} />}
    {!protocol && <DeviceTimeline key={report.runId} report={report} />}
    {stages.length > 0 && <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">负载表现</h2>
        <p className={hint}>每窗 {recipe.requests} 次 · 时限 {recipe.deadlineMs / 1000} 秒 · 题目语言 {deviceLanguages[recipe.inputLanguage ?? "zh"]} · 单独预热 {ms(report.warmup.elapsedMs)}</p>
      </div>
      <p className={"mt-1 " + hint}>{workloadOf(recipe.id) === "control" ? "同一笔实付金额，分别加入 1 或 24 条带编号或标价的作废记录。" : workloadOf(recipe.id) === "mixed" ? "长短收据交替，长题包含 24 条已作废记录。" : "短收据抽取。"}仅输出含正确数字金额的单字段 JSON，且从计划到达到返回满足时限，才计入有效吞吐。</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[710px] text-right text-sm tabular-nums">
          <thead className="bg-slate-50 text-slate-600"><tr>
            <th className="p-3 text-left font-medium">负载档</th>
            {["窗口", "按时且正确", "首字 P50", "总耗时 P50"].map(c => <th key={c} className="px-2 font-medium">{c}</th>)}
            <th className="w-[30%] px-3 font-medium">有效吞吐 · 项/分钟</th>
          </tr></thead>
          <tbody>{groups.map(rows => {
            const s = rows[0], value = goodput(rows);
            return <tr className="border-b border-slate-100" key={label(s)}>
              <th className="p-3 text-left font-semibold">{label(s)}{s.mode === "rate" && <span className="ml-2 text-xs font-normal text-slate-500">定时</span>}</th>
              <td className="px-2">{rows.length}</td><td className="px-2">{total(rows, "correctTimely")} / {total(rows, "planned")}</td>
              <td className="px-2">{range(rows, "firstVisibleP50Ms")}</td><td className="px-2">{range(rows, "p50Ms")}</td>
              <td className="p-3"><div className="flex items-center gap-3">
                <div className="h-2 flex-1 rounded-full bg-slate-100"><div style={{ width: ((value ?? 0) / max * 100) + "%" }} className={"h-full rounded-full " + (s.mode === "closed" ? "bg-teal-600" : "bg-sky-500")} /></div>
                <span className="w-14 font-semibold">{value?.toFixed(1) ?? "—"}</span>
              </div></td>
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-4 text-xs leading-5 text-slate-500">区间为各窗口中位数的最小值至最大值，首字以客户端观测为准。按各档总时长含排空折算，定时档受投递速率限制。在途数不代表并行解码数或用户容量。</p>
      <details className="mt-4 border-t border-slate-200 pt-4">
        <summary className="cursor-pointer text-sm font-medium text-teal-800">逐窗口明细 · {stages.length} 个窗口</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
            <thead><tr>{["负载", "窗口", "派发/计划", "答错", "超时", "队满", "未派发", "取消", "失败", "入队", "排队 P50", "排空", "按时/秒", "按时且正确/分", "按时且正确", "首增量 P50", "P95", "P99"].map(k => <th className="p-2 font-medium" key={k}>{k}</th>)}</tr></thead>
            <tbody>{stages.map((s, i) => <tr key={i} className="border-t border-slate-100">
              {[label(s), s.window, s.dispatched + "/" + s.planned, s.succeeded - s.correct, s.timeouts, s.queueFull, s.unsent, s.cancelled, s.failed,
                s.queued ?? "—", ms(s.queueP50Ms), ms(s.drainMs ?? null), s.serviceGoodputRps?.toFixed(2) ?? "—", s.businessGoodputPerMin?.toFixed(1) ?? "—",
                s.correctTimely, ms(s.firstDeltaP50Ms ?? null), ms(s.p95Ms), ms(s.p99Ms)].map((x, j) => <td className="p-2" key={j}>{x}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <p className={hint}>排队从计划到达算到实际派发，队满计入未派发。每秒速率只要求按时完成，每分钟任务量另要求答对，均计入排空时间。成功数少于 20 或 100 时，分别隐藏 P95 或 P99。</p>
      </details>
    </section>}
    <p className="break-words px-1 text-xs leading-5 text-slate-500">
      配方 {recipe.id} · {report.recipeSha256.slice(0, 12)}　/　模型名摘要 {report.modelHash.slice(0, 12)}　/　运行 {report.runId.slice(0, 8)}。
      {report.artifact?.status === "catalog-match"
        ? `Ollama ${report.artifact.version} · ${report.artifact.quantization} · 运行前后目录摘要一致 ${report.artifact.digest.slice(0,12)}。未核实实际加载的权重和设备来源。`
        : report.artifact?.status === "changed" ? "运行前后目录记录有变化，请重新测试。" : "未验证制品身份和设备来源。"}
    </p>
  </>;
}

export function DeviceCheckPanel() {
  const [language, setLanguage] = useState<DeviceLanguage>("zh");
  const [report, setReport] = useState<Receipt>();
  const [origin, setOrigin] = useState<DeviceOrigin>("unspecified");
  const [second, setSecond] = useState<Receipt>();
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState("");
  const loadId = useRef(0);
  const cmd = command(report?.recipe, language);
  const mixed = report && workloadOf(report.recipe.id)==="mixed" ? report :
    second && workloadOf(second.recipe.id)==="mixed" ? second : undefined;
  const control = report && workloadOf(report.recipe.id)==="control" ? report :
    second && workloadOf(second.recipe.id)==="control" ? second : undefined;
  async function read(file: File, compare = false) {
    const current = ++loadId.current;
    setCopied("");
    setError(false);

    try {
      const data = await parseDeviceReceipt(file);
      if (current === loadId.current) {
        setOrigin("unspecified");
        if (compare) setSecond(data);
        else { setReport(data); setSecond(undefined); }
      }
    } catch {
      if (current === loadId.current) setError(true);
    }
  }
  return <main lang="zh-CN" className="load-check mx-auto max-w-6xl space-y-5 px-4 py-7 sm:px-8 sm:py-10">
    <header className="flex flex-wrap items-center justify-between gap-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">模型评测</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">设备与并发测试</h1>
      </div>
      <div className="flex flex-wrap items-center gap-3">
      {report && <label className="cursor-pointer rounded-xl border border-teal-700 px-4 py-3 text-sm font-medium text-teal-800 hover:bg-teal-50 focus-within:ring-4 focus-within:ring-teal-200">
        {second ? "更换对照" : "导入第二份对照"}
        <input type="file" className="sr-only" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file, true);
        }} />
      </label>}
      <label className="cursor-pointer rounded-xl bg-teal-700 px-5 py-3 text-sm font-medium text-white hover:bg-teal-800 focus-within:ring-4 focus-within:ring-teal-200">
        {report ? "更换摘要" : "导入自测摘要"}
        <input type="file" className="sr-only" accept=".json,application/json" onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void read(file);
        }} />
      </label>
      </div>
    </header>
    {error && <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">无法校验结果。{report && "当前结果已保留。"}请在本机或 HTTPS 页面导入原始摘要，检查是否误选了配方或逐题明细。</p>}
    {!report && <p className={hint}>导入第一份摘要后，选择「导入第二份对照」。请在两端核对模型并确认本机执行。</p>}
    {!report && <fieldset className={card}>
      <legend className="sr-only">测试语言</legend>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-semibold">收据语言</span>
        {(Object.keys(deviceLanguages) as DeviceLanguage[]).map(code =>
          <label key={code} className="flex cursor-pointer items-center gap-1.5 py-1 text-sm">
            <input type="radio" className="accent-teal-700" name="workload-language" checked={language===code}
              onChange={() => { setLanguage(code); setCopied(""); }} />
            <span lang={code}>{deviceLanguages[code]}</span>
          </label>)}
      </div>
      <p className={"mt-1 " + hint}>同时更新下方目标、专项和快速测试命令。不同语言的输入长度与分词不同，请用同一语言的配方对照设备。</p>
    </fieldset>}
    {!report && <DeviceLaunch loaded={data=>{loadId.current++; setOrigin("unspecified"); setReport(data); setError(false);setCopied("");}} />}
    {!report && <GoalSetup language={language} />}
    {!report && <details className={card}>
      <summary className="cursor-pointer font-medium">专项测试 · 作废金额干扰</summary>
      <p className={"my-3 " + hint}>对同一张收据，分别加入 1 条或 24 条作废记录，再把标价替换为货架编号。单并发，每轮 4 笔实付金额，共 16 次请求。先确认 Ollama 使用本地模型，再在项目目录运行。在本页导入 control.json 查看结果。</p>
      <code className="block break-all rounded-lg bg-slate-100 p-3 text-sm">node scripts/local-device-check.mjs --model qwen3.5:0.8b{language !== "zh" ? " --language " + language : ""} --workload control --levels 1 --requests 16 --local-execution --verify-artifact --out control.json</code>
    </details>}
    {mixed && <DeviceInterference key={mixed.runId+(control?.runId??"")} mixed={mixed} control={control} />}
    {report && second && !(mixed && control) && <DeviceComparison first={report} second={second} origin={origin} setOrigin={setOrigin} />}
    {report && second && <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">运行 A 详情</h2>
      <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={() => {
        loadId.current++; setReport(second); setSecond(report); setCopied(""); setError(false);
      }}>交换 A / B</button>
      <button className="text-sm text-teal-800 underline underline-offset-4" onClick={() => { loadId.current++; setSecond(undefined); setOrigin("unspecified"); setError(false); }}>移除对照</button>
    </div>}
    {report && <Results report={report} protocol={origin === "protocol"} />}
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{report ? "复用本次配方" : "快速测试 · 最多 12 次请求"}</h2>
        {report && <button className="text-sm font-medium text-teal-800 underline underline-offset-4" type="button"
          onClick={() => { loadId.current++; setReport(undefined); setSecond(undefined); setOrigin("unspecified"); setError(false); setCopied(""); window.scrollTo(0, 0); }}>
          返回设置新目标
        </button>}
        {report && <button type="button" className="text-sm text-teal-800 underline underline-offset-4" onClick={()=>{
          const link=document.createElement("a");
          link.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
          link.download="device-summary-"+report.runId+".json";
          link.click();
          setTimeout(()=>URL.revokeObjectURL(link.href),1000);
        }}>保存自测摘要</button>}
        {report && report.stopped !== "artifact-mismatch" && <button type="button"
          className="rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white" onClick={() => {
            const body = new Blob([JSON.stringify(portableRecipe(report), null, 2)], { type: "application/json" });
            const link = document.createElement("a");
            link.href = URL.createObjectURL(body);
            link.download = "device-recipe.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 1000);
          }}>下载公开配方</button>}
        <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={async () => {
          try { await navigator.clipboard.writeText(cmd); setCopied("已复制"); }
          catch { setCopied("请手动复制"); }
        }}>{copied || "复制命令"}</button>
      </div>
      <p className={"mt-2 " + hint}>在目标设备安装 Node 22，启动本地推理服务，进入项目根目录。{report ? "为保护隐私，摘要不含明文模型名。请将 MODEL_ID 和端口替换为实际值，确认量化和引擎版本一致。" : "将示例模型和端口换成实际值。"}确保输出文件不存在。仅在确认模型运行于本机时添加 <code>--local-execution</code>。</p>
      <pre className="mt-3 whitespace-pre-wrap break-all rounded-xl bg-slate-100 p-4 text-sm text-slate-800"><code>{cmd}</code></pre>
      {report && report.stopped !== "artifact-mismatch" && <details className="mt-3 rounded-xl bg-teal-50 px-4 py-3 text-sm text-teal-950">
        <summary className="cursor-pointer font-medium">带到另一台设备，或中断后重新测试</summary>
        <p className="mt-2 leading-6">复制本项目的 scripts/local-device-check.mjs 和下载的 device-recipe.json 到新目录，保留 scripts 子目录。配方仅携带公开题、运行参数、来源编号和可用的制品核对信息。目标机器需重新指定模型。已核验的配方要求目录摘要、量化与引擎版本一致。</p>
        <TransferCommand key={report.runId} data={report} />
        <p className="mt-2 leading-6">仅在上一轮已经结束后启动复测。每次从预热和第 1 窗重新开始，原结果保留。完成后选择「导入第二份对照」，打开 repeat.json。</p>
      </details>}
      <p className={"mt-2 " + hint}>如需对照两份摘要，请在两端均确认本机执行。Ollama 的 <code>--verify-artifact</code> 会在测试前后读取本机模型目录和版本，只保留所选模型的摘要、量化和引擎版本。旧摘要和其他接口仍可单独查看。</p>
      <p className={"mt-3 " + hint}>页面只在浏览器内读取文件，不会上传。反馈前请检查设备信息和模型名摘要，隐藏个人资料、目录、凭据与原答。 </p>
      <a href={feedback} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium text-teal-800 underline underline-offset-4">向项目反馈设备与环境差异 ↗</a>
    </section>
  </main>;
}
