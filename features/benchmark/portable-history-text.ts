import type { Ui } from "./task-input";

export function portableHistoryText(t: Ui) {
  return {
    mode: {
      prompt: t("仅提示词", "Prompt only", "僅提示詞", "프롬프트만", "プロンプトのみ"),
      schema: t("结构约束", "Schema", "結構約束", "스키마", "スキーマ"),
      json: t("JSON 模式", "JSON mode", "JSON 模式", "JSON 모드", "JSON モード"),
      unknown: t("约束未知", "Unknown constraint", "約束未知", "제약 미상", "制約不明"),
    },
    cache: {
      hit: t("缓存命中", "Cache hit", "快取命中", "캐시 적중", "キャッシュヒット"),
      miss: t("缓存未命中", "Cache miss", "快取未命中", "캐시 미스", "キャッシュミス"),
      unknown: t("缓存未知", "Cache unknown", "快取未知", "캐시 미상", "キャッシュ不明"),
    },
    state: {
      complete: t("已完成", "Complete", "已完成", "완료", "完了"),
      truncated: t("疑似截断", "Possible truncation", "疑似截斷", "잘림 의심", "途中で切れた可能性"),
      interrupted: t("中途断开", "Interrupted", "中途斷開", "중단됨", "中断"),
      tool: t("仅工具调用", "Tool call only", "僅工具呼叫", "도구 호출만", "ツール呼び出しのみ"),
      reasoning: t("仅推理内容", "Reasoning only", "僅推理內容", "추론만", "推論のみ"),
      empty: t("没有正文", "No answer", "沒有正文", "본문 없음", "本文なし"),
      error: t("服务报错", "Service error", "服務錯誤", "서비스 오류", "サービスエラー"),
      invalid: t("无效响应", "Invalid response", "無效回應", "잘못된 응답", "無効な応答"),
    },
    verdict: {
      pass: t("通过", "Pass", "通過", "통과", "合格"),
      fail: t("未通过", "Fail", "未通過", "실패", "不合格"),
      pending: t("待核对", "Pending", "待核對", "확인 필요", "要確認"),
    },
  };
}
