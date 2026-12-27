import type { AppLocale } from "@/lib/i18n";
import type { TaskFormat } from "./task-input";
import { interfaceText } from "@/components/layout/workspace-routes";

export function sampleText(mode: TaskFormat, locale: AppLocale) {
  const t = interfaceText(locale);
  const prompt = t("将交付时间改为周五，写一条简短通知。", "Write a short notice moving delivery to Friday.", "將交付時間改為週五，寫一則簡短通知。", "납품일을 금요일로 변경한다는 짧은 안내문을 작성하세요.", "納品日を金曜日に変更する短い案内を書いてください。");
  const prompt2 = t("交付日改为周五。请写一个含星期的邮件主题。", "The delivery date moved to Friday. Write a subject line with the new day.", "交付日改為週五，寫一個含星期的郵件主旨。", "납품일이 금요일로 바뀌었습니다. 요일을 포함해 이메일 제목을 작성하세요.", "納品日が金曜日に変更されました。曜日を含む件名を作成してください。");
  const scenario = t("交付通知", "Delivery notice", "交付通知", "납품 안내", "納品のお知らせ");
  const sourceGroupId = "studio:sample:delivery";
  const cases = [prompt, prompt2].map((p, i) => ({ prompt: p, scenario, sourceGroupId, caseId: "notice-" + (i+1), critical: !i, source: scenario, previousRun:{holdout:false} }));
  switch(mode) {
    case "single": return prompt;
    case "lines": return cases.map(row => [row.prompt, scenario, sourceGroupId, row.critical ? "yes" : "no"].join("\t")).join("\n");
    case "csv": return "prompt,scenario,sourceGroupId,critical\n" + cases.map(row => [row.prompt, scenario, sourceGroupId, String(row.critical)].map(v => '"' + v.replaceAll('"','""') + '"').join(",")).join("\n");
    case "jsonl": return cases.map(row => JSON.stringify(row)).join("\n");
    case "json": return JSON.stringify({ label:scenario, cases }, null, 2);
  }
}
