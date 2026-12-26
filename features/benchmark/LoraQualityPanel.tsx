"use client";

import React, { useMemo, useState } from "react";
import { explanation } from "./decision-copy";
import Link from "next/link";
import { inspectLoraQuality } from "./lora-quality";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";

type Props = { isEnglish?: boolean; input: UpgradeReportInput; pairs: UpgradePair[] };
type Analysis = ReturnType<typeof inspectLoraQuality>;

function reason(result: Analysis, en: boolean) {
  const { rows, wrongValue, candidateCounts } = result;
  if (!rows.some(r => r.checksValues)) return en ? "Format only. Specify expected field values to check content quality." : "这里只检查了格式。补上字段预期值后，才能判断业务内容是否改善。";
  if (wrongValue) return en ? "Candidate answers with valid format but wrong field values · " + wrongValue : "候选有 " + wrongValue + " 份答卷格式合格，业务值却有误。请先核对下方差异。";
  if (candidateCounts.unknownValue === rows.length) return en ? "Field values are unverified. Inspect the answers, types and rules." : "候选的业务值均无法核对。请先检查原答、字段类型与判分条件。";
  const improved = rows.filter(r => r.baseline.value === false && r.candidate.value === true).length;
  const regressed = rows.filter(r => r.baseline.value === true && r.candidate.value === false).length;
  const both = rows.filter(r => r.baseline.value !== null && r.candidate.value !== null).length;
  if (en) return "Comparable fields across " + both + " pairs · improved " + improved + " · regressed " + regressed;
  return "有 " + both + " 对能同时核对业务值，其中 " + improved + " 对改对，" + regressed + " 对改错。";
}

function RowReview({ rows, en }: { en: boolean; rows: Analysis["rows"] }) {
  const [id, setId] = useState("");
  const selected = rows.find(r => r.pair.id === id) ??
    rows.find(r => r.candidate.format && r.candidate.value === false) ??
    rows.find(r => r.candidate.strict !== r.baseline.strict) ?? rows[0];
  const { pair } = selected;
  return <details className="mt-3">
    <summary className="cursor-pointer font-medium text-cyan-200">{en ? "Check format and field values by task" : "逐题核对格式和业务值"}</summary>
    <label className="mt-3 block">
      {en ? "Task and round" : "选择题目与轮次"}
      <select className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 p-2"
        value={pair.id} onChange={e => setId(e.target.value)}>
        {rows.map(({ pair: p }, i) => <option key={p.id} value={p.id}>
          {i + 1}. {p.prompt.slice(0, 48)} · {en ? "Round " + p.round : "第 " + p.round + " 轮"}{p.regressionId ? (en ? " · Prior failure" : " · 旧错") : p.holdout ? (en ? " · Holdout" : " · 留出") : ""}
        </option>)}
      </select>
    </label>
    <p dir="auto" className="my-2 whitespace-pre-wrap break-words">{pair.prompt}</p>
    <div className="grid gap-2 md:grid-cols-2">
      {(["baseline", "candidate"] as const).map(side => <div key={side} className="min-w-0 rounded-xl bg-slate-950 p-3">
        <div className="font-semibold">{side === "baseline" ? (en ? "Baseline" : "当前") : (en ? "Candidate" : "候选")}</div>
        <p className="my-2 break-words text-slate-300">{en ? selected[side].strict === null ? "Replay unavailable" : selected[side].strict ? "Replay passed" : selected[side].format ? "Incorrect field value" : "Invalid format or field type" : selected[side].note}</p>
        <pre dir="auto" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all text-xs">{pair[side]?.outputText || (en ? "No saved answer" : "没有保存原答")}</pre>
      </div>)}
    </div>
  </details>;
}

