import { useTrainingText } from "@/features/finetune/use-training-text";
import { buildFineTuneLoraStandardsViewModel, loraSettingLabel, loraPresetHint } from "@/features/finetune/lora-standards";

type FineTuneLoraStandardsCardProps = {
  modelId: string;
};

export function FineTuneLoraStandardsCard({ modelId }: FineTuneLoraStandardsCardProps) {
  const t = useTrainingText();
  const viewModel = buildFineTuneLoraStandardsViewModel(modelId, t);
  const cadence = viewModel.defaults.saveEverySteps;

  return (
    <section className="rounded-[24px] border border-cyan-300/15 bg-cyan-400/[0.06] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-cyan-200">
            {t("LoRA 默认设置", "LoRA defaults", "LoRA 預設值", "LoRA 기본 설정", "LoRA の既定値")}
          </p>
          <h3 className="mt-2 text-base font-semibold text-white">
            {t("模型建议与训练检查", "Model guidance and training checks", "模型建議與訓練檢查", "모델 권장 사항 및 학습 점검", "モデルの推奨設定と学習前の確認")}
          </h3>
          <p className="mt-2 text-xs leading-6 text-slate-400">
            {loraPresetHint(t, viewModel.targetModulePreset)}
          </p>
        </div>
        <span className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-100">
          {loraSettingLabel(t, "eval_loss")} · eval_loss
        </span>
      </div>

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{t("目标模块", "Target modules", "目標模組", "대상 모듈", "対象モジュール")}</p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {viewModel.defaults.targetModules.join(", ")}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{t("学习率调度", "Scheduler", "學習率排程", "학습률 일정", "学習率スケジュール")}</p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {loraSettingLabel(t, viewModel.defaults.scheduler.id)} · {t("预热", "Warmup", "暖機", "웜업", "ウォームアップ")} {(viewModel.defaults.scheduler.warmupRatio * 100).toFixed(0)}%
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">{t("检查点策略", "Checkpoint policy", "檢查點原則", "체크포인트 정책", "チェックポイント設定")}</p>
          <p className="mt-2 text-sm leading-6 text-slate-200">
            {t(
              `每 ${cadence} 步保存并评估，结束后选用最佳检查点。`,
              `Save and evaluate every ${cadence} steps, then select the best checkpoint.`,
              `每 ${cadence} 步儲存並評估，結束後選用最佳檢查點。`,
              `${cadence}스텝마다 저장 및 평가 후 최적 체크포인트를 선택합니다.`,
              `${cadence} ステップごとに保存、評価し、最良のチェックポイントを選びます。`,
            )}
          </p>
        </div>
      </div>

      <ul className="mt-4 grid gap-2 text-xs leading-5 text-slate-300 md:grid-cols-2">
        {viewModel.checklist.map((item) => (
          <li key={item} className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
            {item}
          </li>
        ))}
      </ul>
    </section>
  );
}
