"use client";

import { useMemo, useState } from "react";
import { inspectLoraQuality } from "./lora-quality";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";

type Props = { input: UpgradeReportInput; pairs: UpgradePair[] };
type Analysis = ReturnType<typeof inspectLoraQuality>;

function reason(result: Analysis) {
  const { rows, wrongValue, candidateCounts } = result;
  if (!rows.some(r => r.checksValues)) return "这里只检查了格式。补上字段预期值后，才能判断业务内容是否改善。";
  if (wrongValue) return "候选有 " + wrongValue + " 份答卷格式合格，业务值却有误。请先核对下方差异。";
  if (candidateCounts.unknownValue === rows.length) return "候选的业务值均无法核对。请先检查原答、字段类型与判分条件。";
  const improved = rows.filter(r => r.baseline.value === false && r.candidate.value === true).length;
  const regressed = rows.filter(r => r.baseline.value === true && r.candidate.value === false).length;
  const both = rows.filter(r => r.baseline.value !== null && r.candidate.value !== null).length;
  return "有 " + both + " 对能同时核对业务值，其中 " + improved + " 对改对，" + regressed + " 对改错。";
}

function RowReview({ rows }: { rows: Analysis["rows"] }) {
  const [id, setId] = useState("");
  const selected = rows.find(r => r.pair.id === id) ??
    rows.find(r => r.candidate.format && r.candidate.value === false) ??
    rows.find(r => r.candidate.strict !== r.baseline.strict) ?? rows[0];
  const { pair } = selected;
  return <details className="mt-3">
    <summary className="cursor-pointer font-medium text-cyan-200">逐题核对格式和业务值</summary>
    <label className="mt-3 block">
      选择题目与轮次
      <select className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 p-2"
        value={pair.id} onChange={e => setId(e.target.value)}>
        {rows.map(({ pair: p }, i) => <option key={p.id} value={p.id}>
          {i + 1}. {p.prompt.slice(0, 48)} · 第 {p.round} 轮{p.regressionId ? " · 旧错" : p.holdout ? " · 留出" : ""}
        </option>)}
      </select>
    </label>
    <p className="my-2 whitespace-pre-wrap break-words">{pair.prompt}</p>
    <div className="grid gap-2 md:grid-cols-2">
      {(["baseline", "candidate"] as const).map(side => <div key={side} className="min-w-0 rounded-xl bg-slate-950 p-3">
        <div className="font-semibold">{side === "baseline" ? "当前" : "候选"}</div>
        <p className="my-2 break-words text-slate-300">{selected[side].note}</p>
        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all text-xs">{pair[side]?.outputText || "没有保存原答"}</pre>
      </div>)}
    </div>
  </details>;
}

function Scene({ input, pairs }: Props) {
  const result = useMemo(() => inspectLoraQuality(input, pairs), [input, pairs]);
  const { rows, problems, template } = result;
  return <div className="min-w-0 border-t border-white/10 pt-3">
    <p className="font-medium">{pairs[0].scenario} · {result.baseline} → {result.candidate}</p>
    <p className={"mt-1 text-xs leading-5 " + (problems.length ? "text-amber-200" : "text-slate-300")}>
      {problems.length ? "无法单独归因于 LoRA。" + problems.join("，") :
        "基座修订、量化、运行环境与适配器挂载已核对"} · 模板文件{template}
    </p>
    {rows.length ? <>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="text-slate-400"><tr>
            {["配置", "格式合格", "业务值正确", "业务值未知", "复算通过", "复算待核实"].map(col =>
              <th key={col} className="px-2 py-1 font-normal first:text-left">{col}</th>)}
          </tr></thead>
          <tbody>{(["baseline", "candidate"] as const).map(side => {
            const n = side === "baseline" ? result.baselineCounts : result.candidateCounts;
            return <tr key={side} className="border-t border-white/10">
              <th scope="row" className="px-2 py-2 text-left">{side === "baseline" ? "当前" : "候选"}</th>
              {[n.format, n.value, n.unknownValue, n.strict, n.unknownStrict].map((v, i) =>
                <td key={i} className={"px-2 py-2 " + ((i === 2 || i === 4) && v ? "text-amber-200" : "")}>{v} / {rows.length}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-cyan-100">{reason(result)}</p>
      <p className="mt-1 text-xs leading-5 text-slate-400">
        {result.sources} 个来源 · {rows.length} 对计划答卷，含重复轮次及旧错。格式检查 JSON 结构和类型，业务值按预期值或金额容差核对。复算要求原答完整且与原判一致。待核实项保留在分母中，不计通过。原判见请求汇总的「严格通过」。
      </p>
      <RowReview rows={rows} />
    </> : <p className="mt-2 text-slate-300">此场景只有偏好题，按盲评结果判断。</p>}
  </div>;
}

export function LoraQualityPanel({ input, pairs }: Props) {
  const groups = useMemo(() => {
    const scenes = new Map<string, UpgradePair[]>();
    for (const pair of pairs) {
      if (!scenes.has(pair.scenario)) scenes.set(pair.scenario, []);
      scenes.get(pair.scenario)!.push(pair);
    }
    return scenes;
  }, [pairs]);
  if (input.changeKind !== "lora" || !groups.size) return null;
  return <section aria-label="LoRA 质量归因" className="my-3 space-y-3 rounded-2xl border border-cyan-300/20 bg-slate-950/40 p-4 text-sm text-slate-100 sm:p-5">
    <h4 className="text-lg font-semibold">LoRA 质量归因</h4>
    {[...groups].map(([name, group]) => <Scene key={name} input={input} pairs={group} />)}
  </section>;
}