function Scene({ input, pairs, isEnglish: en = false }: Props) {
  const t = (zh: string, english:string) => en ? english : zh;
  const result = useMemo(() => inspectLoraQuality(input, pairs), [input, pairs]);
  const { rows, choices, problems, template } = result;
  const identity = (label:string) => !en ? label : label === "基座" ? "Base" : label.includes("未知") ? "Unverified" : label;
  const templateLabel = en ? (template === "一致" ? "matched" : template === "不一致" ? "different" : "unknown") : template;
  return <div className="min-w-0 border-t border-white/10 pt-3">
    <p className="font-medium"><bdi>{pairs[0].scenario}</bdi> · {identity(result.baseline)} → {identity(result.candidate)}</p>
    <p className={"mt-1 text-xs leading-5 " + (problems.length ? "text-amber-200" : "text-slate-300")}>
      {problems.length ? t("无法单独归因于 LoRA。","LoRA attribution unavailable. ") + problems.map(issue=>explanation(issue,en)).join(" · ") :
        t("基座引用、量化、运行环境与适配器挂载已核对","Base reference, quantization, runtime and adapter checked")} · {t("模板文件","Template file")} {templateLabel}
      {" · "}{t("基座引用摘要不能证明完整权重相同。","Reference hashes cannot verify full model weights.")}
    </p>
    {choices.planned > 0 && <section className="mt-3 space-y-2">
      <p className="font-medium">{t("公开选择题的质量变化", "Public multiple-choice changes")}</p>
      {choices.languages.map(group => <p key={group.shardId} className="break-words text-xs tabular-nums">
        <bdi>{group.shardId}</bdi> · {t("计划","Planned")} {group.planned}
        {" · "}{t("改对","Fixed")} {group.improved}
        {" · "}<span className={group.regressed ? "text-rose-300" : ""}>{t("改错","Regressed")} {group.regressed}</span>
        {" · "}{t("都通过","Both passed")} {group.bothPassed}
        {" · "}{t("都失败","Both failed")} {group.bothFailed}
        {" · "}{t("待核实","Unverified")} {group.unknown}
      </p>)}
      <p className="text-xs text-slate-300">
        {t("可核对的材料","Verified source groups")} {choices.sources} · {t("旧错另计","Prior failures excluded")} {choices.regressions}
        {" · "}{t("未匹配题库","Unmatched")} {choices.unassigned}
      </p>
      <p className="text-xs text-amber-200">{t(
        "只描述这批答卷的差异。多种译本和重复轮次共用来源。请用未参与训练与选优的个人任务确认 LoRA 收益。",
        "Descriptive only. Translations and repeats share a source. Confirm LoRA gains with private tasks held out from training and selection.",
      )}</p>
    </section>}
    {rows.length ? <>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="text-slate-400"><tr>
            {(en ? ["Configuration","Valid JSON","Type","Format","Value","Unknown value","Replay pass","Unverified replay"] : ["配置", "JSON 可解析", "类型正确", "格式合格", "业务值正确", "业务值未知", "复算通过", "复算待核实"]).map(col =>
              <th key={col} className="px-2 py-1 font-normal first:text-left">{col}</th>)}
          </tr></thead>
          <tbody>{(["baseline", "candidate"] as const).map(side => {
            const n = side === "baseline" ? result.baselineCounts : result.candidateCounts;
            return <tr key={side} className="border-t border-white/10">
              <th scope="row" className="px-2 py-2 text-left">{side === "baseline" ? (en ? "Baseline" : "当前") : (en ? "Candidate" : "候选")}</th>
              {[rows.filter(r => r[side].parse).length, rows.filter(r => r[side].types).length, n.format, n.value, n.unknownValue, n.strict, n.unknownStrict].map((v, i) =>
                <td key={i} className={"px-2 py-2 " + ((i === 4 || i === 6) && v ? "text-amber-200" : "")}>{v} / {rows.length}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-cyan-100">{reason(result,en)}</p>
      <p className="mt-1 text-xs leading-5 text-slate-400">
        {en ? <>{result.sources} JSON sources · {rows.length} planned pairs · {result.holdoutSources} holdout sources · {result.regressions} prior failure pairs.
          Holdout tags do not establish independence from training or checkpoint selection. Format covers structure and types.
          Value checks use expected values or amount tolerances. Replay requires complete answers and matching grades. Unverified pairs stay in the denominator.</> :
          <>{result.sources} 个 JSON 来源 · {rows.length} 对计划答卷，含 {result.holdoutSources} 个留出来源、{result.regressions} 对旧错。留出标记不能证明来源未参与训练或检查点选择。格式检查 JSON 结构和类型，业务值按预期值或金额容差核对。复算要求原答完整且与原判一致。待核实项保留在分母中，不计通过。原判见请求汇总的「严格通过」。</>}
      </p>
      <RowReview en={en} rows={rows} />
    </> : !choices.planned && <p className="mt-2 text-slate-300">{t("此场景只有偏好题，按盲评结果判断。","Only subjective tasks here. Use the blind review.")}</p>}
  </div>;
}

export function LoraQualityPanel({ input, pairs, isEnglish: en = false }: Props) {
  const groups = useMemo(() => {
    const scenes = new Map<string, UpgradePair[]>();
    for (const pair of pairs) {
      if (!scenes.has(pair.scenario)) scenes.set(pair.scenario, []);
      scenes.get(pair.scenario)!.push(pair);
    }
    return scenes;
  }, [pairs]);
  if (input.changeKind !== "lora" || !groups.size) return null;
  return <section aria-label={en ? "LoRA attribution" : "LoRA 质量归因"} className="my-3 space-y-3 rounded-2xl border border-cyan-300/20 bg-slate-950/40 p-4 text-sm text-slate-100 sm:p-5">
    <h4 className="text-lg font-semibold">{en ? "LoRA attribution" : "LoRA 质量归因"}</h4>
    {[...groups].map(([name, group]) => <Scene isEnglish={en} key={name} input={input} pairs={group} />)}
    <Link className="inline-block text-cyan-200 underline" href="/fine-tune#lora-retest">{en ? "Retest LoRA with independent material and 3 seeds. Check overhead and unloading." : "用独立材料和 3 个种子复测 LoRA，检查开销与卸载结果"}</Link>
  </section>;
}
