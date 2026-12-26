"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useState } from "react";
import { CatalogSearch, ConversationIcon, type ModelScope } from "@/components/agent/ConversationControls";
import { getLocalizedTargetDescription } from "@/lib/i18n";
import type { AppLocale } from "@/lib/i18n";
import type {
  AgentConnectionCheckResponse,
  AgentTarget,
} from "@/lib/agent/types";
import {
  formatTargetModelVersion,
  getHealthBadge,
  getLoadRiskBadge,
} from "./runtime-formatters";

type TargetCatalogPanelLabels = {
  targets: string;
  model: string;
  local: string;
  remote: string;
  healthHealthy: string;
  healthWarning: string;
  healthDegraded: string;
  healthUnknown: string;
};

type TargetCatalogPanelProps = {
  locale: AppLocale;
  targets: AgentTarget[];
  selectedTargetId: string;
  connectionChecksByTargetId: Record<string, AgentConnectionCheckResponse>;
  scanTargetsPending: boolean;
  scanTargetsMessage: string;
  scanTargetsMessageTone: "success" | "error";
  labels: TargetCatalogPanelLabels;
  onScanTargets: () => void | Promise<void>;
  onSelectTarget: (targetId: string) => void;
};

export function TargetCatalogPanel({
  locale,
  targets,
  selectedTargetId,
  connectionChecksByTargetId,
  scanTargetsPending,
  scanTargetsMessage,
  scanTargetsMessageTone,
  labels,
  onScanTargets,
  onSelectTarget,
}: TargetCatalogPanelProps) {
  const ui = useInterfaceText();
  const [search, setSearch] = useState("");
  const [scope, setScope] = useState<ModelScope>("all");
  const query = search.trim().toLowerCase();
  const english = locale.startsWith("en");
  const filtered = targets.filter((target) =>
    (scope === "all" || target.execution === scope) &&
    [target.label, target.providerLabel, target.id, target.modelDefault].some((value) =>
      value?.toLowerCase().includes(query),
    ),
  );
  const selected = targets.find((target) => target.id === selectedTargetId);
  return (
    <section className="cc-stack cc-targets">
      <CatalogSearch english={english} search={search} targets={targets} scope={scope}
        onSearch={setSearch} onScope={setScope} />
      {scanTargetsMessage && (
        <p role="status" className="cc-notice" data-tone={scanTargetsMessageTone === "error" ? "warning" : "success"}>
          {scanTargetsMessage}
        </p>
      )}
      {selected && !filtered.includes(selected) && (
        <button type="button" className="cc-filter-reset" onClick={() => { setScope("all"); setSearch(""); }}>
          {ui("显示当前模型", "Show current model", "顯示當前模型", "현재 모델 표시", "現在のモデルを表示")} <ConversationIcon name="close" size={14} />
        </button>
      )}
      <div className="cc-model-list">
        {filtered.map((target) => {
          const active = target.id === selectedTargetId;
          const check = connectionChecksByTargetId[target.id];
          const health = getHealthBadge(check || null).label;
          const loadRisk = getLoadRiskBadge(target, locale);
          return (
            <button
              key={target.id}
              type="button"
              className="cc-model"
              aria-pressed={active}
              data-selected={active}
              title={getLocalizedTargetDescription(locale, target.id, target.description)}
              onClick={() => { onSelectTarget(target.id); setSearch(""); }}
            >
              <span className="cc-model-info">
                <strong>{target.label}</strong>
                <small>
                  {target.providerLabel}
                  {check && (health === "healthy" ? " · " + labels.healthHealthy
                    : health === "warning" ? " · " + labels.healthWarning
                    : health === "degraded" ? " · " + labels.healthDegraded : " · " + labels.healthUnknown)}
                </small>
                {loadRisk && <small className={"cc-risk " + loadRisk.className}>{loadRisk.label}</small>}
              </span>
              <span className="cc-tag">
                {active && <ConversationIcon name="check" size={14} />}
                {target.execution === "local" ? labels.local : labels.remote}
              </span>
            </button>
          );
        })}
        {!filtered.length && (
          <div className="cc-empty" role="status"><ConversationIcon name="search" size={21}/>
            {targets.length ? (
              <>{ui("没有匹配的模型。", "No matching models.", "沒有匹配的模型。", "일치하는 모델이 없습니다.", "該当するモデルがありません。")}
                <button type="button" className="cc-link" onClick={() => { setSearch(""); setScope("all"); }}>{ui("查看全部", "Show all", "檢視全部", "모두 보기", "すべて表示")}</button>
              </>
            ) : (ui("暂无模型。请扫描或添加模型。", "No models. Scan or add one to start.", "暫無模型。請掃描或添加模型。", "모델이 없습니다. 검색하거나 추가하세요.", "モデルがありません。スキャンまたは追加してください。"))}
          </div>
        )}
      </div>
      <div className="cc-row">
        <button type="button" className="cc-link" aria-busy={scanTargetsPending} onClick={() => void onScanTargets()} disabled={scanTargetsPending}>
          <ConversationIcon name="refresh" />
          {scanTargetsPending ? ui("扫描中…", "Scanning…", "掃描中…", "검색 중…", "スキャン中…") : ui("扫描模型", "Scan", "掃描模型", "모델 검색", "モデルをスキャン")}
        </button>
        <a className="cc-link" href="/models">{ui("管理模型", "Manage", "管理模型", "모델 관리", "モデル管理")} <ConversationIcon name="open" size={14} /></a>
      </div>
      {selected && (
        <details className="cc-disclosure">
          <summary>{ui("模型信息", "Model details", "模型資訊", "모델 정보", "モデル情報")}</summary>
          <small className="cc-model-code">
            {labels.model} · {formatTargetModelVersion(selected.modelDefault, selected.thinkingModelDefault)}
          </small>
          <p>{getLocalizedTargetDescription(locale, selected.id, selected.description)}</p>
          {selected.execution === "local" && selected.loadGuardrailSummary && <p>{selected.loadGuardrailSummary}</p>}
        </details>
      )}
    </section>
  );
}
