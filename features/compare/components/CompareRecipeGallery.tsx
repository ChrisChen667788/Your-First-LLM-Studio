"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useRef } from "react";
import type { AgentStudioRecipe } from "@/lib/agent/types";

export type CompareRecipeGalleryProps = {
  locale: string;
  recipes: AgentStudioRecipe[];
  pending: boolean;
  executionPending: boolean;
  error: string;
  activeRecipeId: string;
  draftLabel: string;
  draftDescription: string;
  selectedTargetCount: number;
  onDraftLabelChange: (value: string) => void;
  onDraftDescriptionChange: (value: string) => void;
  onRefresh: () => void;
  onApply: (recipeId: string) => void;
  onRunCompare: (recipeId: string) => void;
  onRunBenchmark: (recipeId: string) => void;
  onDelete: (recipeId: string) => void;
  onSaveCurrent: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
};

function formatContextWindowLabel(value: number) {
  return value >= 1024 ? `${Math.round(value / 1024)}K` : `${value}`;
}

export function CompareRecipeGallery({
  locale,
  recipes,
  pending,
  executionPending,
  error,
  activeRecipeId,
  draftLabel,
  draftDescription,
  selectedTargetCount,
  onDraftLabelChange,
  onDraftDescriptionChange,
  onRefresh,
  onApply,
  onRunCompare,
  onRunBenchmark,
  onDelete,
  onSaveCurrent,
  onExportJson,
  onImportJson,
}: CompareRecipeGalleryProps) {
  const ui = useInterfaceText();
  const isEn = locale.startsWith("en");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="rounded-[28px] border border-white/10 bg-white/[0.03] p-4 xl:p-5">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h3 className="ui-balance text-lg font-semibold text-white">
              {ui("选择方案", "Reusable compare setups", "選擇方案", "설정 선택", "設定を選択")}
            </h3>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">
              {recipes.length} {ui("个方案", "recipes", "個方案", "개 설정", "件の設定")}
            </span>
          </div>
          <p className="ui-pretty mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {ui("“应用”只载入设置。“对比”和“评测”会直接发起请求。", "Apply a preset to edit it first. Compare and Evaluate start new runs.", "「應用」只載入設定。「對比」和「評測」會直接發起請求。", "적용은 설정만 불러옵니다. 비교와 평가는 요청을 즉시 전송합니다.", "「適用」は設定を読み込みます。「比較」と「評価」はすぐに送信します。")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={pending}
            className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending
              ? ui("刷新中...", "Refreshing...", "重新整理中…", "새로고침 중…", "更新中…")
              : ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="rounded-full border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-100 transition hover:bg-emerald-400/20"
          >
            {ui("导出 JSON", "Export JSON", "匯出 JSON", "JSON 내보내기", "JSON を書き出す")}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={pending}
            className="rounded-full border border-violet-400/25 bg-violet-400/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending
              ? ui("导入中...", "Importing...", "匯入中…", "가져오는 중…", "読み込み中…")
              : ui("导入 JSON", "Import JSON", "匯入 JSON", "JSON 가져오기", "JSON を読み込む")}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              onImportJson(file);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-2xl border border-rose-400/20 bg-rose-400/10 px-4 py-3 text-sm text-rose-100">
          {error}
        </div>
      ) : null}

      <div className="mt-4 space-y-4">
        <div className="hidden overflow-x-auto rounded-[22px] border border-white/10 bg-slate-950/50 2xl:block">
          <div className="min-w-[1040px]">
            <div className="grid grid-cols-[minmax(260px,1.15fr)_minmax(250px,1fr)_minmax(260px,0.92fr)_188px] border-b border-white/10 bg-white/[0.03] px-4 py-3 text-[10px] uppercase tracking-[0.18em] text-slate-500">
              <span>{ui("方案", "Recipe", "方案", "설정", "設定")}</span>
              <span>{ui("参数", "Controls", "參數", "매개변수", "パラメータ")}</span>
              <span>{ui("问题预览", "Prompt preview", "問題預覽", "질문 미리보기", "質問のプレビュー")}</span>
              <span className="text-right">{ui("操作", "Actions", "操作", "작업", "操作")}</span>
            </div>
            <div className="divide-y divide-white/10">
              {recipes.map((recipe) => {
                const recipeTags = [
                  ...recipe.tags,
                  recipe.providerProfile,
                  recipe.thinkingMode,
                ].filter(Boolean);
                const visibleTags = recipeTags.slice(0, 4);
                const hiddenTagCount = Math.max(
                  0,
                  recipeTags.length - visibleTags.length,
                );
                const isActive = activeRecipeId === recipe.id;

                return (
                  <article
                    key={recipe.id}
                    className={`grid grid-cols-[minmax(260px,1.15fr)_minmax(250px,1fr)_minmax(260px,0.92fr)_188px] items-center gap-4 px-4 py-4 transition ${
                      isActive
                        ? "bg-cyan-400/[0.08] shadow-[inset_3px_0_0_rgba(34,211,238,0.7)]"
                        : "hover:bg-white/[0.035]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
                            recipe.source === "builtin"
                              ? "border border-cyan-400/20 bg-cyan-400/10 text-cyan-100"
                              : "border border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                          }`}
                        >
                          {recipe.source === "builtin"
                            ? ui("内置", "Built in", "內置", "기본 제공", "組み込み")
                            : ui("已保存", "Saved", "已儲存", "저장됨", "保存済み")}
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                          {formatContextWindowLabel(recipe.contextWindow)}
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                          {recipe.targetIds.length} {ui("个模型", "targets", "個模型", "개 모델", "モデル")}
                        </span>
                      </div>
                      <h4 className="ui-balance mt-2 line-clamp-2 text-base font-semibold leading-snug text-white">
                        {recipe.label}
                      </h4>
                      <p className="ui-pretty mt-1 line-clamp-2 text-sm leading-6 text-slate-400">
                        {recipe.description}
                      </p>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap gap-2">
                        <span
                          className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
                            recipe.enableTools
                              ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                              : "border-white/10 bg-white/[0.04] text-slate-400"
                          }`}
                        >
                          {recipe.enableTools
                            ? ui("允许工具", "Tools on", "允許工具", "도구 허용", "ツールを許可")
                            : ui("禁用工具", "Tools off", "禁用工具", "도구 끄기", "ツールを無効化")}
                        </span>
                        {visibleTags.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-slate-300"
                          >
                            {tag}
                          </span>
                        ))}
                        {hiddenTagCount ? (
                          <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-slate-500">
                            +{hiddenTagCount}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <p className="ui-safe-break line-clamp-3 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-[11px] leading-5 text-slate-300">
                      {recipe.input ||
                        (ui("仅含参数。应用后请填写问题。", "Controls-only recipe. Add prompt text after applying.", "僅含參數。應用後請填寫問題。", "매개변수만 있습니다. 적용 후 질문을 입력하세요.", "パラメータのみです。適用後に質問を入力してください。"))}
                    </p>

                    <div className="flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => onApply(recipe.id)}
                        className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/20"
                      >
                        {ui("应用", "Apply", "應用", "적용", "適用")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRunCompare(recipe.id)}
                        disabled={executionPending}
                        className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {ui("对比", "Compare", "對比", "비교", "比較")}
                      </button>
                      <button
                        type="button"
                        onClick={() => onRunBenchmark(recipe.id)}
                        disabled={executionPending}
                        className="rounded-full border border-violet-400/25 bg-violet-400/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {ui("评测", "Bench", "評測", "평가", "評価")}
                      </button>
                      {recipe.source === "user" ? (
                        <button
                          type="button"
                          onClick={() => { if (window.confirm(isEn ? `Delete “${recipe.label}”? This cannot be undone.` : `删除方案“${recipe.label}”？删除后无法恢复。`)) onDelete(recipe.id); }}
                          className="rounded-full border border-rose-400/25 bg-rose-400/10 px-3 py-1.5 text-[11px] font-semibold text-rose-100 transition hover:bg-rose-400/20"
                        >
                          {ui("删除", "Delete", "刪除", "삭제", "削除")}
                        </button>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid gap-3 2xl:hidden">
          {recipes.map((recipe) => {
            const recipeTags = [
              ...recipe.tags,
              recipe.providerProfile,
              recipe.thinkingMode,
            ].filter(Boolean);
            const visibleTags = recipeTags.slice(0, 5);
            const hiddenTagCount = Math.max(0, recipeTags.length - 5);
            const isActive = activeRecipeId === recipe.id;

            return (
              <article
                key={`compact:${recipe.id}`}
                className={`rounded-[22px] border px-4 py-4 transition ${
                  isActive
                    ? "border-cyan-400/35 bg-cyan-400/[0.08]"
                    : "border-white/10 bg-slate-950/55 hover:bg-white/[0.04]"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
                          recipe.source === "builtin"
                            ? "border border-cyan-400/20 bg-cyan-400/10 text-cyan-100"
                            : "border border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                        }`}
                      >
                        {recipe.source === "builtin"
                          ? ui("内置", "Built in", "內置", "기본 제공", "組み込み")
                          : ui("已保存", "Saved", "已儲存", "저장됨", "保存済み")}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                        {formatContextWindowLabel(recipe.contextWindow)}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                        {recipe.targetIds.length} {ui("个模型", "targets", "個模型", "개 모델", "モデル")}
                      </span>
                    </div>
                    <h4 className="ui-balance mt-2 line-clamp-2 text-base font-semibold leading-snug text-white">
                      {recipe.label}
                    </h4>
                    <p className="ui-pretty mt-1 line-clamp-2 text-sm leading-6 text-slate-400">
                      {recipe.description}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onApply(recipe.id)}
                      className="rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:bg-cyan-400/20"
                    >
                      {ui("应用", "Apply", "應用", "적용", "適用")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRunCompare(recipe.id)}
                      disabled={executionPending}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {ui("对比", "Compare", "對比", "비교", "比較")}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRunBenchmark(recipe.id)}
                      disabled={executionPending}
                      className="rounded-full border border-violet-400/25 bg-violet-400/10 px-3 py-1.5 text-[11px] font-semibold text-violet-100 transition hover:bg-violet-400/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {ui("评测", "Bench", "評測", "평가", "評価")}
                    </button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
                      recipe.enableTools
                        ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-100"
                        : "border-white/10 bg-white/[0.04] text-slate-400"
                    }`}
                  >
                    {recipe.enableTools
                      ? ui("允许工具", "Tools on", "允許工具", "도구 허용", "ツールを許可")
                      : ui("禁用工具", "Tools off", "禁用工具", "도구 끄기", "ツールを無効化")}
                  </span>
                  {visibleTags.map((tag) => (
                    <span
                      key={`${recipe.id}:${tag}`}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-slate-300"
                    >
                      {tag}
                    </span>
                  ))}
                  {hiddenTagCount ? (
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] uppercase tracking-[0.14em] text-slate-500">
                      +{hiddenTagCount}
                    </span>
                  ) : null}
                </div>
                <p className="ui-safe-break mt-3 line-clamp-2 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-[11px] leading-5 text-slate-300">
                  {recipe.input ||
                    (ui("仅含参数。应用后请填写问题。", "Controls-only recipe. Add prompt text after applying.", "僅含參數。應用後請填寫問題。", "매개변수만 있습니다. 적용 후 질문을 입력하세요.", "パラメータのみです。適用後に質問を入力してください。"))}
                </p>
                {recipe.source === "user" ? (
                  <button
                    type="button"
                    onClick={() => { if (window.confirm(isEn ? `Delete “${recipe.label}”? This cannot be undone.` : `删除方案“${recipe.label}”？删除后无法恢复。`)) onDelete(recipe.id); }}
                    className="mt-3 rounded-full border border-rose-400/25 bg-rose-400/10 px-3 py-1.5 text-[11px] font-semibold text-rose-100 transition hover:bg-rose-400/20"
                  >
                    {ui("删除方案", "Delete saved setup", "刪除方案", "설정 삭제", "設定を削除")}
                  </button>
                ) : null}
              </article>
            );
          })}
        </div>

        <div className="rounded-[22px] border border-white/10 bg-slate-950/65 p-4">
          <p className="text-[10px] uppercase tracking-[0.22em] text-slate-500">
            {ui("保存当前配置", "Save current setup", "儲存當前設定", "현재 설정 저장", "現在の設定を保存")}
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {isEn
              ? `Save the visible prompt, system frame, ${selectedTargetCount} selected lane(s), and locked controls for later replay.`
              : `保存问题、系统提示词、${selectedTargetCount} 个模型和共用参数。导出前请检查敏感内容。`}
          </p>
          <div className="mt-4 space-y-3">
            <input
              value={draftLabel}
              onChange={(event) => onDraftLabelChange(event.target.value)}
              placeholder={ui("方案名称", "Recipe name", "方案名稱", "설정 이름", "設定名")}
              className="w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500"
            />
            <textarea
              value={draftDescription}
              onChange={(event) => onDraftDescriptionChange(event.target.value)}
              rows={3}
              placeholder={ui("简短说明", "Short description", "簡短說明", "간단한 설명", "短い説明")}
              className="w-full rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-slate-500"
            />
            <button
              type="button"
              onClick={onSaveCurrent}
              disabled={!draftLabel.trim() || pending}
              className="w-full rounded-2xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-sm font-semibold text-emerald-100 transition hover:bg-emerald-400/20 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/[0.04] disabled:text-slate-400"
            >
              {pending
                ? ui("保存中...", "Saving...", "儲存中…", "저장 중…", "保存中…")
                : ui("保存方案", "Save setup", "儲存方案", "설정 저장", "設定を保存")}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
