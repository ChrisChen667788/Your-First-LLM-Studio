"use client";
import React, { useRef, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { readStabilityCounts, type StabilityCounts } from "./stability-review";
import styles from "./AnswerContract.module.css";
import local from "./ArchiveReview.module.css";
import { LocalFilePicker } from "@/components/layout/LocalFilePicker";
import { sides } from "./upgrade-accounting";

export function StabilityTotals({ locale, counts }: { locale: AppLocale; counts: StabilityCounts }) {
  const t = interfaceText(locale);
  return (
    <>
      <div className={styles.delta} data-stability-counts>
        <strong>
          {t("任务", "Tasks", "任務", "과제", "課題")} · {counts.tasks}　{t("题次", "Rounds", "題次", "회차", "回数")}{" "}
          · {counts.rounds}
        </strong>
        <p>
          {t("判分翻转", "Grade flips", "判分翻轉", "판정 반전", "判定逆転")} · {counts.flippedTasks}{"\u2003"}
          {t("旧错再现", "Failed again", "舊錯重現", "재실패", "再失敗")} · {counts.repeatedFailures}
        </p>
      </div>
      <div className={styles.cards}>
        {sides.map((side, i) => {
          const c = counts[side];
          return (
            <div key={side} className={styles.card}>
              <div className={styles.flex}>
                <strong>
                  {i
                    ? t("B 候选", "B Candidate", "B 候選", "B 후보", "B 候補")
                    : t("A 当前", "A Baseline", "A 目前", "A 현재", "A 現行")}
                </strong>
              </div>
              <p>
                {t(
                  "新答卷 / 复用",
                  "Fresh answers / reused",
                  "新答卷 / 復用",
                  "새 답변 / 재사용",
                  "新規回答 / 再利用",
                )}{" "}
                · {c.fresh} / {c.reused}
              </p>
              <p>
                {t(
                  "此前尝试，未计入",
                  "Prior attempts excluded",
                  "先前嘗試，未計入",
                  "이전 시도 제외",
                  "過去の試行を除外",
                )}{" "}
                · {c.priorAttempts}
              </p>
              <p>
                {t(
                  "未发出 / 调用失败",
                  "Unsent / failed calls",
                  "未送出 / 呼叫失敗",
                  "미전송 / 호출 실패",
                  "未送信 / 呼び出し失敗",
                )}{" "}
                · {c.unsent} / {c.failed}
              </p>
              <p>
                {t("无效 / 未知", "Invalid / unknown", "無效 / 未知", "무효 / 미상", "無効 / 不明")} · {c.invalid} /{" "}
                {c.missing}
              </p>
              <p>
                {t("判错 / 有效判分", "Wrong / scored", "判錯 / 有效評分", "오답 / 채점", "不正解 / 採点済み")} ·{" "}
                {c.wrong} / {c.scored}
              </p>
              <div className={styles.row}>
                <strong>{t("按任务统计", "By task", "依任務統計", "과제별 집계", "課題別")}</strong>
                <p>
                  {t(
                    "正文相同 / 变化",
                    "Same / changed text",
                    "正文相同 / 變化",
                    "동일 / 본문 변경",
                    "本文同一 / 変化",
                  )}{" "}
                  · {c.same} / {c.text}
                </p>
                <p>
                  {t(
                    "仅 JSON 键序变化",
                    "JSON order only",
                    "僅 JSON 鍵序變化",
                    "JSON 키 순서만 변경",
                    "JSON キー順のみ変更",
                  )}{" "}
                  · {c.keyOrder}
                </p>
                <p>
                  {t("判分翻转", "Grade flips", "判分翻轉", "판정 반전", "判定逆転")} · {c.flips}
                </p>
                <p>
                  {t(
                    "暂停 / 轮次不足",
                    "Paused / too few rounds",
                    "暫停 / 輪次不足",
                    "보류 / 회차 부족",
                    "保留 / 回数不足",
                  )}{" "}
                  · {c.paused} / {c.insufficient}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

export default function StabilityFeedback({ locale }: { locale: AppLocale }) {
  const t = interfaceText(locale);
  const [counts, setCounts] = useState<StabilityCounts | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const seq = useRef(0);
  function clear() {
    ++seq.current;
    setCounts(null);
    setState("idle");
  }
  async function load(file: File) {
    const ticket = ++seq.current;
    setState("busy");
    try {
      if (!file.size || file.size > 8192) throw new Error();
      const parsed = readStabilityCounts(new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()));
      if (!parsed) throw new Error();
      if (ticket === seq.current) {
        setCounts(parsed);
        setState("idle");
      }
    } catch {
      if (ticket === seq.current) setState("failed");
    }
  }
  return (
    <details
      className="analysis-pane"
      data-stability-feedback
      onToggle={(e) => {
        if (!e.currentTarget.open) clear();
      }}
    >
      <summary>
        {t(
          "导入另一台设备的稳定性计数",
          "Import stability counts from another device",
          "匯入其他裝置的穩定性計數",
          "다른 기기의 안정성 집계 가져오기",
          "別の端末から安定性の集計を読み込む",
        )}
      </summary>
      <div className={styles.body}>
        <p>
          {t(
            "在原设备的逐轮复查中保存多轮稳定性计数，将 JSON 文件带到这里。只核对计数，不确认设备、来源或独立复现。",
            "Save stability counts in Review all rounds on the source device and bring the JSON here. This checks counts only. Device, origin and independent reproduction remain unverified.",
            "請從原裝置的逐輪複查儲存多輪穩定性計數，將 JSON 檔帶到這裡。僅核對計數，不確認裝置、來源或獨立重現。",
            "원래 기기의 회차별 검토에서 안정성 집계를 저장하고 JSON 파일을 가져오세요. 수치만 확인하며 기기, 출처, 독립 재현은 검증하지 않습니다.",
            "元の端末の各回の確認で安定性の集計を保存し、JSON を読み込んでください。件数のみ確認します。端末、出所、独立した再現は未確認です。",
          )}
        </p>
        <div className={styles.flex}>
          <LocalFilePicker
            className={local.filePicker}
            label={t("读取本地计数", "Open local counts", "讀取本機計數", "로컬 집계 열기", "ローカルの集計を開く")}
            onFiles={(files) => void load(files[0])}
          />
          <span>JSON ≤ 8 KiB</span>
        </div>
        {state === "busy" && <p role="status">{t("正在核对…", "Checking…", "正在核對…", "확인 중…", "確認中…")}</p>}
        {state === "failed" && (
          <p role="alert">
            {t(
              "文件不符或计数矛盾，未替换原结果。",
              "Unexpected file or inconsistent counts. Existing results are unchanged.",
              "檔案不符或計數矛盾，未替換原結果。",
              "파일 형식이나 집계가 맞지 않습니다. 이전 결과를 유지합니다.",
              "形式または件数が一致しません。前の結果を保持しています。",
            )}
          </p>
        )}
        {counts && <StabilityTotals locale={locale} counts={counts} />}
        {(counts || state !== "idle") && (
          <button className="analysis-action" type="button" onClick={clear}>
            {t("清除", "Clear", "清除", "지우기", "クリア")}
          </button>
        )}
      </div>
    </details>
  );
}
