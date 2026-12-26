"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type {
  ExperimentEvent,
  ExperimentEventKind,
  ExperimentEventStatus,
  ExperimentRetentionPolicy,
  ExperimentRetentionResult,
} from "@/features/experiments/contracts";
import { resolveExperimentLinkHref } from "@/features/experiments/navigation";

type ExperimentTimelinePanelProps = {
  locale: string;
  showRetention?: boolean;
};

type TimelineResponse = {
  ok?: boolean;
  error?: string;
  events?: ExperimentEvent[];
};

type KindFilter = "all" | ExperimentEventKind;
type StatusFilter = "all" | "active" | "success" | "failed";

const KIND_FILTERS: KindFilter[] = [
  "all",
  "session",
  "compare",
  "benchmark",
  "finetune",
  "retrieval",
  "model",
  "provider",
];
const STATUS_FILTERS: StatusFilter[] = ["all", "active", "success", "failed"];

const EVENT_STATUS: Record<ExperimentEventStatus, string> = {
  started: "已开始", completed: "已完成", saved: "已保存",
  failed: "失败", cancelled: "已取消", conflict: "冲突",
};

function formatDateTime(value?: string) {
  if (!value) return "--";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function statusMatchesFilter(
  status: ExperimentEventStatus,
  filter: StatusFilter,
) {
  if (filter === "all") return true;
  if (filter === "active") return status === "started";
  if (filter === "success") return status === "completed" || status === "saved";
  return status === "failed" || status === "cancelled" || status === "conflict";
}

function statusTone(status: ExperimentEventStatus) {
  if (status === "completed" || status === "saved") {
    return "bg-emerald-400/10 text-emerald-100";
  }
  if (status === "failed" || status === "conflict") {
    return "bg-rose-400/10 text-rose-100";
  }
  if (status === "started") return "bg-cyan-400/10 text-cyan-100";
  return "bg-amber-400/10 text-amber-100";
}

function metadataChips(metadata?: ExperimentEvent["metadata"]) {
  if (!metadata) return [] as string[];
  const preferred = [
    "source",
    "sourceType",
    "adapterName",
    "datasetLabel",
    "benchmarkMode",
    "suiteId",
    "suiteLabel",
    "profileBatchScope",
    "targetCount",
    "laneCount",
    "okLanes",
    "sampleCount",
    "totalSteps",
    "runId",
  ];
  const chips: string[] = [];
  for (const key of preferred) {
    const value = metadata[key];
    if (value === undefined || value === null || value === "") continue;
    chips.push(`${key}: ${String(value)}`);
  }
  for (const [key, value] of Object.entries(metadata)) {
    if (chips.length >= 8) break;
    if (preferred.includes(key)) continue;
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "string" && value.length > 80) continue;
    chips.push(`${key}: ${String(value)}`);
  }
  return chips.slice(0, 8);
}

