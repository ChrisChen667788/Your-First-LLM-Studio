import { interfaceText } from "@/components/layout/workspace-routes";
import { normalizeLocale } from "@/lib/i18n";
import { getFineTuneRecipeHelp, getFineTuneStudioCopy } from "./studio-copy";
import * as zhTW from "./studio-copy.zhTW";
import * as ja from "./studio-copy.ja";
import * as ko from "./studio-copy.ko";

export function trainingCopy(locale: string) {
  const lang = normalizeLocale(locale);
  if (lang === "ja" || lang === "ko" || lang === "zh-TW") {
    return { ja, ko, "zh-TW": zhTW }[lang];
  }
  return {
    text: getFineTuneStudioCopy(lang === "en"),
    help: getFineTuneRecipeHelp(lang === "en"),
  };
}

export function trainingText(locale: string) {
  return interfaceText(normalizeLocale(locale));
}
