"use client";

import { useRef, useState } from "react";
import { GoalSetup, CommonLevel, RunGoals, goalArgs } from "./DeviceGoalPanel";
import { isDeviceGoals, type DeviceGoals } from "./device-goals";

type Stage = {
  mode: "closed" | "rate";
  level: number;
  window: number;
  rate: number | null;
  maxInFlight: number;
  incomplete: boolean;
  planned: number;
  dispatched: number;
  succeeded: number;
  correct: number;
  timely: number;
  correctTimely: number;
  timeouts: number;
  cancelled: number;
  failed: number;
  unsent: number;
  queueFull: number;
  durationMs: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  firstVisibleP50Ms: number | null;
  firstVisibleCount: number;
};

type Receipt = {
  schema: string;
  runId: string;
  startedAt: string;
  controller: { chip: string | null; platform: string; arch: string; memoryGiB: number; node: string };
  execution: { source: string };
  artifact?: { status: "unknown" | "changed" } |
    { status: "catalog-match"; version: string; digest: string; quantization: string };
  modelHash: string;
  recipeSha256: string;
  warmup: { elapsedMs: number | null; status: string };
  recipe: {
    api: "openai" | "ollama"; id: string; levels: number[]; windows: number; requests: number;
    rate: number | null; queue: number; deadlineMs: number; timeoutMs: number;
    timing: "auto" | "buffered"; maxSeconds: number;
    goals?: DeviceGoals;
    temperature: number; maxTokens: number; warmups: number; strictRule: string; tasksSha256: string;
  };
  stages: Stage[];
  stopped: string | null;
};

const feedback = "https://github.com/ChrisChen667788/Your-First-LLM-Studio/issues/new?template=device-feedback.yml";
const num = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;
const count = (n: unknown): n is number => num(n) && Number.isSafeInteger(n);
const short = (s: unknown): s is string => typeof s === "string" && /^[\w .()+@-]{1,100}$/.test(s);
const hash = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);

async function jsonSha(value: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, "0")).join("");
}