export function ExperimentTimelinePanel({
  locale,
  showRetention = false,
}: ExperimentTimelinePanelProps) {
  const text = useMemo(() => {
    if (locale.startsWith("en")) {
      return {
        loadError: "Could not refresh records. Check the connection and retry.",
        noRecords: "Run a comparison or evaluation to see its history here.",
        clearFilters: "Clear filters",
        title: "Recent activity",
        subtitle:
          "Filters apply to the latest 120 entries.",
        refresh: "Refresh",
        loading: "Loading...",
        empty: "No timeline events match the current filters.",
        all: "All",
        active: "Active",
        success: "Success",
        failed: "Needs review",
        session: "Session",
        compare: "Compare",
        benchmark: "Benchmark",
        finetune: "Fine-tune",
        retrieval: "Retrieval",
        model: "Models",
        provider: "Provider",
        targets: "Targets",
        metadata: "Run metadata",
        artifacts: "Artifacts",
        links: "Cross-links",
        retention: "Retention policy",
        applyRetention: "Apply retention",
        maxEvents: "Recent event cap",
        maxAgeDays: "Max age (days)",
        preserveFailures: "Preserve failures",
        preserveArtifacts: "Preserve artifact events",
        retentionFailed: "Retention update failed.",
      };
    }
    return {
      loadError: "刷新失败，请检查连接后重试。",
      noRecords: "暂无记录。完成对比或评测后，可在这里查看结果。",
      clearFilters: "清除筛选",
      title: "最近活动",
      subtitle:
        "筛选范围为最近 120 条记录。",
      refresh: "刷新",
      loading: "加载中...",
      empty: "没有符合条件的记录。",
      all: "全部",
      active: "运行中",
      success: "成功",
      failed: "需处理",
      session: "会话",
      compare: "对比",
      benchmark: "评测",
      finetune: "微调",
      retrieval: "检索",
      model: "模型",
      provider: "服务商",
      targets: "模型",
      metadata: "运行参数",
      artifacts: "输出文件",
      links: "关联任务",
      retention: "记录保留与清理",
      applyRetention: "清理记录",
      maxEvents: "最多保留条数",
      maxAgeDays: "最长保留天数",
      preserveFailures: "保留失败及冲突记录",
      preserveArtifacts: "保留关联文件的记录",
      retentionFailed: "清理失败，请刷新后重试。",
    };
  }, [locale]);

  const en = locale.startsWith("en");
  const [loadFailed, setLoadFailed] = useState(false);
  const [events, setEvents] = useState<ExperimentEvent[]>([]);
  const [pending, setPending] = useState(true);
  const [kindFilter, setKindFilter] = useState<KindFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [retentionPending, setRetentionPending] = useState(false);
  const [retentionError, setRetentionError] = useState("");
  const [retentionResult, setRetentionResult] =
    useState<ExperimentRetentionResult | null>(null);
  const [retentionPolicy, setRetentionPolicy] = useState<ExperimentRetentionPolicy>({
    maxEvents: 500,
    maxAgeDays: 90,
    preserveFailures: true,
    preserveArtifacts: true,
  });

  const loadTimeline = useCallback(async () => {
    setPending(true);
    try {
      const response = await fetch("/api/experiments?limit=120", {
        cache: "no-store",
      });
      const payload = (await response.json()) as TimelineResponse;
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load timeline.");
      }
      setEvents(payload.events || []);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setPending(false);
    }
  }, []);

  const applyRetention = useCallback(async () => {
    const { maxAgeDays, maxEvents } = retentionPolicy;
    const confirmation = en
      ? `Remove unprotected entries older than ${maxAgeDays} days or beyond the latest ${maxEvents}? This affects all entries, including those outside these filters, and cannot be undone.`
      : `清理超过 ${maxAgeDays} 天或超出最近 ${maxEvents} 条的未保护记录？此操作影响所有记录，包括筛选范围外的记录，且无法撤销。`;
    if (!window.confirm(confirmation)) return;
    setRetentionResult(null);
    setRetentionPending(true);
    setRetentionError("");
    try {
      const response = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "apply-retention", policy: retentionPolicy }),
      });
      const payload = (await response.json()) as {
        error?: string;
        retention?: ExperimentRetentionResult;
      };
      if (!response.ok || !payload.retention) {
        throw new Error(payload.error || "Retention failed.");
      }
      setRetentionResult(payload.retention);
      await loadTimeline();
    } catch (error) {
      setRetentionError(
        error instanceof Error ? error.message : text.retentionFailed,
      );
    } finally {
      setRetentionPending(false);
    }
  }, [en, loadTimeline, retentionPolicy, text.retentionFailed]);

  useEffect(() => {
    void loadTimeline();
    const timer = window.setInterval(() => {
      void loadTimeline();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [loadTimeline]);

  const filteredEvents = useMemo(
    () =>
      events.filter((event) => {
        const kindOk = kindFilter === "all" || event.kind === kindFilter;
        return kindOk && statusMatchesFilter(event.status, statusFilter);
      }),
    [events, kindFilter, statusFilter],
  );

  const kindLabel = useCallback(
    (kind: KindFilter) => {
      if (kind === "all") return text.all;
      return text[kind];
    },
    [text],
  );

  const statusLabel = useCallback(
    (status: StatusFilter) => {
      if (status === "all") return text.all;
      return text[status];
    },
    [text],
  );

  return (
    <div className="rounded-3xl border border-white/10 bg-slate-950/70 p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-white">{text.title}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            {text.subtitle}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void loadTimeline()}
          className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/10"
        >
          {pending && !events.length ? text.loading : text.refresh}
        </button>
      </div>

      <div className="mt-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label={en ? "Type" : "类型"} className="flex flex-wrap gap-2">
          {KIND_FILTERS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kindFilter === kind}
              onClick={() => setKindFilter(kind)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                kindFilter === kind
                  ? "border-cyan-300/40 bg-cyan-400/15 text-cyan-50"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {kindLabel(kind)}
            </button>
          ))}
        </div>
        <div role="group" aria-label={en ? "Status" : "状态"} className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                statusFilter === status
                  ? "border-violet-300/40 bg-violet-400/15 text-violet-50"
                  : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
              }`}
            >
              {statusLabel(status)}
            </button>
          ))}
        </div>
      </div>

      {showRetention ? (
        <details className="mt-4 border-y border-white/10 py-3">
          <summary className="cursor-pointer text-sm text-slate-300">{text.retention}</summary>
          <form className="mt-3" onSubmit={(event) => { event.preventDefault(); void applyRetention(); }}>
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-amber-200">
                {en ? "Applies to all records, regardless of filters." : "清理范围包括筛选以外的记录。"}
              </p>
              {retentionResult ? (
                <p className="mt-2 text-xs text-slate-400">
                  {retentionResult.beforeCount} → {retentionResult.afterCount} · {retentionResult.removedCount} {en ? "removed" : "条已清理"} · {retentionResult.protectedCount} {en ? "protected" : "条受保护"}
                </p>
              ) : null}
              {retentionError ? (
                <p className="mt-2 text-xs text-rose-200">{retentionError}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-400">
                <span className="mb-1 block">{text.maxEvents}</span>
                <input type="number" min={50} max={5000} value={retentionPolicy.maxEvents} onChange={(event) => setRetentionPolicy((current) => ({ ...current, maxEvents: Number(event.target.value) }))} className="w-28 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-slate-100" />
              </label>
              <label className="text-xs text-slate-400">
                <span className="mb-1 block">{text.maxAgeDays}</span>
                <input type="number" min={7} max={730} value={retentionPolicy.maxAgeDays} onChange={(event) => setRetentionPolicy((current) => ({ ...current, maxAgeDays: Number(event.target.value) }))} className="w-28 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-slate-100" />
              </label>
              <label className="flex items-center gap-2 pb-2 text-xs text-slate-300"><input type="checkbox" checked={retentionPolicy.preserveFailures} onChange={(event) => setRetentionPolicy((current) => ({ ...current, preserveFailures: event.target.checked }))} />{text.preserveFailures}</label>
              <label className="flex items-center gap-2 pb-2 text-xs text-slate-300"><input type="checkbox" checked={retentionPolicy.preserveArtifacts} onChange={(event) => setRetentionPolicy((current) => ({ ...current, preserveArtifacts: event.target.checked }))} />{text.preserveArtifacts}</label>
              <button type="submit" disabled={retentionPending} className="rounded-xl border border-amber-300/20 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-50 hover:bg-amber-400/20 disabled:cursor-wait disabled:opacity-60">
                {retentionPending ? text.loading : text.applyRetention}
              </button>
            </div>
          </div>
          </form>
        </details>
      ) : null}

      {loadFailed && <p role="alert" className="mt-3 text-sm text-amber-200">{text.loadError} {events.length > 0 && (en ? "Showing previous results." : "下方为上次加载的记录。")}</p>}
      <div className="mt-5 grid gap-3 xl:grid-cols-2">
        {filteredEvents.length ? (
          filteredEvents.map((event) => {
            const chips = metadataChips(event.metadata);
            return (
              <div
                key={event.id}
                className="min-w-0 break-words rounded-xl border border-white/10 bg-black/20 px-4 py-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.22em] text-slate-300">
                      {text[event.kind]}
                    </span>
                    <span
                      className={`rounded-full px-2 py-1 text-[10px] uppercase tracking-[0.18em] ${statusTone(
                        event.status,
                      )}`}
                    >
                      {en ? event.status : EVENT_STATUS[event.status]}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {formatDateTime(event.at)}
                  </p>
                </div>
                <p className="mt-3 text-sm font-semibold text-white">
                  {event.title}
                </p>
                <p className="mt-2 text-xs leading-6 text-slate-300">
                  {event.summary}
                </p>
                {event.targetIds?.length ? (
                  <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.14em] text-slate-400">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5">
                      {text.targets}: {event.targetIds.length}
                    </span>
                    {event.targetIds.slice(0, 3).map((targetId) => (
                      <span
                        key={targetId}
                        className="max-w-[220px] truncate rounded-full border border-white/10 bg-white/5 px-2 py-0.5"
                      >
                        {targetId}
                      </span>
                    ))}
                  </div>
                ) : null}
                {chips.length ? (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-slate-400">{text.metadata}</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {chips.map((chip) => (
                        <span
                          key={chip}
                          className="max-w-full truncate rounded-full border border-white/10 bg-black/20 px-2 py-1 text-[10px] text-slate-300"
                        >
                          {chip}
                        </span>
                      ))}
                    </div>
                  </details>
                ) : null}
                {event.artifacts?.length ? (
                  <div className="mt-3 rounded-2xl border border-cyan-300/10 bg-cyan-400/[0.035] p-3">
                    <p className="text-[10px] uppercase tracking-[0.22em] text-cyan-200/70">
                      {text.artifacts} · {event.artifacts.length}
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {event.artifacts.slice(0, 4).map((artifact, index) => {
                        const label = `${artifact.role} · ${artifact.label}`;
                        return artifact.kind === "api" || artifact.kind === "url" ? (
                          <a
                            key={`${artifact.uri}:${index}`}
                            href={artifact.uri}
                            target={artifact.kind === "url" ? "_blank" : undefined}
                            rel={artifact.kind === "url" ? "noreferrer" : undefined}
                            className="block truncate text-[11px] text-cyan-100 transition hover:text-white"
                            title={artifact.uri}
                          >
                            {label}
                          </a>
                        ) : (
                          <p
                            key={`${artifact.uri}:${index}`}
                            className="truncate text-[11px] text-slate-300"
                            title={artifact.uri}
                          >
                            {label}
                          </p>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                {event.links?.length ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {event.links.slice(0, 6).map((link) => {
                      const href = resolveExperimentLinkHref(link);
                      const label = `${link.relation} · ${link.entityType} · ${link.label || link.id}`;
                      return href ? (
                        <Link key={`${link.relation}:${link.entityType}:${link.id}`} href={href} className="max-w-full truncate rounded-full border border-violet-300/15 bg-violet-400/[0.06] px-2 py-1 text-[10px] text-violet-100 transition hover:bg-violet-400/15" title={link.id}>
                          {label}
                        </Link>
                      ) : (
                        <span key={`${link.relation}:${link.entityType}:${link.id}`} className="max-w-full truncate rounded-full border border-violet-300/15 bg-violet-400/[0.06] px-2 py-1 text-[10px] text-violet-100" title={link.id}>{label}</span>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })
        ) : !loadFailed ? (
          <div className="col-span-full py-5 text-center text-sm text-slate-400">
            <p>{events.length ? text.empty : pending ? text.loading : text.noRecords}</p>
            {!!events.length && (
              <button type="button" className="mt-2 text-cyan-200 underline" onClick={() => { setKindFilter("all"); setStatusFilter("all"); }}>
                {text.clearFilters}
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
