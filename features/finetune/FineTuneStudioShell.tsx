"use client";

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
  const isEnglish = locale.startsWith("en");

  return (
    <StudioSurface accent="cyan">
      <StudioIdentityBand
        accent="cyan"
        eyebrow=""
        title={isEnglish ? "Fine-tuning" : "模型微调"}
        description={
          isEnglish
            ? "Train an adapter locally, then compare its results with the base model."
            : "用本地数据训练适配器，再与基础模型对比。"
        }
        side={
          <a href="#lora-retest" className="inline-block rounded-lg border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm text-cyan-100 hover:bg-cyan-400/20">
            {isEnglish ? "Test a LoRA adapter" : "复测 LoRA"}
          </a>
        }
      />
      <FineTuneStudioPanel locale={locale} surface="fine-tune-studio" />
      <div className="mt-4">
        <DeferredSection title={isEnglish ? "Training recipe checks" : "检查训练配方"}>
          <ReproducibleTrainingRecipePanel locale={locale} />
        </DeferredSection>
      </div>
    </StudioSurface>
  );
}
