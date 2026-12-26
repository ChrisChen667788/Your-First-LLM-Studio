"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";
import type { AdminCompatibilitySunsetEvidence } from "@/features/admin/compatibility-sunset";
import type { AdminCompatibilityUsageSummary } from "@/features/admin/compatibility-usage";
import type { AdminCompatibilityDeletionManifest } from "@/features/admin/compatibility-deletion-manifest";
import type { AdminCompatibilityDeletionSignoffSummary } from "@/features/admin/compatibility-deletion-signoff";

type AdminCompatibilitySunsetPanelProps = {
  locale: string;
  usage?: AdminCompatibilityUsageSummary;
  sunset?: AdminCompatibilitySunsetEvidence;
  deletionManifest?: AdminCompatibilityDeletionManifest;
  archivePending?: boolean;
  archiveMessage?: string;
  onArchiveHistoricalUsage?: () => void | Promise<void>;
};

export function AdminCompatibilitySunsetPanel({
  locale,
  usage,
  sunset,
  deletionManifest,
  archivePending = false,
  archiveMessage = "",
  onArchiveHistoricalUsage,
}: AdminCompatibilitySunsetPanelProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  const runtimeHits =
    sunset?.totals.runtimeHitCount ??
    usage?.routes.reduce(
      (sum, route) => sum + (route.runtimeHitCount ?? route.hitCount),
      0,
    ) ??
    0;
  const smokeHits =
    sunset?.totals.smokeHitCount ??
    usage?.routes.reduce((sum, route) => sum + (route.smokeHitCount ?? 0), 0) ??
    0;
  const legacyUnclassifiedHits =
    sunset?.totals.legacyUnclassifiedHitCount ??
    usage?.legacyUnclassifiedHits ??
    0;
  const coverageLabel = sunset
    ? `${sunset.totals.coveredSmokeRouteCount}/${sunset.totals.requiredSmokeRouteCount}`
    : "--";
  const canArchiveHistorical =
    legacyUnclassifiedHits > 0 && runtimeHits === 0 && Boolean(onArchiveHistoricalUsage);
  const [signoffs, setSignoffs] =
    useState<AdminCompatibilityDeletionSignoffSummary | null>(null);
  const [operatorId, setOperatorId] = useState("");
  const [signoffReason, setSignoffReason] = useState("");
  const [signoffPending, setSignoffPending] = useState(false);
  const [signoffMessage, setSignoffMessage] = useState("");
  const canSignOff =
    deletionManifest?.status === "ready" &&
    operatorId.trim().length >= 3 &&
    signoffReason.trim().length >= 12;

  useEffect(() => {
    void fetch("/api/admin/compatibility-usage", { cache: "no-store" })
      .then(async (response) => {
        const payload = (await response.json()) as {
          deletionSignoffs?: AdminCompatibilityDeletionSignoffSummary;
        };
        if (response.ok && payload.deletionSignoffs) {
          setSignoffs(payload.deletionSignoffs);
        }
      })
      .catch(() => undefined);
  }, [deletionManifest?.generatedAt]);

  async function handleSignOff() {
    setSignoffPending(true);
    setSignoffMessage("");
    try {
      const response = await fetch("/api/admin/compatibility-usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sign-off-deletion",
          operatorId,
          reason: signoffReason,
        }),
      });
      const payload = (await response.json()) as {
        summary?: AdminCompatibilityDeletionSignoffSummary;
        error?: string;
      };
      if (!response.ok || !payload.summary) {
        throw new Error(payload.error || "Compatibility deletion sign-off failed.");
      }
      setSignoffs(payload.summary);
      setSignoffReason("");
      setSignoffMessage(ui("删除清单已确认。", "Deletion manifest acknowledged.", "刪除清單已確認。", "삭제 목록을 확인했습니다.", "削除一覧を確認しました。"));
    } catch (error) {
      setSignoffMessage(error instanceof Error ? error.message : "Compatibility deletion sign-off failed.");
    } finally {
      setSignoffPending(false);
    }
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 px-4 py-3">
      <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
        <div>
          <p className="text-sm text-slate-300">
            {ui("旧版管理接口", "Legacy admin APIs", "舊版管理接口", "이전 관리 API", "旧管理 API")}
          </p>
          <p className="mt-1 text-xs leading-6 text-slate-500">
            {ui("分别统计兼容接口测试和实际请求，检查移除条件。", "Review test traffic and real requests separately before retiring an API.", "分別統計兼容接口測試和實際請求，檢查移除條件。", "이전 API를 제거하기 전에 테스트와 실제 요청을 따로 확인하세요.", "旧 API の廃止前にテストと実リクエストを分けて確認します。")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px]">
          <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">
            {ui("实际请求", "Live", "實際請求", "실제 요청", "実リクエスト")} {runtimeHits}
          </span>
          <span className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-2.5 py-1 text-emerald-100">
            smoke {smokeHits}
          </span>
          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">
            legacy {legacyUnclassifiedHits}
          </span>
          <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-violet-100">
            headers {coverageLabel}
          </span>
          <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2.5 py-1 text-amber-100">
            {sunset?.deletionReadiness || "scheduled"}
          </span>
          {deletionManifest ? (
            <span className="rounded-full border border-rose-300/20 bg-rose-400/10 px-2.5 py-1 text-rose-100">
              delete {deletionManifest.totals.deleteReadyCount}/
              {deletionManifest.totals.wrapperFileCount}
            </span>
          ) : null}
          {deletionManifest ? (
            <span className={`rounded-full border px-2.5 py-1 ${deletionManifest.preSunsetStatus === "ready" ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : "border-amber-300/20 bg-amber-300/10 text-amber-100"}`}>
              rehearsal {deletionManifest.totals.preSunsetReadyCount}/
              {deletionManifest.totals.wrapperFileCount}
            </span>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
        <div className="text-[11px] leading-5 text-slate-500">
          {sunset?.historicalArchives.archiveCount ? (
            <span>
              {ui("归档", "Archive", "歸檔", "보관", "アーカイブ")}{" "}
              {sunset.historicalArchives.archiveCount} ·{" "}
              {sunset.historicalArchives.archivedLegacyUnclassifiedHits}{" "}
              {ui("条历史记录", "historical hits", "條歷程記錄", "건의 이전 기록", "件の履歴")}
              {sunset.historicalArchives.latestArchiveAt
                ? ` · ${new Date(sunset.historicalArchives.latestArchiveAt).toLocaleString()}`
                : ""}
            </span>
          ) : (
            <span>
              {ui("尚无旧接口归档。", "No archived requests yet.", "尚無舊接口歸檔。", "아직 보관한 요청이 없습니다.", "アーカイブされたリクエストはありません。")}
            </span>
          )}
          {archiveMessage ? (
            <span className="ml-2 text-cyan-100">{archiveMessage}</span>
          ) : null}
        </div>
        <button
          type="button"
          disabled={!canArchiveHistorical || archivePending}
          onClick={() => void onArchiveHistoricalUsage?.()}
          className="rounded-full border border-cyan-300/25 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition enabled:hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {archivePending
            ? ui("正在归档…", "Archiving…", "正在歸檔…", "보관 중…", "アーカイブ中…")
            : ui("归档并清理历史记录", "Archive and clear history", "歸檔並清理歷程記錄", "보관 후 기록 지우기", "履歴をアーカイブして消去")}
        </button>
      </div>
      {sunset ? (
        <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2 text-[11px] leading-5 text-slate-400">
          <span>
            sunset {sunset.sunsetAt.slice(0, 10)} ·{" "}
            {sunset.daysUntilSunset > 0
              ? `${sunset.daysUntilSunset} ${ui("天后到期", "days until expiry", "天後到期", "일 후 만료", "日後に期限切れ")}`
              : ui("已到停用日期", "Retirement date reached", "已到停用日期", "사용 종료일 도달", "廃止日を過ぎました")}
          </span>
          {sunset.blockers.length ? (
            <span className="ml-2 text-amber-100">
              {sunset.blockers.length} {ui("项待处理", "blockers", "項待處理", "건 처리 필요", "件要対応")}
            </span>
          ) : (
            <span className="ml-2 text-emerald-100">
              {ui("可归档删除记录", "Ready to archive the deletion record", "可歸檔刪除記錄", "삭제 기록 보관 가능", "削除記録をアーカイブできます")}
            </span>
          )}
        </div>
      ) : null}
      <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-slate-200">
              {ui("确认删除", "Confirm deletion", "確認刪除", "삭제 확인", "削除の確認")}
            </p>
            <p className="mt-1 text-[11px] leading-5 text-slate-500">
              {deletionManifest?.status === "ready"
                ? (ui("确认人的身份会与当前清单的摘要一同保存。", "The operator identity will be saved with the current manifest hash.", "確認人的身份會與當前清單的摘要一同儲存。", "확인자와 현재 목록 해시를 함께 저장합니다.", "確認者を現在の一覧ハッシュとともに保存します。"))
                : (ui("请先完成删除清单。", "Complete the deletion manifest first.", "請先完成刪除清單。", "삭제 목록을 먼저 작성하세요.", "先に削除一覧を完成してください。"))}
            </p>
          </div>
          <span className={`rounded-full border px-2.5 py-1 text-[11px] ${signoffs?.currentCount ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : "border-amber-300/20 bg-amber-400/10 text-amber-100"}`}>
            {signoffs?.currentCount || 0} current · {signoffs?.staleCount || 0} stale
          </span>
        </div>
        <div className="mt-3 grid gap-2 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)_auto]">
          <input value={operatorId} onChange={(event) => setOperatorId(event.target.value)} placeholder={ui("确认人", "Operator", "確認人", "확인자", "確認者")} disabled={deletionManifest?.status !== "ready"} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 disabled:opacity-45" />
          <input value={signoffReason} onChange={(event) => setSignoffReason(event.target.value)} placeholder={ui("确认原因（至少 12 个字符）", "Reason (at least 12 characters)", "確認原因（至少 12 個字元）", "확인 사유(12자 이상)", "確認理由（12 文字以上）")} disabled={deletionManifest?.status !== "ready"} className="min-w-0 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 disabled:opacity-45" />
          <button type="button" disabled={!canSignOff || signoffPending} onClick={() => void handleSignOff()} className="rounded-xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-2 text-xs font-semibold text-emerald-100 disabled:cursor-not-allowed disabled:opacity-45">
            {signoffPending ? (ui("正在确认…", "Confirming…", "正在確認…", "확인 중…", "確認中…")) : (ui("确认清单", "Confirm manifest", "確認清單", "목록 확인", "一覧を確認"))}
          </button>
        </div>
        {signoffMessage ? <p className="mt-2 text-[11px] text-cyan-100">{signoffMessage}</p> : null}
        <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
          <a href="/api/admin/compatibility-usage/rehearsal/export?format=json" className="rounded-lg border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">Rehearsal JSON</a>
          <a href="/api/admin/compatibility-usage/rehearsal/export?format=md" className="rounded-lg border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">Rehearsal Markdown</a>
          <a href="/api/admin/compatibility-usage/signoffs/export?format=json" className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">JSON</a>
          <a href="/api/admin/compatibility-usage/signoffs/export?format=md" className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-slate-300">Markdown</a>
        </div>
        {signoffs?.signoffs[0] ? (
          <p className="mt-2 truncate font-mono text-[10px] text-slate-600">
            {signoffs.signoffs[0].operatorId} · {signoffs.signoffs[0].manifestDigest}
          </p>
        ) : null}
      </div>
      <div className="mt-3 grid gap-2">
        {sunset?.routes.length ? (
          sunset.routes.map((route) => {
            const deletion = deletionManifest?.routes.find(
              (entry) => entry.legacyPath === route.legacyPath,
            );
            return (
              <article
              key={`admin-compat-sunset:${route.legacyPath}`}
              className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 text-xs text-slate-400"
            >
              <div className="flex flex-col gap-2 xl:flex-row xl:items-start xl:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.18em] text-slate-300">
                      {route.methods.join("/")}
                    </span>
                    <span className="font-mono text-slate-200">
                      {route.legacyPath}
                    </span>
                  </div>
                  <p className="mt-2 truncate font-mono text-slate-500">
                    {ui("替代路径", "Replacement path", "替代路徑", "대체 경로", "代替パス")}: {route.canonicalPath}
                  </p>
                  {deletion ? (
                    <p className="mt-1 truncate font-mono text-[11px] text-slate-600">
                      {deletion.wrapperFile} → {deletion.canonicalFile}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-1 ${
                      route.headerSmokeCovered
                        ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                        : "border-amber-300/20 bg-amber-300/10 text-amber-100"
                    }`}
                  >
                    smoke {route.smokeCoveredMethods.length}/
                    {route.smokeMethods.length || 0}
                  </span>
                  <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">
                    runtime {route.runtimeHitCount}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-400">
                    legacy {route.legacyUnclassifiedHitCount}
                  </span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-slate-400">
                    {route.latestSeenAt
                      ? new Date(route.latestSeenAt).toLocaleString()
                      : ui("未命中", "No hits", "未命中", "요청 없음", "該当なし")}
                  </span>
                  {deletion ? (
                    <span
                      className={`rounded-full border px-2.5 py-1 ${
                        deletion.decision === "delete-ready"
                          ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                          : deletion.decision === "already-removed"
                            ? "border-cyan-300/20 bg-cyan-400/10 text-cyan-100"
                            : "border-amber-300/20 bg-amber-300/10 text-amber-100"
                      }`}
                    >
                      {deletion.decision}
                    </span>
                  ) : null}
                </div>
              </div>
              {deletion?.blockers.length ? (
                <p className="mt-2 text-[11px] leading-5 text-amber-100">
                  {deletion.blockers.join(" · ")}
                </p>
              ) : null}
            </article>
            );
          })
        ) : usage?.routes.length ? (
          usage.routes.slice(0, 5).map((route) => (
            <article
              key={`admin-compat:${route.key}`}
              className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3 text-xs text-slate-400"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-slate-200">
                  {route.method} {route.legacyPath}
                </span>
                <span className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">
                  {route.hitCount} hit{route.hitCount === 1 ? "" : "s"}
                </span>
              </div>
            </article>
          ))
        ) : (
          <p className="rounded-2xl border border-emerald-300/20 bg-emerald-400/10 px-3 py-3 text-xs leading-6 text-emerald-100">
            {ui("尚未收到旧版管理接口请求。", "No requests to legacy admin APIs yet.", "尚未收到舊版管理接口請求。", "이전 관리 API 요청이 없습니다.", "旧管理 API へのリクエストはありません。")}
          </p>
        )}
      </div>
    </div>
  );
}
