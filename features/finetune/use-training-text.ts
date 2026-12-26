import { useLocale } from "@/components/layout/LocaleProvider";
import { trainingText } from "./localized-copy";

export function useTrainingText() {
  return trainingText(useLocale().locale);
}
