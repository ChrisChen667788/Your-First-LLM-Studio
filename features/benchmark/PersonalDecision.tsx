"use client";
import React, { useEffect, useState } from "react";

const decisions = ["暂未决定", "此场景换用候选", "保留当前配置", "补测后再定", "两者都不用"];
const decisionsEn = ["Undecided", "Switch for this scenario", "Keep current", "Retest first", "Use neither"];
const reasonsEn = ["Unspecified", "Facts or fields", "Style", "Wait or resource cost", "Missing evidence"];
const advice = {
  retain: ["保留当前配置", "Keep the current configuration"],
  replace: ["建议该场景换用候选", "Switch for this scenario"],
  "both-fail": ["两者均不满足", "Neither meets the requirements"],
  insufficient: ["证据不足", "Insufficient evidence"],
};
const reasons = ["暂未分类", "事实或字段错误", "表达风格偏好", "等待或资源开销", "证据不足"];
export function PersonalDecision({
  record,
  samples = [],
  answerFor,
  runId,
  sceneCount,
  recommendation,
  verdict,
  isEnglish = false,
}: {
  isEnglish?: boolean;
  record: string;
  answerFor?: (pairId: string) => React.ReactNode;
  samples?: { pairId: string; prompt: string; round: number }[];
  runId?: string;
  sceneCount?: number;
  recommendation: string;
  verdict: import("./upgrade-report").UpgradeVerdict;
}) {
  const t = (zh: string, english: string) => isEnglish ? english : zh;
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
  const localized = Object.values(advice).find(pair => pair.includes(original))?.[isEnglish ? 1 : 0] ?? original;
  function clear() {
    select([0, 0]);
    setPairId("");
    setOriginal("");
    try { localStorage.removeItem(key); window.dispatchEvent(new Event("studio:personal-decision")); setError(false); } catch { setError(true); }
  }
  const selected = samples.find(row => row.pairId === pairId);
  return (
    <div className="my-3 flex flex-wrap items-center gap-3 text-sm">
      {(isEnglish ? [decisionsEn, reasonsEn] : [decisions, reasons]).map((options, i) => (
        <label key={i}>
          {i ? t("主要依据", "Main reason") : t("我的决定", "My decision")}{" "}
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
          {t("影响我决定的题（可选）", "Task behind my decision (optional)")}
          <select className="block w-full max-w-md rounded-lg bg-slate-900 p-2" value={selected?.pairId ?? ""}
            onChange={e => change(1, choice[1], e.target.value)}>
            <option value="">{t("未指定", "None selected")}</option>
            {samples.map((row, index) => <option key={row.pairId} value={row.pairId}>
              {index + 1} · {t("轮次", "Round")} {row.round} · {row.prompt.slice(0, 80)}
            </option>)}
          </select>
        </label>
      )}
      {selected && answerFor && <details key={selected.pairId} className="min-w-0 basis-full rounded-lg border border-white/10 p-3">
        <summary className="cursor-pointer text-cyan-200">{t("回看影响决定的原答", "Review answers behind my decision")}</summary>
        <p dir="auto" className="my-2 max-h-32 overflow-auto whitespace-pre-wrap break-words">{selected.prompt}</p>
        {answerFor(selected.pairId)}
      </details>}
      {aligned !== null && (
        <span role="status" className={aligned ? "text-emerald-300" : "text-amber-200"}>
          {verdict === "insufficient"
            ? t("系统仍缺少判断依据","The report still lacks evidence")
            : verdict === "both-fail" && !aligned
              ? t("两份配置均未达标","Neither configuration passed")
              : aligned
                ? t("与系统建议一致","Matches the recommendation")
                : t("与系统建议不同","Differs from the recommendation")}
        </span>
      )}
      {original && recommendation !== localized && (
        <span className="text-amber-200">{t("原建议", "Previous recommendation")} · {localized}</span>
      )}
      {original && <button type="button" className="text-cyan-200 underline" onClick={clear}>{t("清除此决定", "Clear this decision")}</button>}
      <span className="text-slate-300">
        {error ? t("仅本页有效，浏览器无法保存。","Browser storage unavailable. Changes apply to this page only.") : t("仅存本机浏览器，不参与评分。","Saved in this browser only. This does not affect scoring.")}
      </span>
    </div>
  );
}
