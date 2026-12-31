"use client";

import React, { useState } from "react";
import { TriageIntentNotes } from "./TriageIntentNotes";
import type { TriageLine } from "./triage-types";
import { intentCopy, type IntentMark } from "./triage-intent";
import {
  compressionTrend, firstLoss, intentBudget, retention, type IntentVersion, type SampleEvidence,
} from "./triage-intent-compression";

type Props = {
  active: IntentMark[]; history: IntentMark[]; lines: TriageLine[]; locale: string;
  versions: IntentVersion[]; setVersions: (v:IntentVersion[])=>void; sample: boolean; evidence: SampleEvidence; setEvidence: (v: SampleEvidence) => void;
};

function Budget({ active, lines, locale }: Pick<Props, "active" | "lines" | "locale">) {
  const { t, turn, roles } = intentCopy(locale);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [capacity, setCapacity] = useState("256");
  const [reserve, setReserve] = useState("96");
  const included = active.map(m => m.id).filter(id => !excluded.includes(id));
  const budget = intentBudget(lines, active, included, Number(capacity), reserve ? Number(reserve) : NaN);
  return (
    <details data-intent-budget>
      <summary>{t("试算必须保留的消息组", "Estimate required message groups", "試算必須保留的訊息組", "필수 메시지 그룹 예상량", "必須のメッセージ群を試算")}</summary>
      <div className="cc-stack">
        <small>{t("按整轮估算，同轮只计一次。禁止项始终保留。", "Estimates count each full turn once. Restrictions stay pinned.",
          "按整輪估算，同輪只計一次。禁止項始終保留。", "전체 대화를 한 번씩 계산합니다. 금지 사항은 항상 포함됩니다.",
          "各ターン全体を一度だけ計上します。禁止事項は常に残します。")}</small>
        {active.map(m => (
          <label key={m.id}>
            <input type="checkbox" disabled={m.role === "hold"} checked={m.role === "hold" || included.includes(m.id)}
              onChange={e => setExcluded(e.target.checked ? excluded.filter(id => id !== m.id) : [...excluded, m.id])} />
            {" "}{roles[m.role]} · {m.text}
          </label>
        ))}
        <div className="cc-links">
          <label className="cc-stack">{t("可用窗口", "Window", "可用視窗", "가용 창", "利用可能な枠")} (tokens)
            <input type="number" min={1} data-intent-window value={capacity} onChange={e => setCapacity(e.target.value)} />
          </label>
          <label className="cc-stack">{t("回答预留", "Answer reserve", "回答預留", "응답 예약량", "回答用の確保量")} (tokens)
            <input type="number" min={0} data-intent-reserve value={reserve} onChange={e => setReserve(e.target.value)} />
          </label>
        </div>
        <div className="cc-notice" role="status" data-tone={budget.overflow === 0 ? "success" : "warning"}>
          <p>{budget.groups.map(g => turn + " " + g.turn + " (" + (g.cost ?? "?") + ")").concat(reserve || "?").join(" + ")}
            {" = "}{budget.total ?? "?"} / {capacity || "?"} tokens</p>
          <strong data-intent-overflow>{budget.overflow === undefined
            ? t("需补全消息组用量或检查预算", "Check group counts and budget", "需補全訊息組用量或檢查預算", "그룹 사용량과 예산을 확인하세요", "使用量と予算を確認してください")
            : budget.overflow ? t("超出", "Over by", "超出", "초과", "超過") + " " + budget.overflow + " tokens"
            : t("预计可以容纳", "Estimated to fit", "預計可容納", "예상 범위 이내", "収まる見込み")}</strong>
        </div>
      </div>
    </details>
  );
}