export async function parseDeviceReceipt(file: File) {
  if (file.size > 256 * 1024) throw Error();
  const data: Receipt = JSON.parse(await file.text());
  const { recipe: r, stages, controller: host, stopped } = data;
  if (data.schema !== "local-llm-lab.device-check.v1" || r.id !== "zh-receipt-amount.v1" ||
    !hash(data.recipeSha256) || !hash(data.modelHash) || typeof data.runId !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.runId) || typeof data.startedAt !== "string" ||
    !["unknown", "user-declared-local"].includes(data.execution.source) ||
    ![host.platform, host.arch, host.node].every(short) || (host.chip !== null && !short(host.chip)) ||
    !num(host.memoryGiB) || !Number.isFinite(Date.parse(data.startedAt)) ||
    !["openai", "ollama"].includes(r.api) || !["auto", "buffered"].includes(r.timing) ||
    !Array.isArray(r.levels) || !r.levels.length ||
    !r.levels.every((n, i) => [1, 2, 4].includes(n) && (!i || r.levels[i - 1] < n)) ||
    ![r.windows, r.requests, r.deadlineMs, r.timeoutMs, r.maxSeconds].every(n => count(n) && n > 0) ||
    !count(r.queue) || r.queue > 32 || r.windows > 5 || r.requests > 120 || r.requests < Math.max(...r.levels) ||
    r.deadlineMs > 300000 || r.timeoutMs > 300000 || r.maxSeconds > 1800 ||
    (r.goals !== undefined && !isDeviceGoals(r.goals)) ||
    r.temperature !== 0 || r.maxTokens !== 80 || r.warmups !== 1 || r.strictRule !== "one-numeric-amount-exact" ||
    (r.rate !== null && (!num(r.rate) || r.rate < 0.1 || r.rate > 20)) ||
    !Array.isArray(stages) || ![null, "budget", "cancelled", "stage-failed", "warmup-failed"].includes(stopped) ||
    !(data.warmup.elapsedMs === null || num(data.warmup.elapsedMs))) throw Error();
  const artifact = data.artifact;
  if (artifact !== undefined && (r.api !== "ollama" ||
      !["catalog-match", "unknown", "changed"].includes(artifact.status) ||
      (artifact.status === "catalog-match" && (!hash(artifact.digest) || !short(artifact.version) ||
        !/^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(artifact.version) || !short(artifact.quantization) ||
        !/^[\w.-]{1,32}$/.test(artifact.quantization))))) throw Error();
  const total = (r.levels.length + Number(Boolean(r.rate))) * r.windows;
  if (stages.length > total || (!stopped && (stages.length !== total || data.warmup.status !== "success"))) throw Error();
  stages.forEach((s, i) => {
    const group = Math.floor(i / r.windows);
    const rate = group === r.levels.length;
    if (s.mode !== (rate ? "rate" : "closed") || s.rate !== (rate ? r.rate : null) ||
      s.window !== i % r.windows + 1 || s.level !== r.levels[Math.min(group, r.levels.length - 1)] ||
      ![s.planned, s.dispatched, s.succeeded, s.correct, s.timely, s.correctTimely, s.timeouts, s.cancelled,
        s.failed, s.unsent, s.queueFull, s.maxInFlight, s.firstVisibleCount].every(count) ||
      typeof s.incomplete !== "boolean" || (!stopped && s.incomplete) ||
      !num(s.durationMs) || (!s.incomplete && !s.durationMs) ||
      ![s.p50Ms, s.p95Ms, s.p99Ms, s.firstVisibleP50Ms].every(n => n === null || num(n)) ||
      s.planned !== r.requests || s.dispatched + s.unsent !== s.planned || s.maxInFlight > s.level ||
      s.dispatched !== s.succeeded + s.timeouts + s.failed + s.cancelled || s.queueFull > s.unsent ||
      (s.correct > s.succeeded || s.timely > s.succeeded) ||
      (s.timeouts + s.cancelled > 0 && !s.incomplete) ||
      (s.maxInFlight > s.dispatched || (s.maxInFlight === 0) !== (s.dispatched === 0)) ||
      (!stopped && (s.timeouts || s.failed || s.cancelled || s.unsent !== s.queueFull)) ||
      (!rate && s.queueFull > 0) || (s.p50Ms === null) !== !s.succeeded ||
      (s.firstVisibleP50Ms === null) !== !s.firstVisibleCount ||
      (r.timing === "buffered" && s.firstVisibleCount > 0) ||
      s.correctTimely > Math.min(s.correct, s.timely) || s.correct + s.timely - s.correctTimely > s.succeeded ||
      s.firstVisibleCount > s.succeeded || (s.succeeded < 20 && s.p95Ms !== null) ||
      (s.succeeded < 100 && s.p99Ms !== null)) throw Error();
  });
  // Independently rebuild the public exercise. A self-consistent hash alone does not establish its content.
  const tasks = Array.from({ length: r.requests + 1 }, (_, i) => {
    const amount = 110 + (i - 1) * 7;
    return {
      prompt: `收据显示实付${amount}元。只输出一个 JSON 对象，唯一字段 amount 必须是数字，等于实付金额。不要解释。/no_think`,
      amount,
    };
  });
  if ((await jsonSha(tasks)) !== r.tasksSha256 || (await jsonSha(r)) !== data.recipeSha256) throw Error();
  return data;
}

export function comparisonBlockers(a: Receipt, b: Receipt) {
  if (a.runId === b.runId) return ["同一次运行，重复导入不会增加复测次数。"];
  const reasons: string[] = [];
  if (a.recipeSha256 !== b.recipeSha256) {
    const x = a.recipe.goals, y = b.recipe.goals;
    const fields = [
      x?.minGoodput !== y?.minGoodput && "每分钟任务量",
      x?.maxMissPct !== y?.maxMissPct && "允许未达标比例",
      x?.firstP50Ms !== y?.firstP50Ms && "首字 P50 上限",
      a.recipe.deadlineMs !== b.recipe.deadlineMs && "整题时限",
    ].filter(Boolean);
    reasons.push(fields.length ? "配方不同，请统一" + fields.join("、") + "后重测。" : "配方不同，请核对负载、时限和接口。");
  }
  if (a.stopped || b.stopped) reasons.push("存在中断或失败的测试，请先完整复跑。");
  if ([a,b].some(r => r.execution.source !== "user-declared-local")) reasons.push("执行设备未确认，不能按控制机归因。");
  const x = a.artifact, y = b.artifact;
  if (x?.status === "changed" || y?.status === "changed") reasons.push("测试前后模型目录记录或引擎版本发生变化。");
  else if (x?.status !== "catalog-match" || y?.status !== "catalog-match") reasons.push("缺少制品核对记录，同名模型可能使用不同权重。");
  else {
    if (x.digest !== y.digest || x.quantization !== y.quantization) reasons.push("模型目录摘要或量化不同。");
    if (x.version !== y.version) reasons.push("Ollama 版本不同。");
  }
  return reasons;
}

