"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import { ProviderOpsReleaseProbeCard } from "./ProviderOpsReleaseProbeCard";
import type {
  ProviderOpsEvidenceSnapshotStoreSummary,
  ProviderOpsEvidenceSummary,
} from "./contracts";

type ProviderOpsTargetOption = {
  targetId: string;
  targetLabel: string;
  providerLabel: string;
};

type ProviderOpsEvidencePanelProps = {
  locale: string;
  initialSummary: ProviderOpsEvidenceSummary;
  targets: ProviderOpsTargetOption[];
  onRefresh?: () => void | Promise<void>;
};

type ProviderOpsEvidenceApiResponse = {
  ok?: boolean;
  error?: string;
  summary?: ProviderOpsEvidenceSummary;
  snapshots?: ProviderOpsEvidenceSnapshotStoreSummary;
  store?: ProviderOpsEvidenceSnapshotStoreSummary;
  snapshot?: {
    id: string;
    label: string;
  };
  probe?: {
    targetLabel?: string;
    stages?: Array<{ ok?: boolean }>;
  };
  retention?: {
    removedCount: number;
    protectedCount: number;
  };
  verification?: {
    repairedCount: number;
    store: ProviderOpsEvidenceSnapshotStoreSummary;
  };
};

function formatUsd(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return value < 0.01 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`;
}

export function ProviderOpsEvidencePanel({
  locale,
  initialSummary,
  targets,
  onRefresh,
}: ProviderOpsEvidencePanelProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  const integrity = (value: string) => {
    if (value === "verified") return ui("已验证", "Verified", "已驗證", "확인됨", "検証済み");
    if (value === "missing") return ui("缺失", "Missing", "缺失", "누락", "欠落");
    if (value === "invalid") return ui("无效", "Invalid", "無效", "유효하지 않음", "無効");
    return ui("待检查", "Needs review", "待檢查", "검토 필요", "要確認");
  };
  const [summary, setSummary] = useState(initialSummary);
  const [snapshots, setSnapshots] =
    useState<ProviderOpsEvidenceSnapshotStoreSummary | null>(null);
  const [pendingAction, setPendingAction] = useState("");
  const [message, setMessage] = useState("");
  const [messageTone, setMessageTone] = useState<"success" | "error">("success");

  const loadEvidence = useCallback(async () => {
    const response = await fetch(
      "/api/admin/provider-health/evidence?windowHours=24",
      { cache: "no-store" },
    );
    const payload = (await response.json()) as ProviderOpsEvidenceApiResponse;
    if (!response.ok || !payload.summary || !payload.snapshots) {
      throw new Error(payload.error || "Failed to load Provider Ops evidence.");
    }
    setSummary(payload.summary);
    setSnapshots(payload.snapshots);
  }, []);

  useEffect(() => {
    setSummary(initialSummary);
  }, [initialSummary]);

  useEffect(() => {
    void loadEvidence().catch((error) => {
      setMessage(error instanceof Error ? error.message : "Failed to load Provider Ops evidence.");
      setMessageTone("error");
    });
  }, [loadEvidence]);

  const runAction = useCallback(
    async (actionKey: string, body: Record<string, unknown>) => {
      setPendingAction(actionKey);
      setMessage("");
      try {
        const response = await fetch("/api/admin/provider-health/evidence", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const payload = (await response.json()) as ProviderOpsEvidenceApiResponse;
        if (payload.summary) setSummary(payload.summary);
        if (payload.snapshots) setSnapshots(payload.snapshots);
        if (payload.store) setSnapshots(payload.store);
        if (!response.ok || payload.ok === false) {
          throw new Error(payload.error || "Provider evidence action failed.");
        }
        await loadEvidence();
        await onRefresh?.();
        setMessageTone("success");
        return payload;
      } catch (error) {
        setMessageTone("error");
        throw error;
      } finally {
        setPendingAction("");
      }
    },
    [loadEvidence, onRefresh],
  );

  async function handleProbe(targetId: string) {
    try {
      const payload = await runAction(`probe:${targetId}`, {
        action: "run-release-probe",
        targetId,
      });
      const stageCount = payload.probe?.stages?.length || 0;
      const healthyStages =
        payload.probe?.stages?.filter((stage) => stage.ok).length || 0;
      setMessage(
        `${payload.probe?.targetLabel || targetId} · ${ui("检查通过", "Check passed", "檢查通過", "검사 통과", "確認済み")} (${healthyStages}/${stageCount})`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Provider release probe failed.");
    }
  }

  async function handleCaptureSnapshot() {
    try {
      const payload = await runAction("capture", {
        action: "capture-snapshot",
        label: `Provider Ops manual snapshot ${new Date().toISOString()}`,
        reason: "Captured from the Admin Provider Ops evidence panel.",
        pinned: false,
        windowHours: 24,
      });
      setMessage(
        [ui("快照已保存", "Snapshot saved", "快照已儲存", "스냅샷 저장됨", "スナップショットを保存しました"), payload.snapshot?.label].filter(Boolean).join(" · "),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Snapshot capture failed.");
    }
  }

  async function handlePin(id: string, pinned: boolean) {
    try {
      await runAction(`pin:${id}`, {
        action: "set-snapshot-pinned",
        id,
        pinned,
      });
      setMessage(
        pinned ? ui("已固定快照", "Snapshot pinned", "已固定快照", "스냅샷 고정됨", "固定しました") : ui("已取消固定", "Snapshot unpinned", "已取消固定", "고정 해제됨", "固定を解除しました"),
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Snapshot update failed.");
    }
  }

  async function handleDelete(id: string) {
    try {
      await runAction(`delete:${id}`, {
        action: "delete-snapshot",
        id,
      });
      setMessage(ui("快照已删除。", "Snapshot deleted.", "快照已刪除。", "스냅샷이 삭제되었습니다.", "スナップショットを削除しました。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Snapshot deletion failed.");
    }
  }

  async function handleRetention() {
    try {
      const payload = await runAction("retention", {
        action: "apply-retention",
        retention: {
          maxSnapshots: 50,
          maxAgeDays: 90,
          preservePinned: true,
        },
      });
      setMessage(
        `${ui("已移除", "Removed", "已移除", "삭제", "削除済み")} ${payload.retention?.removedCount || 0} · ${ui("固定保留", "Pinned and kept", "固定保留", "고정 유지", "固定を維持")} ${payload.retention?.protectedCount || 0}`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Retention failed.");
    }
  }

  async function handleVerifyIntegrity() {
    try {
      const payload = await runAction("verify", {
        action: "verify-snapshot-integrity",
      });
      setMessage(
        `${ui("有效", "Verified", "有效", "확인됨", "有効")} ${payload.verification?.store.integrity.verifiedCount || 0} · ${ui("已补签", "Digests added", "已補簽", "해시 추가", "ハッシュ追加")} ${payload.verification?.repairedCount || 0}`,
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Integrity verification failed.");
    }
  }

  return (
    <div className="mt-3 grid gap-3">
      <section className="rounded-3xl border border-emerald-300/15 bg-emerald-300/10 p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.08em] text-emerald-200">
              {ui("服务检查记录", "Service checks", "服務檢查記錄", "서비스 검사 기록", "サービスの確認記録")}
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              {ui("对照日常请求与发布前检查，保存需要复查的记录。", "Compare regular requests with release checks and save records for review.", "對照日常請求與發布前檢查，儲存需要復查的記錄。", "일반 요청과 출시 전 검사를 비교하고 검토할 기록을 저장하세요.", "通常のリクエストとリリース前の確認を比較し、見直す記録を保存します。")}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 xl:min-w-[520px]">
            {[
              [ui("正常", "Healthy", "正常", "정상", "正常"), `${summary.totals.healthyCount}/${summary.totals.providerCount}`],
              [ui("对话成功率", "Chat success rate", "對話成功率", "대화 성공률", "会話の成功率"), summary.totals.totalRequests ? `${summary.totals.successRatePct}%` : "—"],
              [ui("发布检查", "Release checks", "發布檢查", "출시 검사", "リリース確認"), `${summary.releaseProbe.successCount}/${summary.releaseProbe.totalCount}`],
              [ui("成本", "Cost", "成本", "비용", "費用"), formatUsd(summary.totals.estimatedCostUsd)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-2">
                <p className="text-[10px] uppercase tracking-[0.08em] text-slate-500">{label}</p>
                <p className="mt-1 text-sm font-semibold text-white">{value}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-slate-300">
          <span>{ui("请求", "Requests", "請求", "요청", "リクエスト")} · {summary.totals.totalRequests.toLocaleString(locale)}</span>
          <span>{ui("无流量", "No traffic", "無流量", "요청 없음", "通信なし")} · {summary.totals.noTrafficCount}</span>
          <span>{ui("需处理", "Needs attention", "需處理", "조치 필요", "要対応")} · {summary.totals.actionRequiredCount}</span>
          <span>{ui("需观察", "Watch", "需觀察", "관찰 필요", "要観察")} · {summary.totals.watchCount}</span>
        </div>
        <details className="mt-3 break-words border-t border-white/10 pt-2 text-xs leading-5 text-slate-400">
          <summary className="cursor-pointer">{ui("查看原始检查记录与风险", "Original check records and risks", "檢視原始檢查記錄與風險", "원본 검사 기록 및 위험 보기", "確認記録とリスクの原文を表示")}</summary>
          {summary.releaseNoteDraft.map((line, index) => <p key={index} className="mt-1">{line}</p>)}
          {summary.topRisks.map((risk, index) => <p key={index} className="mt-1 text-amber-100">{risk}</p>)}
        </details>
      </section>

      <ProviderOpsReleaseProbeCard
        locale={locale}
        summary={summary}
        targets={targets}
        pendingTargetId={pendingAction.startsWith("probe:") ? pendingAction.slice(6) : ""}
        message=""
        messageTone={messageTone}
        onRun={handleProbe}
      />

      <section className="rounded-2xl border border-white/10 bg-slate-950/55 p-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-300">
              {ui("检查快照", "Check snapshots", "檢查快照", "검사 스냅샷", "確認スナップショット")}
            </p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              {ui("仅可固定合格快照。自动清理时会保留已固定的快照。", "Only eligible snapshots can be pinned. Cleanup keeps pinned snapshots.", "僅可固定合格快照。自動清理時會保留已固定的快照。", "적합한 스냅샷만 고정할 수 있으며 정리 시에도 보존합니다.", "条件を満たすもののみ固定できます。固定した記録は整理時も残ります。")}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            <button type="button" disabled={Boolean(pendingAction)} onClick={() => void handleCaptureSnapshot()} className="rounded-xl border border-cyan-300/20 bg-cyan-400/10 px-3 py-2 text-cyan-100 disabled:opacity-50">
              {ui("保存快照", "Save snapshot", "儲存快照", "스냅샷 저장", "スナップショットを保存")}
            </button>
            <button type="button" disabled={Boolean(pendingAction)} onClick={() => void handleRetention()} className="rounded-xl border border-amber-300/20 bg-amber-400/10 px-3 py-2 text-amber-100 disabled:opacity-50">
              {ui("按策略清理", "Apply retention policy", "按策略清理", "보관 정책 적용", "保持設定を適用")}
            </button>
            <button type="button" disabled={Boolean(pendingAction)} onClick={() => void handleVerifyIntegrity()} className="rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-emerald-100 disabled:opacity-50">
              {ui("核对完整性", "Check integrity", "核對完整性", "무결성 확인", "整合性を確認")}
            </button>
            <a href="/api/admin/provider-health/evidence/export?format=json" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-slate-200">JSON</a>
            <a href="/api/admin/provider-health/evidence/export?format=md" className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-slate-200">Markdown</a>
          </div>
        </div>
        {snapshots?.snapshots.length ? (
          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            <span className={`rounded-full border px-2.5 py-1 ${snapshots.integrity.status === "verified" ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : "border-amber-300/20 bg-amber-400/10 text-amber-100"}`}>
              SHA-256 {integrity(snapshots.integrity.status)}
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-400">
              {integrity("verified")} {snapshots.integrity.verifiedCount} · {integrity("missing")} {snapshots.integrity.missingCount} · {integrity("invalid")} {snapshots.integrity.invalidCount}
            </span>
          </div>
        ) : null}
        <div className="mt-3 grid gap-2">
          {snapshots?.snapshots.length ? (
            snapshots.snapshots.slice(0, 8).map((snapshot) => (
              <article key={snapshot.id} className="rounded-2xl border border-white/10 bg-black/20 px-3 py-3 text-xs">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-white">{snapshot.label}</p>
                    <p className="mt-1 text-[11px] text-slate-500">{new Date(snapshot.createdAt).toLocaleString(locale)}</p>
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                      <span className={`rounded-full border px-2 py-0.5 ${snapshot.qualifiesAsFreshEvidence ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : "border-amber-300/20 bg-amber-400/10 text-amber-100"}`}>
                        {snapshot.qualifiesAsFreshEvidence ? (ui("合格", "Eligible", "合格", "적합", "適合")) : (ui("未达标", "Ineligible", "未達標", "미달", "未達"))}
                      </span>
                      {snapshot.pinned ? <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2 py-0.5 text-cyan-100">{ui("已固定", "Pinned", "已固定", "고정됨", "固定済み")}</span> : null}
                      <span className={`rounded-full border px-2 py-0.5 ${snapshot.integrity.status === "verified" ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : snapshot.integrity.status === "invalid" ? "border-rose-300/20 bg-rose-400/10 text-rose-100" : "border-amber-300/20 bg-amber-400/10 text-amber-100"}`}>
                        SHA-256 {integrity(snapshot.integrity.status)}
                      </span>
                      <span className="text-slate-400">{ui("对话", "Chat", "對話", "대화", "会話")} {snapshot.summary.totals.successCount}/{snapshot.summary.totals.totalRequests}</span>
                      <span className="text-slate-400">{ui("检查", "Checks", "檢查", "검사", "確認")} {snapshot.summary.releaseProbe.successCount}/{snapshot.summary.releaseProbe.totalCount}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button type="button" disabled={Boolean(pendingAction) || (!snapshot.pinned && !snapshot.qualifiesAsFreshEvidence)} onClick={() => void handlePin(snapshot.id, !snapshot.pinned)} className="rounded-lg border border-cyan-300/20 px-2.5 py-1.5 text-cyan-100 disabled:opacity-40">
                      {snapshot.pinned ? (ui("取消固定", "Unpin", "取消固定", "고정 해제", "固定を解除")) : (ui("固定", "Pin", "固定", "고정", "固定"))}
                    </button>
                    <button type="button" disabled={Boolean(pendingAction) || snapshot.pinned} onClick={() => void handleDelete(snapshot.id)} className="rounded-lg border border-rose-300/20 px-2.5 py-1.5 text-rose-100 disabled:opacity-40">
                      {ui("删除", "Delete", "刪除", "삭제", "削除")}
                    </button>
                  </div>
                </div>
              </article>
            ))
          ) : (
            <p className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-xs text-slate-500">
              {ui("尚未保存服务快照。", "No service snapshots saved.", "尚未儲存服務快照。", "저장된 서비스 스냅샷이 없습니다.", "サービスのスナップショットは未保存です。")}
            </p>
          )}
        </div>
        {message && !pendingAction.startsWith("probe:") ? (
          messageTone === "error" ? (
            <div role="alert" className="mt-2 rounded-lg border border-rose-300/20 p-3 text-xs leading-5 text-rose-200">
              {ui("操作未完成。请核对服务状态和权限，确认记录后再试。","Action incomplete. Check service status, permissions and current records before retrying.","操作未完成。請核對服務狀態、權限與記錄後再試。","작업이 완료되지 않았습니다. 서비스, 권한과 기록을 확인하고 다시 시도하세요.","操作が完了しませんでした。サービス、権限と記録を確認してから再試行してください。")}
              <details><summary className="cursor-pointer">{ui("原始信息","Original message","原始資訊","원본 메시지","元のメッセージ")}</summary><p className="break-words">{message}</p></details>
            </div>
          ) : <p className="mt-2 text-xs text-cyan-100" role="status">{message}</p>
        ) : null}
      </section>
    </div>
  );
}
