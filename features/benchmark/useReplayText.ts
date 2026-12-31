import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { usePersonalJsonText } from "./personal-json-text";
import type { SwitchReplayResult } from "./switch-replay";

export function useReplayText() {
  const t = useInterfaceText(),
    words = usePersonalJsonText();
  const groups = {
    all: t("全部", "All", "全部", "전체", "すべて"),
    gap: t("缺少有效回答", "Insufficient replies", "缺少有效回答", "유효 응답 부족", "有効な回答が不足"),
    unstable: t("基准波动", "Baseline changed", "基準波動", "기준 변동", "基準が変動"),
    relapse: t("旧错再现", "Fix lost", "舊錯再現", "오류 재발", "誤りが再発"),
    regression: t("新增失败", "New failure", "新增失敗", "새 실패", "新たな失敗"),
    persistent: t("持续错误", "Still failing", "持續錯誤", "계속 실패", "引き続き不合格"),
    recovery: t("旧错恢复", "Recovered", "舊錯恢復", "오류 해결", "誤りを解消"),
    passed: t("持续通过", "Still passing", "持續通過", "계속 통과", "引き続き合格"),
  };
  const bridge = {
    identical: t("原答相同", "Identical output", "原答相同", "원문 동일", "回答が一致"),
    different: t(
      "同分异答",
      "Same grade, different output",
      "同分異答",
      "판정 동일, 응답 다름",
      "判定は同じ、回答は別",
    ),
    flipped: t("判定改变", "Grade changed", "判定改變", "판정 변경", "判定が変化"),
    unknown: t("无法核对", "Cannot compare", "無法核對", "비교 불가", "照合不可"),
  };
  const state = {
    duplicate: t("编号冲突", "ID conflict", "編號衝突", "ID 충돌", "ID 重複"),
    missing: t("缺答", "Missing", "缺答", "응답 없음", "回答なし"),
    error: t("请求失败", "Request failed", "請求失敗", "요청 실패", "リクエスト失敗"),
    partial: t("回答中断", "Interrupted", "回答中斷", "응답 중단", "回答中断"),
    invalid: t("格式无效", "Invalid format", "格式無效", "형식 오류", "形式エラー"),
    extra: t("未配对", "Unpaired", "未配對", "미연결", "未対応"),
    graded: words.verdict.pending,
  };
  const faults = {
    ...words.issue,
    id: t("检查编号", "Check ID", "檢查編號", "ID 확인", "ID を確認"),
    envelope: t("检查字段", "Check fields", "檢查欄位", "필드 확인", "項目を確認"),
    status: t("检查状态", "Check status", "檢查狀態", "상태 확인", "状態を確認"),
  };
  function describe(row: SwitchReplayResult["rows"][number]["sides"]["A"]) {
    if (row.result) return words.verdict[row.result.base];
    if (!row.fault) return state[row.state];
    return (row.side === "expected" ? words.expected + " · " : "") + faults[row.fault];
  }
  return { groups, bridge, describe, t };
}
