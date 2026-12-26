import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import { CatalogSearch, ConversationIcon, type ModelScope } from "@/components/agent/ConversationControls";
import { UpgradeCandidateLink } from "@/features/benchmark/UpgradeCandidateLink";
import { getLocalizedTargetDescription, normalizeLocale } from "@/lib/i18n";
import type { AgentTarget } from "@/lib/agent/types";

export type CompareLaneMatrixProps = {
  locale: string;
  copy: Record<string, string>;
  targets: AgentTarget[];
  selectedTargetId: string;
  compareTargetIds: string[];
  compareContextValidated: string;
  maxCompareLanes: number;
  onToggleCompareTarget: (targetId: string) => void;
};

export function CompareLaneMatrix({
  locale,
  copy,
  targets,
  selectedTargetId,
  compareTargetIds,
  compareContextValidated,
  maxCompareLanes,
  onToggleCompareTarget,
}: CompareLaneMatrixProps) {
  const ui = useInterfaceText();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<ModelScope>("all");
  const english = locale.startsWith("en");
  const query = search.trim().toLowerCase();
  const filtered = targets.filter(
    (target) =>
      (scope === "all" || target.execution === scope) &&
      [target.label, target.providerLabel, target.id, target.modelDefault].some((item) =>
        item?.toLowerCase().includes(query),
      ),
  );
  const selected = targets.filter((target) => compareTargetIds.includes(target.id));
  const atLimit = selected.length >= maxCompareLanes;
  const local = selected.filter((target) => target.execution === "local");

  return (
    <section className="cc-matrix cc-card">
      <div className="cc-row">
        <h2>
          <ConversationIcon name="models" size={18} />
          {ui("选择模型", "Choose models", "選擇模型", "모델 선택", "モデルを選択")}
        </h2>
        <small role="status" className="cc-counter">
          {ui("已选", "Selected", "已選", "선택됨", "選択済み")} {selected.length} / {maxCompareLanes}
        </small>
      </div>
      <CatalogSearch
        english={english}
        search={search}
        targets={targets}
        scope={scope}
        onSearch={setSearch}
        onScope={setScope}
      />
      {selected.some((target) => !filtered.includes(target)) && (
        <button
          type="button"
          className="cc-filter-reset"
          onClick={() => {
            setScope("all");
            setSearch("");
          }}
        >
          {ui("有已选模型被筛除，查看全部", "Some selected models are hidden. Show all", "有已選模型被篩除，檢視全部", "필터로 숨겨진 모델이 있습니다. 모두 보기", "選択したモデルの一部が非表示です。すべて表示")}
          <ConversationIcon name="close" size={14} />
        </button>
      )}
      <div className="cc-candidates">
        <div className="cc-model-list" tabIndex={0} role="group" aria-label={ui("对比模型", "Comparison models", "對比模型", "모델 비교", "モデルを比較")}>
          {filtered.map((target) => {
            const checked = compareTargetIds.includes(target.id);
            const pinned = target.id === selectedTargetId;
            const context =
              target.recommendedContext === "Server-side" && !english
                ? ui("服务端设置", "Server-side", "伺服器端設定", "서버 설정", "サーバー設定")
                : target.recommendedContext;
            return (
              <label
                key={target.id}
                className="cc-model"
                data-selected={checked}
                title={getLocalizedTargetDescription(normalizeLocale(locale), target.id, target.description)}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  aria-label={target.label}
                  disabled={pinned || (!checked && atLimit)}
                  onChange={() => onToggleCompareTarget(target.id)}
                />
                <span className="cc-model-info">
                  <strong>{target.label}</strong>
                  <small>
                    {target.providerLabel} · {context}
                  </small>
                </span>
                <span className="cc-tag">
                  {pinned && <ConversationIcon name="lock" size={13} />}
                  {pinned && (ui("固定 · ", "Pinned · ", "固定 · ", "고정 · ", "固定 · "))}
                  {target.execution === "local" ? copy.local : copy.remote}
                </span>
              </label>
            );
          })}
          {!filtered.length && (
            <p className="cc-empty" role="status">
              <ConversationIcon name="search" size={21} />
              {targets.length ? (
                <>
                  {ui("没有匹配的模型。", "No matching models.", "沒有匹配的模型。", "일치하는 모델이 없습니다.", "該当するモデルがありません。")}
                  <button
                    type="button"
                    className="cc-link"
                    onClick={() => {
                      setSearch("");
                      setScope("all");
                    }}
                  >
                    {ui("查看全部", "Show all", "檢視全部", "모두 보기", "すべて表示")}
                  </button>
                </>
              ) : english ? (
                "No models found."
              ) : (
                "暂无可选模型。"
              )}
            </p>
          )}
        </div>
      </div>
      {atLimit && (
        <small>{ui("已达上限。取消勾选后可更换模型。", "Uncheck a model to choose another.", "已達上限。取消勾選後可更換模型。", "한도에 도달했습니다. 선택을 해제하고 다른 모델을 선택하세요.", "上限です。選択を解除して別のモデルを選んでください。")}</small>
      )}
      {local.some((target) => target.runtimeOwnership !== "user-managed") && (
        <small className="cc-context-hint">{compareContextValidated}</small>
      )}
      <div className="cc-links cc-handoffs">
        <a className="cc-link" href="/models">
          {ui("管理模型", "Manage models", "管理模型", "모델 관리", "モデル管理")} <ConversationIcon name="open" size={14} />
        </a>
        {local.map((target) => (
          <span key={target.id}>
            {local.length > 1 && <small>{target.label}</small>}
            <UpgradeCandidateLink from="compare" target={target} english={english} />
          </span>
        ))}
      </div>
    </section>
  );
}
