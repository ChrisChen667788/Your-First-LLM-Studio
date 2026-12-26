"use client";

import { trainingText } from "@/features/finetune/localized-copy";
import { FineTuneStudioPanel } from "@/features/finetune/FineTuneStudioPanel";
import { ReproducibleTrainingRecipePanel } from "@/features/finetune/ReproducibleTrainingRecipePanel";
import { DeferredSection } from "@/components/layout/DeferredSection";
import { useLocale } from "@/components/layout/LocaleProvider";
import {
  StudioIdentityBand,
  StudioSurface,
} from "@/components/layout/StudioPageShell";

export function FineTuneStudioShell() {
  const { locale } = useLocale();
  const t = trainingText(locale);

  return (
    <StudioSurface accent="cyan">
      <StudioIdentityBand
        accent="cyan"
        eyebrow=""
        title={t("模型微调", "Fine-tuning", "模型微調", "모델 미세 조정", "モデルの微調整")}
        description={
          t("用本地数据训练适配器，再与基础模型对比。", "Train an adapter locally, then compare its results with the base model.", "用本機資料訓練轉接器，再與基礎模型對比。", "로컬 데이터로 어댑터를 학습시킨 후 기본 모델과 비교하세요.", "ローカルデータでアダプターを学習し、ベースモデルと比較します。")
        }
      />
      <FineTuneStudioPanel locale={locale} surface="fine-tune-studio" />
      <div className="mt-4">
        <DeferredSection title={t("检查训练配方", "Training recipe checks", "檢查訓練配方", "학습 설정 확인", "学習レシピの確認")}>
          <ReproducibleTrainingRecipePanel locale={locale} />
        </DeferredSection>
      </div>
    </StudioSurface>
  );
}
