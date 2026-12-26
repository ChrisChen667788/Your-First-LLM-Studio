"use client";

import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { reportIndex } from "./report-labels";
import React, { useMemo, useState } from "react";
import {
  diagnosticSummary, languageInsights, outcomes, reasons,
  type InsightFilter, type Insights, type Translation,
} from "./decision-insights";
import { callState, requestAccounting, sides } from "./upgrade-accounting";
import type { UpgradePair, UpgradeReport } from "./upgrade-report";

const control = "max-w-full rounded-lg border border-white/20 bg-slate-950 px-2 py-1.5 text-sm";
const link = "text-cyan-200 underline underline-offset-4 hover:text-white disabled:text-slate-400";
const ms = (value: number | null) => value === null ? "—" : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + " ms";

export function LanguageComparison({ locale, pairs, report, languages, en }: {
  locale?: AppLocale;
  pairs: UpgradePair[]; report: UpgradeReport; languages: Map<string, Translation>; en: boolean;
}) {
  const { scores, comparison } = useMemo(() => languageInsights(pairs, report, languages), [pairs, report, languages]);
  const [example, setExample] = useState(0);
  if (!scores.length) return null;
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const left = scores[0].shard.locale, right = scores[1]?.shard.locale;
  const changes = comparison?.discrepancies ?? [];
  const index = Math.min(example, changes.length - 1);
  return <section className="my-3 space-y-3 rounded-xl border border-white/10 bg-slate-950/40 p-4 text-sm">
    <h4 className="font-semibold">{t("公开题的分语言表现", "Public tasks by language", "公開題的分語言表現", "공개 문제의 언어별 성적", "公開問題の言語別成績")}</h4>
    <table className="w-full table-fixed text-left text-xs tabular-nums sm:text-sm">
      <thead className="text-slate-300">
        <tr>
          <th className="w-1/4">{t("题库", "Dataset", "題庫", "문제 은행", "問題集")}</th>
          <th>{t("可比 / 计划", "Verified / planned", "可比 / 計劃", "비교 가능 / 계획", "比較可能 / 予定")}</th>
          <th>{t("来源", "Sources", "來源", "출처", "出典")}</th>
          <th>{t("当前通过", "Baseline passes", "當前通過", "현재 통과", "現行が合格")}</th>
          <th>{t("候选通过", "Candidate passes", "候選通過", "후보 통과", "候補が合格")}</th>
        </tr>
      </thead>
      <tbody>{scores.map(({ shard, planned, comparable, sources, baseline, candidate }) =>
        <tr key={shard.id} className="border-t border-white/10">
          <th className="break-words py-2 pr-2"><bdi>{shard.name}</bdi> · {shard.family}</th>
          <td>{comparable} / {planned}</td><td>{sources}</td>
          <td>{comparable ? baseline + " / " + comparable : "—"}</td>
          <td>{comparable ? candidate + " / " + comparable : "—"}</td>
        </tr>)}</tbody>
    </table>
    <p className="text-xs text-slate-300">{t("仅统计两侧均可核对的公开选择题，旧错另计。每轮单列，同材料的译本不增加独立来源数。只描述这批答卷。", "Both models must be verified. Prior failures are separate. Each round counts once. Translations share a source. Results apply only to this sample.", "僅統計兩側均可核對的公開選擇題，舊錯另計。每輪單列，同材料的譯本不增加獨立來源數。只描述這批答卷。", "양쪽 모두 검증할 수 있는 공개 선택형 문제만 집계합니다. 이전 오답과 각 회차는 별도입니다. 같은 자료의 번역본은 출처 수를 늘리지 않습니다. 이번 답변에만 해당합니다.", "両方を確認できる公開選択問題のみを集計し、過去の誤答と各回は別に扱います。同じ資料の翻訳で出典数は増えません。今回の回答に限る結果です。")}</p>
    {comparison && <details className="space-y-3">
      <summary className="cursor-pointer text-cyan-200">
        {t("跨语言同题核对", "Matched translations", "跨語言同題核對", "언어 간 동일 문제 검토", "言語間で同じ問題を確認")} · {comparison.comparable} {t("对可比", "comparable", "對可比", "비교 가능 쌍", "比較可能ペア")} · {changes.length} {t("对判分不同", "with different grades", "對判分不同", "채점 불일치 쌍", "採点不一致ペア")}
      </summary>
      <p className="text-xs text-slate-300">{t("按题号和轮次核对，检查材料与答案标签。译文语义仍需人工复核。", "Matched by item key and round. Sources and labels must agree. Translation quality requires human review.", "按題號和輪次核對，檢查材料與答案標籤。譯文語義仍需人工復核。", "문제 번호와 회차를 기준으로 자료와 답안 레이블을 확인하세요. 번역 의미는 직접 확인해야 합니다.", "問題番号と回ごとに資料と解答ラベルを照合します。訳の意味は人が確認してください。")}</p>
      {sides.map((side, i) => {
        const counts = comparison.aligned[side];
        return <p className="tabular-nums" key={side}>
          {i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} · {t("都通过", "Both", "都通過", "모두 통과", "両方合格")} {counts.both}
          {" · "}{t("仅", "Only ", "僅", "한쪽만", "一方のみ")}{left} {counts.first} · {t("仅", "Only ", "僅", "한쪽만", "一方のみ")}{right} {counts.second}
          {" · "}{t("都未通过", "Neither", "都未通過", "모두 미통과", "両方不合格")} {counts.neither}
        </p>;
      })}
      <p className="text-xs text-slate-300">
        {t("排除", "Excluded", "排除", "제외", "除外")} · {t("缺译本", "Missing", "缺譯本", "번역본 누락", "訳文なし")} {comparison.excluded.missing}
        {" · "}{t("重复键", "Duplicate keys", "重復鍵", "키 중복", "キーの重複")} {comparison.excluded.duplicate}
        {" · "}{t("来源不同", "Source mismatch", "來源不同", "출처 불일치", "出典が異なる")} {comparison.excluded.source}
        {" · "}{t("答案标签不同", "Different labels", "答案標籤不同", "답안 레이블 불일치", "解答ラベルが異なる")} {comparison.excluded.answer}
        {" · "}{t("待核实", "Unverified", "待覈實", "확인 필요", "要確認")} {comparison.excluded.unverified}
      </p>
      {index >= 0 && <>
        <div className="flex flex-wrap gap-x-4">
          <span>{t("判分不同的题", "Different grades", "判分不同的題", "채점이 다른 문제", "採点が異なる問題")} {index + 1} / {changes.length}</span>
          <button type="button" disabled={index === 0} className={link} onClick={() => setExample(index - 1)}>{t("上一对", "Previous pair", "上一對", "이전 쌍", "前のペア")}</button>
          <button type="button" disabled={index + 1 === changes.length} className={link} onClick={() => setExample(index + 1)}>{t("下一对", "Next pair", "下一對", "다음 쌍", "次のペア")}</button>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {[changes[index].first, changes[index].second].map((pair, i) =>
            <div key={pair.id} className="min-w-0 space-y-1 rounded-lg bg-white/5 p-3">
              <strong>{i ? right : left} · {t("轮次", "Round", "輪次", "회차", "回")} {pair.round} · {t("答案", "Key", "答案", "답", "解答")} {languages.get(pair.caseId)?.answer}</strong>
              <p dir="auto" className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words">{pair.prompt}</p>
              {sides.map((side, j) => <div key={side} className="border-t border-white/10 pt-1">
                <span className={pair[side]?.passed ? "text-emerald-300" : "text-amber-200"}>
                  {j ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")} · {pair[side]?.passed ? t("通过", "Pass", "通過", "통과", "合格") : t("未通过", "Fail", "未通過", "미통과", "不合格")}
                </span>
                <p dir="auto" className="max-h-28 overflow-y-auto whitespace-pre-wrap break-words">{pair[side]?.outputText || t("未保存原答", "No saved answer", "未儲存原答", "저장된 답변 없음", "元の回答なし")}</p>
              </div>)}
            </div>)}
        </div>
      </>}
    </details>}
  </section>;
}

export function InsightFilters({ locale, items, count, en, value, change, adjusted }: {
  locale?: AppLocale;
  items: Insights; count: number; en: boolean;
  value: InsightFilter; change: (value: InsightFilter) => void; adjusted: boolean;
}) {
  const summary = useMemo(() => diagnosticSummary(items, adjusted), [items, adjusted]);
  const languages = new Set(items.flatMap(item => item.language ? [item.language.shard.locale] : []));
  const priors = summary.priorFailures;
  const lang = reportIndex(locale, en);
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const subsets = {
    deciding: t("判定依据", "Decision evidence", "判定依據", "판정 근거", "判定根拠"), critical: t("必过题", "Required", "必過題", "필수 통과 문제", "合格必須の問題"),
    regression: t("旧错复测", "Prior failures", "舊錯復測", "이전 오답 재검사", "過去の誤答を再テスト"), holdout: t("新留出", "New holdout", "新留出", "새 검증 자료", "新しい検証資料"),
    unstable: t("多轮判分变化", "Inconsistent grades", "多輪判分變化", "회차별 채점 변화", "回による採点の変化"), retried: t("含重试记录", "Retried", "含重試記錄", "재시도 기록 있음", "再試行の記録あり"),
    unverified: t("未判定", "Not assessed", "未判定", "미판정", "未判定"),
  };
  const update = (key: keyof InsightFilter, option: string) => change({ ...value, [key]: option || undefined });
  function download() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(summary, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "comparison-diagnostics.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <section className="mb-4 space-y-3 border-t border-white/10 pt-3 text-sm">
    <h4 className="font-semibold">{t("逐题复核", "Inspect pairs", "逐題復核", "문제별 검토", "問題別の確認")}</h4>
    {Object.values(priors).some(Boolean) && <button type="button" className="text-left text-cyan-100 hover:underline"
      onClick={() => change({ subset: "regression" })}>
      {t("只看旧错复测", "Inspect prior failures", "只看舊錯復測", "이전 오답 재검사만", "過去の誤答の再テストのみ")} · {t("候选改对", "Candidate fixed", "候選改對", "후보가 정답으로 개선", "候補で正解に改善")} {priors.improved}
      {" · "}{t("候选退步", "Candidate regressed", "候選退步", "후보 성적 하락", "候補で悪化")} {priors.regressed}
      {" · "}{t("都通过", "Both passed", "都通過", "모두 통과", "両方合格")} {priors.tied} · {t("都失败", "Both failed", "都失敗", "모두 실패", "両方失敗")} {priors["both-failed"]}
      {" · "}{t("待核实或偏好题", "Unverified or subjective", "待覈實或偏好題", "미확인 또는 선호 문제", "未確認または好みの問題")} {priors.unknown}
    </button>}
    {summary.unstableCases > 0 && <button type="button" className={link} onClick={() => change({ subset: "unstable" })}>
      {t("查看多轮判分有变化的规则题", "Tasks with inconsistent grades across rounds", "檢視多輪判分有變化的規則題", "회차별 채점이 다른 규칙 문제 보기", "回によって採点が変わるルール問題を表示")} · {summary.unstableCases}
    </button>}
    <div className="flex flex-wrap gap-2">
      <input type="search" className={control} value={value.search ?? ""} onChange={e => update("search", e.target.value)}
        placeholder={t("搜索题面、题号或来源", "Search questions, IDs or sources", "搜尋題面、題號或來源", "문제, 번호 또는 출처 검색", "問題文、問題番号、出典を検索")} aria-label={t("搜索本场景", "Search this scenario", "搜尋本場景", "이 시나리오 검색", "この場面を検索")} />
      <select className={control} aria-label={t("题目范围", "Task subset", "題目範圍", "문제 범위", "問題の範囲")} value={value.subset ?? ""} onChange={e => update("subset", e.target.value)}>
        <option value="">{t("所有题目", "All tasks", "所有題目", "모든 문제", "すべての問題")}</option>
        {Object.entries(subsets).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <select className={control} aria-label={t("质量变化", "Quality change", "品質變化", "품질 변화", "品質の変化")} value={value.outcome ?? ""} onChange={e => update("outcome", e.target.value)}>
        <option value="">{t("所有结果", "All outcomes", "所有結果", "모든 결과", "すべての結果")}</option>
        {Object.entries(outcomes).map(([key, label]) => <option key={key} value={key}>{label[lang]}</option>)}
      </select>
      {languages.size > 0 && <select className={control} aria-label={t("题目语言", "Task language", "題目語言", "문제 언어", "問題の言語")} value={value.language ?? ""} onChange={e => update("language", e.target.value)}>
        <option value="">{t("所有语言", "All languages", "所有語言", "모든 언어", "すべての言語")}</option>
        {[...languages].map(locale => <option key={locale}>{locale}</option>)}
      </select>}
      <select className={control} aria-label={t("首要原因", "Primary reason", "首要原因", "첫 번째 원인", "主な原因")} value={value.reason ?? ""} onChange={e => update("reason", e.target.value)}>
        <option value="">{t("全部原因", "All reasons", "全部原因", "모든 원인", "すべての原因")}</option>
        {Object.entries(reasons).filter(([key]) => key in summary.baseline.primary || key in summary.candidate.primary)
          .map(([key, label]) => <option key={key} value={key}>{label[lang]}</option>)}
      </select>
      {value.reason && <select className={control} aria-label={t("原因归属", "Affected side", "原因歸屬", "원인 발생 측", "原因のある側")} value={value.side ?? ""} onChange={e => update("side", e.target.value)}>
        <option value="">{t("任意一侧", "Either side", "任意一側", "양쪽 모두", "どちらか一方")}</option>
        <option value="baseline">{t("当前", "Baseline", "當前", "현재", "現行")}</option><option value="candidate">{t("候选", "Candidate", "候選", "후보", "候補")}</option>
      </select>}
      <button className={link} type="button" onClick={() => change({})}>{t("清空筛选", "Clear filters", "清空篩選", "필터 지우기", "絞り込みを解除")}</button>
    </div>
    <p role="status" className="text-xs text-slate-300">
      {count ? t("符合筛选", "Matching pairs", "符合篩選", "필터 일치", "条件に一致") : t("没有符合条件的答卷，请清空筛选", "No matches. Clear filters to see all pairs.", "沒有符合條件的答卷，請清空篩選", "일치하는 답변이 없습니다. 필터를 지우세요.", "該当する回答がありません。絞り込みを解除してください。")}
      {" · "}{count} / {items.length}　{t("筛选不会改变原判定。", "Filters do not change the verdict.", "篩選不會改變原判定。", "필터는 원래 판정에 영향을 주지 않습니다.", "絞り込んでも元の判定は変わりません。")}
    </p>
    <details className="text-xs text-slate-300">
      <summary className="cursor-pointer text-cyan-200">{t("本场景全部答卷的原因分布与脱敏摘要", "All pairs in this scenario · reasons and redacted summary", "本場景全部答卷的原因分布與脫敏摘要", "이 시나리오의 전체 원인 분포와 익명 요약", "この場面の全回答の原因分布と匿名化した概要")}</summary>
      <p className="mt-2">{t("每侧每轮按首个未通过项归类，优先检查格式和字段名。请求耗时包括重试，缺失时显示 —。", "Each answer counts once. Formatting and keys are checked before values. Wait includes retries. A dash means unavailable.", "每側每輪按首個未通過項歸類，優先檢查格式和字段名。請求耗時包括重試，缺失時顯示 —。", "각 모델의 회차별 첫 미통과 항목으로 분류하며 형식과 필드 이름을 먼저 확인합니다. 요청 시간은 재시도 포함이며 누락 시 —로 표시합니다.", "各モデルで各回の最初の不合格項目を使い、書式とフィールド名を優先します。時間は再試行を含み、不明な場合は — と表示します。")}</p>
      {sides.map((side, i) => <p key={side} className="mt-2">
        <strong>{i ? t("候选", "Candidate", "候選", "후보", "候補") : t("当前", "Baseline", "當前", "현재", "現行")}</strong>
        {Object.entries(summary[side].primary).map(([name, n]) =>
          <button type="button" key={name} className={"ml-3 " + link} onClick={() => change({ side, reason: name as keyof typeof reasons })}>
            {reasons[name as keyof typeof reasons][lang]} {n}
          </button>)}
        {" · "}{t("累计等待", "Total wait", "累計等待", "총 대기 시간", "累計待ち時間")} {ms(summary[side].requests.attemptedRequestMs)}
        {" · "}{t("失败等待", "Failed requests", "失敗等待", "실패한 요청 대기", "失敗時の待ち時間")} {ms(summary[side].requests.failedRequestMs)}
      </p>)}
      <p className="mt-2">{t("只导出本场景全部答卷的计数和等待，省略题文、原答、模型与个人记录。", "All pairs in this scenario. Includes counts and wait times. Omits tasks, answers, model names and personal records.", "只匯出本場景全部答卷的計數和等待，省略題文、原答、模型與個人記錄。", "이 시나리오의 모든 답변에 대한 집계와 대기 시간만 내보냅니다. 문제, 답변, 모델 및 개인 기록은 제외합니다.", "この場面の全回答の件数と待ち時間だけを書き出します。問題文、元の回答、モデル、個人記録は含みません。")}</p>
      <button type="button" className={"mt-2 " + link} onClick={download}>{t("下载诊断摘要", "Download diagnostics", "下載診斷摘要", "진단 요약 다운로드", "診断概要をダウンロード")} · JSON</button>
    </details>
  </section>;
}

export function PairCost({ locale, pair, side, en }: { locale?: AppLocale; pair: UpgradePair; side: typeof sides[number]; en: boolean }) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const sample = pair[side];
  const cost = requestAccounting([sample]);
  const visible = sample?.firstVisibleTokenLatencyMs;
  return <span className="text-xs text-slate-300">
    {callState(sample) === "reused" ? (t("复用旧答", "Reused answer", "復用舊答", "이전 답변 재사용", "過去の回答を再利用")) :
      (t("含重试等待 ", "Wait incl. retries ", "含重試等待 ", "재시도 포함 대기 ", "再試行を含む待ち時間 ")) + ms(cost.attemptedRequestMs)}
    {cost.failed > 0 && <> · {t("失败请求", "Failed requests", "失敗請求", "실패한 요청", "失敗したリクエスト")} {cost.failed} · {ms(cost.failedRequestMs)}</>}
    {visible != null && Number.isFinite(visible) && visible >= 0 && callState(sample) === "completed" &&
      <> · {t("首个可见字", "First visible text", "首個可見字", "첫 글자 표시", "最初の文字表示")} {ms(visible)}</>}
  </span>;
}