export function TriageIntentCompression(props: Props) {
  const { active, history, lines, locale, sample, evidence, setEvidence } = props;
  const { t, roles, turn } = intentCopy(locale);
  const {versions, setVersions} = props;
  const status = {
    original: t("原句保留", "Original kept", "原句保留", "원문 유지", "原文を保持"),
    summary: t("摘要提及", "In summary", "摘要提及", "요약에 포함", "要約に記載"),
    omitted: t("确认遗漏", "Confirmed omitted", "確認遺漏", "누락 확인", "欠落を確認"),
    unknown: t("材料不足", "Insufficient evidence", "材料不足", "자료 부족", "資料不足"),
  };
  const last = versions.at(-1);
  const trend = compressionTrend(versions);
  const stale = last && history.filter(mark => last.mentions?.includes(mark.id) &&
    active.some(m => m.role === mark.role && m.text !== mark.text));
  return (
    <div className="cc-stack">
      <details data-intent-comparison>
        <summary>{t("压缩前后还剩哪些要求", "What survived compaction?", "壓縮前後還剩哪些要求", "압축 후 남은 요구 사항", "圧縮後に残った要件")}</summary>
        <div className="cc-stack">
          {sample ? (
            <label className="cc-stack">
              {t("演练材料", "Practice records", "演練資料", "연습 자료", "練習資料")}
              <select data-intent-evidence value={evidence} onChange={e => setEvidence(e.target.value as SampleEvidence)}>
                <option value="full">{t("完整版本", "All versions", "完整版本", "모든 버전", "全バージョン")}</option>
                <option value="gap">{t("缺中间版本", "Missing intermediate version", "缺中間版本", "중간 버전 누락", "途中の版が欠落")}</option>
                <option value="counts">{t("仅消息数", "Message counts only", "僅訊息數", "메시지 수만", "メッセージ数のみ")}</option>
                <option value="kept">{t("保留修订", "Revision kept", "保留修訂", "수정 유지", "変更を保持")}</option>
              </select>
            </label>
          ) : <TriageIntentNotes {...{ locale, active, history, lines, status, versions, setVersions }} />}
          {last?.summary && <div className="cc-notice" data-tone={stale?.length ? "warning" : undefined}>
            <p>{t("压缩后摘要", "Summary after compaction", "壓縮後摘要", "압축 후 요약", "圧縮後の要約")} · {last.summary}</p>
            {stale?.map(m => <p key={m.id} data-intent-stale>
              {t("摘要仍用旧值", "Stale value", "摘要仍用舊值", "이전 값 사용", "古い値を使用")} · {turn} {m.turn} · {m.text}
              {" → "}{active.filter(value => value.role === m.role).map(value => turn + " " + value.turn + " · " + value.text).join(" · ")}
            </p>)}
          </div>}
          {last && active.map(mark => {
            const loss = firstLoss(mark, lines, versions);
            return (
              <div key={mark.id}>
                <strong>{roles[mark.role]} · {mark.text}</strong>
                <p data-intent-retention={mark.role}>{versions.map(v =>
                  "v" + v.version + " " + status[retention(mark, lines, v)]).join(" → ")}</p>
                {loss && <p data-intent-loss={loss.exact ? "exact" : "range"}>
                  {loss.exact ? t("首次遗漏", "First loss", "首次遺漏", "첫 누락", "最初の欠落")
                    : t("可疑范围", "Possible interval", "可疑範圍", "추정 구간", "推定範囲")} · v{loss.from} → v{loss.to}
                </p>}
              </div>
            );
          })}
          {versions.some(v => v.length != null || v.ranges) && <div className="cc-stack">
            <strong>{t("保留轮次与估计长度", "Retained turns and estimated length", "保留輪次與估計長度", "유지된 대화와 예상 길이", "保持したターンと推定長")}</strong>
            {versions.map((v, index) => {
              const delta = trend.steps[index - 1]?.delta;
              return <p key={v.version}>v{v.version} · {turn} {v.ranges?.map(range => range.join("–")).join(", ") || "?"}
                {" · "}{v.length ?? "?"} tokens {!sample && v.method} {index === 0 ? "" : delta === undefined ? t("不可比", "Incomparable", "不可比", "비교 불가", "比較不可")
                  : "(" + (delta > 0 ? "+" : "") + delta + ")"}</p>;
            })}
            {trend.stop && <p className="cc-notice" data-tone="warning" data-intent-stalled>{t(
              "连续两次没有缩短。停止重复压缩，检查必须保留的消息组。",
              "Two attempts saved no space. Stop compacting and review pinned groups.",
              "連續兩次沒有縮短。停止重複壓縮，檢查必須保留的訊息組。",
              "두 번 연속 줄지 않았습니다. 압축을 중단하고 필수 그룹을 확인하세요.",
              "2回続けて短くなっていません。圧縮を止め、必須のメッセージ群を確認してください。")}</p>}
          </div>}
        </div>
      </details>
      <Budget {...{ active, lines, locale }} />
    </div>
  );
}
