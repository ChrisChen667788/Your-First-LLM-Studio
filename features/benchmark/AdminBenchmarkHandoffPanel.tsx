"use client";

import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import Link from "next/link";
import type { AgentBenchmarkProgress } from "@/lib/agent/types";

type AdminBenchmarkHandoffPanelProps = {
  locale: AppLocale;
  progress: AgentBenchmarkProgress | null;
  latestRunId?: string | null;
  latestGeneratedAt?: string | null;
  historyCount: number;
  releaseEvidenceCount: number;
};

function formatDateTime(locale: AppLocale, value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(locale) : "—";
}

function statusTone(status?: AgentBenchmarkProgress["status"]) {
  if (status === "completed") {
    return "border-emerald-300/20 bg-emerald-400/10 text-emerald-100";
  }
  if (status === "failed" || status === "abandoned") {
    return "border-rose-300/20 bg-rose-400/10 text-rose-100";
  }
  if (status === "running" || status === "pending") {
    return "border-cyan-300/20 bg-cyan-400/10 text-cyan-100";
  }
  return "border-white/10 bg-white/5 text-slate-300";
}

export function AdminBenchmarkHandoffPanel({
  locale,
  progress,
  latestRunId,
  latestGeneratedAt,
  historyCount,
  releaseEvidenceCount,
}: AdminBenchmarkHandoffPanelProps) {
  const t = interfaceText(locale);
  const statusLabels: Record<AgentBenchmarkProgress["status"], string> = {
    running: t("运行中", "Running", "執行中", "실행 중", "実行中"),
    pending: t("等待运行", "Pending", "等待執行", "대기 중", "待機中"),
    completed: t("已完成", "Completed", "已完成", "완료", "完了"),
    failed: t("失败", "Failed", "失敗", "실패", "失敗"),
    stopped: t("已停止", "Stopped", "已停止", "중지됨", "停止済み"),
    abandoned: t("已中断", "Interrupted", "已中斷", "중단됨", "中断"),
  };
  const active = progress?.status === "running" || progress?.status === "pending";
  const completedSamples = progress?.completedSamples ?? 0;
  const totalSamples = progress?.totalSamples ?? 0;
  const progressPercent = totalSamples > 0
    ? Math.min(100, Math.round((completedSamples / totalSamples) * 100))
    : 0;
  const runId = progress?.runId || latestRunId;
  const progressLabel = t("评测进度", "Evaluation progress", "評測進度", "평가 진행률", "評価の進捗");
  return (
    <section className="rounded-2xl border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-white">
              {t("评测监控", "Evaluation monitor", "評測監控", "평가 모니터링", "評価の監視")}
            </h2>
            <span role="status" className={`rounded-lg border px-2 py-0.5 text-xs font-medium ${statusTone(progress?.status)}`}>
              {progress ? statusLabels[progress.status] : t("空闲", "Idle", "閒置", "대기", "待機")}
            </span>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            {t("在这里查看运行状态、回归记录和发布依据。前往模型评测配置任务、开始评测或查看结果。",
              "Check run health, regression history and release evidence here. Use Benchmarks to configure, start or review evaluations.",
              "在這裡檢視執行狀態、回歸記錄與發布依據。前往模型評測設定任務、開始評測或檢視結果。",
              "실행 상태, 회귀 기록, 출시 근거를 확인하세요. 벤치마크에서 평가를 설정하고 시작하거나 결과를 검토할 수 있습니다.",
              "実行状況、回帰テストの履歴とリリースの根拠を確認できます。ベンチマークで評価を設定、開始し、結果を確認します。")}
          </p>
        </div>
        <Link href="/benchmarks" className="inline-flex min-h-10 items-center rounded-lg border border-cyan-200/25 bg-cyan-400/15 px-4 py-2 text-sm font-semibold text-cyan-50 transition hover:border-cyan-200/40 hover:bg-cyan-400/25">
          {t("打开模型评测", "Open Benchmarks", "開啟模型評測", "벤치마크 열기", "ベンチマークを開く")}
        </Link>
      </div>
      <dl className="mt-4 grid gap-2 text-xs text-slate-300 sm:grid-cols-3">
        <div className="min-w-0 rounded-xl border border-white/10 p-3">
          <dt className="text-slate-400">{active
            ? t("当前运行", "Current run", "目前執行", "현재 실행", "現在の実行")
            : t("最近运行", "Latest run", "最近執行", "최근 실행", "直近の実行")}</dt>
          <dd className="mt-2 space-y-1.5 tabular-nums">
            <p dir="auto" className="font-mono text-slate-100 [overflow-wrap:anywhere]">{runId || "—"}</p>
            {active ? <>
              <progress aria-label={progressLabel} className="block h-1.5 w-full" value={totalSamples > 0 ? completedSamples : undefined} max={totalSamples || 1} />
              {totalSamples > 0 && <p>{completedSamples}/{totalSamples} · {progressPercent}%</p>}
            </> : <p>{formatDateTime(locale, progress?.updatedAt || latestGeneratedAt)}</p>}
          </dd>
        </div>
        <div className="rounded-xl border border-white/10 p-3">
          <dt className="text-slate-400">{t("回归历史", "Regression history", "回歸歷程", "회귀 기록", "回帰テストの履歴")}</dt>
          <dd className="mt-2 text-xl font-semibold tabular-nums text-white">{historyCount.toLocaleString(locale)}</dd>
          <dd className="mt-1">{t("用于趋势监控的运行记录", "Runs retained for monitoring", "用於趨勢監控的執行記錄", "추세 확인을 위해 보관한 기록", "傾向の確認用に保存した実行記録")}</dd>
        </div>
        <div className="rounded-xl border border-white/10 p-3">
          <dt className="text-slate-400">{t("发布依据", "Release evidence", "發布依據", "출시 근거", "リリースの根拠")}</dt>
          <dd className="mt-2 text-xl font-semibold tabular-nums text-white">{releaseEvidenceCount.toLocaleString(locale)}</dd>
          <dd className="mt-1">{t("已固定的评测记录", "Pinned evaluations", "已固定的評測記錄", "고정한 평가 기록", "固定した評価記録")}</dd>
        </div>
      </dl>
    </section>
  );
}
