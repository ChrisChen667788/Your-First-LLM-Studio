"use client";

import { LoraQualityPanel } from "./LoraQualityPanel";
import { VerifyUpgrade } from "./VerifyUpgrade";
import { UpgradeRegressionControl } from "./UpgradeRegressionControl";
import { useMemo, useState } from "react";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  defaultUpgradePolicy,
  parseUpgradePolicy,
  scenarioPolicy,
  type UpgradeChoice,
  type UpgradePair,
  type UpgradePolicy,
  type UpgradeReportInput,
  type UpgradeVote,
  type UpgradeScenarioReport,
} from "./upgrade-report";

const fieldStyle = "w-full rounded border border-white/20 bg-slate-950 p-2 text-slate-100";
const actionStyle =
  "rounded border border-white/20 px-3 py-2 text-sm hover:border-cyan-300 disabled:opacity-50";
export function UpgradePolicyEditor({
  value: all,
  onChange: save,
  scenarios = [],
  revision = false,
}: {
  value: UpgradePolicy;
  onChange: (p: UpgradePolicy) => void;
  scenarios?: string[];
  revision?: boolean;
}) {
  const [selectedScene, setScene] = useState("");
  const scene = scenarios.includes(selectedScene) ? selectedScene : "";
  const { byScenario, ...common } = all;
  const value = scene && Object.hasOwn(byScenario ?? {}, scene) ? byScenario![scene] : common;
  const onChange = (p: UpgradePolicy) =>
    save(scene ? { ...all, byScenario: { ...byScenario, [scene]: p } } : { ...p, byScenario });
  const preset = (qualityWeight: number) =>
    onChange({ ...value, qualityWeight, latencyWeight: 100 - qualityWeight });
  let error = "";
  try {
    parseUpgradePolicy(value);
  } catch (e) {
    error = (e as Error).message;
  }
  const fields = [
    ["minSources", "最少独立来源", 1, 1],
    ["minGain", "最低改善幅度（0–1）", 0, 0.05],
    ["minimumQuality", "新材料最低严格通过率（0–1）", 0, 0.05],
    ["maxQualityLoss", "严格通过率允许下降的比例（0–1）", 0, 0.05],
    ["qualityWeight", "任务质量或口吻权重", 0, 1],
    ["latencyWeight", "速度权重", 0, 1],
    ["latencyStepMs", "值得换用的耗时改善（毫秒）", 1, 100],
    ["maxLatencyMs", "每题总耗时上限（毫秒，可留空）", 1, 1],
    ["maxMemoryGiB", "MLX 峰值上限（GiB，可留空）", 0.001, 0.1],
  ] as const;
  return (
    <fieldset className="space-y-3 rounded-xl border border-white/10 p-3">
      <legend>场景判定条件</legend>
      {scenarios.length > 0 && (
        <label className="block">
          适用场景
          <select className={fieldStyle} value={scene} onChange={(e) => setScene(e.target.value)}>
            <option value="">通用条件</option>
            {[...new Set(scenarios)].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm">
        这份结论适用于哪里
        <select
          className={fieldStyle}
          value={value.decisionScope ?? "pack"}
          onChange={(e) =>
            onChange(
              e.target.value === "confirmation"
                ? {
                    ...value,
                    decisionScope: "confirmation",
                    qualityWeight: 100,
                    latencyWeight: 0,
                    requireHoldout: true,
                  }
                : { ...value, decisionScope: "pack" },
            )
          }
        >
          <option value="pack">只判断这批材料</option>
          <option value="confirmation" disabled={revision}>
            用独立留出验证后续同类任务
          </option>
        </select>
      </label>
      <p className="text-sm text-slate-300">
        {value.decisionScope === "confirmation"
          ? "确认仅适用于事先选定、彼此独立的规则题。请一次跑完计划，勿用同一批材料反复选优。"
          : "结论只针对这批材料。严格通过率按规则题的来源等权计算，默认不接受退步。"}
        {revision && " 事后调整仅可用于探索，请切回“只判断这批材料”再修改。"}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={actionStyle} onClick={() => preset(100)}>
          正确或口吻优先
        </button>
        <button
          type="button"
          className={actionStyle}
          disabled={value.decisionScope === "confirmation"}
          onClick={() => preset(20)}
        >
          响应优先
        </button>
        <button type="button" className={actionStyle} onClick={() => onChange(defaultUpgradePolicy())}>
          恢复默认条件
        </button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {fields.map(([key, label, min, step]) => (
          <label key={key} className="text-sm">
            {label}
            <input
              className={fieldStyle}
              type="number"
              min={min}
              step={step}
              max={
                ["minGain", "minimumQuality", "maxQualityLoss"].includes(key)
                  ? 1
                  : key.endsWith("Weight")
                    ? 100
                    : undefined
              }
              disabled={value.decisionScope === "confirmation" && key.endsWith("Weight")}
              value={value[key] ?? ""}
              onChange={(e) =>
                onChange({
                  ...value,
                  [key]:
                    e.target.value === "" && (key === "maxLatencyMs" || key === "maxMemoryGiB")
                      ? null
                      : Number(e.target.value),
                })
              }
            />
          </label>
        ))}
      </div>
      <label className="block">
        <input
          type="checkbox"
          checked={value.criticalGate}
          onChange={(e) => onChange({ ...value, criticalGate: e.target.checked })}
        />{" "}
        关键题必须通过
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={value.requireHoldout}
          disabled={value.decisionScope === "confirmation"}
          onChange={(e) => onChange({ ...value, requireHoldout: e.target.checked })}
        />{" "}
        用留出来源确认换用决定
      </label>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
const labels = {
  replace: "建议该场景换用候选",
  retain: "保留当前配置",
  "both-fail": "两者均不满足",
  insufficient: "证据不足",
};
const outcomes = {
  improved: "改善",
  tied: "打平",
  regressed: "退化",
  "both-failed": "双方都失败",
  unknown: "未能判定",
};
const choices: Record<UpgradeChoice, string> = {
  baseline: "偏好基线",
  candidate: "偏好候选",
  tie: "都合用",
  "both-bad": "都不合用",
  skip: "已跳过",
};
export function firstBlindSide(pairId: string): "baseline" | "candidate" {
  let hash = 2166136261;
  for (let i = 0; i < pairId.length; i++) hash = Math.imul(hash ^ pairId.charCodeAt(i), 16777619);
  return (hash >>> 16) % 2 ? "baseline" : "candidate";
}
type SubmitVote = (v: UpgradeVote) => Promise<unknown> | void;
function BlindPair({ pair, vote, onVote }: { pair: UpgradePair; vote?: UpgradeVote; onVote: SubmitVote }) {
  const [flipped, setFlipped] = useState(false);
  const [reason, setReason] = useState(vote?.reason ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const baseFirst = (firstBlindSide(pair.id) === "baseline") !== flipped;
  const left = baseFirst ? "baseline" : "candidate",
    right = baseFirst ? "candidate" : "baseline";
  async function choose(choice: UpgradeChoice) {
    if (pending || !pair.canVote) return;
    setPending(true);
    setError("");
    try {
      await onVote({ pairId: pair.id, choice, reason: reason.trim() });
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，可重试");
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="space-y-2 rounded-xl border border-white/10 p-3">
      <p>
        {pair.scenario} · 第 {pair.round} 轮
      </p>
      <p className="whitespace-pre-wrap">{pair.prompt}</p>
      <button type="button" className={actionStyle} disabled={pending} onClick={() => setFlipped(!flipped)}>
        交换左右
      </button>
      <div className="grid gap-2 md:grid-cols-2">
        {([left, right] as const).map((side, i) => (
          <div key={side} className="min-w-0 rounded bg-white/5 p-3">
            <strong>{i === 0 ? "回答甲" : "回答乙"}</strong>
            <p className="whitespace-pre-wrap break-words">{pair[side]?.outputText}</p>
          </div>
        ))}
      </div>
      <label className="block">
        偏好理由（可选）
        <input
          maxLength={1000}
          className={fieldStyle}
          value={reason}
          placeholder="例如，希望回复更简短，像平时聊天"
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {(
          [
            [left, "更喜欢甲"],
            [right, "更喜欢乙"],
            ["tie", "都合用"],
            ["both-bad", "都不合用"],
            ["skip", "跳过"],
          ] as const
        ).map(([choice, label]) => (
          <button
            type="button"
            key={choice}
            disabled={pending}
            aria-pressed={vote?.choice === choice}
            className={actionStyle + " aria-pressed:border-cyan-400"}
            onClick={() => void choose(choice)}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">
        {pending
          ? "正在保存"
          : vote
            ? "已保存 · " +
              (vote.choice === left ? "更喜欢甲" : vote.choice === right ? "更喜欢乙" : choices[vote.choice])
            : "尚未投票"}
      </p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function UpgradeReportPanel({
  input,
  policy,
  votes,
  onVote,
  sessionId,
  frozenPolicy,
}: {
  input: UpgradeReportInput;
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  onVote: SubmitVote;
  sessionId?: string;
  frozenPolicy?: UpgradePolicy;
}) {
  const pairs = useMemo(() => buildUpgradePairs(input), [input]);
  const adjusted = !!frozenPolicy && JSON.stringify(frozenPolicy) !== JSON.stringify(policy);
  const report = useMemo(() => {
    try {
      return { data: buildUpgradeReport(input, policy, votes) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "判定条件无效" };
    }
  }, [input, policy, votes]);
  const eligible = pairs.filter((p) => p.canVote);
  const [selected, setSelected] = useState("");
  const [openScene, setOpenScene] = useState<string | null>(null);
  const active = eligible.find((p) => p.id === selected) || eligible[0];
  const voteById = new Map(votes.map((v) => [v.pairId, v]));
  const byPair = new Map(pairs.map((p) => [p.id, p]));
  return (
    <div className="space-y-4">
      {pairs.some((p) => p.preference) && (
        <section className="space-y-2">
          <h3 className="font-bold">匿名比较原答</h3>
          {active ? (
            <>
              <label>
                选择待评题目
                <select
                  className={fieldStyle}
                  value={active.id}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {eligible.map((p, i) => (
                    <option key={p.id} value={p.id}>
                      {i + 1}. {p.prompt.slice(0, 35)} · 第 {p.round} 轮 ·{" "}
                      {voteById.has(p.id) ? "已记录" : "未评"}
                    </option>
                  ))}
                </select>
              </label>
              <BlindPair key={active.id} pair={active} vote={voteById.get(active.id)} onVote={onVote} />
            </>
          ) : (
            <p>此场景尚无两份完整且绑定到本次配置的原答可供盲评。</p>
          )}
        </section>
      )}
      <section>
        <h3 className="font-bold">按场景查看换用报告</h3>
        {adjusted && (
          <p role="status" className="my-2 text-sm text-amber-200">
            事后调参 · 仅供探索。冻结时的判定条件和原答仍然保留。
          </p>
        )}
        {sessionId && report.data && !adjusted && (
          <VerifyUpgrade
            key={JSON.stringify([sessionId, input.log.runId, votes, policy])}
            sessionId={sessionId}
            report={report.data}
            pairs={pairs}
          />
        )}
        {input.changeKind === "lora" && <LoraQualityPanel input={input} pairs={pairs} />}
        {report.error && <p role="alert">修正条件后将重新计算 · {report.error}</p>}
        {report.data?.scenarios.map((s) => (
          <details
            key={s.scenario}
            open={openScene === s.scenario}
            onToggle={(e) => {
              if (e.currentTarget.open) setOpenScene(s.scenario);
              else setOpenScene((current) => (current === s.scenario ? null : current));
            }}
            className="my-3 space-y-4 rounded-2xl border border-white/10 bg-slate-950/40 p-5"
          >
            <summary className="cursor-pointer text-lg font-semibold">
              {s.scenario} · <span className={s.verdict === "replace" ? "text-emerald-300" : s.verdict === "both-fail" ? "text-rose-300" : "text-amber-200"}>{labels[s.verdict]}</span>
              <span className="ml-2 inline-block rounded bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">
                {adjusted ? "探索性重判" : s.scope === "confirmation" ? "独立来源确认" : "仅本题包"}
              </span>
            </summary>
            <p>{s.reason}</p>
            <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
              {[
                ["成功调用 / 计划", s.successfulCalls + " / " + s.plannedCalls],
                ["独立来源", s.sources],
                ["旧错复测通过", s.regressionPairs ? (s.regressionPassed ?? 0) + " / " + s.regressionPairs : "无旧错"],
                [
                  "新材料严格通过率变化",
                  s.quality
                    ? (s.quality.delta > 0 ? "+" : "") + (s.quality.delta * 100).toFixed(1) + " 个百分点"
                    : "无可比规则题",
                ],
              ].map(([key, val]) => (
                <div key={key} className="rounded-lg bg-white/5 p-3">
                  <div className="text-slate-300">{key}</div>
                  <strong className="text-lg tabular-nums">{val}</strong>
                </div>
              ))}
            </div>
            {s.gaps.length > 0 && (
              <div className="rounded-lg bg-amber-300/10 p-3 text-amber-100">
                <strong>建议补测</strong>
                <ul className="list-disc pl-5">
                  {s.gaps.map(g => <li key={g}>{g}</li>)}
                </ul>
              </div>
            )}
            <details className="space-y-2 text-sm text-slate-300">
              <summary className="cursor-pointer text-cyan-200">评分依据、来源覆盖和统计区间</summary>
            {s.quality && (
              <p>
                新材料按来源等权 · 当前 {(s.quality.baseline * 100).toFixed(1)}% · 候选{" "}
                {(s.quality.candidate * 100).toFixed(1)}% · 最低要求{" "}
                {((scenarioPolicy(policy, s.scenario).minimumQuality ?? 0) * 100).toFixed(1)}% · 最多允许下降{" "}
                {((scenarioPolicy(policy, s.scenario).maxQualityLoss ?? 0) * 100).toFixed(1)} 个百分点
              </p>
            )}
            {!!s.strictPasses?.plannedPerSide && (
              <p>
                全部计划规则题（含旧错）· 经核实严格通过 当前 {s.strictPasses.baseline}/
                {s.strictPasses.plannedPerSide}，候选 {s.strictPasses.candidate}/
                {s.strictPasses.plannedPerSide}。 缺答或身份存疑的配对保留分母。
              </p>
            )}
            <p>
              本场景质量 / 耗时权重 {scenarioPolicy(policy, s.scenario).qualityWeight} /{" "}
              {scenarioPolicy(policy, s.scenario).latencyWeight}， 换用所需改善幅度{" "}
              {scenarioPolicy(policy, s.scenario).minGain}。
            </p>
            <p>
              {s.sources} 个纳入判定的独立来源 · {s.scoredPairs}/{s.pairs} 对纳入计分 · 本人评过 {s.reviewed} 对
            </p>
            <p>
              旧错例 {s.regressionPairs ?? 0} 对 · 候选规则通过 {s.regressionPassed ?? 0}、仍失败{" "}
              {s.regressionFailed ?? 0} · 待核 {s.regressionUnverified ?? 0} 对 · 新留出双方作答{" "}
              {s.newHoldoutAnswered ?? 0}/{s.newHoldoutPairs ?? 0} 对
            </p>
            <p>
              可比答卷 · 质量改善 {s.improved} · 打平 {s.tied} · 退化 {s.regressed} · 双方都失败{" "}
              {s.bothFailed} · 缺答 {s.missing}
            </p>
            {s.rawBothRuleFailures > 0 && (
              <p>原始判分中，双方均未通过同一版规则 {s.rawBothRuleFailures} 对。</p>
            )}
            <p>
              来源等权改善值 {s.score?.toFixed(3) ?? "未测"} ·{" "}
              {s.interval
                ? (s.scope === "confirmation" ? "一次固定检验的 95% 保守区间" : "描述区间，仅作参考") +
                  " [" +
                  s.interval.map((n) => n.toFixed(3)).join(", ") +
                  "]"
                : "仅展示已测数据"}
            </p>
            {!!s.coverageDependencies && (
              <p className="text-sm text-slate-300">
                有 {s.coverageDependencies} 个来源各自关系到最低覆盖要求。缺少覆盖不能证明结论会反转。
              </p>
            )}
            <p>
              正值表示候选较好。质量按通过或本人选择计分，速度按两边总耗时之差除以预设改善毫秒数计分（上、下限为
              1 和 −1）。同来源先取均值。
            </p>
            </details>
            {openScene === s.scenario && (
              <ReportRows sessionId={sessionId} s={s} byPair={byPair} input={input} voteById={voteById} />
            )}
          </details>
        ))}
      </section>
    </div>
  );
}

function ReportRows({
  sessionId,
  s,
  byPair,
  input,
  voteById,
}: {
  sessionId?: string;
  s: UpgradeScenarioReport;
  byPair: Map<string, UpgradePair>;
  input: UpgradeReportInput;
  voteById: Map<string, UpgradeVote>;
}) {
  const [current, setPage] = useState(1);
  const deciding = new Set(s.decidingIds);
  const rows = [
    ...s.rows.filter((r) => deciding.has(r.pairId)),
    ...s.rows.filter((r) => !deciding.has(r.pairId)),
  ];
  const pages = Math.max(1, Math.ceil(rows.length / 10));
  const page = Math.min(current, pages);
  const example = rows.find(row => {
    const pair = byPair.get(row.pairId);
    return pair?.sameCase && !pair.preference && row.delta !== null &&
      pair.baseline?.outputText && pair.candidate?.outputText;
  });
  const examplePair = example && byPair.get(example.pairId);
  return (
    <div>
      {example && examplePair && page === 1 && (
        <section className="mb-5 rounded-xl border border-slate-700 bg-slate-900/80 p-4">
          <p className="text-sm font-semibold text-cyan-200">
            原答对照 · {outcomes[example.outcome]} · 第 {example.round} 轮
          </p>
          <p className="my-3 line-clamp-3 break-words">{example.prompt}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {(["baseline", "candidate"] as const).map(side => {
              const sample = examplePair[side]!;
              const baseline = side === "baseline";
              const id = baseline ? input.baselineId : input.candidateId;
              const label = input.log.results.find(row => row.targetId === id)?.targetLabel || id;
              const passes = s.strictPasses;
              return (
                <div key={side} className="min-w-0 rounded-xl bg-slate-950 p-4">
                  <p className="break-words text-sm font-semibold">
                    {baseline ? "当前" : "候选"} · {label}
                  </p>
                  {passes && passes.plannedPerSide > 0 && (
                    <p className="mt-1 text-xs text-slate-300">
                      本场景严格通过 {passes[side]} / {passes.plannedPerSide}（含旧错）
                    </p>
                  )}
                  <pre className="my-3 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-sm text-slate-100">{sample.outputText}</pre>
                  <p className={sample.passed ? "text-sm text-emerald-300" : "text-sm text-amber-200"}>
                    {sample.passed === true ? "本题通过" : sample.passed === false ? "本题未通过" : "待核实"}
                    {sample.outputTruncated ? " · 输出截断" : ""}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {pages > 1 && (
        <div className="flex items-center gap-3">
          <button
            className={actionStyle}
            type="button"
            disabled={page === 1}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          <span>
            第 {page}/{pages} 页 · 决定行优先
          </span>
          <button
            className={actionStyle}
            type="button"
            disabled={page === pages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}
      {rows.slice((page - 1) * 10, page * 10).map((row) => {
        const p = byPair.get(row.pairId)!;
        const vote = voteById.get(row.pairId);
        return (
          <details key={row.pairId} className="border-t border-white/10 pt-2">
            <summary className="cursor-pointer">
              {deciding.has(row.pairId)
                ? {
                    hard: "硬性要求",
                    pivotal: "改变结论的来源",
                    representative: "代表题",
                    unverified: "待核实",
                    quality: "质量底线",
                  }[s.influence ?? "representative"] + " · "
                : ""}
              {p.regressionId ? "旧错 · " : ""}
              {row.prompt.slice(0, 60)} · 第 {row.round} 轮 · {outcomes[row.outcome]}
              {row.rawBothRuleFailures && row.outcome !== "both-failed" ? " · 原答均未过规则" : ""}
            </summary>
            <p className="whitespace-pre-wrap">{row.prompt}</p>
            {row.rawBothRuleFailures && (
              <div>
                <b>原答观察 · 双方均未通过同一版规则</b>
                {row.commonRuleFailures.map((c, i) => (
                  <p key={i}>
                    {
                      {
                        parse: "整段 JSON 解析",
                        keys: "键集合",
                        value: "字段值",
                        type: "字段类型",
                        amount: "金额",
                      }[c.kind]
                    }{" "}
                    {c.path} · 预期 {c.expected} ·{" "}
                    {c.baselineActual === c.candidateActual
                      ? "双方实际 " +
                        (c.baselineActual === "Markdown fence"
                          ? "含 Markdown 代码围栏"
                          : (c.baselineActual ?? "缺失"))
                      : "基线 " + (c.baselineActual ?? "缺失") + "；候选 " + (c.candidateActual ?? "缺失")}
                  </p>
                ))}
              </div>
            )}
            <p>
              {row.stratum} · {row.holdout ? "留出" : "开发"} · 来源 {row.sourceGroupId} · 加权差{" "}
              {row.delta?.toFixed(3) ?? "未测"}
            </p>
            <p>
              质量差 {row.qualityDelta ?? "未测"} · 候选节省{" "}
              {row.latencyDeltaMs === null ? "未测" : row.latencyDeltaMs + " 毫秒"}
            </p>
            {row.problems.length > 0 && <p>{row.problems.join("；")}</p>}
            {vote && (
              <p>
                本人记录 · {choices[vote.choice]}
                {vote.reason && " · " + vote.reason}
              </p>
            )}
            {(["baseline", "candidate"] as const).map((side) => {
              const sample = p[side];
              return (
                <div key={side} className="my-1 rounded bg-white/5 p-2">
                  <strong>{side === "baseline" ? "基线" : "候选"}</strong>
                  <p>
                    {side === "baseline" ? input.baselineId : input.candidateId} ·{" "}
                    {sample?.ok ? sample.latencyMs + " ms" : sample?.warning || "缺失"}
                    {sample?.outputText !== undefined && " · " + [...sample.outputText].length + " 字符"}
                  </p>
                  <p className="whitespace-pre-wrap break-words">
                    {sample?.outputText || sample?.outputPreview || "无可见原答"}
                  </p>
                  {sessionId && p.sameCase && sample?.ok && sample.outputText && !sample.outputTruncated && (
                    <UpgradeRegressionControl
                      source={{ action: "benchmark", sessionId, pairId: row.pairId, side }}
                      initialReason={
                        sample.passed === false
                          ? sample.evaluation?.checks?.find((c) => c.status === "fail")?.actual ||
                            "未通过冻结规则"
                          : ""
                      }
                    />
                  )}
                  {sample?.evaluation?.checks
                    ?.filter((c) => c.status === "fail")
                    .map((c, i) => (
                      <p key={i}>
                        {c.differencePath || c.key || c.kind} · 预期 {c.expected} · 实际 {c.actual ?? "缺失"}
                      </p>
                    ))}
                </div>
              );
            })}
          </details>
        );
      })}
    </div>
  );
}
