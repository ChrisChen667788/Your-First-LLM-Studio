"use client";
import { EvidenceFields, JudgeAudit, LanguageResult } from "./LanguageReview";
import { evidenceSchema, judgePayload, type ReviewEvidence } from "./review-calibration";

import { UpgradeAnswerRows } from "./UpgradeAnswerRows";
import { LanguageComparison } from "./DecisionInsights";
import { hasCompletedReview, taskLanguages } from "./decision-insights";
import { UpgradeDecisionEvidence } from "./UpgradeDecisionEvidence";
import { UpgradeScoreBreakdown } from "./UpgradeScoreBreakdown";
import { canChoose, factLabels, reviewBreakdown, type Assessment } from "./blind-review";
import { PersonalDecision } from "./PersonalDecision";
import { ControlReview } from "./ControlledComparison";
import { LoraQualityPanel } from "./LoraQualityPanel";
import { VerifyUpgrade } from "./VerifyUpgrade";
import { explanation } from "./decision-copy";
import React, { useMemo, useRef, useState } from "react";
import {
  buildUpgradePairs,
  buildUpgradeReport,
  outputAvailable,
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
  isEnglish = false,
}: {
  value: UpgradePolicy;
  onChange: (p: UpgradePolicy) => void;
  scenarios?: string[];
  revision?: boolean;
  isEnglish?: boolean;
}) {
  const t = (zh: string, english: string) => isEnglish ? english : zh;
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
    error = isEnglish ? "Check the weights, limits and scope for this scenario." : (e as Error).message;
  }
  const fields = [
    ["minSources", t("最少独立来源", "Minimum independent sources"), 1, 1],
    ["minGain", t("最低改善幅度（0–1）", "Minimum improvement (0–1)"), 0, 0.05],
    ["minimumQuality", t("新材料最低严格通过率（0–1）", "Minimum strict pass rate on new material (0–1)"), 0, 0.05],
    ["maxQualityLoss", t("严格通过率允许下降的比例（0–1）", "Maximum pass rate loss (0–1)"), 0, 0.05],
    ["qualityWeight", t("任务质量或口吻权重", "Quality or style weight"), 0, 1],
    ["latencyWeight", t("速度权重", "Speed weight"), 0, 1],
    ["latencyStepMs", t("值得换用的耗时改善（毫秒）", "Target time saving (ms)"), 1, 100],
    ["maxLatencyMs", t("每题总耗时上限（毫秒，可留空）", "Time limit per task (ms, optional)"), 1, 1],
    ["maxMemoryGiB", t("MLX 峰值上限（GiB，可留空）", "MLX peak memory limit (GiB, optional)"), 0.001, 0.1],
  ] as const;
  return (
    <fieldset className="space-y-3 rounded-xl border border-white/10 p-3">
      <legend>{t("场景判定条件", "Decision criteria")}</legend>
      {scenarios.length > 0 && (
        <label className="block">
          {t("适用场景", "Scenario")}
          <select className={fieldStyle} value={scene} onChange={(e) => setScene(e.target.value)}>
            <option value="">{t("通用条件", "Default criteria")}</option>
            {[...new Set(scenarios)].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm">
        {t("这份结论适用于哪里", "Decision scope")}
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
          <option value="pack">{t("只判断这批材料", "This pack only")}</option>
          <option value="confirmation" disabled={revision}>
            {t("用独立留出验证后续同类任务", "Confirm on independent holdouts")}
          </option>
        </select>
      </label>
      <p className="text-sm text-slate-300">
        {value.decisionScope === "confirmation"
          ? t("确认仅适用于事先选定、彼此独立的规则题。请一次跑完计划，勿用同一批材料反复选优。", "Use preselected independent rule-based tasks. Run once without selecting repeatedly on the same samples.")
          : t("结论只针对这批材料。严格通过率按规则题的来源等权计算，默认不接受退步。", "Results apply to this pack. Sources are weighted equally for strict pass rates. The default allows no decline.")}
        {revision && t(" 事后调整仅可用于探索，请切回“只判断这批材料”再修改。", " Post-run changes are exploratory. Choose this pack only before editing.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={actionStyle} onClick={() => preset(100)}>
          {t("正确或口吻优先", "Prioritize quality or style")}
        </button>
        <button
          type="button"
          className={actionStyle}
          disabled={value.decisionScope === "confirmation"}
          onClick={() => preset(20)}
        >
          {t("响应优先", "Prioritize speed")}
        </button>
        <button type="button" className={actionStyle} onClick={() => onChange(defaultUpgradePolicy())}>
          {t("恢复默认条件", "Reset criteria")}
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
        {t("关键题必须通过", "Require all critical tasks to pass")}
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={value.requireHoldout}
          disabled={value.decisionScope === "confirmation"}
          onChange={(e) => onChange({ ...value, requireHoldout: e.target.checked })}
        />{" "}
        {t("用留出来源确认换用决定", "Use holdout sources for the switch decision")}
      </label>
      {!value.requireHoldout && <p className="text-sm text-slate-300">
        {t("纳入未留出的新私题。旧错、已见私题和公开题不计入新材料成绩。",
          "Includes new private tasks outside the holdout. Retests, seen material and public tasks stay separate.")}
      </p>}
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
const englishLabels: Record<keyof typeof labels, string> = {
  replace: "Switch for this scenario",
  retain: "Keep the current configuration",
  "both-fail": "Neither meets the requirements",
  insufficient: "Insufficient evidence",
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
function BlindPair({ pair, vote, onVote, en, conceal }: {
  pair: UpgradePair; vote?: UpgradeVote; onVote: SubmitVote; en: boolean; conceal: () => void;
}) {
  const t = (zh: string, english: string) => en ? english : zh;
  const factsEn = { pass: "Facts correct", fail: "Factual error", na: "No facts to check", unknown: "Cannot verify" };
  const [flipped, setFlipped] = useState(() => !!vote?.check && vote.check.left !== firstBlindSide(pair.id));
  const [reason, setReason] = useState(vote?.reason ?? "");
  const [facts, setFacts] = useState<Partial<Assessment>>(vote?.check ?? {});
  const [judge, setJudge] = useState<Assessment["judge"]>(vote?.check?.judge);
  const [review,setReview]=useState<ReviewEvidence>(vote?.check?.evidence??{reviewerLanguage:"",quote:"",unavailable:""});
  const [model,setModel]=useState(vote?.check?.binding?.modelRevision??"");
  const [prompt,setPrompt]=useState(vote?.check?.binding?.promptVersion??"");
  const locked=!!vote?.check?.binding;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const baseFirst = (firstBlindSide(pair.id) === "baseline") !== flipped;
  const left = baseFirst ? "baseline" : "candidate",
    right = baseFirst ? "candidate" : "baseline";
  const check: Assessment = {
    baseline: facts.baseline ?? "unknown", candidate: facts.candidate ?? "unknown", left,
    ...(!pair.language&&judge && { judge }),
    ...(pair.language&&{evidence:review}),
  };
  const swapped = vote?.check && vote.check.left !== left;
  function switchOrder() {
    conceal();
    setFlipped(!flipped);
    setReason("");
    setFacts({});
    setJudge(pair.language?undefined:vote?.check?.judge);
    setReview({...review,quote:"",unavailable:""});
    setError("");
  }
  async function choose(choice: UpgradeChoice, bind = false) {
    if (pending || !pair.canVote || !canChoose(choice, check)) return;
    setPending(true);
    setError("");
    try {
      conceal();
      if (pair.language) {
        const canonical = evidenceSchema.safeParse(review);
        if (!canonical.success) throw Error(t("请填写有效的评审语言，例如 zh-Hans。","Enter a review language such as en-GB."));
        check.evidence = canonical.data;
      }
      const next:UpgradeVote={pairId:pair.id,choice,reason:reason.trim(),check};
      if(bind && pair.language && judge){
        if(!vote?.check || !model.trim() || !prompt.trim())throw Error(t("请先保存人评，再指定裁判与提示版本。","Save a review and supply both judge and prompt revisions."));
        const binding={modelRevision:model.trim(),promptVersion:prompt.trim(),digest:""};
        next.check={...check,binding,judge};
        const raw=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(judgePayload(pair,next)));
        binding.digest=Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,"0")).join("");
      }
      await onVote(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("保存失败，可重试", "Could not save. Try again."));
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="space-y-2 rounded-xl border border-white/10 p-3">
      <p>
        <bdi>{pair.scenario}</bdi> · {t("轮次", "Round")} {pair.round}
      </p>
      <p dir="auto" className="whitespace-pre-wrap break-words">{pair.prompt}</p>
      {pair.language&&<EvidenceFields meta={pair.language} en={en} value={review} onChange={setReview} disabled={pending||locked}/>}
      <button type="button" className={actionStyle} disabled={pending||locked} onClick={switchOrder}>
        {t("交换左右", "Swap sides")}
      </button>
      <div className="grid gap-2 md:grid-cols-2">
        {([left, right] as const).map((side, i) => (
          <div key={side} className="min-w-0 rounded bg-white/5 p-3">
            <strong>{i === 0 ? t("回答甲","Answer A") : t("回答乙","Answer B")}</strong>
            <p dir="auto" className="whitespace-pre-wrap break-words">{pair[side]?.outputText}</p>
            <select aria-label={i === 0 ? t("核对甲的关键事实","Check the facts in A") : t("核对乙的关键事实","Check the facts in B")} className={fieldStyle + " mt-2"}
              disabled={pending||locked} value={facts[side] ?? ""}
              onChange={e => setFacts({ ...facts, [side]: e.target.value || undefined })}>
              <option value="">{t("核对关键事实","Check key facts")}</option>
              {Object.entries(factLabels).filter(([key])=>key!=="na" || !pair.language || pair.language.rubric==="rewrite").map(([key,label]) => <option value={key} key={key}>{en ? factsEn[key as keyof typeof factsEn] : label}</option>)}
            </select>
          </div>
        ))}
      </div>
      <label className="block">
        {t("偏好理由（可选）","Reason for preference (optional)")}
        <input
          maxLength={1000}
          className={fieldStyle}
          value={reason} disabled={pending||locked}
          dir="auto" placeholder={t("例如，保留了改期后的时间","For example, it retained the new date")}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className="text-xs text-slate-300">
        {t("先核对两份回答的关键事实，无法核实时请跳过。重投会替换原票。","Verify key facts in both answers or skip. A new vote replaces the prior one.")}
      </p>
      <div className="flex flex-wrap gap-2">
        {(
          [
            [left, t("更喜欢甲", "Prefer A")],
            [right, t("更喜欢乙", "Prefer B")],
            ["tie", t("都合用", "Both suitable")],
            ["both-bad", t("都不合用", "Neither suitable")],
            ["skip", t("跳过", "Skip")],
          ] as const
        ).map(([choice, label]) => (
          <button
            type="button"
            key={choice}
            disabled={pending || locked || !canChoose(choice, check)}
            aria-pressed={!swapped && vote?.choice === choice}
            className={actionStyle + " aria-pressed:border-cyan-400"}
            onClick={() => void choose(choice)}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">
        {pending
          ? t("正在保存", "Saving")
          : swapped ? t("已交换顺序，请重新核对。", "Sides swapped. Check both answers again.") : vote
            ? t("已保存 · ", "Saved · ") +
              (vote.choice === left ? t("更喜欢甲", "Prefer A") : vote.choice === right ? t("更喜欢乙", "Prefer B") : en ? ({baseline:"Baseline",candidate:"Candidate",tie:"Both suitable","both-bad":"Neither suitable",skip:"Skipped"}[vote.choice]) : choices[vote.choice])
            : t("尚未投票", "Not reviewed")}
      </p>
      {vote?.check && vote.choice !== "skip" && !swapped && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-300">{t("对照已有裁判结果", "Compare an existing judge result")}</summary>
          {pair.language&&<fieldset className="mt-2 grid gap-2 md:grid-cols-2" disabled={pending||locked}>
            <label>{t("裁判模型和修订","Judge model and revision")}<input className={fieldStyle} maxLength={120} value={model} onChange={e=>setModel(e.target.value)}/></label>
            <label>{t("裁判提示版本","Judge prompt version")}<input className={fieldStyle} maxLength={120} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
            <p className="md:col-span-2">{t("引用已保存的人评和这两份原答，锁定后不可改票。先完成换边核对。","This locks the saved review and both answers. Check swapped order before locking.")}</p>
            {locked && <p className="break-all md:col-span-2">{t("已锁定","Locked")} · SHA-256 {vote.check.binding?.digest}</p>}
          </fieldset>}
          <label className="mt-2 block">{t("同题、同回答的裁判结论", "Judge result for these exact answers")}
            <select className={fieldStyle} value={judge ?? ""} disabled={pending||locked}
              onChange={e => setJudge((e.target.value || undefined) as Assessment["judge"])}>
              <option value="">{t("未记录","Not recorded")}</option>
              <option value={left}>{t("甲更好","A wins")}</option>
              <option value={right}>{t("乙更好","B wins")}</option>
              <option value="tie">{t("都合用","Both suitable")}</option>
              <option value="both-bad">{t("都不合用","Neither suitable")}</option>
            </select>
          </label>
          <p className="my-2">{t("请先独立完成人评，再录入同一版本裁判的结论。此处不调用模型，评分仍以人评为准。","Finish your review first. Record results from the same judge version. No model is called. Your vote still determines the grade.")}</p>
          <button type="button" className={actionStyle} disabled={pending || locked || !canChoose(vote.choice, check) || (!!pair.language&&(!judge||!model.trim()||!prompt.trim()))}
            onClick={() => void choose(vote.choice,true)}>{pair.language?t("锁定人评并保存对照","Lock review and save comparison"):t("保存对照","Save comparison")}</button>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
function ReviewSummary({ votes, pairs, onReview, saving, en }: {
  en: boolean;
  votes: UpgradeVote[];
  pairs: UpgradePair[];
  onReview: (id: string) => void;
  saving: boolean;
}) {
  const t = (zh:string, english:string) => en ? english : zh;
  // Calibrated reviews have separate source and protocol gates in JudgeAudit.
  const summary = reviewBreakdown(votes, pairs.filter(pair => !pair.language));
  if (!summary.reviewed) return null;
  const count = (value: number, total: number) => total ? value + " / " + total : t("无可比记录","No comparable reviews");
  return (
    <details className="text-sm text-slate-300">
      <summary className="cursor-pointer">{t("人工核对","Reviewed")} {summary.reviewed} · {t("查看分歧","Inspect disagreements")}</summary>
      <p className="mt-2">{t("人评来源","Human-reviewed sources")} {summary.sources} · {t("有裁判对照的来源","Sources with judge results")} {summary.judgedSources} · {t("重复轮次只增加答卷对数。","Repeated rounds count as pairs only.")}</p>
      <dl className="my-2 grid gap-2 md:grid-cols-3">
        <div><dt>{t("换边后偏好翻转","Preference reversed after swapping")}</dt><dd>{count(summary.flips, summary.swapped)}</dd></div>
        <div><dt>{t("人工与裁判分歧","Judge disagreement")}</dt><dd>{count(summary.disagreement, summary.matched)}</dd></div>
        <div><dt>{t("裁判放过的事实错误","Factual errors accepted by judge")}</dt><dd>{count(summary.allowed, summary.errors)}</dd></div>
      </dl>
      <p>{t("换边只比较两种顺序下的首次单选。分歧按有裁判记录的答卷对计，误放按其中人工标错的回答数计。跳过和未核事实的投票不参与统计。","Swaps compare the first directional vote in each order. Disagreements use judged pairs. Accepted errors use answers marked factually wrong. Skipped and unverified votes are excluded.")}</p>
      {summary.issues.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {summary.issues.map((item) => (
            <button key={item.id} type="button" className={actionStyle} disabled={saving} onClick={() => onReview(item.id)}>
              {t("复核","Review pair")} #{item.number} · {item.reasons.map(reason => explanation(reason, en)).join(" · ")}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2">{t("仅供复核。此处未核实裁判版本与独立留出材料，不能据此用自动裁判替代人评。","Judge versions and independent holdouts are unverified. Keep human review in place.")}</p>
    </details>
  );
}
export function UpgradeReportPanel({
  activeSession,
  isEnglish = false,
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
  activeSession?: import("./upgrade-session").UpgradeSession;
  frozenPolicy?: UpgradePolicy;
  isEnglish?: boolean;
}) {
  const t = (zh: string, english: string) => isEnglish ? english : zh;
  const verdictLabels = isEnglish ? englishLabels : labels;
  const pairs = useMemo(() => buildUpgradePairs(input), [input]);
  const adjusted = !!frozenPolicy && JSON.stringify(frozenPolicy) !== JSON.stringify(policy);
  const report = useMemo(() => {
    try {
      return { data: buildUpgradeReport(input, policy, votes) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : isEnglish ? "Invalid criteria" : "判定条件无效" };
    }
  }, [input, policy, votes, isEnglish]);
  const eligible = pairs.filter((p) => p.canVote);
  const [selected, setSelected] = useState("");
  const [savingVote, setSavingVote] = useState(false);
  const question = useRef<HTMLSelectElement>(null);
  const [openScene, setOpenScene] = useState<string | null>(null);
  const active = eligible.find((p) => p.id === selected) || eligible[0];
  const voteById = new Map(votes.map((v) => [v.pairId, v]));
  const remaining = eligible.filter((p) => !voteById.has(p.id));
  const unreviewed = active && voteById.has(active.id) ? remaining[0] : undefined;
  const byPair = useMemo(() => new Map(pairs.map((p) => [p.id, p])), [pairs]);
  const languages = useMemo(() => taskLanguages(input), [input]);
  const [revealedLog, reveal] = useState("");
  const canReveal = !savingVote && !remaining.length && eligible.some(p => hasCompletedReview(p, voteById.get(p.id)));
  const logKey = JSON.stringify([input.log.id, input.log.runId]);
  const revealed = canReveal && logKey === revealedLog;
  const conceal = () => reveal("");
  const [focusPair, setFocusPair] = useState<{id: string}>();
  function review(id: string) {
    conceal();
    setSelected(id);
    question.current?.focus({ preventScroll: true });
    question.current?.scrollIntoView({ block: "center" });
  }
  function inspect(id: string) {
    const pair = byPair.get(id);
    if (!pair) return;
    if (pair.preference && pair.canVote && !(revealed && hasCompletedReview(pair, voteById.get(id)))) {
      review(id);
      return;
    }
    setFocusPair({ id });
  }
  return (
    <div className="space-y-4">
      {pairs.some((p) => p.preference) && (
        <section className="space-y-2">
          <h3 className="font-bold">{t("匿名比较原答", "Blind review")}</h3>
          {active ? (
            <>
              <label>
                {t("选择待评题目", "Choose a pair")}
                <select
                  ref={question}
                  disabled={savingVote}
                  className={fieldStyle}
                  value={eligible.indexOf(active)}
                  onChange={(e) => { conceal(); setSelected(eligible[Number(e.target.value)].id); }}
                >
                  {eligible.map((p, i) => (
                    <option key={p.id} value={i}>
                      {i + 1}. {p.prompt.slice(0, 35)} · {t("轮次", "Round")} {p.round} ·{" "}
                      {voteById.has(p.id) ? t("已记录", "Recorded") : t("未评", "Pending")}
                    </option>
                  ))}
                </select>
              </label>
              {unreviewed && (
                <button type="button" disabled={savingVote} className={actionStyle} onClick={() => setSelected(unreviewed.id)}>
                  {t("继续评未记录的题", "Next unreviewed pair")} · {remaining.length}
                </button>
              )}
              <BlindPair en={isEnglish} conceal={conceal} key={active.id} pair={active} vote={voteById.get(active.id)} onVote={async (vote) => {
                setSavingVote(true);
                try {
                  await onVote(vote);
                } finally {
                  setSavingVote(false);
                }
              }} />
              {canReveal && <button type="button" className={actionStyle} aria-pressed={revealed}
                onClick={() => reveal(revealed ? "" : logKey)}>
                {revealed ? t("隐藏已评原答的模型归属", "Hide model identities in reviewed pairs") :
                  t("在逐题复核中显示已评原答的模型归属", "Reveal models for reviewed pairs in the results")}
              </button>}
              <JudgeAudit en={isEnglish} votes={votes} pairs={pairs}/>
              <ReviewSummary en={isEnglish} votes={votes} pairs={eligible} saving={savingVote} onReview={review} />
            </>
          ) : (
            <p>{t("盲评需两份完整回答，请检查模型配置和运行状态。", "Blind review needs two complete answers. Check the model configuration and run status.")}</p>
          )}
        </section>
      )}
      <section>
        <h3 className="font-bold">{t("按场景查看结果","Results by scenario")}</h3>
        {adjusted && (
          <p role="status" className="my-2 text-sm text-amber-200">
            {t("条件已调整，原判定和回答仍保留。","Criteria changed. The original verdict and answers are preserved.")}
          </p>
        )}
        {report.data && languages.size > 0 &&
          <LanguageComparison key={logKey} pairs={pairs} report={report.data} languages={languages} en={isEnglish} />}
        {sessionId && report.data && !adjusted && (
          <VerifyUpgrade
            key={JSON.stringify([sessionId, input.log.runId, votes, policy])}
            sessionId={sessionId} isEnglish={isEnglish}
            report={report.data}
            pairs={pairs}
          />
        )}
        <ControlReview key={logKey} session={activeSession} en={isEnglish} input={input} pairs={pairs} inspect={inspect}/>
        {input.changeKind === "lora" && <LoraQualityPanel isEnglish={isEnglish} input={input} pairs={pairs} />}
        {report.error && <p role="alert">{t("请检查判定条件", "Check your criteria")} · {report.error}</p>}
        {report.data?.scenarios.map((s,index) => (
          <details
            key={s.scenario}
            open={openScene === s.scenario}
            onToggle={(e) => {
              if (e.currentTarget !== e.target) return;
              if (e.currentTarget.open) setOpenScene(s.scenario);
              else {
                setFocusPair(current => current && byPair.get(current.id)?.scenario === s.scenario ? undefined : current);
                setOpenScene((current) => (current === s.scenario ? null : current));
              }
            }}
            className="my-3 space-y-4 rounded-2xl border border-white/10 bg-slate-950/40 p-5"
          >
            <summary className="cursor-pointer text-lg font-semibold">
              <bdi>{s.scenario}</bdi> · <span className={s.verdict === "replace" ? "text-emerald-300" : s.verdict === "both-fail" ? "text-rose-300" : "text-amber-200"}>{verdictLabels[s.verdict]}</span>
              <span className="ml-2 inline-block rounded bg-cyan-400/10 px-2 py-1 text-xs text-cyan-200">
                {isEnglish
                  ? adjusted ? "Exploratory rescore" : s.scope === "confirmation" ? "Independent sources" : "This pack only"
                  : adjusted ? "探索性重判" : s.scope === "confirmation" ? "独立来源确认" : "仅本题包"}
              </span>
            </summary>
            <p>{explanation(s.reason, isEnglish)}</p>
            <UpgradeDecisionEvidence scene={s} en={isEnglish} pairs={byPair} rounds={input.runs}
              minSources={scenarioPolicy(policy, s.scenario).minSources} canSupplement={!!sessionId && !adjusted}
              onInspect={inspect} />
            <LanguageResult value={s.languageResults} en={isEnglish} />
            <UpgradeScoreBreakdown value={s.breakdown} en={isEnglish} />
            <p className="text-sm text-slate-300">
              {t("已答（含复用）", "Answered (including reused)")} {s.successfulCalls}/{s.plannedCalls}
              {" · "}{scenarioPolicy(policy, s.scenario).requireHoldout
                ? t("计分的独立留出来源", "Scored holdout sources") : t("计分的新私题来源", "Scored new private sources")} {s.sources}
              {s.quality && <>{" · "}{t("新材料严格通过率变化", "New material pass rate change")} {s.quality.delta > 0 ? "+" : ""}
                {(s.quality.delta * 100).toFixed(1)}{t(" 个百分点", " pp")}</>}
            </p>
            {sessionId && !adjusted && <PersonalDecision isEnglish={isEnglish}
              runId={input.log.runId ?? input.log.id} sceneCount={report.data?.scenarios.length}
              samples={s.rows.filter(row => {
                const pair = byPair.get(row.pairId);
                return pair?.baselineVerified && pair.candidateVerified && outputAvailable(pair.baseline) &&
                  outputAvailable(pair.candidate) && !row.missing;
              })}
              answerFor={pairId => {
                const pair = byPair.get(pairId);
                if (!pair) return null;
                if (pair.preference && !(revealed && hasCompletedReview(pair, voteById.get(pair.id))))
                  return <p>{t("这道题还在盲评中，请在匿名比较区查看原答。", "Review these answers in the blind comparison until identities are revealed.")}</p>;
                return <div className="grid gap-3 sm:grid-cols-2">
                  {([pair.baseline, pair.candidate]).map((answer, side) => <div key={side} className="min-w-0">
                    <strong className="break-all">{side ? t("候选", "Candidate") : t("当前", "Baseline")} · <bdi>{side ? input.candidateId : input.baselineId}</bdi></strong>
                    <pre dir="auto" className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">{answer?.outputText}</pre>
                  </div>)}
                </div>;
              }}
              key={input.log.id+":"+index} record={input.log.id+":"+index} verdict={s.verdict} recommendation={verdictLabels[s.verdict]} />}
            <details className="space-y-2 text-sm text-slate-300">
              <summary className="cursor-pointer text-cyan-200">{t("评分依据、来源覆盖和统计区间","Scoring, source coverage and interval")}</summary>
            {isEnglish ? <>
              {s.quality && <p>
                Strict pass rates on new material, weighted equally per source · baseline {(s.quality.baseline * 100).toFixed(1)}% · candidate {(s.quality.candidate * 100).toFixed(1)}%
                {" · "}minimum {((scenarioPolicy(policy, s.scenario).minimumQuality ?? 0) * 100).toFixed(1)}% · maximum loss {((scenarioPolicy(policy, s.scenario).maxQualityLoss ?? 0) * 100).toFixed(1)} pp
              </p>}
              {!!s.strictPasses?.plannedPerSide && <p>
                Verified rule passes including prior failures · baseline {s.strictPasses.baseline}/{s.strictPasses.plannedPerSide} · candidate {s.strictPasses.candidate}/{s.strictPasses.plannedPerSide}.
                Missing and unverified answers stay in the denominator.
              </p>}
              <p>Quality / time weight {scenarioPolicy(policy, s.scenario).qualityWeight} / {scenarioPolicy(policy, s.scenario).latencyWeight} · minimum gain {scenarioPolicy(policy, s.scenario).minGain}</p>
              <p>{s.sources} included sources · {s.scoredPairs}/{s.pairs} pairs scored · {s.reviewed} reviewed</p>
              <p>Prior failures · {s.regressionPassed ?? 0} passed, {s.regressionFailed ?? 0} failed, {s.regressionUnverified ?? 0} unverified · both answered {s.newHoldoutAnswered ?? 0}/{s.newHoldoutPairs ?? 0} new holdouts</p>
              <p>{s.improved} improved · {s.tied} tied · {s.regressed} regressed · {s.bothFailed} both failed · {s.missing} missing</p>
              {s.rawBothRuleFailures > 0 && <p>Both failed the same rule version in {s.rawBothRuleFailures} raw pairs.</p>}
              <p>Mean gain across sources {s.score?.toFixed(3) ?? "—"} · {s.interval
                ? (s.scope === "confirmation" ? "Conservative 95% fixed-test interval" : "Descriptive interval") +
                  " [" + s.interval.map(n=>n.toFixed(3)).join(", ") + "]"
                : "Observed data only"}</p>
              {!!s.coverageDependencies && <p>Removing any one of {s.coverageDependencies} sources would break coverage. This does not establish a reversed decision.</p>}
              <p>Positive values favor the candidate. Quality uses rule grades or personal votes. The time difference is divided by the target saving and capped at ±1. Scores are averaged within sources first.</p>
            </> : <>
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
              质量 / 耗时权重 {scenarioPolicy(policy, s.scenario).qualityWeight} /{" "}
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
            </>}
            </details>
            {openScene === s.scenario && (
              <UpgradeAnswerRows key={logKey} onReview={review} focusPair={focusPair} sessionId={sessionId} s={s} byPair={byPair} input={input}
                languages={languages} en={isEnglish} adjusted={adjusted} reveal={revealed}
                requireHoldout={scenarioPolicy(policy, s.scenario).requireHoldout} voteById={voteById} />
            )}
          </details>
        ))}
      </section>
    </div>
  );
}
