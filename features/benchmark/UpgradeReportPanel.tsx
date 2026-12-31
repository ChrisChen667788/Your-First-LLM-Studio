"use client";
import { GradeMigration } from "./GradeMigration";
import { RepeatReliability } from "./RepeatReliability";
import { ReviewQueue } from "./ReviewQueue";
import { RetestResults } from "./RetestCoverage";
import { UpgradeScoringDetails } from "./UpgradeScoringDetails";
import { DecisionPreview } from "./DecisionPreview";
import { DecisionReturn } from "./DecisionReturn";
import { ChoiceReview } from "./ChoiceReview";
import { advice, reportIndex } from "./report-labels";
import type { AppLocale } from "@/lib/i18n";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { EvidenceFields, JudgeAudit, LanguageResult } from "./LanguageReview";
import { evidenceSchema, humanKey, judgePayload, validReviewEvidence, type ReviewEvidence } from "./review-calibration";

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
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  prepareUpgradeReview,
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
}: {
  value: UpgradePolicy;
  onChange: (p: UpgradePolicy) => void;
  scenarios?: string[];
  revision?: boolean;
  isEnglish?: boolean;
}) {
  const ui = useInterfaceText();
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
    error = ui((e as Error).message, "Check the weights, limits and scope for this scenario.",
      "請檢查此情境的權重、上限和範圍。", "이 시나리오의 가중치, 제한 및 범위를 확인하세요.", "この場面の重み、上限、範囲を確認してください。");
  }
  const fields = [
    ["minSources", ui("最少独立来源", "Minimum independent sources", "最少獨立來源", "최소 독립 출처 수", "独立した出典の最小数"), 1, 1],
    ["minGain", ui("最低改善幅度（0–1）", "Minimum improvement (0–1)", "最低改善幅度（0–1）", "최소 개선 폭(0–1)", "最小改善幅（0–1）"), 0, 0.05],
    ["minimumQuality", ui("新材料最低严格通过率（0–1）", "Minimum strict pass rate on new material (0–1)", "新材料最低嚴格通過率（0–1）", "새 자료 최소 엄격 통과율(0–1)", "新規資料の最低厳密合格率（0–1）"), 0, 0.05],
    ["maxQualityLoss", ui("严格通过率允许下降的比例（0–1）", "Maximum pass rate loss (0–1)", "嚴格通過率允許下降的比例（0–1）", "엄격 통과율 허용 하락 폭(0–1)", "厳密合格率の許容低下幅（0–1）"), 0, 0.05],
    ["qualityWeight", ui("任务质量或口吻权重", "Quality or style weight", "任務品質或口吻權重", "품질 또는 어조 가중치", "品質または文体の重み"), 0, 1],
    ["latencyWeight", ui("速度权重", "Speed weight", "速度權重", "속도 가중치", "速度の重み"), 0, 1],
    ["latencyStepMs", ui("值得换用的耗时改善（毫秒）", "Target time saving (ms)", "值得換用的耗時改善（毫秒）", "교체에 필요한 시간 단축(ms)", "切替に必要な時間短縮（ms）"), 1, 100],
    ["maxLatencyMs", ui("每题总耗时上限（毫秒，可留空）", "Time limit per task (ms, optional)", "每題總耗時上限（毫秒，可留空）", "문제당 총 시간 상한(ms, 선택)", "1問の所要時間上限（ms、任意）"), 1, 1],
    ["maxMemoryGiB", ui("MLX 峰值上限（GiB，可留空）", "MLX peak memory limit (GiB, optional)", "MLX 峰值上限（GiB，可留空）", "MLX 최대 사용량 상한(GiB, 선택)", "MLX ピーク上限（GiB、任意）"), 0.001, 0.1],
  ] as const;
  return (
    <fieldset className="space-y-3 rounded-xl border border-white/10 p-3">
      <legend>{ui("场景判定条件", "Decision criteria", "場景判定條件", "시나리오 판정 조건", "場面別の判定条件")}</legend>
      {scenarios.length > 0 && (
        <label className="block">
          {ui("适用场景", "Scenario", "適用場景", "적용 시나리오", "適用する場面")}
          <select className={fieldStyle} value={scene} onChange={(e) => setScene(e.target.value)}>
            <option value="">{ui("通用条件", "Default criteria", "通用條件", "공통 조건", "共通条件")}</option>
            {[...new Set(scenarios)].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-sm">
        {ui("这份结论适用于哪里", "Decision scope", "這份結論適用於哪裡", "결론의 적용 범위", "結論の適用範囲")}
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
          <option value="pack">{ui("只判断这批材料", "This pack only", "只判斷這批材料", "이번 자료만 판정", "今回の資料のみ判定")}</option>
          <option value="confirmation" disabled={revision}>
            {ui("用独立留出验证后续同类任务", "Confirm on independent holdouts", "用獨立留出驗證後續同類任務", "독립 검증 자료로 이후의 유사 작업 확인", "独立した検証用資料で今後の同種課題を検証")}
          </option>
        </select>
      </label>
      <p className="text-sm text-slate-300">
        {value.decisionScope === "confirmation"
          ? ui("确认仅适用于事先选定、彼此独立的规则题。请一次跑完计划，勿用同一批材料反复选优。", "Use preselected independent rule-based tasks. Run once without selecting repeatedly on the same samples.", "確認僅適用於事先選定、彼此獨立的規則題。請一次跑完計劃，勿用同一批材料反復選優。", "사전에 선정한 독립적인 규칙 기반 문제에만 적용됩니다. 같은 자료에서 반복해 고르지 말고 한 번에 실행하세요.", "事前に選んだ独立したルール問題のみが対象です。計画は一度で実行し、同じ資料で選抜を繰り返さないでください。")
          : ui("结论只针对这批材料。严格通过率按规则题的来源等权计算，默认不接受退步。", "Results apply to this pack. Sources are weighted equally for strict pass rates. The default allows no decline.", "結論只針對這批材料。嚴格通過率按規則題的來源等權計算，預設不接受退步。", "이 자료에만 해당합니다. 엄격 통과율은 규칙 문제의 출처별 동일 가중치로 계산하며 기본적으로 하락을 허용하지 않습니다.", "今回の資料のみが対象です。厳密合格率はルール問題の出典ごとに均等に計算し、既定では低下を許しません。")}
        {revision && ui(" 事后调整仅可用于探索，请切回“只判断这批材料”再修改。", " Post-run changes are exploratory. Choose this pack only before editing.", " 事後調整僅可用於探索，請切回「只判斷這批材料」再修改。", " 사후 조정은 탐색용입니다. 이번 자료만 판정으로 바꿔 수정하세요.", "事後の変更は探索用です。「今回の資料のみ判定」に切り替えて変更してください。")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={actionStyle} onClick={() => preset(100)}>
          {ui("正确或口吻优先", "Prioritize quality or style", "正確或口吻優先", "정확성 또는 어조 우선", "正確さ・文体を優先")}
        </button>
        <button
          type="button"
          className={actionStyle}
          disabled={value.decisionScope === "confirmation"}
          onClick={() => preset(20)}
        >
          {ui("响应优先", "Prioritize speed", "響應優先", "응답 속도 우선", "応答速度を優先")}
        </button>
        <button type="button" className={actionStyle} onClick={() => onChange(defaultUpgradePolicy())}>
          {ui("恢复默认条件", "Reset criteria", "復原預設條件", "기본 조건 복원", "既定条件を復元")}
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
        {ui("关键题必须通过", "Require all critical tasks to pass", "關鍵題必須通過", "필수 문제 통과 필요", "必須課題に合格する")}
      </label>
      <label className="block">
        <input
          type="checkbox"
          checked={value.requireHoldout}
          disabled={value.decisionScope === "confirmation"}
          onChange={(e) => onChange({ ...value, requireHoldout: e.target.checked })}
        />{" "}
        {ui("用留出来源确认换用决定", "Use holdout sources for the switch decision", "用留出來源確認換用決定", "검증용 출처로 교체 결정 확인", "検証用の出典で切替を確認")}
      </label>
      {!value.requireHoldout && <p className="text-sm text-slate-300">
        {ui("纳入未留出的新私题。旧错、已见私题和公开题不计入新材料成绩。", "Includes new private tasks outside the holdout. Retests, seen material and public tasks stay separate.", "納入未留出的新私題。舊錯、已見私題和公開題不計入新材料成績。", "검증용으로 남기지 않은 새 개인 문제도 포함합니다. 이전 오답, 이미 본 개인 문제와 공개 문제는 새 자료 점수에 포함하지 않습니다.", "検証用以外の新規の個人課題も含みます。過去の誤答、既出の個人課題、公開課題は新規資料の成績から除外します。")}
      </p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  );
}
export function firstBlindSide(pairId: string): "baseline" | "candidate" {
  let hash = 2166136261;
  for (let i = 0; i < pairId.length; i++) hash = Math.imul(hash ^ pairId.charCodeAt(i), 16777619);
  return (hash >>> 16) % 2 ? "baseline" : "candidate";
}
type SubmitVote = (v: UpgradeVote) => Promise<unknown> | void;
type ReviewDraft = {
  snapshot: string; flipped: boolean; reason: string; facts: Partial<Assessment>; judge?: Assessment["judge"];
  review: ReviewEvidence; model: string; prompt: string;
};
function BlindPair({ locale, pair, vote, onVote, en, conceal, drafts }: {
  drafts: Map<string, ReviewDraft>;
  locale?: AppLocale;
  pair: UpgradePair; vote?: UpgradeVote; onVote: SubmitVote; en: boolean; conceal: () => void;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const factsCopy = {
    pass: t(factLabels.pass, "Facts correct", "關鍵事實正確", "핵심 사실 정확", "重要な事実が正しい"),
    fail: t(factLabels.fail, "Factual error", "有關鍵事實錯誤", "핵심 사실 오류", "重要な事実に誤りあり"),
    na: t(factLabels.na, "No facts to check", "無事實要求", "사실 확인 불필요", "確認する事実なし"),
    unknown: t(factLabels.unknown, "Cannot verify", "無法核實", "확인 불가", "確認できない"),
  };
  const locked = !!vote?.check?.binding;
  // In-memory only. A repaired answer or another saved vote invalidates the draft.
  const snapshot = JSON.stringify([pair.prompt, pair.language, pair.baseline?.outputText, pair.candidate?.outputText, vote]);
  const [draft] = useState(() => {
    const previous = drafts.get(pair.id);
    return !locked && previous?.snapshot === snapshot ? previous : undefined;
  });
  const [flipped, setFlipped] = useState(() => draft?.flipped ?? (!!vote?.check && vote.check.left !== firstBlindSide(pair.id)));
  const [reason, setReason] = useState(draft?.reason ?? vote?.reason ?? "");
  const [facts, setFacts] = useState<Partial<Assessment>>(draft?.facts ?? vote?.check ?? {});
  const [judge, setJudge] = useState<Assessment["judge"]>(draft ? draft.judge : vote?.check?.judge);
  const [review,setReview]=useState<ReviewEvidence>(draft?.review ?? vote?.check?.evidence ?? {reviewerLanguage:"",quote:"",unavailable:""});
  const [model,setModel]=useState(draft?.model ?? vote?.check?.binding?.modelRevision ?? "");
  const [prompt,setPrompt]=useState(draft?.prompt ?? vote?.check?.binding?.promptVersion ?? "");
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
  const parsed = pair.language ? evidenceSchema.safeParse(review) : undefined;
  const changed = vote ? humanKey(vote) !== humanKey({pairId:pair.id, choice:vote.choice, reason:reason.trim(),
    check:{...check, evidence:parsed?.success ? parsed.data : check.evidence}}) : !!(reason || facts.baseline || facts.candidate ||
      review.reviewerLanguage || review.quote || review.unavailable || flipped);
  const unsaved = !locked && (changed || !!model || !!prompt || judge !== vote?.check?.judge);
  useEffect(() => {
    if (!unsaved) drafts.delete(pair.id);
    else drafts.set(pair.id, {snapshot, flipped, reason, facts, judge, review, model, prompt});
  }, [drafts, pair.id, snapshot, flipped, reason, facts, judge, review, model, prompt, unsaved]);
  function switchOrder() {
    conceal();
    setFlipped(!flipped);
    setReason("");
    setFacts({});
    setJudge(undefined);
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
        if (!canonical.success) throw Error(t("请填写有效的评审语言，例如 zh-Hans。", "Enter a review language such as en-GB.", "請填寫有效的評審語言，例如 zh-Hans。", "올바른 검토 언어를 입력하세요(예: zh-Hans).", "有効な審査言語を入力してください（例 zh-Hans）。"));
        check.evidence = canonical.data;
      }
      const next:UpgradeVote={pairId:pair.id,choice,reason:reason.trim(),check};
      if (!validReviewEvidence(pair,next)) throw Error(choice === "skip"
        ? t("请说明跳过原因。", "Give a reason for skipping.", "請說明跳過原因。", "건너뛰는 이유를 입력하세요.", "スキップの理由を入力してください。")
        : t("请直接摘录题干中的原文，并清空跳过原因。", "Copy an exact excerpt from the prompt and clear the skip reason.", "請直接摘錄題幹中的原文，並清空跳過原因。", "문제 원문을 그대로 인용하고 건너뛰는 이유를 지우세요.", "問題文をそのまま引用し、スキップの理由を消してください。"));
      if(bind && pair.language && judge){
        if(!vote?.check || !model.trim() || !prompt.trim())throw Error(t("请先保存人评，再指定裁判与提示版本。", "Save a review and supply both judge and prompt revisions.", "請先儲存人評，再指定裁判與提示版本。", "먼저 사람의 평가를 저장하고 심사 모델과 프롬프트 버전을 지정하세요.", "先に人の評価を保存し、判定モデルとプロンプトの版を指定してください。"));
        const binding={modelRevision:model.trim(),promptVersion:prompt.trim(),digest:""};
        next.check={...check,binding,judge};
        const raw=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(judgePayload(pair,next)));
        binding.digest=Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,"0")).join("");
      }
      await onVote(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("保存失败，可重试", "Could not save. Try again.", "儲存失敗，可重試", "저장하지 못했습니다. 다시 시도하세요.", "保存できません。もう一度お試しください。"));
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="analysis-pane blind-card space-y-2">
      {unsaved && <p className="analysis-note" role="status">
        {t("更改尚未保存。切换题目会保留草稿，关闭报告后清除。","Unsaved changes stay while switching pairs. Closing the report clears them.","更改尚未儲存。切換題目會保留草稿，關閉報告後清除。","문제를 전환해도 초안이 유지됩니다. 보고서를 닫으면 삭제됩니다.","問題を切り替えても下書きは残ります。レポートを閉じると消えます。")}
      </p>}
      <p>
        <bdi>{pair.scenario}</bdi> · {t("轮次", "Round", "輪次", "회차", "回")} {pair.round}
      </p>
      <p dir="auto" className="whitespace-pre-wrap break-words">{pair.prompt}</p>
      {pair.language&&<EvidenceFields locale={locale} meta={pair.language} en={en} value={review} onChange={setReview} disabled={pending||locked}/>}
      <button type="button" className={actionStyle} disabled={pending||locked} onClick={switchOrder}>
        {t("交换左右", "Swap sides", "交換左右", "좌우 바꾸기", "左右を入れ替える")}
      </button>
      <div className="blind-columns">
        {([left, right] as const).map((side, i) => (
          <div key={side} className="blind-answer">
            <strong>{i === 0 ? t("回答甲", "Answer A", "回答甲", "답변 A", "回答 A") : t("回答乙", "Answer B", "回答乙", "답변 B", "回答 B")}</strong>
            <p dir="auto" className="whitespace-pre-wrap break-words">{pair[side]?.outputText}</p>
            <select aria-label={i === 0 ? t("核对甲的关键事实", "Check the facts in A", "核對甲的關鍵事實", "A의 핵심 사실 검증", "A の重要な事実を確認") : t("核对乙的关键事实", "Check the facts in B", "核對乙的關鍵事實", "B의 핵심 사실 검증", "B の重要な事実を確認")} className={fieldStyle + " mt-2"}
              disabled={pending||locked} value={facts[side] ?? ""}
              onChange={e => setFacts({ ...facts, [side]: e.target.value || undefined })}>
              <option value="">{t("核对关键事实", "Check key facts", "核對關鍵事實", "핵심 사실 검증", "重要な事実を確認")}</option>
              {Object.entries(factsCopy).filter(([key])=>key!=="na" || !pair.language || pair.language.rubric==="rewrite").map(([key,label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </div>
        ))}
      </div>
      <label className="block">
        {t("偏好理由（可选）", "Reason for preference (optional)", "偏好理由（可選）", "선호 이유(선택)", "選んだ理由（任意）")}
        <input
          maxLength={1000}
          className={fieldStyle}
          value={reason} disabled={pending||locked}
          dir="auto" placeholder={t("例如，保留了改期后的时间", "For example, it retained the new date", "例如，保留了改期後的時間", "예: 변경된 시간을 정확히 반영함", "例　変更後の時刻が正しい")}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className="text-xs text-slate-300">
        {t("先核对两份回答的关键事实，无法核实时请跳过。重投会替换原票。", "Verify key facts in both answers or skip. A new vote replaces the prior one.", "先核對兩份回答的關鍵事實，無法覈實時請跳過。重投會替換原票。", "두 답변의 핵심 사실을 먼저 확인하세요. 확인할 수 없으면 건너뛰세요. 다시 투표하면 이전 투표가 대체됩니다.", "両方の回答で重要な事実を確認してください。確認できない場合はスキップします。再投票すると前の票を上書きします。")}
      </p>
      <div className="flex flex-wrap gap-2">
        {(
          [
            [left, t("更喜欢甲", "Prefer A", "更喜歡甲", "A 선호", "A を選ぶ")],
            [right, t("更喜欢乙", "Prefer B", "更喜歡乙", "B 선호", "B を選ぶ")],
            ["tie", t("都合用", "Both suitable", "都合用", "둘 다 적합", "どちらも使える")],
            ["both-bad", t("都不合用", "Neither suitable", "都不合用", "둘 다 부적합", "どちらも使えない")],
            ["skip", t("跳过", "Skip", "跳過", "건너뛰기", "スキップ")],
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
          ? t("正在保存", "Saving", "正在儲存", "저장 중", "保存中")
          : swapped ? t("已交换顺序，请重新核对。", "Sides swapped. Check both answers again.", "已交換順序，請重新核對。", "순서가 바뀌었습니다. 다시 확인하세요.", "順番を入れ替えました。再確認してください。") : vote
            ? t("已保存 · ", "Saved · ", "已儲存 · ", "저장됨 · ", "保存済み · ") +
              (vote.choice === left ? t("更喜欢甲", "Prefer A", "更喜歡甲", "A 선호", "A を選ぶ") : vote.choice === right ? t("更喜欢乙", "Prefer B", "更喜歡乙", "B 선호", "B を選ぶ") : vote.choice === "tie"
                ? t("都合用", "Both suitable", "都合用", "둘 다 적합", "どちらも使える")
                : vote.choice === "both-bad" ? t("都不合用", "Neither suitable", "都不合用", "둘 다 부적합", "どちらも使えない")
                : t("已跳过", "Skipped", "已跳過", "건너뜀", "スキップ済み"))
            : t("尚未投票", "Not reviewed", "尚未投票", "아직 투표하지 않음", "未投票")}
      </p>
      {vote?.check && vote.choice !== "skip" && !swapped && (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-300">{t("对照已有裁判结果", "Compare an existing judge result", "對照已有裁判結果", "기존 심사 결과와 비교", "既存の判定結果と比較")}</summary>
          {pair.language&&<fieldset className="mt-2 grid gap-2 md:grid-cols-2" disabled={pending||locked}>
            <label>{t("裁判模型和修订", "Judge model and revision", "裁判模型和修訂", "심사 모델과 리비전", "判定モデルとリビジョン")}<input className={fieldStyle} maxLength={120} value={model} onChange={e=>setModel(e.target.value)}/></label>
            <label>{t("裁判提示版本", "Judge prompt version", "裁判提示版本", "심사 프롬프트 버전", "判定プロンプトの版")}<input className={fieldStyle} maxLength={120} value={prompt} onChange={e=>setPrompt(e.target.value)}/></label>
            <p className="md:col-span-2">{t("引用已保存的人评和这两份原答，锁定后不可改票。先完成换边核对。", "This locks the saved review and both answers. Check swapped order before locking.", "引用已儲存的人評和這兩份原答，鎖定後不可改票。先完成換邊核對。", "저장한 평가와 두 원본 답변을 사용합니다. 잠그면 투표를 변경할 수 없습니다. 먼저 좌우를 바꿔 확인하세요.", "保存した評価と両方の元の回答を使います。確定すると投票を変更できません。先に左右を入れ替えて確認してください。")}</p>
            {locked && <p className="break-all md:col-span-2">{t("已锁定", "Locked", "已鎖定", "잠김", "確定済み")} · SHA-256 {vote.check.binding?.digest}</p>}
          </fieldset>}
          <label className="mt-2 block">{t("同题、同回答的裁判结论", "Judge result for these exact answers", "同題、同回答的裁判結論", "동일한 문제와 답변에 대한 심사 결과", "同じ問題と回答に対する判定結果")}
            <select className={fieldStyle} value={judge === left ? "A" : judge === right ? "B" : judge ?? ""} disabled={pending||locked}
              onChange={e => setJudge(e.target.value === "A" ? left : e.target.value === "B" ? right : (e.target.value || undefined) as Assessment["judge"])}>
              <option value="">{t("未记录", "Not recorded", "未記錄", "기록 없음", "未記録")}</option>
              <option value="A">{t("甲更好", "A wins", "甲更好", "A가 더 나음", "A がよい")}</option>
              <option value="B">{t("乙更好", "B wins", "乙更好", "B가 더 나음", "B がよい")}</option>
              <option value="tie">{t("都合用", "Both suitable", "都合用", "둘 다 적합", "どちらも使える")}</option>
              <option value="both-bad">{t("都不合用", "Neither suitable", "都不合用", "둘 다 부적합", "どちらも使えない")}</option>
            </select>
          </label>
          <p className="my-2">{t("请先独立完成人评，再录入同一版本裁判的结论。此处不调用模型，评分仍以人评为准。", "Finish your review first. Record results from the same judge version. No model is called. Your vote still determines the grade.", "請先獨立完成人評，再錄入同一版本裁判的結論。此處不呼叫模型，評分仍以人評為準。", "먼저 직접 평가한 뒤 동일한 심사 모델 버전의 결과를 입력하세요. 모델을 호출하지 않으며 사람의 평가를 점수에 반영합니다.", "先に自分で評価してから、同じ版の判定モデルの結果を記録します。モデルの呼び出しはありません。人の評価で採点します。")}</p>
          {changed && <p role="status" className="analysis-note">
            {t("请先重新保存人评，再对照裁判。","Save your edited review before comparing the judge.","請先重新儲存人評，再對照裁判。","수정한 평가를 먼저 저장하세요.","変更した評価を先に保存してください。")}
          </p>}
          <button type="button" className={actionStyle} disabled={changed || pending || locked || !canChoose(vote.choice, check) || (!!pair.language&&(!judge||!model.trim()||!prompt.trim()))}
            onClick={() => void choose(vote.choice,true)}>{pair.language?t("锁定人评并保存对照", "Lock review and save comparison", "鎖定人評並儲存對照", "평가 잠금 및 비교 저장", "評価を確定して比較を保存"):t("保存对照", "Save comparison", "儲存對照", "비교 저장", "比較を保存")}</button>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
function ReviewSummary({ locale, votes, pairs, onReview, saving, en }: {
  locale?: AppLocale;
  en: boolean;
  votes: UpgradeVote[];
  pairs: UpgradePair[];
  onReview: (id: string) => void;
  saving: boolean;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  // Calibrated reviews have separate source and protocol gates in JudgeAudit.
  const untagged = new Set(pairs.filter(pair => !pair.language).map(p => p.id));
  const summary = reviewBreakdown(votes.filter(v=>untagged.has(v.pairId)), pairs);
  if (!summary.reviewed) return null;
  const count = (value: number, total: number) => total ? value + " / " + total : t("无可比记录", "No comparable reviews", "無可比記錄", "비교 가능한 기록 없음", "比較できる記録なし");
  return (
    <details className="text-sm text-slate-300">
      <summary className="cursor-pointer">{t("人工核对", "Reviewed", "人工核對", "직접 검토", "人による確認")} {summary.reviewed} · {t("查看分歧", "Inspect disagreements", "檢視分歧", "의견 차이 보기", "判定の違いを確認")}</summary>
      <p className="mt-2">{t("人评来源", "Human-reviewed sources", "人評來源", "직접 검토한 출처", "人が確認した出典")} {summary.sources} · {t("有裁判对照的来源", "Sources with judge results", "有裁判對照的來源", "심사 결과가 있는 출처", "判定結果のある出典")} {summary.judgedSources} · {t("重复轮次只增加答卷对数。", "Repeated rounds count as pairs only.", "重復輪次只增加答卷對數。", "반복 회차는 답변 쌍 수에만 반영합니다.", "繰り返しは回答ペア数にのみ加算します。")}</p>
      <dl className="my-2 grid gap-2 md:grid-cols-3">
        <div><dt>{t("换边后偏好翻转", "Preference reversed after swapping", "換邊後偏好翻轉", "좌우 교환 후 선택 변경", "左右の入れ替え後に選択が逆転")}</dt><dd>{count(summary.flips, summary.swapped)}</dd></div>
        <div><dt>{t("人工与裁判分歧", "Judge disagreement", "人工與裁判分歧", "사람과 심사 모델 간 불일치", "人と判定モデルの不一致")}</dt><dd>{count(summary.disagreement, summary.matched)}</dd></div>
        <div><dt>{t("裁判放过的事实错误", "Factual errors accepted by judge", "裁判放過的事實錯誤", "심사 모델이 놓친 사실 오류", "判定モデルが見逃した事実誤認")}</dt><dd>{count(summary.allowed, summary.errors)}</dd></div>
      </dl>
      <p>{t("换边只比较两种顺序下的首次单选。分歧按有裁判记录的答卷对计，误放按其中人工标错的回答数计。跳过和未核事实的投票不参与统计。", "Swaps compare the first directional vote in each order. Disagreements use judged pairs. Accepted errors use answers marked factually wrong. Skipped and unverified votes are excluded.", "換邊只比較兩種順序下的首次單選。分歧按有裁判記錄的答卷對計，誤放按其中人工標錯的回答數計。跳過和未核事實的投票不參與統計。", "순서별 첫 단일 선택만 비교합니다. 심사 기록이 있는 쌍에서 불일치를 세고, 사람이 오류로 표시한 답변에서 누락을 셉니다. 건너뛰거나 사실을 확인하지 않은 표는 제외합니다.", "各順序の初回の単独選択のみを比較します。不一致は判定記録のあるペア、見逃しはそのうち人が誤りとした回答で数えます。スキップと事実未確認の票は除きます。")}</p>
      {summary.issues.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {summary.issues.map((item) => (
            <button key={item.id} type="button" className={actionStyle} disabled={saving} onClick={() => onReview(item.id)}>
              {t("复核", "Review pair", "復核", "다시 검토", "再確認")} #{item.number} · {item.reasons.map(reason => explanation(reason, en, locale)).join(" · ")}
            </button>
          ))}
        </div>
      )}
      <p className="mt-2">{t("仅供复核。此处未核实裁判版本与独立留出材料，不能据此用自动裁判替代人评。", "Judge versions and independent holdouts are unverified. Keep human review in place.", "僅供復核。此處未覈實裁判版本與獨立留出材料，不能據此用自動裁判替代人評。", "검토용입니다. 심사 모델 버전과 독립 검증 자료가 확인되지 않았으므로 직접 평가하세요.", "確認用です。判定モデルの版と独立した検証資料が未確認のため、人による評価を続けてください。")}</p>
    </details>
  );
}
type ReportProps = {
  input: UpgradeReportInput;
  policy: UpgradePolicy;
  votes: UpgradeVote[];
  onVote: SubmitVote;
  sessionId?: string;
  locale?: AppLocale;
  activeSession?: import("./upgrade-session").UpgradeSession;
  frozenPolicy?: UpgradePolicy;
  isEnglish?: boolean;
};
// A different answer log starts a new blind session. Never carry a draft,
// selected question, open answer or identity reveal across reports.
export function UpgradeReportPanel(props: ReportProps) {
  const { id, runId } = props.input.log;
  return <ReportWorkspace key={JSON.stringify([props.sessionId, id, runId])} {...props} />;
}

function ReportWorkspace({
  locale,
  activeSession,
  isEnglish = false,
  input,
  policy,
  votes,
  onVote,
  sessionId,
  frozenPolicy,
}: ReportProps) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const copyIndex = reportIndex(locale, isEnglish);
  const prepared = useMemo(() => prepareUpgradeReview(input), [input]);
  const pairs = prepared.pairs;
  const adjusted = !!frozenPolicy && JSON.stringify(frozenPolicy) !== JSON.stringify(policy);
  const report = useMemo(() => {
    try {
      return { data: prepared.report(policy, votes) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "" };
    }
  }, [prepared, policy, votes]);
  const eligible = useMemo(() => pairs.filter((p) => p.canVote), [pairs]);
  const [selected, setSelected] = useState("");
  const [savingVote, setSavingVote] = useState(false);
  const question = useRef<HTMLSelectElement>(null);
  const [openScene, setOpenScene] = useState<string | null>(null);
  const active = eligible.find((p) => p.id === selected) || eligible[0];
  const voteById = useMemo(() => new Map(votes.map((v) => [v.pairId, v])), [votes]);
  const remaining = eligible.filter((p) => !voteById.has(p.id));
  const unreviewed = active && voteById.has(active.id) ? remaining[0] : undefined;
  const byPair = useMemo(() => new Map(pairs.map((p) => [p.id, p])), [pairs]);
  const languages = useMemo(() => taskLanguages(input), [input]);
  const [revealedLog, reveal] = useState("");
  const canReveal = !savingVote && !remaining.length && eligible.some(p => hasCompletedReview(p, voteById.get(p.id)));
  const logKey = JSON.stringify([input.log.id, input.log.runId]);
  const [drafts] = useState(() => new Map<string, ReviewDraft>());
  const revealed = canReveal && logKey === revealedLog;
  // A directional result would disclose the mapping even if the answers
  // themselves were hidden. Only reveal it on deliberate request.
  const held = new Set(eligible.filter(p => {
    const vote = voteById.get(p.id);
    return !revealed && vote && vote.choice !== "skip";
  }).map(p => p.scenario));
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
    setOpenScene(pair.scenario);
    setFocusPair({ id });
  }
  return (
    <div className="space-y-4">
      {pairs.some((p) => p.preference) && (
        <section className="space-y-2">
          <div className="up-toolbar">
            <h3 className="font-bold">{t("匿名比较原答", "Blind review", "匿名比較原答", "원본 답변 익명 비교", "元の回答を匿名で比較")}</h3>
            <a className="up-skip-review" href="#upgrade-scenarios">{t("跳到场景判定", "Skip to results", "跳到場景判定", "시나리오별 결과로 이동", "場面別の判定へ")} <StudioIcon name="arrowDown" size={14}/></a>
            {eligible.length > 0 && <span className="up-note" role="status">{t("已记录", "Recorded", "已記錄", "기록됨", "記録済み")} {eligible.length - remaining.length} / {eligible.length}</span>}
          </div>
          {eligible.length > 0 && <progress className="up-progress" aria-label={t("盲评进度", "Review progress", "盲評進度", "익명 평가 진행률", "匿名評価の進捗")} value={eligible.length - remaining.length} max={eligible.length} />}
          {active ? (
            <>
              <ReviewQueue key={logKey} pairs={eligible} votes={voteById} active={active.id}
                saving={savingVote} locale={locale ?? (isEnglish ? "en" : "zh-CN")} onReview={review} />
              <label>
                {t("选择待评题目", "Choose a pair", "選擇待評題目", "평가할 문제 선택", "評価する問題を選択")}
                <select
                  ref={question}
                  disabled={savingVote}
                  className={fieldStyle}
                  value={eligible.indexOf(active)}
                  onChange={(e) => { conceal(); setSelected(eligible[Number(e.target.value)].id); }}
                >
                  {eligible.map((p, i) => (
                    <option key={p.id} value={i}>
                      {i + 1}. {p.prompt.slice(0, 35)} · {t("轮次", "Round", "輪次", "회차", "回")} {p.round} ·{" "}
                      {voteById.has(p.id) ? t("已记录", "Recorded", "已記錄", "기록됨", "記録済み") : t("未评", "Pending", "未評", "미평가", "未評価")}
                    </option>
                  ))}
                </select>
              </label>
              {unreviewed && (
                <button type="button" disabled={savingVote} className={actionStyle} onClick={() => review(unreviewed.id)}>
                  {t("继续评未记录的题", "Next unreviewed pair", "繼續評未記錄的題", "다음 미평가 문제", "次の未評価の問題")} · {remaining.length}
                </button>
              )}
              <BlindPair drafts={drafts} locale={locale} en={isEnglish} conceal={conceal} key={JSON.stringify([logKey,active.id,active.baseline?.outputText,active.candidate?.outputText])} pair={active} vote={voteById.get(active.id)} onVote={async (vote) => {
                setSavingVote(true);
                try {
                  await onVote(vote);
                } finally {
                  setSavingVote(false);
                }
              }} />
              {canReveal && <button type="button" className={actionStyle} aria-pressed={revealed}
                onClick={() => reveal(revealed ? "" : logKey)}>
                {revealed ? t("隐藏已评原答的模型归属", "Hide model identities in reviewed pairs", "隱藏已評原答的模型歸屬", "평가한 답변의 모델 숨기기", "評価済みの回答のモデルを隠す") :
                  t("显示已评模型归属与判定", "Reveal reviewed models and verdicts", "顯示已評模型歸屬與判定", "평가한 모델과 판정 표시", "評価済みのモデルと判定を表示")}
              </button>}
              <JudgeAudit key={logKey} revealed={revealed} locale={locale} en={isEnglish} votes={votes} pairs={pairs}/>
              <ReviewSummary locale={locale} en={isEnglish} votes={votes} pairs={eligible} saving={savingVote} onReview={review} />
            </>
          ) : (
            <p>{t("盲评需两份完整回答，请检查模型配置和运行状态。", "Blind review needs two complete answers. Check the model configuration and run status.", "盲評需兩份完整回答，請檢查模型設定和執行狀態。", "익명 평가에는 완전한 답변 두 개가 필요합니다. 모델 설정과 실행 상태를 확인하세요.", "匿名評価には完全な回答が2件必要です。モデル設定と実行状況を確認してください。")}</p>
          )}
        </section>
      )}
      <section className="up-findings" id="upgrade-scenarios" tabIndex={-1}>
        <h3 className="up-result-heading sr-only">{t("按场景查看结果", "Results by scenario", "按場景檢視結果", "시나리오별 결과", "場面別の結果")}</h3>
        {adjusted && (
          <p role="status" className="my-2 text-sm text-amber-200">
            {t("条件已调整，原判定和回答仍保留。", "Criteria changed. The original verdict and answers are preserved.", "條件已調整，原判定和回答仍保留。", "조건을 변경했습니다. 기존 판정과 답변은 유지됩니다.", "条件を変更しました。元の判定と回答は保持されています。")}
          </p>
        )}
        {report.data && !held.size && (
          <GradeMigration input={input} pairs={pairs} inspect={inspect} locale={locale ?? (isEnglish ? "en" : "zh-CN")} />
        )}
        {report.data && !held.size && languages.size > 0 &&
          <LanguageComparison locale={locale} key={logKey} pairs={pairs} report={report.data} languages={languages} en={isEnglish} />}
        {!report.data && <p role="alert">{t("请检查判定条件", "Check your criteria", "請檢查判定條件", "판정 조건을 확인하세요", "判定条件を確認してください")} · {t(report.error || "判定条件无效", "Check the weights and limits for this scenario.", "請檢查此情境的權重和上限。", "시나리오별 가중치와 제한을 확인하세요.", "この場面の重みと上限を確認してください。")}</p>}
        {report.data?.scenarios.map((s,index) => held.has(s.scenario) ? (
          <section key={s.scenario} className="analysis-pane my-3 blind-hold">
            <h4 className="analysis-title"><StudioIcon name="lock" size={16}/><bdi>{s.scenario}</bdi></h4>
            <p>{t("为保持匿名，暂时隐藏本场景的判定和逐题结果。完成评阅后可主动显示。","Verdicts and task results stay hidden to protect blind review. Finish the reviews, then reveal the results.","為保持匿名，暫時隱藏本場景的判定和逐題結果。完成評閱後可主動顯示。","익명 평가를 위해 이 시나리오의 판정과 문제별 결과를 숨깁니다. 평가 후 직접 표시하세요.","匿名評価のため、この場面の判定と問題別結果は非表示です。評価完了後に表示できます。")}</p>
            {canReveal ? <button type="button" className="analysis-action" onClick={()=>{reveal(logKey); requestAnimationFrame(()=>document.getElementById("upgrade-scenarios")?.focus());}}>
              {t("显示评阅结果","Reveal results","顯示評閱結果","평가 결과 표시","評価結果を表示")}</button> :
              remaining.length>0 && <button type="button" className="analysis-action" disabled={savingVote} onClick={()=>review(remaining[0].id)}>
                {t("继续盲评","Continue blind review","繼續盲評","익명 평가 계속","匿名評価を続ける")} · {remaining.length}</button>}
          </section>
        ) : (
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
            className="up-scene my-3 space-y-4 rounded-2xl border border-white/10 bg-slate-950/40 p-5"
            data-verdict={s.verdict}
          >
            <summary className="cursor-pointer text-lg font-semibold">
              <bdi>{s.scenario}</bdi> · <span className="up-verdict" data-verdict={s.verdict}>{advice[s.verdict][copyIndex]}</span>
              <span className="up-scope">
                {adjusted ? t("探索性重判", "Exploratory rescore", "探索性重判", "탐색적 재채점", "試験的な再採点")
                  : s.scope === "confirmation" ? t("独立来源确认", "Independent sources", "獨立來源確認", "독립 출처 확인", "独立出典で確認")
                  : t("仅本题包", "This pack only", "僅本題包", "이 문제 묶음만", "この問題セットのみ")}
              </span>
              <span className="up-why">{explanation(s.reason, isEnglish, locale)}</span>
              <span className="up-summary">
                <span className="up-coverage">
                  {t("已答（含复用）", "Answered (including reused)", "已答（含復用）", "응답 완료(재사용 포함)", "回答済み（再利用を含む）")} {s.successfulCalls ?? "—"}/{s.plannedCalls ?? "—"}
                  {s.plannedCalls !== undefined && s.plannedCalls > 0 && s.successfulCalls !== undefined && <span aria-hidden="true"><span style={{width: `${Math.min(100, s.successfulCalls / s.plannedCalls * 100)}%`}} /></span>}
                </span>
                <span>{scenarioPolicy(policy, s.scenario).requireHoldout
                  ? t("计分的独立留出来源", "Scored holdout sources", "計分的獨立留出來源", "채점한 독립 검증 출처", "採点した独立検証用の出典") : t("计分的新私题来源", "Scored new private sources", "計分的新私題來源", "새로 채점한 개인 문제 출처", "採点した新規の個人問題の出典")} {s.sources}</span>
                {s.quality && <span>{t("新材料严格通过率变化", "New material pass rate change", "新材料嚴格通過率變化", "새 자료의 엄격 통과율 변화", "新規資料の厳密合格率の変化")} {s.quality.delta > 0 ? "+" : ""}
                  {(s.quality.delta * 100).toFixed(1)}{t(" 个百分点", " pp", " 個百分點", "%p", "ポイント")}</span>}
              </span>
              {s.quality && (
                <span className="up-rate-pair">
                  <span>{t("新材料严格通过率", "Strict pass rate on new material", "新材料嚴格通過率", "새 자료의 엄격 통과율", "新規資料の厳密合格率")}</span>
                  {(["baseline", "candidate"] as const).map(side => {
                    const percent = s.quality![side] * 100;
                    return <span className="up-rate" data-side={side} key={side}>
                      {side === "baseline" ? t("当前", "Baseline", "當前", "현재", "現在") : t("候选", "Candidate", "候選", "후보", "候補")}
                      <span aria-hidden="true"><i style={{ width: Math.min(100, Math.max(0, percent)) + "%" }} /></span>
                      <b>{percent.toFixed(1)}%</b>
                    </span>;
                  })}
                </span>
              )}
              {s.quality && <span className="up-rate-note">
                {s.languageResults && s.languageResults.groups.length > 1
                  ? t("按语言权重汇总可计分的来源。逐题明细按计划题次统计，包含待核项。", "Scored sources use language weights. Item totals include all planned rounds, even unverified pairs.", "按語言權重匯總可計分的來源。逐題明細按計劃題次統計，包含待核項。", "채점 가능한 출처를 언어 가중치로 집계합니다. 문제별 계획 회차에는 미확인 항목도 포함됩니다.", "採点可能な出典を言語の重みで集計します。問題別の予定回数には未確認分も含みます。")
                  : t("仅按可计分的来源等权计算。逐题明细按计划题次统计，包含待核项。", "Scored sources count equally. Item totals include all planned rounds, even unverified pairs.", "僅按可計分的來源等權計算。逐題明細按計劃題次統計，包含待核項。", "채점 가능한 출처만 동일한 비중으로 집계합니다. 계획 회차에는 미확인 항목도 포함됩니다.", "採点可能な出典だけを同じ重みで集計します。問題別の予定回数には未確認分も含みます。")}
              </span>}
              <span className="up-inspect-link" aria-hidden="true">
                <span>{t("查看逐题原答", "Inspect answers", "檢視逐題原答", "문제별 답변 보기", "問題別に元の回答を表示")}</span><span>{t("收起详情", "Collapse", "收起詳情", "세부 정보 접기", "詳細を閉じる")}</span>
                <StudioIcon name="down" size={16}/>
              </span>
            </summary>
            <UpgradeDecisionEvidence locale={locale} scene={s} en={isEnglish} pairs={byPair} rounds={input.runs}
              minSources={scenarioPolicy(policy, s.scenario).minSources} canSupplement={!!sessionId && !adjusted}
              onInspect={inspect} />
            <LanguageResult locale={locale} value={s.languageResults} en={isEnglish} />
            <UpgradeScoreBreakdown locale={locale} value={s.breakdown} en={isEnglish} />
            {openScene === s.scenario && input.runs > 1 &&
              <RepeatReliability key={logKey} locale={locale ?? (isEnglish ? "en" : "zh-CN")}
                rows={s.rows} pairs={byPair} runs={input.runs} inspect={inspect} />}
            {openScene === s.scenario && <RetestResults key={logKey + String(adjusted)} locale={locale ?? (isEnglish ? "en" : "zh-CN")}
              session={adjusted ? undefined : activeSession} logId={input.log.id}
              rows={s.rows} pairs={byPair} runs={input.runs} inspect={inspect} />}
            {sessionId && !adjusted && <PersonalDecision locale={locale} isEnglish={isEnglish}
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
                  return <p>{t("这道题还在盲评中，请在匿名比较区查看原答。", "Review these answers in the blind comparison until identities are revealed.", "這道題還在盲評中，請在匿名比較區檢視原答。", "아직 익명 평가 중입니다. 익명 비교에서 답변을 확인하세요.", "匿名評価中です。匿名比較で元の回答を確認してください。")}</p>;
                return <div className="grid gap-3 sm:grid-cols-2">
                  {([pair.baseline, pair.candidate]).map((answer, side) => <div key={side} className="min-w-0">
                    <strong className="break-all">{side ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現在")} · <bdi>{side ? input.candidateId : input.baselineId}</bdi></strong>
                    <pre dir="auto" className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">{answer?.outputText}</pre>
                  </div>)}
                </div>;
              }}
              key={input.log.id+":"+index} record={input.log.id+":"+index} verdict={s.verdict} recommendation={advice[s.verdict][copyIndex]} />}
            {openScene === s.scenario && !held.size && s.rows.length>0 &&
              !pairs.some(pair => pair.scenario===s.scenario && pair.preference && !revealed) &&
              <DecisionPreview scene={s} policy={policy} votes={votes} prepared={prepared} inspect={inspect} />}
            {openScene === s.scenario && !held.size && !adjusted && !savingVote && s.rows.length>0 &&
              !pairs.some(pair => pair.scenario===s.scenario && pair.preference && !revealed) &&
              <>
                {activeSession && <DecisionReturn session={activeSession} scene={s} input={input} inspect={inspect} />}
                <ChoiceReview scene={s} criteria={scenarioPolicy(policy,s.scenario)} input={input} pairs={byPair}
                  runs={input.runs} prepared={prepared} votes={votes} inspect={inspect} />
              </>}
            <UpgradeScoringDetails locale={locale ?? (isEnglish ? "en" : "zh-CN")} scene={s} criteria={scenarioPolicy(policy, s.scenario)} />
            {openScene === s.scenario && (
              <UpgradeAnswerRows activeSession={activeSession} locale={locale} key={logKey} onReview={review} focusPair={focusPair} sessionId={sessionId} s={s} byPair={byPair} input={input}
                languages={languages} en={isEnglish} adjusted={adjusted} reveal={revealed}
                requireHoldout={scenarioPolicy(policy, s.scenario).requireHoldout} voteById={voteById} />
            )}
          </details>
        ))}
        {sessionId && report.data && !held.size && !adjusted && (
          <VerifyUpgrade locale={locale}
            key={JSON.stringify([sessionId, input.log.runId, votes, policy])}
            sessionId={sessionId} isEnglish={isEnglish}
            report={report.data}
            pairs={pairs}
          />
        )}
        {!held.size && <ControlReview locale={locale} key={logKey} session={activeSession} en={isEnglish} input={input} pairs={pairs} inspect={inspect}/>}
        {!held.size && input.changeKind === "lora" && <LoraQualityPanel locale={locale} isEnglish={isEnglish} input={input} pairs={pairs} />}
      </section>
    </div>
  );
}