function command(r?: Receipt["recipe"]) {
  const model = r?.api === "openai" ? "--api openai --base http://127.0.0.1:1234/v1 --model MODEL_ID" : r ? "--model MODEL_ID" : "--model qwen3:0.6b";
  const args = !r ? "" : [
    "--levels " + r.levels.join(","), "--requests " + r.requests, "--windows " + r.windows,
    r.rate && "--rate " + r.rate, r.queue !== 2 && "--queue " + r.queue,
    r.deadlineMs !== 5000 && "--deadline-ms " + r.deadlineMs,
    r.timeoutMs !== 30000 && "--timeout-ms " + r.timeoutMs,
    r.maxSeconds !== 180 && "--max-seconds " + r.maxSeconds,
    r.timing === "buffered" && "--timing buffered", goalArgs(r.goals),
  ].filter(Boolean).join(" ") + " ";
  return "node scripts/local-device-check.mjs " + model + " " + args +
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
  if (!values.every(num)) return "—";
  const low = Math.round(Math.min(...values));
  const high = Math.round(Math.max(...values));
  return low === high ? ms(low) : low + "–" + high + " ms";
}
const label = (s: Stage) => s.mode === "closed" ? s.level + " 个在途" : s.rate + " 次/秒";
const card = "rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const hint = "text-sm leading-6 text-slate-600";

