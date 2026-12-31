"use client";

import React, { useState } from "react";
import type { TriageLine } from "./triage-types";
import { intentCopy, type IntentMark } from "./triage-intent";
import { checkedVersion, type IntentVersion, type Retention, type VersionNote } from "./triage-intent-compression";

const blank: VersionNote = {
  version: "0", method: "", length: "", from: "", to: "", summary: "", annotations: {},
};

export function TriageIntentNotes({ locale, active, history, lines, status, versions, setVersions }: {
  locale: string; active: IntentMark[]; history: IntentMark[]; lines: TriageLine[];
  status: Record<Retention, string>; versions: IntentVersion[]; setVersions: (items: IntentVersion[]) => void;
}) {
  const { t, roles, turn } = intentCopy(locale);
  const [fields, setFields] = useState(blank);
  const marks = [...active, ...history];
  const snapshot = checkedVersion(fields, marks, lines);
  const duplicate = versions.some(v => v.version === snapshot?.version);
  const numberInput = (name: "version" | "from" | "to" | "length", title: string) => (
    <label className="cc-stack">{title}
      <input type="number" value={fields[name]} min={name === "from" || name === "to" ? 1 : 0}
        onChange={e => setFields({ ...fields, [name]: e.target.value })} />
    </label>
  );
  return (
    <div className="cc-stack">
      <small>{t("用户注记，仅本次查看。按同一条压缩记录的实际版本号逐次标记。只有消息数时选材料不足。",
        "Personal notes for this view. Use actual version numbers from one compaction series. Counts alone are insufficient.",
        "使用者註記，僅限本次檢視。按同一條壓縮記錄的實際版本號逐次標記。只有訊息數時選資料不足。",
        "이번 화면에서만 쓰는 메모입니다. 같은 압축 기록의 실제 버전을 사용하세요. 개수만으로는 부족합니다.",
        "今回のみのユーザーメモです。同じ圧縮記録の実際の版番号を使ってください。件数だけでは判断できません。")}</small>
      {numberInput("version", t("版本号", "Version", "版本號", "버전", "版番号"))}
      {marks.map(mark => (
        <label key={mark.id} className="cc-stack">
          {history.includes(mark) && t("历史 · ", "Earlier · ", "歷史 · ", "이전 · ", "過去 · ")}
          {turn} {mark.turn} · {roles[mark.role]} · {mark.text}
          <select data-intent-annotation={mark.role} value={fields.annotations[mark.id] ?? "unknown"}
            onChange={e => setFields({ ...fields, annotations: { ...fields.annotations, [mark.id]: e.target.value as Retention } })}>
            {Object.entries(status).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      ))}
      <label className="cc-stack">{t("摘要片段", "Summary excerpt", "摘要片段", "요약 일부", "要約の抜粋")}
        <textarea rows={2} maxLength={2000} value={fields.summary} onChange={e => setFields({ ...fields, summary: e.target.value })} />
      </label>
      <details>
        <summary>{t("选填保留轮次与长度", "Optional retained turns and length", "選填保留輪次與長度", "선택 사항 · 유지된 대화와 길이", "保持したターンと長さ（任意）")}</summary>
        <div className="cc-links">
          {numberInput("from", t("首轮", "First turn", "首輪", "첫 대화", "最初のターン"))}
          {numberInput("to", t("末轮", "Last turn", "末輪", "마지막 대화", "最後のターン"))}
          {numberInput("length", t("长度", "Length", "長度", "길이", "長さ") + " (tokens)")}
          <label className="cc-stack">{t("计量方法", "Counting method", "計量方法", "계산 방식", "計測方法")}
            <input maxLength={80} value={fields.method} onChange={e => setFields({ ...fields, method: e.target.value })} />
          </label>
        </div>
      </details>
      {(!snapshot || duplicate) && <small role="status">{t(
        "请检查版本号是否重复、摘要是否有依据、同轮原句及区间是否一致。",
        "Check for duplicate versions, missing summary excerpts or conflicting turn ranges and originals.",
        "請檢查版本號是否重複、摘要是否有依據、同輪原句及區間是否一致。",
        "버전 중복, 요약 누락, 대화 범위와 원문 일치 여부를 확인하세요.",
        "版番号の重複、要約の有無、範囲と原文の整合性を確認してください。")}</small>}
      <div className="cc-links">
        <button type="button" className="cc-button" disabled={!snapshot || duplicate} data-intent-append
          onClick={() => {
            if (!snapshot || duplicate) return;
            const next = [...versions, snapshot].sort((a, b) => a.version - b.version);
            setVersions(next);
            setFields({ ...blank, method: fields.method, version: String(next.at(-1)!.version + 1) });
          }}>{t("加入版本对比", "Add to comparison", "加入版本比對", "버전 비교에 추가", "比較に追加")}</button>
        {versions.map(v => (
          <button key={v.version} className="cc-link" type="button"
            onClick={() => setVersions(versions.filter(other => other !== v))}>
            {t("移除注记", "Remove note", "移除註記", "메모 제거", "メモを削除")} v{v.version}
          </button>
        ))}
      </div>
    </div>
  );
}
