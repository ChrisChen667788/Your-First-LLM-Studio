"use client";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { advice, reportIndex } from "./report-labels";
import React, { useEffect, useState } from "react";

const decisions = ["暂未决定", "此场景换用候选", "保留当前配置", "补测后再定", "两者都不用"];
const decisionsEn = ["Undecided", "Switch for this scenario", "Keep current", "Retest first", "Use neither"];
const reasonsEn = ["Unspecified", "Facts or fields", "Style", "Wait or resource cost", "Missing evidence"];
const reasons = ["暂未分类", "事实或字段错误", "表达风格偏好", "等待或资源开销", "证据不足"];
export function PersonalDecision({
  locale,
  record,
  samples = [],
  answerFor,
  runId,
  sceneCount,
  recommendation,
  verdict,
  isEnglish = false,
}: {
  locale?: AppLocale;
  isEnglish?: boolean;
  record: string;
  answerFor?: (pairId: string) => React.ReactNode;
  samples?: { pairId: string; prompt: string; round: number }[];
  runId?: string;
  sceneCount?: number;
  recommendation: string;
  verdict: import("./upgrade-report").UpgradeVerdict;
}) {
  const t = interfaceText(locale ?? (isEnglish ? "en" : "zh-CN"));
  const [choice, select] = useState([0, 0]);
  const [pairId, setPairId] = useState("");
  const [original, setOriginal] = useState("");
  const [error, setError] = useState(false);
  const key = "personal-decision.v1." + record;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      const value = saved?.choice;
      if (
        Array.isArray(value) &&
        value.length === 2 &&
        value.every((v, i) => Number.isInteger(v) && v >= 0 && v < (i ? reasons : decisions).length) &&
        typeof saved.recommendation === "string"
      ) {
        select(value);
        if (typeof saved.pairId === "string") setPairId(saved.pairId);
        setOriginal(saved.recommendation);
      }
    } catch {
      setError(true);
    }
  }, [key]);
  function change(index: number, n: number, sample = pairId) {
    if (index === 0 && n !== choice[0]) sample = "";
    const next = choice.slice();
    next[index] = n;
    select(next);
    if (![1, 2, 4].includes(next[0]) || !samples.some(row => row.pairId === sample)) sample = "";
    setPairId(sample);
    try {
      const atDecision = index === 0 || !original ? recommendation : original;
      if (runId && sceneCount) {
        const log = record.slice(0, record.lastIndexOf(":"));
        localStorage.setItem("studio.decision-log." + runId, JSON.stringify({ log, sceneCount }));
      }
      localStorage.setItem(key, JSON.stringify({ choice: next, recommendation: atDecision, ...(sample && { pairId: sample }) }));
      window.dispatchEvent(new Event("studio:personal-decision"));
      setOriginal(atDecision);
      setError(false);
    } catch {
      setError(true);
    }
  }
  const aligned = choice[0] === 1 ? verdict === "replace" : choice[0] === 2 ? verdict === "retain"
    : choice[0] === 4 ? verdict === "both-fail" : null;
  // Older local records contain the translated string. Changing the interface
  // language is not a change of recommendation.
  const localized = Object.values(advice).find(pair => pair.includes(original))?.[reportIndex(locale, isEnglish)] ?? original;
  function clear() {
    select([0, 0]);
    setPairId("");
    setOriginal("");
    try { localStorage.removeItem(key); window.dispatchEvent(new Event("studio:personal-decision")); setError(false); } catch { setError(true); }
  }
  const selected = samples.find(row => row.pairId === pairId);
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      {[
        [decisions, reasons],
        [decisionsEn, reasonsEn],
        [["暫未決定", "此情境換用候選", "保留目前設定", "補測後再定", "兩者都不用"],
          ["暫未分類", "事實或欄位錯誤", "表達風格偏好", "等待或資源開銷", "證據不足"]],
        [["미정", "이 시나리오에서 후보로 교체", "현재 설정 유지", "추가 평가 후 결정", "둘 다 사용하지 않음"],
          ["미분류", "사실 또는 필드 오류", "표현 방식", "대기 또는 자원 비용", "근거 부족"]],
        [["未定", "この場面で候補に切替", "現行の設定を維持", "追加評価後に判断", "どちらも使わない"],
          ["未分類", "事実またはフィールドの誤り", "表現の好み", "待ち時間やリソース負荷", "根拠不足"]],
      ][reportIndex(locale, isEnglish)].map((options, i) => (
        <label key={i}>
          {i ? t("主要依据", "Main reason", "主要依據", "주요 근거", "主な理由") : t("我的决定", "My decision", "我的決定", "내 결정", "自分の判断")}{" "}
          <select
            className="rounded-lg bg-slate-900 p-2"
            value={choice[i]}
            onChange={(e) => change(i, Number(e.target.value))}
          >
            {options.map((x, n) => (
              <option key={x} value={n}>
                {x}
              </option>
            ))}
          </select>
        </label>
      ))}
      {aligned !== null && samples.length > 0 && (
        <label className="min-w-0">
          {t("影响我决定的题（可选）", "Task behind my decision (optional)", "影響我決定的題（可選）", "결정에 영향을 준 문제(선택)", "判断に影響した問題（任意）")}
          <select className="block w-full max-w-md rounded-lg bg-slate-900 p-2" value={selected?.pairId ?? ""}
            onChange={e => change(1, choice[1], e.target.value)}>
            <option value="">{t("未指定", "None selected", "未指定", "지정 안 함", "指定なし")}</option>
            {samples.map((row, index) => <option key={row.pairId} value={row.pairId}>
              {index + 1} · {t("轮次", "Round", "輪次", "회차", "回")} {row.round} · {row.prompt.slice(0, 80)}
            </option>)}
          </select>
        </label>
      )}
      {selected && answerFor && <details key={selected.pairId} className="min-w-0 basis-full rounded-lg border border-white/10 p-3">
        <summary className="cursor-pointer text-cyan-200">{t("回看影响决定的原答", "Review answers behind my decision", "回看影響決定的原答", "결정에 영향을 준 원본 답변 보기", "判断に影響した元の回答を表示")}</summary>
        <p dir="auto" className="my-2 max-h-32 overflow-auto whitespace-pre-wrap break-words">{selected.prompt}</p>
        {answerFor(selected.pairId)}
      </details>}
      {aligned !== null && (
        <span role="status" className={aligned ? "text-emerald-300" : "text-amber-200"}>
          {verdict === "insufficient"
            ? t("系统仍缺少判断依据", "The report still lacks evidence", "系統仍缺少判斷依據", "아직 판정 근거 부족", "判定の根拠が不足")
            : verdict === "both-fail" && !aligned
              ? t("两份配置均未达标", "Neither configuration passed", "兩份設定均未達標", "두 설정 모두 기준 미달", "両設定とも基準未達")
              : aligned
                ? t("与系统建议一致", "Matches the recommendation", "與系統建議一致", "시스템 제안과 일치", "提案と一致")
                : t("与系统建议不同", "Differs from the recommendation", "與系統建議不同", "시스템 제안과 다름", "提案と異なる")}
        </span>
      )}
      {original && recommendation !== localized && (
        <span className="text-amber-200">{t("原建议", "Previous recommendation", "原建議", "원래 제안", "元の提案")} · {localized}</span>
      )}
      {original && <button type="button" className="text-cyan-200 underline" onClick={clear}>{t("清除此决定", "Clear this decision", "清除此決定", "결정 삭제", "判断を削除")}</button>}
      <span className="text-slate-300">
        {error ? t("仅本页有效，浏览器无法保存。", "Browser storage unavailable. Changes apply to this page only.", "僅本頁有效，瀏覽器無法儲存。", "브라우저에 저장할 수 없어 이 페이지에서만 유효합니다.", "ブラウザに保存できないため、このページでのみ有効です。") : t("仅存本机浏览器，不参与评分。", "Saved in this browser only. This does not affect scoring.", "僅存本機瀏覽器，不參與評分。", "이 기기의 브라우저에만 저장하며 채점에 반영하지 않습니다.", "この端末のブラウザにのみ保存し、採点には使いません。")}
      </span>
    </div>
  );
}
