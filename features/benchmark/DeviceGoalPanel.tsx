"use client";

import type { DeviceLanguage } from "./device-tasks";
import { useState } from "react";
import { evalDeviceGoals, isDeviceGoals, type DeviceGoals } from "./device-goals";

type DeviceReceipt = Parameters<typeof evalDeviceGoals>[0];
const ms = (value: number | null) => value === null ? "未测" : value.toLocaleString("zh-CN", { maximumFractionDigits: 3 }) + " ms";
const tint = {
  pass: "border-teal-200 bg-teal-50 text-teal-900",
  fail: "border-amber-300 bg-amber-50 text-amber-950",
  unknown: "border-slate-200 bg-slate-50 text-slate-700",
};
const labels = { pass: "达标", fail: "未达标", unknown: "待核实" };

export function RunGoals({ report }: { report: DeviceReceipt & {recipe: {deadlineMs: number}} }) {
  const { goals, deadlineMs } = report.recipe;
  if (!goals) return <p className="px-1 text-sm text-slate-600">这次运行没有预设目标，可以查看实测值。要判断负载档位，请新建目标后再测。</p>;
  const result = evalDeviceGoals(report);
  return <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
    <div>
      <p className="text-xs font-semibold tracking-widest text-teal-700">逐窗核验 · 仅固定在途</p>
      <h2 className="mt-1 text-xl font-semibold">{result.summary}</h2>
      <p className="mt-1 text-sm leading-6 text-slate-600">
        每题 {deadlineMs / 1000} 秒内答对 · 每分钟至少 {goals.minGoodput} 项 · 允许未达标 {goals.maxMissPct}% ·
        {goals.firstP50Ms === null ? " 不限首字等待" : " 首字 P50 ≤ " + ms(goals.firstP50Ms)}
      </p>
      {result.reasons.length > 0 && <p className="mt-2 text-sm text-amber-900">{result.reasons.join(" ")}</p>}
    </div>
    {result.levels.map(level => <div key={level.level} className="grid items-center gap-2 border-t border-slate-100 pt-3 md:grid-cols-[9rem_1fr]">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold">{level.level} 个在途 · {labels[level.status]}</h3>
        {level.status === "unknown" && <p className="text-xs text-slate-600">{level.reasons.join("，")}</p>}
      </div>
      <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
        {level.windows.map(w => <div key={w.window} className={"rounded-xl border p-3 text-xs leading-5 tabular-nums " + tint[w.status]}>
          <div className="flex flex-wrap justify-between gap-2"><span>第 {w.window} 窗</span><strong>{labels[w.status]}</strong></div>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2">
            <strong className="text-base">{w.goodput?.toFixed(1) ?? "—"} 项/分</strong><span>首字 {ms(w.firstP50Ms)}</span>
          </div>
          {w.reasons.length > 0 && <p className="mt-1">{w.reasons.join("，")}{w.missPct ? " · 未达标 " + w.missPct.toFixed(1) + "%" : ""}</p>}
        </div>)}
      </div>
    </div>)}
    <p className="text-xs leading-5 text-slate-600">{result.highestLevel && report.pressure && `从不超过 ${result.highestLevel} 个在途请求开始复测。 `}{!report.pressure && "旧摘要未记录内存压力，仅回看历史结果。"}每档至少 3 窗，逐窗都达标才计入连续通过的档位。超时、未派发和答错均占计划分母。窗口折算量只适用于本次收据任务，无法推断长期容量。</p>
  </section>;
}

export function CommonLevel({ first, second }: { first: DeviceReceipt; second: DeviceReceipt }) {
  if (!first.recipe.goals || !second.recipe.goals) return null;
  const a = evalDeviceGoals(first).highestLevel;
  const b = evalDeviceGoals(second).highestLevel;
  const text = (n: number | null) => n === null ? "未确认" : n + " 档";
  return <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-teal-50 px-4 py-3 text-teal-950">
    <strong>{a && b ? "两次均连续达标至 " + Math.min(a, b) + " 个在途请求" : "没有可确认的共同达标档位"}</strong>
    <span className="text-sm">A · {text(a)}　B · {text(b)}</span>
  </div>;
}

