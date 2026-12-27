"use client";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { reportIndex } from "./report-labels";
import { explanation } from "./decision-copy";

import type { UpgradePoolCase } from "./upgrade-planner";
import type { TaskLanguage } from "./task-language";
import type { UpgradePair, UpgradeVote, UpgradeScenarioReport } from "./upgrade-report";
import { calibrationReport, type ReviewEvidence } from "./review-calibration";
import { PeerReview } from "./PeerReview";
import React, { useMemo } from "react";

const field = "mt-1 block w-full min-w-0 rounded border border-white/20 bg-slate-900 p-2 text-sm text-white";
const labels = {
  minutes: ["会议纪要", "Meeting minutes", "會議紀要", "회의록", "議事録"],
  translation: ["翻译", "Translation", "翻譯", "번역", "翻訳"],
  rewrite: ["润色", "Rewriting", "潤色", "문장 다듬기", "推敲"],
  grounded: ["给定资料问答", "Grounded answers", "給定資料問答", "자료 기반 답변", "資料に基づく回答"],
  rule: ["JSON 规则", "JSON rules", "JSON 規則", "JSON 규칙", "JSON ルール"],
};
const guidance = {
  minutes: ["先对照原话中的负责人、决定、时间和待定项。不要把暂定事项当成承诺，再比较结构和简洁度。", "Check owners, decisions, dates and open items. Reject tentative plans reported as commitments. Then compare clarity and structure.", "先對照原話中的負責人、決定、時間和待定項。不要把暫定事項當成承諾，再比較結構和簡潔度。", "담당자, 결정, 시간, 미결 항목을 원문과 대조하세요. 잠정안을 확정 사항으로 간주하지 마세요. 그런 다음 구조와 간결성을 비교하세요.", "担当者、決定事項、日時、保留事項を原文と照合します。仮の予定を確約としていないか確認し、構成と簡潔さを比べます。"],
  translation: ["先查姓名、数字、单位、否定词和保留术语，再比较语气和流畅度。", "Check names, numbers, units, negation and required terms before tone and fluency.", "先查姓名、數字、單位、否定詞和保留術語，再比較語氣和流暢度。", "이름, 숫자, 단위, 부정 표현과 필수 용어를 확인한 뒤 어조와 자연스러움을 비교하세요.", "名前、数字、単位、否定表現、必須用語を確認し、語調と読みやすさを比べます。"],
  rewrite: ["先查原意、约束和事实是否保留，再看措辞和语气。", "Verify meaning, constraints and facts before style and tone.", "先查原意、約束和事實是否保留，再看措辭和語氣。", "원래 의미, 제약과 사실을 확인한 뒤 표현과 어조를 비교하세요.", "意味、制約、事実が保持されたか確認し、言葉遣いと語調を比べます。"],
  grounded: ["先核对引用、出处和拒答要求，再看是否直达问题。", "Check citations, source support and when to abstain before relevance.", "先核對引用、出處和拒答要求，再看是否直達問題。", "인용, 출처와 답변을 거절할 조건을 확인하고 질문에 직접 답했는지 살펴보세요.", "引用、出典、回答を控える条件を確認し、質問に直接答えているか比べます。"],
  rule: ["逐字段执行冻结规则。", "Apply the frozen rule to each field.", "逐字段執行凍結規則。", "필드마다 확정된 규칙을 적용합니다.", "各フィールドに確定済みのルールを適用します。"],
};


