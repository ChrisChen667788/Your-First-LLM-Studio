import type { AppLocale } from "@/lib/i18n";

/** Keep compatibility with callers that supplied only the English toggle. */
export function reportIndex(locale?: AppLocale, en?: boolean) {
  return { "zh-CN": 0, en: 1, "zh-TW": 2, ko: 3, ja: 4 }[locale ?? (en ? "en" : "zh-CN")];
}

export const advice = {
  retain: ["保留当前配置", "Keep the current configuration", "保留當前設定", "현재 설정 유지", "現行の設定を維持"],
  replace: ["建议该场景换用候选", "Switch for this scenario", "建議該場景換用候選", "이 시나리오에서 후보로 교체 권장", "この場面では候補への切替を推奨"],
  "both-fail": ["两者均不满足", "Neither meets the requirements", "兩者均不滿足", "둘 다 기준 미달", "どちらも要件を満たさない"],
  insufficient: ["证据不足", "Insufficient evidence", "證據不足", "근거 부족", "根拠不足"],
};
