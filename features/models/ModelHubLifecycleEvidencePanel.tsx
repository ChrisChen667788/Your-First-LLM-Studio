"use client";

import { DiagnosticNotice } from "./DiagnosticNotice";
import { diagnosticLabel } from "./diagnostic-labels";

import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type PromotionEvidence = {
  status: "pass" | "hold";
  generatedAt: string;
  evidenceDigest: string;
  checks: Record<string, boolean>;
  blockers: string[];
  hubReceipt: null | {
    repository: string;
    resolvedRevision: string;
    totals: { files: number; bytes: number; verifiedChecksums: number };
    authentication: { verified: boolean };
  };
  storageReceipt: null | {
    destinationPath?: string;
    volume?: { volumeName: string; filesystem: string; protocol: string };
  };
};

function bytesLabel(value: number) {
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(2)} MB`;
  return `${Math.max(0, value)} B`;
}

export function ModelHubLifecycleEvidencePanel() {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const state = diagnosticLabel(locale);
  const [evidence, setEvidence] = useState<PromotionEvidence | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/models/promotion-evidence", { cache: "no-store" });
      const payload = await response.json() as PromotionEvidence & { error?: string };
      if (!response.ok) throw new Error(payload.error || "Model Hub evidence request failed.");
      setEvidence(payload);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Model Hub evidence request failed.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="border border-emerald-300/15 bg-slate-950/55 px-5 py-5 shadow-[0_20px_70px_rgba(2,6,23,0.24)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-emerald-300">{ui("模型文件", "Model files", "模型檔案", "모델 파일", "モデルファイル")}</p>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {ui("下载与存储核对", "Download and storage checks", "下載與儲存核對", "다운로드 및 저장소 확인", "ダウンロードとストレージの確認")}
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
            {ui("核对来源、逐文件 SHA-256 及外置盘归属清单。", "Verify source, file hashes (SHA-256) and external drive ownership.", "核對來源、逐檔案 SHA-256 及外置盤歸屬清單。", "출처, 파일별 SHA-256 및 외장 드라이브 소유권을 확인합니다.", "取得元、各ファイルの SHA-256、外部ドライブの所有情報を確認します。")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`border px-2.5 py-1 text-xs font-semibold uppercase ${evidence?.status === "pass" ? "border-emerald-300/30 bg-emerald-300/10 text-emerald-200" : "border-amber-300/30 bg-amber-300/10 text-amber-100"}`}>
            {state(loading ? "checking" : evidence?.status || "hold")}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-8 items-center justify-center border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
            title={ui("刷新记录", "Refresh records", "重新整理記錄", "기록 새로고침", "記録を更新")}
          >
            {ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
          </button>
        </div>
      </div>

      {error && <DiagnosticNotice detail={error} />}
      {evidence ? (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
              <p className="text-[10px] uppercase text-slate-500">{ui("仓库", "Repository", "儲存庫", "저장소", "リポジトリ")}</p>
              <p className="mt-1 truncate text-sm font-medium text-slate-100">{evidence.hubReceipt?.repository || "--"}</p>
            </div>
            <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
              <p className="text-[10px] uppercase text-slate-500">{ui("文件 / SHA-256", "Files / SHA-256", "檔案 / SHA-256", "파일 / SHA-256", "ファイル / SHA-256")}</p>
              <p className="mt-1 text-sm font-medium text-slate-100">
                {evidence.hubReceipt ? `${evidence.hubReceipt.totals.verifiedChecksums}/${evidence.hubReceipt.totals.files}` : "--"}
              </p>
            </div>
            <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
              <p className="text-[10px] uppercase text-slate-500">{ui("已传输", "Transferred", "已傳輸", "전송 완료", "転送済み")}</p>
              <p className="mt-1 text-sm font-medium text-slate-100">{evidence.hubReceipt ? bytesLabel(evidence.hubReceipt.totals.bytes) : "--"}</p>
            </div>
            <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
              <p className="text-[10px] uppercase text-slate-500">{ui("物理卷", "Physical volume", "實體磁碟區", "물리 볼륨", "物理ボリューム")}</p>
              <p className="mt-1 truncate text-sm font-medium text-slate-100">{evidence.storageReceipt?.volume?.volumeName || "--"}</p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {Object.entries(evidence.checks).map(([label, passed]) => (
              <span key={label} className={`border px-2 py-1 text-[11px] ${passed ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-100" : "border-amber-300/20 bg-amber-300/10 text-amber-100"}`}>
                {state(passed ? "pass" : "hold")} · {state(label)}
              </span>
            ))}
          </div>
          <p className="mt-3 break-all text-[11px] text-slate-500">SHA-256 · {evidence.evidenceDigest}</p>
        </>
      ) : null}
    </section>
  );
}
