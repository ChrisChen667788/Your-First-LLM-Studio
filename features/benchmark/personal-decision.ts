import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";

// Decisions are browser-local and belong to a specific answer log, including its retry.
export function previousChoice(store: Pick<Storage, "getItem">, logId: string, scenes: number) {
  try {
    const choices = Array.from({ length: scenes }, (_, index) => {
      const saved = JSON.parse(store.getItem("personal-decision.v1." + logId + ":" + index) || "null");
      const pair = saved?.choice;
      return typeof saved?.recommendation === "string" && Array.isArray(pair) && pair.length === 2 &&
        pair.every(n => Number.isInteger(n) && n >= 0 && n <= 4) ? Number(pair[0]) : 0;
    });
    return choices.length && choices.every(c => c === choices[0]) ? choices[0] : null;
  } catch {
    return null;
  }
}

export function choiceDescription(choice: number | null, baseline: string, candidate: string, en: boolean, locale?: AppLocale) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  switch (choice) {
    case 1: return t("换用 ", "Switched to ", "換用 ", "교체 · ", "切替先 · ") + candidate;
    case 2: return t("保留 ", "Kept ", "保留 ", "유지 · ", "維持 · ") + baseline;
    case 3: return t("补测后再定", "Retest first", "補測後再定", "추가 평가 후 결정", "追加評価後に判断");
    case 4: return t("两者都不用", "Neither model", "兩者都不用", "둘 다 사용하지 않음", "どちらも使わない");
    case 0: return t("未保存明确选择", "No saved decision", "未儲存明確選擇", "저장된 결정 없음", "保存済みの判断なし");
    default: return t("请按场景核对上次选择", "Review decisions by scenario", "請依情境核對上次選擇", "시나리오별 이전 결정 확인", "場面ごとに前回の判断を確認");
  }
}
