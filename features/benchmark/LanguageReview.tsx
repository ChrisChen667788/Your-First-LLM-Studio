"use client";
import { explanation } from "./decision-copy";

import type { UpgradePoolCase } from "./upgrade-planner";
import type { TaskLanguage } from "./task-language";
import type { UpgradePair, UpgradeVote, UpgradeScenarioReport } from "./upgrade-report";
import { calibrationReport, type ReviewEvidence } from "./review-calibration";
import { useMemo } from "react";

const field = "mt-1 block w-full min-w-0 rounded border border-white/20 bg-slate-900 p-2 text-sm text-white";
const labels = {
  minutes: ["会议纪要", "Meeting minutes"],
  translation: ["翻译", "Translation"],
  rewrite: ["润色", "Rewriting"],
  grounded: ["给定资料问答", "Grounded answers"],
  rule: ["JSON 规则", "JSON rules"],
};
const guidance = {
  minutes: [
    "先对照原话中的负责人、决定、时间和待定项。不要把暂定事项当成承诺，再比较结构和简洁度。",
    "Check owners, decisions, dates and open items. Reject tentative plans reported as commitments. Then compare clarity and structure.",
  ],
  translation: [
    "先查姓名、数字、单位、否定词和保留术语，再比较语气和流畅度。",
    "Check names, numbers, units, negation and required terms before tone and fluency.",
  ],
  rewrite: [
    "先查原意、约束和事实是否保留，再看措辞和语气。",
    "Verify meaning, constraints and facts before style and tone.",
  ],
  grounded: [
    "先核对引用、出处和拒答要求，再看是否直达问题。",
    "Check citations, source support and when to abstain before relevance.",
  ],
  rule: ["逐字段执行冻结规则。", "Apply the frozen rule to each field."],
};
const local = (en: boolean) => (zh: string, english: string) => (en ? english : zh);

