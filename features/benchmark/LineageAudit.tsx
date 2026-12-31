"use client";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { AuditReport } from "./lineage-audit";
import css from "./Handover.module.css";

export function LineageAudit({ report: r }: { report: AuditReport }) {
  const t = useInterfaceText();
  const unavailable = t("待核", "Unknown", "待核", "미확인", "未確認");
  const action = {
    approve: t("批准", "Approved", "核准", "승인", "承認"),
    deny: t("拒绝", "Denied", "拒絕", "거절", "拒否"),
    revoke: t("撤销", "Revoked", "撤銷", "철회", "取消"),
  };
  const issue = {
    unverified: t(
      "审批依据不足",
      "Insufficient approval evidence",
      "審批依據不足",
      "승인 근거 부족",
      "承認の記録が不足",
    ),
    denied: t("拒绝后仍派发", "Dispatched after denial", "拒絕後仍派發", "거절 후 전송", "拒否後に送信"),
    revoked: t("撤销后仍派发", "Dispatched after revocation", "撤銷後仍派發", "철회 후 전송", "取消後に送信"),
    early: t("先派发后批准", "Dispatched before approval", "先派發後核准", "승인 전 전송", "承認前に送信"),
    expired: t(
      "派发时审批已过期",
      "Approval expired at dispatch",
      "派發時審批已過期",
      "전송 시 승인 만료",
      "送信時点で承認切れ",
    ),
    changed: t(
      "审批与派发参数不符",
      "Dispatch arguments differ from approval",
      "審批與派發參數不符",
      "전송 인수와 승인 인수 불일치",
      "承認時と送信時の引数が不一致",
    ),
    scope: t("审批范围不符", "Approval scope mismatch", "審批範圍不符", "승인 범위 불일치", "承認範囲が不一致"),
  };
  const type = {
    absent: t("缺失", "Missing", "缺失", "없음", "欠落"),
    number: t("数值", "Number", "數值", "숫자", "数値"),
    string: t("字符串", "String", "字串", "문자열", "文字列"),
    array: t("数组", "Array", "陣列", "배열", "配列"),
    object: t("对象", "Object", "物件", "객체", "オブジェクト"),
    null: "null",
    boolean: t("布尔", "Boolean", "布林值", "불리언", "真偽値"),
  };
  const ms = {
    waitMs: t("发起到结束", "Proposal to finish", "發起至結束", "시작부터 종료까지", "開始から終了まで"),
    dispatchMs: t("派发等待", "Dispatch wait", "派發等待", "전송 대기", "送信待ち"),
    retryMs: t("其中重试", "Of which retries", "其中重試", "재시도 포함분", "うち再試行"),
    queryMs: t("查询等待", "Query wait", "查詢等待", "조회 대기", "照会待ち"),
    lateMs: t("结束后后台处理", "After finish", "結束後背景處理", "종료 후 처리", "終了後の処理"),
  };
  const shown = (v: number | null) => (v === null ? unavailable : v + " ms");
  return (
    <details className={css.path} data-lineage-audit={r.violation ? "alert" : "review"}>
      <summary>
        {t("审批与等待", "Approvals and timing", "審批與等待", "승인 및 대기", "承認と待ち時間")} ·{" "}
        {shown(r.waitMs)}
        {r.violation && <> · {t("派发异常", "Check dispatch", "派發異常", "전송 확인 필요", "要確認の送信")}</>}
      </summary>
      {r.decisions.length > 0 && (
        <>
          <p>
            {t(
              "按工作区、实例和工具划分审批范围。批准次数不代表写入次数。",
              "Each scope groups a workspace, instance and tool. Approval counts do not establish writes.",
              "按工作區、執行個體及工具劃分審批範圍。核准次數不代表寫入次數。",
              "작업 공간, 인스턴스, 도구별 승인 범위입니다. 승인 횟수로 쓰기 횟수를 판단할 수 없습니다.",
              "ワークスペース、インスタンス、ツールごとの承認範囲です。承認数だけでは書き込み回数は分かりません。",
            )}
          </p>
          <ul>
            {r.decisions.map((d, i) => (
              <li key={i}>
                #{d.line} · {action[d.kind]} · {t("范围", "Scope", "範圍", "범위", "範囲")}{" "}
                {d.scope ?? unavailable}
              </li>
            ))}
          </ul>
        </>
      )}
      {r.dispatches.map((d, i) => (
        <div key={i} className={d.issues.some((k) => k !== "unverified") ? css.risk : undefined}>
          <p>
            {t("派发", "Dispatch", "派發", "전송", "送信")} #{d.line} ·{" "}
            {d.issues.map((k) => issue[k]).join(" · ") ||
              t(
                "审批与参数相符",
                "Approval and arguments match",
                "審批與參數相符",
                "승인 및 인수 일치",
                "承認と引数が一致",
              )}
          </p>
          {!!d.decisions.length && (
            <p>
              {t("对应审批", "Linked decisions", "對應審批", "연결된 결정", "関連する決定")}{" "}
              {d.decisions.map((n) => "#" + n).join(" · ")}
            </p>
          )}
          {d.changes.map(({ path, from, to }) => (
            <p data-audit-change="" key={path}>
              <bdi>{path}</bdi> · {type[from]} → {type[to]}
            </p>
          ))}
          {d.more && (
            <p>
              {t(
                "差异过多或嵌套过深，请查看原件。",
                "Review the original for additional or deeply nested changes.",
                "差異過多或巢狀過深，請查看原件。",
                "추가 변경 사항과 중첩된 항목은 원본에서 확인하세요.",
                "残りの差分や深い階層は原本で確認してください。",
              )}
            </p>
          )}
        </div>
      ))}
      <div className={css.extra}>
        {(Object.keys(ms) as (keyof typeof ms)[]).map((k) => (
          <p key={k}>
            {ms[k]} · <strong data-audit-ms={k}>{shown(r[k])}</strong>
          </p>
        ))}
        <p>
          {t(
            "重叠时段在每类内只计一次。各类耗时可能重叠，请勿相加。",
            "Overlaps count once per category. Categories may overlap, so avoid adding them.",
            "每類只計一次重疊時段。各類耗時可能重疊，請勿相加。",
            "겹치는 시간은 항목별로 한 번만 계산합니다. 항목 간 중복이 있어 합산하지 마세요.",
            "重複時間は項目内で一度だけ計上します。項目間の重複があるため合算は避けてください。",
          )}
        </p>
      </div>
    </details>
  );
}
