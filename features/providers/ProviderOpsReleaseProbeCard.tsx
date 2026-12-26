"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import { preferredLocale } from "@/lib/i18n";
import { useEffect, useState } from "react";
import type { ProviderOpsEvidenceSummary } from "./contracts";

type ProviderProbeTarget = {
  targetId: string;
  targetLabel: string;
  providerLabel: string;
};

type ProviderOpsReleaseProbeCardProps = {
  locale: string;
  summary: ProviderOpsEvidenceSummary;
  targets: ProviderProbeTarget[];
  pendingTargetId?: string;
  message?: string;
  messageTone?: "success" | "error";
  onRun: (targetId: string) => void | Promise<void>;
};

function formatTimestamp(value: string | null, locale: string) {
  if (!value) return interfaceText(preferredLocale(locale, []))("暂无检查", "No checks yet", "尚無檢查", "검사 없음", "確認なし");
  return new Date(value).toLocaleString(locale);
}

export function ProviderOpsReleaseProbeCard({
  locale,
  summary,
  targets,
  pendingTargetId,
  message,
  messageTone = "success",
  onRun,
}: ProviderOpsReleaseProbeCardProps) {
  const ui = interfaceText(preferredLocale(locale, []));
  const [targetId, setTargetId] = useState(targets[0]?.targetId || "");

  useEffect(() => {
    if (targets.some((target) => target.targetId === targetId)) return;
    setTargetId(targets[0]?.targetId || "");
  }, [targetId, targets]);

  const isPending = Boolean(pendingTargetId);

  return (
    <section className="mt-3 rounded-2xl border border-cyan-300/20 bg-cyan-400/[0.07] p-3">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-cyan-100">
            {ui("发布前检查", "Pre-release check", "發布前檢查", "출시 전 검사", "リリース前の確認")}
          </p>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
            {ui("向所选远端服务请求模型列表并发送一次简短对话，可能产生费用。检查结果单独记录。", "Request a model list and send a short chat to the selected remote service. Charges may apply. Results are recorded separately.", "向所選遠端服務請求模型列表並行送一次簡短對話，可能產生費用。檢查結果單獨記錄。", "선택한 원격 서비스에서 모델 목록을 가져오고 짧은 대화를 전송합니다. 비용이 발생할 수 있습니다. 결과는 따로 기록합니다.", "選択したリモートサービスにモデル一覧を要求し、短い会話を送信します。料金が発生する場合があります。結果は別に記録します。")}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3 xl:min-w-[340px]">
          {[
            [ui("成功次数", "Successful checks", "成功次數", "성공 횟수", "成功回数"), `${summary.releaseProbe.successCount}/${summary.releaseProbe.totalCount}`],
            [ui("最近成功", "Last success", "最近成功", "최근 성공", "最終成功"), formatTimestamp(summary.releaseProbe.latestSuccessfulAt, locale)],
            [ui("失败", "Failed", "失敗", "실패", "失敗"), String(summary.releaseProbe.failureCount)],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-slate-950/70 px-2.5 py-2">
              <p className="truncate text-[10px] uppercase tracking-[0.16em] text-slate-500">{label}</p>
              <p className="mt-1 truncate text-xs font-medium text-slate-100" title={value}>{value}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <select
          aria-label={ui("检查目标", "Check target", "檢查目標", "검사 대상", "確認先")}
          value={targetId}
          disabled={!targets.length || isPending}
          onChange={(event) => setTargetId(event.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none ring-cyan-300/40 focus:ring-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {targets.length ? (
            targets.map((target) => (
              <option key={target.targetId} value={target.targetId}>
                {target.targetLabel} · {target.providerLabel}
              </option>
            ))
          ) : (
            <option value="">{ui("没有远端服务", "No remote targets", "沒有遠端服務", "원격 대상 없음", "接続先なし")}</option>
          )}
        </select>
        <button
          type="button"
          disabled={!targetId || isPending}
          onClick={() => void onRun(targetId)}
          className="panel-control min-h-10 px-3 py-2 font-semibold disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending
            ? ui("正在检查…", "Checking…", "正在檢查…", "확인 중…", "確認中…")
            : ui("开始检查", "Run check", "開始檢查", "검사 시작", "確認を開始")}
        </button>
      </div>

      {message ? (
        <p
          className={`mt-2 text-xs leading-5 ${
            messageTone === "error" ? "text-rose-200" : "text-cyan-100"
          }`}
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
