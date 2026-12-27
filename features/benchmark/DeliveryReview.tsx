import React, { useMemo, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import {
  deliveryCounts,
  deliveryRows,
  filterDelivery,
  reasonKeys,
  type DeliveryReason,
  type DeliveryView,
} from "./delivery-review";
import { CountPreview, ResultList, type ReviewProps } from "./ArchiveReviewControls";
import { sides } from "./upgrade-accounting";
import styles from "./AnswerContract.module.css";

type Copy = [string, string, string, string, string];
const outcomes: Record<DeliveryView, Copy> = {
  all: ["全部题次", "All rounds", "全部題次", "모든 회차", "全件"],
  failures: ["任一侧未交付", "Either side failed", "任一側未交付", "한쪽 이상 실패", "いずれかが未達"],
  lost: ["候选新丢失", "Lost on candidate", "候選新增缺失", "후보에서 새로 실패", "候補で失敗に転じた"],
  recovered: ["候选新恢复", "Candidate recovery", "候選新恢復", "후보에서 복구", "候補で回復"],
  neither: ["两侧均未交付", "Both failed", "兩側皆未交付", "양쪽 실패", "両方とも未達"],
  unknown: ["无法比较", "Inconclusive", "無法比較", "비교 불가", "比較不能"],
  both: ["两侧均有正文", "Both have text", "兩側皆有正文", "양쪽 본문 있음", "両方とも本文あり"],
};
const labels: Record<DeliveryReason, Copy> = {
  body: ["有正文", "Text saved", "有正文", "본문 있음", "本文あり"],
  empty: ["正文为空", "Empty text", "正文為空", "빈 본문", "本文が空"],
  input: ["输入被截断", "Input clipped", "輸入遭截斷", "입력 잘림", "入力の切り詰め"],
  length: ["生成达到上限", "Output limit", "生成達上限", "생성 한도", "出力上限"],
  filtered: ["服务过滤", "Filtered", "服務篩除", "필터링됨", "フィルター適用"],
  tool: ["转交工具", "Tool handoff", "轉交工具", "도구 호출", "ツール呼び出し"],
  timeout: ["超时", "Timeout", "逾時", "시간 초과", "タイムアウト"],
  oom: ["内存不足", "Out of memory", "記憶體不足", "메모리 부족", "メモリ不足"],
  cancelled: ["已取消", "Cancelled", "已取消", "취소됨", "キャンセル"],
  failed: ["调用失败，原因不明", "Failed, cause unknown", "呼叫失敗，原因不明", "원인 불명 실패", "原因不明の失敗"],
  archived: [
    "存档截断或触及旧上限",
    "Archive clipped or at legacy limit",
    "存檔截斷或達舊上限",
    "저장 시 잘림 또는 이전 한도 도달",
    "保存時に省略または旧上限に到達",
  ],
  unsaved: ["未保存正文", "Text not saved", "未儲存正文", "본문 미저장", "本文未保存"],
  missing: ["无唯一记录", "No unique record", "無唯一記錄", "고유 기록 없음", "記録を特定できず"],
  skipped: ["未发出", "Not sent", "未送出", "미전송", "未送信"],
  unknown: ["调用状态不明", "Request unknown", "呼叫狀態不明", "요청 상태 미상", "呼び出し状態不明"],
  ending: ["结束原因不明", "Unrecognized stop", "結束原因不明", "종료 사유 미상", "終了理由不明"],
};
export default function DeliveryReview({ items, inspect, locale }: ReviewProps) {
  const t = interfaceText(locale);
  const [view, setView] = useState<DeliveryView>("all");
  const [reason, setReason] = useState<DeliveryReason | "">("");
  const rows = useMemo(() => deliveryRows(items), [items]);
  const counts = useMemo(() => deliveryCounts(rows), [rows]);
  const matches = useMemo(() => filterDelivery(rows, view, reason || undefined), [rows, view, reason]);
  const noStop = t("其中未记录结束标记", "Stop unrecorded", "其中未記錄結束標記", "종료 표시 누락", "終了記録なし");
  const reused = t("复用存档", "Reused", "沿用存檔", "기록 재사용", "再利用");
  return (
    <div className={styles.body} data-delivery-review>
      <p>
        {t(
          "按归档正文核对交付，短答也计入。缺少结束标记时无法确认正常结束。原分数保持不变。",
          "Checks saved text, including short answers. Missing stop markers leave completion unconfirmed. Scores stay unchanged.",
          "按存檔正文核對交付，短答也計入。缺少結束標記時無法確認正常結束。原分數保持不變。",
          "짧은 답변도 저장된 본문으로 집계합니다. 종료 표시가 없으면 정상 종료를 확인할 수 없습니다. 점수는 유지됩니다.",
          "短文を含む保存済み本文を確認します。終了記録がない場合は正常終了を確認できません。採点は変更しません。",
        )}
      </p>
      <div className={styles.cards}>
        {sides.map((side, i) => (
          <div key={side} className={styles.card}>
            <div className={styles.flex}>
              <strong>
                {i
                  ? t("B 候选", "B Candidate", "B 候選", "B 후보", "B 候補")
                  : t("A 当前", "A Baseline", "A 目前", "A 현재", "A 現行")}
              </strong>
              <b>
                {counts[side].available} / {counts[side].known}
              </b>
            </div>
            <p>
              {t(
                "有正文 / 可核实",
                "Text saved / known",
                "有正文 / 可核實",
                "본문 있음 / 확인 가능",
                "本文あり / 確認可能",
              )}
            </p>
            <p>
              {noStop} · {counts[side].unconfirmedStop}
            </p>
            <p>
              {t("未交付", "Failed", "未交付", "실패", "未達")} · {counts[side].failed}
              {"\u2003"}
              {t("未知", "Unknown", "未知", "미상", "不明")} · {counts[side].unknown}
            </p>
            {!!counts[side].reused && (
              <p>
                {reused} · {counts[side].reused}
              </p>
            )}
          </div>
        ))}
      </div>
      <div className={styles.delta}>
        <strong>
          {t(
            "两侧可比 / 全部题次",
            "Comparable / all rounds",
            "兩側可比 / 全部題次",
            "비교 가능 / 전체",
            "比較可能 / 全件",
          )}
          　{counts.comparable} / {counts.total}
        </strong>
        <div className={styles.flex}>
          {(["lost", "recovered", "neither", "both"] as const).map((key) => (
            <span key={key}>
              {t(...outcomes[key])} · {counts[key]}
            </span>
          ))}
        </div>
      </div>
      <div className={styles.filters}>
        <label>
          {t("交付变化", "Delivery change", "交付變化", "응답 변화", "回答の変化")}
          <select data-delivery-view value={view} onChange={(e) => setView(e.target.value as DeliveryView)}>
            {(Object.keys(outcomes) as DeliveryView[]).map((key) => (
              <option key={key} value={key}>
                {t(...outcomes[key])}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("原因", "Reason", "原因", "원인", "理由")} · A / B
          <select
            data-delivery-reason
            value={reason}
            onChange={(e) => setReason(e.target.value as DeliveryReason | "")}
          >
            <option value="">{t("不限", "Any", "不限", "모두", "指定なし")}</option>
            {reasonKeys
              .filter((key) => counts.baseline.causes[key] || counts.candidate.causes[key] || key === reason)
              .map((key) => (
                <option key={key} value={key}>
                  {t(...labels[key])} · {counts.baseline.causes[key]} / {counts.candidate.causes[key]}
                </option>
              ))}
          </select>
        </label>
      </div>
      <ResultList
        key={view + reason}
        locale={locale}
        rows={matches}
        inspect={inspect}
        title={(row) => t(...outcomes[row.change])}
        body={(row) =>
          sides.map((side, i) => (
            <span key={side}>
              <b>{i ? "B" : "A"}</b> · {t(...labels[row[side].reason])}
              {row[side].unconfirmedStop &&
                " · " + t("无结束标记", "Stop unrecorded", "無結束標記", "종료 표시 없음", "終了記録なし")}
              {row[side].reused && " · " + reused}
            </span>
          ))
        }
      />
      <CountPreview locale={locale} kind="delivery" counts={counts} />
    </div>
  );
}
