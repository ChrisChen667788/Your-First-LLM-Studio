"use client";

import styles from "./Reports.module.css";
import { metricLabel, exportFormat, proofSummary } from "@/features/finetune/report-copy";
import { trainingStatus } from "@/features/finetune/training-status";
import { useTrainingText } from "@/features/finetune/use-training-text";
import { useMemo, useState } from "react";
import type {
  AgentFineTuneAdapterExportPlan,
  AgentFineTuneAdapterVariantDiff,
  AgentFineTuneSummary,
} from "@/lib/agent/types";

type LifecycleStatusFilter =
  "all" | "ready" | "checkpointing" | "incomplete" | "attached";
type LifecycleDiffFilter =
  "all" | AgentFineTuneAdapterVariantDiff["conclusion"];
type LifecycleExportFilter =
  "all" | AgentFineTuneAdapterExportPlan["exportFormat"];

export function FineTuneLifecycleRegistry({
  lifecycle,
  text,
  formatDateTime,
}: {
  lifecycle: AgentFineTuneSummary["lifecycle"];
  text: Record<string, string>;
  formatDateTime: (value?: string) => string;
}) {
  const t = useTrainingText();
  const [lifecycleStatusFilter, setLifecycleStatusFilter] =
    useState<LifecycleStatusFilter>("all");
  const [lifecycleDiffFilter, setLifecycleDiffFilter] =
    useState<LifecycleDiffFilter>("all");
  const [lifecycleExportFilter, setLifecycleExportFilter] =
    useState<LifecycleExportFilter>("all");
  const [selectedLifecycleVariantId, setSelectedLifecycleVariantId] = useState<
    string | null
  >(null);

  const lifecycleExportPlansByAdapterId = useMemo(() => {
    const grouped = new Map<string, AgentFineTuneAdapterExportPlan[]>();
    (lifecycle?.exportPlans || []).forEach((plan) => {
      const current = grouped.get(plan.adapterId) || [];
      current.push(plan);
      grouped.set(plan.adapterId, current);
    });
    return grouped;
  }, [lifecycle?.exportPlans]);
  const lifecycleExportFormatOptions = useMemo(
    () =>
      Array.from(
        new Set(
          (lifecycle?.exportPlans || []).map((plan) => plan.exportFormat),
        ),
      ).sort(),
    [lifecycle?.exportPlans],
  );
  const lifecycleStatusOptions: Array<{
    id: LifecycleStatusFilter;
    label: string;
  }> = [
    { id: "all", label: text.lifecycleStatusAll },
    { id: "ready", label: text.lifecycleStatusReady },
    { id: "checkpointing", label: text.lifecycleStatusCheckpointing },
    { id: "incomplete", label: text.lifecycleStatusIncomplete },
    { id: "attached", label: text.lifecycleStatusAttached },
  ];
  const lifecycleDiffOptions: Array<{
    id: LifecycleDiffFilter;
    label: string;
  }> = [
    { id: "all", label: text.lifecycleDiffAll },
    { id: "improved", label: text.lifecycleDiffImproved },
    { id: "regressed", label: text.lifecycleDiffRegressed },
    { id: "stable", label: text.lifecycleDiffStable },
    { id: "mixed", label: text.lifecycleDiffMixed },
    { id: "insufficient-data", label: text.lifecycleDiffInsufficient },
  ];
  const filteredLifecycleVariants = useMemo(
    () =>
      (lifecycle?.variants || []).filter((variant) => {
        const statusMatches =
          lifecycleStatusFilter === "all"
            ? true
            : lifecycleStatusFilter === "attached"
              ? Boolean(variant.attachedTargetId)
              : variant.status === lifecycleStatusFilter;
        const diffMatches =
          lifecycleDiffFilter === "all"
            ? true
            : variant.diff.conclusion === lifecycleDiffFilter;
        const exportMatches =
          lifecycleExportFilter === "all"
            ? true
            : (
                lifecycleExportPlansByAdapterId.get(variant.adapterId) || []
              ).some((plan) => plan.exportFormat === lifecycleExportFilter);
        return statusMatches && diffMatches && exportMatches;
      }),
    [
      lifecycle?.variants,
      lifecycleDiffFilter,
      lifecycleExportFilter,
      lifecycleExportPlansByAdapterId,
      lifecycleStatusFilter,
    ],
  );
  const selectedLifecycleVariant =
    filteredLifecycleVariants.find(
      (variant) => variant.id === selectedLifecycleVariantId,
    ) ||
    filteredLifecycleVariants[0] ||
    null;
  const selectedLifecycleExportPlans = selectedLifecycleVariant
    ? lifecycleExportPlansByAdapterId.get(selectedLifecycleVariant.adapterId) ||
      []
    : [];
  const selectedLifecycleRollbackProofs = selectedLifecycleVariant
    ? (lifecycle?.rollbackProofs || []).filter(
        (proof) => proof.adapterId === selectedLifecycleVariant.adapterId,
      )
    : [];
  const formatLifecycleDelta = (value?: number | null) =>
    typeof value === "number" && Number.isFinite(value)
      ? value > 0
        ? `+${value.toFixed(4).replace(/\.?0+$/, "")}`
        : value.toFixed(4).replace(/\.?0+$/, "")
      : "--";

  const selected = selectedLifecycleVariant;
  const best = selected?.bestCheckpoint;
  const diffLabel = (id: LifecycleDiffFilter) => lifecycleDiffOptions.find((item) => item.id === id)?.label ?? "—";
  const filtered = lifecycleStatusFilter !== "all" || lifecycleDiffFilter !== "all" || lifecycleExportFilter !== "all";
  if (!lifecycle?.variants.length) return <p className={styles.empty}>{text.adapterEmptyHint}</p>;

  return (
    <div className={styles.history}>
      <p>{text.lifecycleRegistryHint}</p>
      {lifecycle.registryPath && <p className={styles.path} dir="auto">{lifecycle.registryPath}</p>}
      <dl className={styles.metrics}>
        {[
          [text.lifecycleVariants, lifecycle.totals.variants],
          [text.lifecycleDiffs, lifecycle.totals.variantDiffs],
          [text.lifecycleExportPlans, lifecycle.totals.exportPlans],
          [text.lifecycleRollbackProofs, lifecycle.totals.rollbackProofs],
          [text.lifecycleActions, lifecycle.totals.lifecycleActions],
        ].map(([label, value]) => (
          <div key={label}><dt>{label}</dt><dd>{value ?? "—"}</dd></div>
        ))}
      </dl>
      {lifecycle.rollbackProofs.length > 0 && (
        <details className={styles.disclosure}>
          <summary>{text.lifecycleRollbackProofs} · {lifecycle.rollbackProofs.length}</summary>
          {lifecycle.rollbackProofs.map((proof) => (
            <p key={proof.id}>
              <bdi>{proof.adapterName}</bdi> · {trainingStatus(t, proof.status)} · {proofSummary(t, proof.summary)}
            </p>
          ))}
        </details>
      )}
      <div className={styles.filters}>
        <label>
          {t("运行状态", "Status", "執行狀態", "실행 상태", "実行状態")}
          <select value={lifecycleStatusFilter} onChange={(e) => setLifecycleStatusFilter(e.target.value as LifecycleStatusFilter)}>
            {lifecycleStatusOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>
          {text.lifecycleDiffConclusion}
          <select value={lifecycleDiffFilter} onChange={(e) => setLifecycleDiffFilter(e.target.value as LifecycleDiffFilter)}>
            {lifecycleDiffOptions.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label>
          {text.lifecycleExportFormats}
          <select value={lifecycleExportFilter} onChange={(e) => setLifecycleExportFilter(e.target.value as LifecycleExportFilter)}>
            <option value="all">{text.lifecycleExportAll}</option>
            {lifecycleExportFormatOptions.map((format) => (
              <option key={format} value={format}>{exportFormat(t, format)}</option>
            ))}
          </select>
        </label>
        <button type="button" className="mw-action" disabled={!filtered} onClick={() => {
          setLifecycleStatusFilter("all");
          setLifecycleDiffFilter("all");
          setLifecycleExportFilter("all");
        }}>
          {t("清除筛选", "Clear filters", "清除篩選", "필터 초기화", "絞り込みを解除")}
        </button>
      </div>
      <div className={styles.registry}>
        <div>
          <header className={styles.header}>
            <h3>{text.lifecycleVariantList}</h3>
            <span role="status" aria-atomic="true">
              {filteredLifecycleVariants.length} / {lifecycle.variants.length}
            </span>
          </header>
          {selected ? (
            <div className={styles.variants}>
              {filteredLifecycleVariants.map((variant) => (
                <button
                  key={variant.id}
                  type="button"
                  aria-pressed={variant.id === selected.id}
                  onClick={() => setSelectedLifecycleVariantId(variant.id)}
                >
                  <strong dir="auto">{variant.adapterName}</strong>
                  <span>
                    {trainingStatus(t, variant.status)}
                    {variant.attachedTargetId && " · " + text.lifecycleStatusAttached}
                    {" · "}{diffLabel(variant.diff.conclusion)}
                    {" · "}{text.lifecycleExportPlans} {lifecycleExportPlansByAdapterId.get(variant.adapterId)?.length ?? 0}
                  </span>
                </button>
              ))}
            </div>
          ) : <p>{text.lifecycleNoVariants}</p>}
        </div>
        {selected && (
          <section aria-label={text.lifecycleVariantDetail}>
            <header className={styles.header}>
              <h3>{text.lifecycleVariantDetail} <span dir="auto">{selected.adapterName}</span></h3>
              <span className={styles.meta}>{text.lifecycleUpdatedAt} · {formatDateTime(selected.updatedAt)}</span>
            </header>
            <p className={styles.path} dir="auto">{selected.adapterId}</p>
            <dl className={styles.metrics}>
              {[
                [text.lifecycleDiffConclusion, diffLabel(selected.diff.conclusion)],
                [text.lifecycleCheckpointDelta, formatLifecycleDelta(selected.diff.checkpointDelta)],
                [text.lifecycleMetricDelta, formatLifecycleDelta(selected.diff.bestMetricDelta)],
                [text.lifecycleExportDelta, formatLifecycleDelta(selected.diff.exportDelta)],
              ].map(([label, value]) => (
                <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
              ))}
            </dl>
            <dl className={styles.properties}>
              <dt>{text.lifecycleVariantGroup}</dt><dd><bdi>{selected.variantGroup}</bdi></dd>
              <dt>{text.lifecycleBaseTarget}</dt><dd><bdi>{selected.baseTargetLabel || selected.baseTargetId || "—"}</bdi></dd>
              <dt>{text.lifecycleBestCheckpoint}</dt>
              <dd>
                {best ? metricLabel(t, best.metric) + " @ " + best.step +
                  (typeof best.value === "number" ? " · " + Number(best.value.toFixed(4)) : "") : "—"}
              </dd>
              <dt>{text.lifecycleAttachedTarget}</dt><dd><bdi>{selected.attachedTargetId || "—"}</bdi></dd>
              <dt>{text.lifecycleExportFormats}</dt>
              <dd>
                {selectedLifecycleExportPlans.length ? selectedLifecycleExportPlans.map((plan) => (
                  <p key={plan.id}>
                    {exportFormat(t, plan.exportFormat)} · {plan.quantization === "none"
                      ? t("未量化", "Unquantized", "未量化", "양자화 안 함", "量子化なし")
                      : plan.quantization.toUpperCase()} · {trainingStatus(t, plan.status)}
                  </p>
                )) : "—"}
              </dd>
              <dt>{text.lifecycleRollbackProofCount}</dt><dd>{selectedLifecycleRollbackProofs.length}</dd>
            </dl>
          </section>
        )}
      </div>
    </div>
  );
}