function Retest({ first, second }: { first: Receipt; second: Receipt }) {
  const reasons = comparisonBlockers(first, second);
  const describe = (r: Receipt) => {
    const host = r.controller, a = r.artifact;
    const model = a?.status === "catalog-match" ? `Ollama ${a.version} · ${a.quantization} · ${a.digest.slice(0, 12)}` :
      a?.status === "changed" ? "运行期间目录发生变化" : "制品未知";
    return `${host.chip ?? host.arch} · ${host.memoryGiB.toFixed(0)} GiB · ${model}`;
  };
  const loads = Array.from(new Set(first.stages.map(label)));
  return <section className={card} aria-live="polite">
    <h2 className="text-lg font-semibold">{reasons.length ? "暂不能对照" : "同一配方的两次运行"}</h2>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      {[first, second].map((r, i) => <div key={i} className="rounded-xl bg-slate-50 p-3 text-sm">
        <div className="font-medium">{i ? "B" : "A"}　{new Date(r.startedAt).toLocaleString("zh-CN", { hour12: false })} · {r.runId.slice(0, 8)}</div>
        <p className={"mt-1 " + hint}>{describe(r)}</p>
      </div>)}
    </div>
    {reasons.length ? <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-800">
      {reasons.map(reason => <li key={reason}>{reason}</li>)}
    </ul> : <>
      <CommonLevel first={first} second={second} />
      <div className="mt-4 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead><tr>{["负载档", "A 按时且正确", "B 按时且正确", "A 有效任务/分", "B 有效任务/分", "A 首字 P50", "B 首字 P50"].map(k =>
            <th className="p-2 font-medium first:text-left" key={k}>{k}</th>)}</tr></thead>
          <tbody>{loads.map(load => {
            const rows = [first, second].map(r => r.stages.filter(s => label(s) === load));
            return <tr className="border-t border-slate-100" key={load}>
              <th scope="row" className="p-2 text-left font-medium">{load}</th>
              {rows.map((g,i) => <td key={"n"+i} className="p-2">{total(g,"correctTimely")} / {total(g,"planned")}</td>)}
              {rows.map((g,i) => <td key={"v"+i} className="p-2 font-medium text-teal-800">{goodput(g)?.toFixed(1) ?? "—"}</td>)}
              {rows.map((g,i) => <td key={"t"+i} className="p-2">{range(g,"firstVisibleP50Ms")}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className={"mt-3 " + hint}>配方、模型目录摘要、量化及引擎版本相同。任务量按短窗口折算，首字为各窗口中位数的范围。两次运行可能来自同一台设备，无法确认独立复现或归因于硬件。</p>
    </>}
  </section>;
}

function Results({ report }: { report: Receipt }) {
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
  const stop = stopped && ({ budget: "时间预算用尽", cancelled: "手动停止", "stage-failed": "窗口异常", "warmup-failed": "预热失败" } as Record<string, string>)[stopped];
  return <>
    <section className="rounded-2xl bg-slate-950 p-5 text-white sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{controller.chip ?? "未知芯片"} · {controller.memoryGiB.toFixed(0)} GiB</h2>
        <span className="rounded-full border border-teal-300/30 bg-teal-400/10 px-3 py-1 text-xs text-teal-200">
          {local ? "用户声明在本机推理" : "仅识别控制机 · 执行端未知"}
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
    </section>
    <RunGoals report={report} />
    {stages.length > 0 && <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">负载表现</h2>
        <p className={hint}>每窗 {recipe.requests} 次 · 时限 {recipe.deadlineMs / 1000} 秒 · 单独预热 {ms(report.warmup.elapsedMs)}</p>
      </div>
      <p className={"mt-1 " + hint}>中文收据抽取。仅输出含正确数字金额的单字段 JSON，且从计划到达到返回满足时限，才计入有效吞吐。</p>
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
            <thead><tr>{["负载", "窗口", "派发/计划", "成功", "超时", "失败", "取消", "按时", "正确", "按时且正确", "P95", "P99"].map(k => <th className="p-2 font-medium" key={k}>{k}</th>)}</tr></thead>
            <tbody>{stages.map((s, i) => <tr key={i} className="border-t border-slate-100">
              {[label(s), s.window, s.dispatched + "/" + s.planned, s.succeeded, s.timeouts, s.failed, s.cancelled, s.timely, s.correct, s.correctTimely, ms(s.p95Ms), ms(s.p99Ms)].map((x, j) => <td className="p-2" key={j}>{x}</td>)}
            </tr>)}</tbody>
          </table>
        </div>
        <p className={hint}>每个窗口的成功数少于 20 或 100 时，分别隐藏 P95 或 P99。</p>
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
  const [report, setReport] = useState<Receipt>();
  const [second, setSecond] = useState<Receipt>();
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState("");
  const loadId = useRef(0);
  const cmd = command(report?.recipe);
  async function read(file: File, compare = false) {
    const current = ++loadId.current;
    setCopied("");
    setError(false);
    setSecond(undefined);
    if (!compare) setReport(undefined);
    try {
      const data = await parseDeviceReceipt(file);
      if (current === loadId.current) {
        if (compare) setSecond(data);
        else setReport(data);
      }
    } catch {
      if (current === loadId.current) setError(true);
    }
  }
  return <main lang="zh-CN" className="mx-auto max-w-6xl space-y-5 px-4 py-7 sm:px-8 sm:py-10">
    <header className="flex flex-wrap items-center justify-between gap-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">Benchmarks　/　Device check</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">本机负载自测</h1>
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
    {error && <p role="alert" className="rounded-lg bg-amber-50 p-4 text-amber-900">无法校验，请选择自测脚本生成的原始 summary.json，检查版本、配方摘要及完整计数。请在 localhost 或 HTTPS 打开页面。</p>}
    {!report && <GoalSetup />}
    {report && second && <Retest first={report} second={second} />}
    {report && second && <div className="flex items-center justify-between">
      <h2 className="text-lg font-semibold">运行 A 详情</h2>
      <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={() => {
        loadId.current++; setReport(second); setSecond(report); setCopied("");
      }}>交换 A / B</button>
      <button className="text-sm text-teal-800 underline underline-offset-4" onClick={() => { loadId.current++; setSecond(undefined); }}>移除对照</button>
    </div>}
    {report && <Results report={report} />}
    <section className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{report ? "复用本次配方" : "只想先试跑 12 题？"}</h2>
        {report && <button className="text-sm font-medium text-teal-800 underline underline-offset-4" type="button"
          onClick={() => { loadId.current++; setReport(undefined); setSecond(undefined); setError(false); setCopied(""); window.scrollTo(0, 0); }}>
          返回设置新目标
        </button>}
        <button type="button" className="text-sm font-medium text-teal-800 underline underline-offset-4" onClick={async () => {
          try { await navigator.clipboard.writeText(cmd); setCopied("已复制"); }
          catch { setCopied("请手动复制"); }
        }}>{copied || "复制命令"}</button>
      </div>
      <p className={"mt-2 " + hint}>在目标设备安装 Node 22，启动本地推理服务，进入项目根目录。{report ? "为保护隐私，摘要不含明文模型名。请将 MODEL_ID 和端口替换为实际值，确认量化和引擎版本一致。" : "将示例模型和端口换成实际值。"}确保输出文件不存在。仅在确认模型运行于本机时添加 <code>--local-execution</code>。</p>
      <pre className="mt-3 whitespace-pre-wrap break-all rounded-xl bg-slate-100 p-4 text-sm text-slate-800"><code>{cmd}</code></pre>
      <p className={"mt-2 " + hint}>如需对照两份摘要，请在两端均确认本机执行。Ollama 的 <code>--verify-artifact</code> 会在测试前后读取本机模型目录和版本，只保留所选模型的摘要、量化和引擎版本。旧摘要和其他接口仍可单独查看。</p>
      <p className={"mt-3 " + hint}>页面只在浏览器内读取文件，不会上传。反馈前请检查设备信息和模型名摘要，隐藏个人资料、目录、凭据与原答。 </p>
      <a href={feedback} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-medium text-teal-800 underline underline-offset-4">向项目反馈设备与环境差异 ↗</a>
    </section>
  </main>;
}