export function LanguageFields({
  task,
  others,
  onChange,
  en,
}: {
  task: UpgradePoolCase;
  others: UpgradePoolCase[];
  onChange: (value: TaskLanguage | undefined) => void;
  en: boolean;
}) {
  const t = local(en);
  const m = task.language;
  const originals = others.filter(
    (x) =>
      x.caseId !== task.caseId &&
      x.scenario === task.scenario &&
      x.sourceGroupId === task.sourceGroupId &&
      !x.language?.translationOf,
  );
  return (
    <div className="sm:col-span-3">
      <label className="text-cyan-100">
        <input
          type="checkbox"
          checked={!!m}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? {
                    input: "",
                    answer: "",
                    rubric: task.jsonRule ? "rule" : "minutes",
                    format: "plain",
                    weight: 1,
                  }
                : undefined,
            )
          }
        />{" "}
        {t("指定语言和评分规则", "Set languages and review criteria")} · <bdi>{task.caseId}</bdi>
      </label>
      {m && (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <label>
            {t("题目语言", "Prompt language")}
            <input
              className={field}
              maxLength={45}
              value={m.input}
              placeholder="zh-Hans"
              onChange={(e) => onChange({ ...m, input: e.target.value })}
            />
          </label>
          <label>
            {t("预期回答语言", "Expected language")}
            <input
              className={field}
              maxLength={45}
              value={m.answer}
              placeholder="en"
              onChange={(e) => onChange({ ...m, answer: e.target.value })}
            />
          </label>
          <label>
            {t("该语言权重", "Language weight")}
            <input
              className={field}
              type="number"
              min={1}
              max={100}
              value={m.weight || ""}
              onChange={(e) => onChange({ ...m, weight: Number(e.target.value) })}
            />
          </label>
          <label>
            {t("评阅标准", "Rubric")}
            <select
              className={field}
              value={m.rubric}
              disabled={!!task.jsonRule}
              onChange={(e) => onChange({ ...m, rubric: e.target.value as TaskLanguage["rubric"] })}
            >
              {Object.entries(labels)
                .filter(([key]) => (task.jsonRule ? key === "rule" : key !== "rule"))
                .map(([key, names]) => (
                  <option key={key} value={key}>
                    {names[en ? 1 : 0]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t("日期与小数约定", "Dates and decimals")}
            <select
              className={field}
              value={m.format}
              onChange={(e) => onChange({ ...m, format: e.target.value as TaskLanguage["format"] })}
            >
              <option value="plain">{t("无地区依赖", "Locale independent")}</option>
              <option value="iso">YYYY-MM-DD · 1.25</option>
              <option value="regional">{t("按材料地区核对", "Check against regional format")}</option>
            </select>
          </label>
          <label>
            {t("原材料地区", "Source locale")}
            <input
              className={field}
              maxLength={45}
              value={m.locale ?? ""}
              placeholder="en-GB"
              onChange={(e) => onChange({ ...m, locale: e.target.value || undefined })}
            />
          </label>
          <label className="sm:col-span-3">
            {t("原作或同组译本", "Original or translation in this source")}
            <select
              className={field}
              value={m.translationOf ?? ""}
              onChange={(e) => onChange({ ...m, translationOf: e.target.value || undefined })}
            >
              <option value="">{t("原作", "Original")}</option>
              {originals.map((c) => (
                <option key={c.caseId} value={c.caseId}>
                  {t("译自", "Translation of")} {c.caseId}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-300 sm:col-span-3">
            {t(
              "同场景中请标注所有私题。同一回答语言使用一个权重，缺任一语言暂停判断。原作和译本使用同一来源组。请把格式要求写进原题，地区约定只用于核对，不自动改写答案或评分规则。",
              "Tag all private tasks in this scenario. Use one weight per answer language. Missing languages block a recommendation. Keep translations in their source group. State format requirements in the prompt. Locale notes never rewrite an answer or grading rule.",
            )}
          </p>
        </div>
      )}
    </div>
  );
}

export function EvidenceFields({
  meta,
  en,
  value,
  onChange,
  disabled,
}: {
  meta: TaskLanguage;
  en: boolean;
  value: ReviewEvidence;
  onChange: (value: ReviewEvidence) => void;
  disabled: boolean;
}) {
  const t = local(en);
  const region =
    meta.locale && meta.format === "regional"
      ? meta.locale +
        " · " +
        new Intl.DateTimeFormat(meta.locale, { timeZone: "UTC" }).format(new Date("2026-02-03T00:00Z")) +
        " · " +
        new Intl.NumberFormat(meta.locale).format(1234.5)
      : undefined;
  return (
    <fieldset disabled={disabled} className="space-y-2 rounded-lg bg-white/5 p-3 text-sm">
      <legend>
        {labels[meta.rubric][en ? 1 : 0]} ·{" "}
        <bdi>
          {meta.input} → {meta.answer}
        </bdi>
      </legend>
      <p>{guidance[meta.rubric][en ? 1 : 0]}</p>
      <p>
        {meta.format === "iso"
          ? "YYYY-MM-DD · 1.25"
          : meta.format === "regional"
            ? t("核对日期和小数的地区依据", "Check regional dates and decimals") +
              " · " +
              (region ?? t("地区未知，需人工核对", "Missing locale, manual check required"))
            : ""}
      </p>
      <label className="block">
        {t("评审语言", "Review language")}
        <input
          value={value.reviewerLanguage}
          className={field}
          maxLength={45}
          placeholder="zh-Hans"
          onChange={(e) => onChange({ ...value, reviewerLanguage: e.target.value })}
        />
      </label>
      <label className="block">
        {t("题中原文片段", "Exact excerpt from the prompt")}
        <input
          value={value.quote}
          className={field}
          dir="auto"
          maxLength={500}
          onChange={(e) => onChange({ ...value, quote: e.target.value })}
        />
      </label>
      <label className="block">
        {t("无法核实的原因（跳过时必填）", "Why you cannot verify (required to skip)")}
        <input
          value={value.unavailable}
          className={field}
          maxLength={500}
          dir="auto"
          onChange={(e) => onChange({ ...value, unavailable: e.target.value })}
        />
      </label>
    </fieldset>
  );
}
export function LanguageResult({
  value,
  en,
}: {
  value: UpgradeScenarioReport["languageResults"];
  en: boolean;
}) {
  if (!value) return null;
  const t = local(en);
  const score = (n: number | null) => (n === null ? "—" : n.toFixed(3));
  return (
    <section className="space-y-2 rounded-lg border border-white/15 p-3 text-sm">
      <h4 className="font-semibold">
        {t("按预设语言权重汇总", "Predeclared language weights")} · {score(value.score)}
      </h4>
      {value.groups.map((g) => (
        <div key={g.language}>
          <strong>
            <bdi>{g.language}</bdi> · {t("权重", "Weight")} {g.weight}
          </strong>{" "}
          · {t("来源", "Sources")} {g.sources} · {t("候选得分变化", "Candidate score change")}{" "}
          {score(g.score)}
          <p>
            {t("必过配对", "Required pairs")} {g.critical} · {t("当前未过", "Baseline failures")}{" "}
            {g.baselineFailures} · {t("候选未过", "Candidate failures")} {g.candidateFailures} ·{" "}
            {t("待核", "Unverified")} {g.pending}
          </p>
        </div>
      ))}
      {value.issues.map((issue) => (
        <p key={issue} role="status">
          {explanation(issue, en)}
        </p>
      ))}
      <p className="text-xs">
        {t(
          "每种语言内按来源等权。译本和重复轮次不增加独立来源数。缺项保留原权重。",
          "Sources have equal weight within a language. Translations and repeats do not add independent sources. Missing weights are never redistributed.",
        )}
      </p>
    </section>
  );
}
export function JudgeAudit({
  pairs,
  votes,
  en,
}: {
  pairs: UpgradePair[];
  votes: UpgradeVote[];
  en: boolean;
}) {
  const data = useMemo(() => calibrationReport(pairs, votes), [pairs, votes]);
  return <CalibrationResult data={data} en={en} />;
}
export function CalibrationResult({ data, en }: { data: ReturnType<typeof calibrationReport>; en: boolean }) {
  if (!data) return null;
  const t = local(en);
  return (
    <details className="space-y-2 rounded-lg border border-white/15 p-3 text-sm">
      <summary className="cursor-pointer">
        {t("按回答语言核对裁判", "Check judges by answer language")}
      </summary>
      <p>
        {t(
          "开发组用于校准，未见留出组用于独立核对。每组至少两份新来源，仅作诊断。换边为同一人的复评，裁判不能改票。",
          "Use development data for calibration and fresh holdouts for independent checks. Diagnostics need at least two fresh sources per group. A swap is one person reviewing again. Judges cannot override votes.",
        )}
      </p>
      {data.leaked && (
        <p role="alert">{t("来源跨组，不能独立核对。", "Shared sources prevent an independent check.")}</p>
      )}
      {data.drift && (
        <p role="alert">
          {t("裁判或提示版本不同，不汇总。", "Judge or prompt versions differ. No pooled result.")}
        </p>
      )}
      {data.incomplete && (
        <p role="status">
          {t("来源或人评不足，暂不能确认一致性。", "Insufficient sources or reviews to establish agreement.")}
        </p>
      )}
      {!data.drift &&
        !data.leaked &&
        data.groups.map((g) => (
          <div key={g.language} className="space-y-1">
            <strong>{g.language}</strong>
            {[g.calibration, g.independent].map((x, i) => (
              <div key={i}>
                <p>
                  {i ? t("独立检查", "Independent check") : t("校准", "Calibration")} · {t("来源", "Sources")}{" "}
                  {x.sources} · {t("弃权", "Abstained")} {x.abstained} · {t("待评或缺裁判", "Incomplete")}{" "}
                  {x.omitted}
                </p>
                <p>
                  {t("分歧", "Disagreements")} {x.disagreements}/{x.judged} ·{" "}
                  {t("误放事实错误", "Accepted factual errors")} {x.accepted}/{x.errors} ·{" "}
                  {t("换边改选", "Order flips")} {x.flips}/{x.swapped}
                </p>
              </div>
            ))}
          </div>
        ))}
    </details>
  );
}