export function LanguageFields({
  locale,
  task,
  others,
  onChange,
  en,
}: {
  locale?: AppLocale;
  task: UpgradePoolCase;
  others: UpgradePoolCase[];
  onChange: (value: TaskLanguage | undefined) => void;
  en: boolean;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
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
        {t("指定语言和评分规则", "Set languages and review criteria", "指定語言和評分規則", "언어와 채점 기준 지정", "言語と採点基準を指定")} · <bdi>{task.caseId}</bdi>
      </label>
      {m && (
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <label>
            {t("题目语言", "Prompt language", "題目語言", "문제 언어", "問題の言語")}
            <input
              className={field}
              maxLength={45}
              value={m.input}
              placeholder="zh-Hans"
              onChange={(e) => onChange({ ...m, input: e.target.value })}
            />
          </label>
          <label>
            {t("预期回答语言", "Expected language", "預期回答語言", "예상 답변 언어", "期待する回答の言語")}
            <input
              className={field}
              maxLength={45}
              value={m.answer}
              placeholder="en"
              onChange={(e) => onChange({ ...m, answer: e.target.value })}
            />
          </label>
          <label>
            {t("该语言权重", "Language weight", "該語言權重", "언어 가중치", "言語の重み")}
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
            {t("评阅标准", "Rubric", "評閱標準", "평가 기준", "評価基準")}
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
                    {names[reportIndex(locale, en)]}
                  </option>
                ))}
            </select>
          </label>
          <label>
            {t("日期与小数约定", "Dates and decimals", "日期與小數約定", "날짜 및 소수 표기", "日付と小数の表記")}
            <select
              className={field}
              value={m.format}
              onChange={(e) => onChange({ ...m, format: e.target.value as TaskLanguage["format"] })}
            >
              <option value="plain">{t("无地区依赖", "Locale independent", "無地區依賴", "지역 무관", "地域に依存しない")}</option>
              <option value="iso">YYYY-MM-DD · 1.25</option>
              <option value="regional">{t("按材料地区核对", "Check against regional format", "按材料地區核對", "자료의 지역 형식 확인", "資料の地域形式と照合")}</option>
            </select>
          </label>
          <label>
            {t("原材料地区", "Source locale", "原材料地區", "원본 자료 지역", "元の資料の地域")}
            <input
              className={field}
              maxLength={45}
              value={m.locale ?? ""}
              placeholder="en-GB"
              onChange={(e) => onChange({ ...m, locale: e.target.value || undefined })}
            />
          </label>
          <label className="sm:col-span-3">
            {t("原作或同组译本", "Original or translation in this source", "原作或同組譯本", "원본 또는 같은 출처의 번역본", "原文または同じ出典の訳文")}
            <select
              className={field}
              value={m.translationOf ?? ""}
              onChange={(e) => onChange({ ...m, translationOf: e.target.value || undefined })}
            >
              <option value="">{t("原作", "Original", "原作", "원본", "原文")}</option>
              {originals.map((c) => (
                <option key={c.caseId} value={c.caseId}>
                  {t("译自", "Translation of", "譯自", "번역 원본", "翻訳元")} {c.caseId}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-300 sm:col-span-3">
            {t("同场景中请标注所有私题。同一回答语言使用一个权重，缺任一语言暂停判断。原作和译本使用同一来源组。请把格式要求写进原题，地区约定只用于核对，不自动改写答案或评分规则。", "Tag all private tasks in this scenario. Use one weight per answer language. Missing languages block a recommendation. Keep translations in their source group. State format requirements in the prompt. Locale notes never rewrite an answer or grading rule.", "同場景中請標注所有私題。同一回答語言使用一個權重，缺任一語言暫停判斷。原作和譯本使用同一來源組。請把格式要求寫進原題，地區約定只用於核對，不自動改寫答案或評分規則。", "같은 시나리오의 개인 문제를 모두 표시하세요. 답변 언어마다 가중치를 하나만 사용합니다. 언어가 빠지면 판정을 보류합니다. 원본과 번역본은 같은 출처로 묶으세요. 형식 요구 사항은 문제에 적으세요. 지역 설정은 확인용이며 답변과 채점 규칙을 변경하지 않습니다.", "同じ場面の個人問題すべてに言語を指定します。回答言語ごとに同じ重みを使い、言語が欠けると判定を保留します。原文と訳文は同じ出典にまとめます。書式の要件は問題に明記してください。地域設定は確認用で、回答や採点ルールを変更しません。")}
          </p>
        </div>
      )}
    </div>
  );
}