export function goalArgs(g?: DeviceGoals) {
  if (!g) return "";
  return "--min-goodput " + g.minGoodput + " --max-miss-pct " + g.maxMissPct +
    (g.firstP50Ms === null ? "" : " --first-p50-ms " + g.firstP50Ms);
}

const inputStyle = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base tabular-nums text-slate-950 focus:border-teal-700";
export function GoalSetup({ language = "zh" }: { language?: DeviceLanguage }) {
  const [values, setValues] = useState({ model: "qwen3.5:0.8b", deadline: "5000", min: "80", miss: "0", first: "250" });
  const [single, setSingle] = useState(false);
  const [local, setLocal] = useState(false);
  const [mixed, setMixed] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const [extended, setExtended] = useState(false);
  const [privateLog, setPrivateLog] = useState(false);
  const [cautious, setCautious] = useState(false);
  const [copied, setCopied] = useState("");
  const goals = { minGoodput: Number(values.min), maxMissPct: Number(values.miss), firstP50Ms: values.first === "" ? null : Number(values.first) };
  const deadline = Number(values.deadline);
  const valid = /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,255}$/.test(values.model)
    && isDeviceGoals(goals) && !!values.miss && Number.isInteger(deadline) && deadline > 0 && deadline <= 300000;
  // Preserve the default recipe. For longer deadlines allow room for slower devices,
  // still cap the whole run even when the per-request deadline is very large.
  const requests = extended ? 24 : 8, windows = extended ? 5 : 3;
  const count = requests * windows * ((single ? 1 : 3) + Number(scheduled));
  const serial = 1 + requests * windows * ((single ? 1 : 1.75) + Number(scheduled));
  const plannedSeconds = Math.ceil(serial * deadline / 1000);
  const budgetSeconds = deadline > 5000 || scheduled || extended
    ? Math.min(1800, Math.max(180, plannedSeconds)) : 180;
  const cmd = valid ? "node scripts/local-device-check.mjs --model " + values.model + " --levels " + (single ? "1" : "1,2,4") +
    " --requests " + requests + " --windows " + windows + " --deadline-ms " + deadline + " " + goalArgs(goals) +
    (deadline > 30000 ? " --timeout-ms " + deadline : "") +
    (budgetSeconds > 180 ? " --max-seconds " + budgetSeconds : "") +
    (language === "zh" ? "" : " --language " + language) +
    (mixed ? " --workload mixed" : "") + (scheduled ? " --rate 2 --queue 1" : "") +
    (cautious ? " --pressure-limit warning" : "") +
    (privateLog ? " --details private.json --failure-answers" : "") +
    (local ? " --local-execution" : "") + " --verify-artifact --out goals.json" : "";
  const field = (k: keyof typeof values, title: string, min?: number, max?: number) =>
    <label className="block text-sm font-medium text-slate-700">{title}
      <input className={inputStyle} value={values[k]} type={k === "model" ? "text" : "number"} min={min} max={max}
        placeholder={k === "first" ? "留空即不限" : undefined}
        onChange={e => setValues({ ...values, [k]: e.target.value })}/>
    </label>;
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">为本次 Ollama 自测设定目标</h2>
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
        {["只测单请求", "依次测 1、2、4 档"].map((label,i) =>
          <button type="button" key={label} aria-pressed={single === (i === 0)} onClick={() => setSingle(i === 0)}
            className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 aria-pressed:bg-white aria-pressed:text-teal-800 aria-pressed:shadow-sm">{label}</button>)}
      </div>
    </div>
    <p className="text-sm leading-6 text-slate-600">下方是示例目标，可按自己的等待习惯改动。先启动本机 Ollama，再复制命令到项目根目录执行。结束后从右上角导入生成的 goals.json。</p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {field("model","Ollama 模型名")}
      {field("deadline","每题最长等待（ms）",1,300000)}
      {field("min","每分钟至少答对（项）",1,60000)}
      {field("miss","允许未达标（%）",0,99)}
      {field("first","首字 P50 上限（ms）",1,300000)}
    </div>
    <div className="grid gap-x-4 gap-y-2 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
      {!single && <p className="text-sm leading-6 text-slate-600">从 1 个在途请求开始。每窗达到目标、内存压力读数完整且正常，才会增加至 2、4 个。定时到达另列。</p>}
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={mixed} onChange={e=>setMixed(e.target.checked)}/>长短收据交替，每窗各 {requests / 2} 题</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={scheduled} onChange={e=>setScheduled(e.target.checked)}/>加测每秒 2 项，允许排队 1 项</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={cautious} onChange={e=>setCautious(e.target.checked)}/>内存警告即停（默认严重时停）</label>
      <label><input type="checkbox" className="mr-2 accent-teal-700" checked={privateLog} onChange={e=>setPrivateLog(e.target.checked)}/>本机保留逐题时间线和失败原答</label>
      <label className="sm:col-span-2"><input type="checkbox" className="mr-2 accent-teal-700" checked={extended} onChange={e=>setExtended(e.target.checked)}/>加长测试 · 每档 5 窗，每窗 24 题</label>
      {extended && <p className="text-xs leading-5 text-slate-600 sm:col-span-2">建议先跑完短测。每窗成功至少 20 次才显示 P95。长时间运行可能增加内存和散热压力。</p>}
      {valid && plannedSeconds > 1800 && <p className="text-xs leading-5 text-amber-800 sm:col-span-2">总时限为 30 分钟。按每题最长等待估算，可能无法测完。建议先只测单请求或减少测试项目。</p>}
      {scheduled && <p className="text-xs leading-5 text-slate-600 sm:col-span-2">请先确认固定档表现稳定。定时档只观察排队与排空，不参与建议档位计算。</p>}
      {privateLog && <p className="text-xs leading-5 text-amber-800 sm:col-span-2">private.json 可能包含模型原答，仅供本地导入核查。不要分享此文件。</p>}
    </div>
    <label className="flex items-start gap-2 text-sm leading-6">
      <input type="checkbox" className="mt-1 size-4 accent-teal-700" checked={local} onChange={e=>setLocal(e.target.checked)}/>
      我确认模型在执行命令的设备上运行。未确认时只展示观测值。
    </label>
    <div className="rounded-xl bg-slate-950 p-4 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>1 次预热 + {count} 次计时请求 · 每档 {windows} 窗 × {requests} 题 · 总时限 {valid ? budgetSeconds : "—"} 秒</span>
        <button type="button" disabled={!cmd} className="rounded-lg bg-teal-300 px-3 py-2 font-medium text-slate-950 disabled:opacity-50"
          onClick={async()=>{try {await navigator.clipboard.writeText(cmd);setCopied(cmd);}catch{setCopied("manual");}}}>
          {cmd && copied === cmd ? "已复制" : copied === "manual" ? "请手动复制" : "复制自测命令"}
        </button>
      </div>
      {cmd ? <pre className="mt-3 whitespace-pre-wrap break-all text-sm leading-6 text-slate-200"><code>{cmd}</code></pre>
        : <p role="alert" className="mt-3 text-sm text-amber-200">请检查模型名和整数范围。等待 1–300000 ms，任务量 1–60000，未达标比例 0–99%。</p>}
    </div>
    <p className="text-xs leading-5 text-slate-600">使用已有本地模型，先确认服务不会转发到付费端点。测试前后读取所选模型的目录摘要、量化和引擎版本。目标随配方保存，改目标需重新运行。输出文件已存在时请改用新文件名。</p>
  </section>;
}