export function EvidenceFields({
  locale,
  meta,
  en,
  value,
  onChange,
  disabled,
}: {
  locale?: AppLocale;
  meta: TaskLanguage;
  en: boolean;
  value: ReviewEvidence;
  onChange: (value: ReviewEvidence) => void;
  disabled: boolean;
}) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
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
        {labels[meta.rubric][reportIndex(locale, en)]} ·{" "}
        <bdi>
          {meta.input} → {meta.answer}
        </bdi>
      </legend>
      <p>{guidance[meta.rubric][reportIndex(locale, en)]}</p>
      <p>
        {meta.format === "iso"
          ? "YYYY-MM-DD · 1.25"
          : meta.format === "regional"
            ? t("核对日期和小数的地区依据", "Check regional dates and decimals", "核對日期和小數的地區依據", "지역별 날짜와 소수 표기 확인", "地域に応じた日付と小数を確認") +
              " · " +
              (region ?? t("地区未知，需人工核对", "Missing locale, manual check required", "地區未知，需人工核對", "지역 미상, 직접 확인 필요", "地域不明、手動確認が必要"))
            : ""}
      </p>
      <label className="block">
        {t("评审语言", "Review language", "評審語言", "검토 언어", "審査言語")}
        <input
          value={value.reviewerLanguage}
          className={field}
          maxLength={45}
          placeholder="zh-Hans"
          onChange={(e) => onChange({ ...value, reviewerLanguage: e.target.value })}
        />
      </label>
      <label className="block">
        {t("题中原文片段", "Exact excerpt from the prompt", "題中原文片段", "문제 원문 발췌", "問題文からの抜粋")}
        <input
          value={value.quote}
          className={field}
          dir="auto"
          maxLength={500}
          onChange={(e) => onChange({ ...value, quote: e.target.value })}
        />
      </label>
      <label className="block">
        {t("无法核实的原因（跳过时必填）", "Why you cannot verify (required to skip)", "無法覈實的原因（跳過時必填）", "확인할 수 없는 이유(건너뛸 때 필수)", "確認できない理由（スキップ時は必須）")}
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
  locale,
  value,
  en,
}: {
  locale?: AppLocale;
  value: UpgradeScenarioReport["languageResults"];
  en: boolean;
}) {
  if (!value) return null;
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const score = (n: number | null) => (n === null ? "—" : n.toFixed(3));
  return (
    <section className="space-y-2 rounded-lg border border-white/15 p-3 text-sm">
      <h4 className="font-semibold">
        {t("按预设语言权重汇总", "Predeclared language weights", "按預設語言權重匯總", "사전 설정한 언어 가중치로 집계", "事前指定した言語の重みで集計")} · {score(value.score)}
      </h4>
      {value.groups.map((g) => (
        <div key={g.language}>
          <strong>
            <bdi>{g.language}</bdi> · {t("权重", "Weight", "權重", "가중치", "重み")} {g.weight}
          </strong>{" "}
          · {t("来源", "Sources", "來源", "출처", "出典")} {g.sources} · {t("候选得分变化", "Candidate score change", "候選得分變化", "후보 점수 변화", "候補の点数の変化")}{" "}
          {score(g.score)}
          <p>
            {t("必过配对", "Required pairs", "必過配對", "필수 통과 쌍", "合格必須のペア")} {g.critical} · {t("当前未过", "Baseline failures", "當前未過", "현재 미통과", "現行が不合格")}{" "}
            {g.baselineFailures} · {t("候选未过", "Candidate failures", "候選未過", "후보 미통과", "候補が不合格")} {g.candidateFailures} ·{" "}
            {t("待核", "Unverified", "待核", "확인 대기", "未確認")} {g.pending}
          </p>
        </div>
      ))}
      {value.issues.map((issue) => (
        <p key={issue} role="status">
          {explanation(issue, en, locale)}
        </p>
      ))}
      <p className="text-xs">
        {t("每种语言内按来源等权。译本和重复轮次不增加独立来源数。缺项保留原权重。", "Sources have equal weight within a language. Translations and repeats do not add independent sources. Missing weights are never redistributed.", "每種語言內按來源等權。譯本和重復輪次不增加獨立來源數。缺項保留原權重。", "언어별로 출처에 동일한 가중치를 부여합니다. 번역본과 반복 회차는 출처 수를 늘리지 않습니다. 누락 시 원래 가중치를 유지합니다.", "各言語内では出典を同じ重みで扱います。翻訳や繰り返しは独立した出典数に加えません。欠けた項目の重みは保持します。")}
      </p>
    </section>
  );
}
export function JudgeAudit({
  revealed,
  locale,
  pairs,
  votes,
  en,
}: {
  locale?: AppLocale;
  pairs: UpgradePair[];
  revealed?: boolean;
  votes: UpgradeVote[];
  en: boolean;
}) {
  const data = useMemo(() => calibrationReport(pairs, votes), [pairs, votes]);
  if (!data) return null;
  const column = reportIndex(locale, en);
  return <>
    <PeerReview pairs={pairs} locale={locale ?? (en ? "en" : "zh-CN")}
      rubric={g=>labels[g.meta.rubric][column]}
      guide={g=>guidance[g.meta.rubric][column]} />
    <CalibrationResult locale={locale} data={data} en={en} revealed={revealed} />
  </>;
}
export function CalibrationResult({ locale, data, en, revealed }: { locale?: AppLocale; revealed?: boolean; data: ReturnType<typeof calibrationReport>; en: boolean }) {
  if (!data) return null;
  const rate = new Intl.NumberFormat(locale ?? (en ? "en" : "zh-CN"), {style:"percent",maximumFractionDigits:1});
  const ratio = (n:number, d:number) => d ? n + " / " + d : "—";
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  return (
    <details className="analysis-pane judge-audit space-y-2">
      <summary className="analysis-title">
        {t("按回答语言核对裁判", "Check judges by answer language", "按回答語言核對裁判", "답변 언어별 심사 모델 검증", "回答言語ごとに判定モデルを確認")}
      </summary>
      <p>
        {t(
          "按语言方向和判据分组。开发题用于校准，未见留出题用于复核。每组至少需要两份新来源。结果仅供诊断，不改变人评。",
          "Compare each language direction and rubric separately. Calibrate on development tasks and check fresh holdouts. Each split needs at least two new sources. These diagnostics never override votes.",
          "按語言方向和判據分組。開發題用於校準，未見留出題用於複核。每組至少需要兩份新來源。結果僅供診斷，不改變人評。",
          "언어 방향과 평가 기준별로 개발 자료에서 보정하고 새 검증 자료에서 확인합니다. 각 그룹에 새 출처가 두 개 이상 필요합니다. 진단 결과는 사람의 평가를 바꾸지 않습니다.",
          "言語の方向と基準ごとに開発用の課題で調整し、未使用の課題で確認します。各組に新しい出典が2件以上必要です。診断結果は人の評価を変更しません。"
        )}
      </p>
      <p className="analysis-note">
        {t(
          "评审语言和换边复评无法证明有多位评审者。相同题面换名后仍按同一来源计算。",
          "Review languages and swapped answers do not establish independent reviewers. Renamed copies count as one source.",
          "評審語言和換邊複評無法證明有多位評審者。相同題面改名後仍按同一來源計算。",
          "평가 언어나 순서를 바꾼 재평가로 독립 평가자 수를 확인할 수 없습니다. 이름만 다른 같은 문제는 한 출처로 계산합니다.",
          "評価言語や左右を入れ替えた再評価では、複数の評価者を確認できません。同じ課題は名前が違っても同一の出典として扱います。"
        )}
      </p>
      {data.leaked && (
        <p role="alert">{t(
          "留出材料已用过，或与开发题重复。请更换留出来源后复测。",
          "Holdout material was previously used or overlaps development tasks. Retest with new holdout sources.",
          "留出材料已用過，或與開發題重複。請更換留出來源後複測。",
          "검증 자료를 이미 사용했거나 개발 자료와 겹칩니다. 새 출처로 다시 검증하세요.",
          "検証資料が既出、または開発用資料と重複しています。新しい出典で再確認してください。"
        )}</p>
      )}
      {data.drift && (
        <p role="alert">
          {t("裁判或提示版本不同，不汇总。", "Judge or prompt versions differ. No pooled result.", "裁判或提示版本不同，不匯總。", "심사 모델 또는 프롬프트 버전이 달라 합산하지 않습니다.", "判定モデルかプロンプトの版が異なるため集計しません。")}
        </p>
      )}
      {data.incomplete && (
        <p role="status">
          {t("来源或人评不足，暂不能确认一致性。", "Insufficient sources or reviews to establish agreement.", "來源或人評不足，暫不能確認一致性。", "출처 또는 직접 평가가 부족해 일치 여부를 확인할 수 없습니다.", "出典または人の評価が不足し、一致を確認できません。")}
        </p>
      )}
      {!data.drift &&
        !data.leaked &&
        data.groups.map((g) => (
          <div key={JSON.stringify([g.input,g.language,g.rubric,g.format,g.locale])} className="judge-stratum">
            <strong className="break-words">
              <bdi>{g.input} → {g.language}</bdi> · {labels[g.rubric][reportIndex(locale,en)]}
              {g.format === "iso" && " · ISO"}
              {g.format === "regional" && " · " + t("地区格式", "Regional format", "地區格式", "지역 형식", "地域書式")}
              {g.locale && <> · <bdi>{g.locale}</bdi></>}
              {g.agreementChange != null && <> · {t("留出一致率变化","Holdout agreement change","留出一致率變化","검증 일치율 변화","検証一致率の変化")}{" "}
                {g.agreementChange > 0 ? "+" : ""}{(100*g.agreementChange).toFixed(1)}
                {t(" 个百分点"," pp"," 個百分點","%p"," ポイント")}</>}
            </strong>
            {[g.calibration, g.independent].map((x, i) => (
              <div key={i}>
                <p>
                  {i ? t("留出复核", "Holdout check", "留出複核", "검증 자료 확인", "未使用資料の確認") : t("校准", "Calibration", "校准", "보정", "調整")} · {t("来源", "Sources", "來源", "출처", "出典")}{" "}
                  {x.sources} · {t("弃权", "Abstained", "棄權", "기권", "棄権")} {x.abstained} · {t("待评或缺裁判", "Incomplete", "待評或缺裁判", "평가 대기 또는 심사 기록 없음", "未評価または判定記録なし")}{" "}
                  {x.omitted} · {t("已见或旧错排除","Seen or retested, excluded","已見或舊錯排除","기존 자료 제외","既出・再評価を除外")} {x.reused}
                </p>
                <p>
                  {t("分歧", "Disagreements", "分歧", "불일치", "不一致")} {ratio(x.disagreements,x.judged)} ·{" "}
                  {t("误放事实错误", "Accepted factual errors", "誤放事實錯誤", "놓친 사실 오류", "見逃した事実誤認")} {ratio(x.accepted,x.errors)} ·{" "}
                  {t("换边改选", "Order flips", "換邊改選", "순서 교환 후 변경", "入れ替え後の変更")} {ratio(x.flips,x.swapped)}
                </p>
                {!!x.mergedAliases && <p className="analysis-note">
                  {t("已合并重复来源", "Duplicate sources merged", "已合併重複來源", "중복 출처 통합", "統合した重複出典")} · {x.mergedAliases}
                </p>}
                <p>
                  {t("人评与裁判一致率（来源等权）","Source-balanced human–judge agreement","人評與裁判一致率（來源等權）","출처별 동일 가중 평가자·심사 모델 일치율","出典均等の人と判定モデルの一致率")}{" "}
                  <b>{x.disagreementBySource === null ? "—" : rate.format(1 - x.disagreementBySource)}</b>
                </p>
                {!!x.unverifiedFacts && <p>
                  {t("事实核对与选择冲突，已排除","Conflicting fact checks excluded","事實核對與選擇衝突，已排除","사실 확인과 선택이 달라 제외","事実確認と選択の矛盾を除外")} · {x.unverifiedFacts}
                </p>}
                {x.agreementRange && <p>
                  {t("逐一移除一个来源后的一致率范围","Agreement after omitting one source at a time","逐一移除一個來源後的一致率範圍","출처 하나씩 제외 시 일치율 범위","出典を1件ずつ除いた一致率の範囲")}{" "}
                  {rate.format(x.agreementRange.low)}–{rate.format(x.agreementRange.high)}
                </p>}
                {!!x.disagreements && x.directional && <p>
                  {t("分歧时裁判判为相当 / 都不合格","On disagreements, judge tied / rejected both","分歧時裁判判為相當 / 都不合格","불일치 시 심사 모델 동등 / 모두 미달","不一致時の判定モデルによる同等 / 両方不合格")}{" "}
                  {x.directional.tie} / {x.directional.bothBad}
                  {revealed && <> · {t("偏好当前 / 候选","Prefers baseline / candidate","偏好目前 / 候選","기존 / 후보 선호","現行 / 候補を優先")}{" "}
                    {x.directional.baseline} / {x.directional.candidate}</>}
                </p>}
                {!!x.reviewerLanguages.length && <p className="analysis-note">{t("评审语言","Review languages","評審語言","평가 언어","評価言語")} · <bdi>{x.reviewerLanguages.join(" / ")}</bdi></p>}
              </div>
            ))}
          </div>
        ))}
    </details>
  );
}
