"use client";

import { DiagnosticNotice } from "./DiagnosticNotice";
import { diagnosticLabel } from "./diagnostic-labels";

import { useLocale } from "@/components/layout/LocaleProvider";
import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  checks: Record<string, boolean>;
  summary: {
    hubRepository: string | null;
    hubResolvedRevision: string | null;
    hubFiles: number;
    verifiedHubChecksums: number;
    rehearsal: { receipts: Record<string, string> } | null;
  };
  blockers: string[];
  error?: string;
};

export function ModelSupplyChainOperationsPanel() {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const state = diagnosticLabel(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (rehearse = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/models/supply-chain-operations", {
        method: rehearse ? "POST" : "GET",
        headers: rehearse ? { "content-type": "application/json" } : undefined,
        body: rehearse ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) throw new Error(body.error || "Model supply-chain evidence could not be loaded.");
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Model supply-chain evidence failed.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const passed = Object.values(payload?.checks || {}).filter(Boolean).length;
  const total = Object.keys(payload?.checks || {}).length;
  return (
    <section className="border border-sky-300/20 bg-slate-950/55 px-5 py-5 shadow-[0_20px_70px_rgba(2,6,23,0.24)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-sky-300">
            {ui("文件与存储", "Files and storage", "檔案與儲存", "파일과 저장소", "ファイルとストレージ")}
          </p>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {ui(
              "模型下载与迁移检查",
              "Download and migration checks",
              "模型下載與移轉檢查",
              "모델 다운로드 및 이전 확인",
              "モデルのダウンロードと移行の確認",
            )}
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-slate-400">
            {ui(
              "本地演练检查文件管理和恢复流程。模型来源、版本与校验值需实际下载后另行核验。",
              "The rehearsal checks local files and recovery. Source, version and checksums require a verified download.",
              "本機演練檢查檔案管理與復原流程。模型來源、版本與驗證值需實際下載後另行核對。",
              "로컬 연습은 파일 관리와 복구를 검사합니다. 출처, 버전과 해시는 실제 다운로드 후 따로 확인하세요.",
              "ローカルでファイル管理と復旧を確認します。取得元、バージョン、ハッシュは実際のダウンロード後に別途確認してください。",
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void load(true)}
          className="border border-sky-300/30 bg-sky-400/10 px-4 py-2 text-sm font-semibold text-sky-100 disabled:opacity-50"
        >
          {pending ? state("checking") : ui("运行本地演练", "Run local rehearsal", "執行本機演練", "로컬 연습 시작", "ローカルで試行")}
        </button>
      </div>
      {error && <DiagnosticNotice detail={error} />}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
          <p className="text-[10px] uppercase text-slate-500">{ui("本机", "Local", "本機", "로컬", "ローカル")}</p>
          <p className="mt-1 text-sm font-semibold text-white">{state(payload?.localStatus || "hold")}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
          <p className="text-[10px] uppercase text-slate-500">
            {ui("下载来源", "Download source", "下載來源", "다운로드 출처", "取得元")}
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{payload?.summary.hubRepository || "—"}</p>
        </div>
        <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
          <p className="text-[10px] uppercase text-slate-500">{ui("文件", "Files", "檔案", "파일", "ファイル")} / SHA-256</p>
          <p className="mt-1 text-sm font-semibold text-white">
            {payload ? `${payload.summary.verifiedHubChecksums}/${payload.summary.hubFiles}` : "--"}
          </p>
        </div>
        <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3">
          <p className="text-[10px] uppercase text-slate-500">{ui("检查项", "Checks", "檢查項目", "검사 항목", "確認項目")}</p>
          <p className="mt-1 text-sm font-semibold text-white">{payload ? `${passed}/${total}` : "--"}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-5">
        {Object.entries(payload?.checks || {}).map(([label, value]) => (
          <div
            key={label}
            className={`border p-2 text-xs ${value ? "border-emerald-300/20 bg-emerald-300/5 text-emerald-100" : "border-amber-300/20 bg-amber-300/5 text-amber-100"}`}
          >
            <span>{state(value ? "pass" : "hold")}</span>
            <p className="mt-1 break-words text-slate-300">{state(label)}</p>
          </div>
        ))}
      </div>
      {payload?.blockers.length ? (
        <details className="mt-3 text-xs leading-5 text-amber-200">
          <summary className="cursor-pointer">
            {ui("原始诊断", "Raw diagnostics", "原始診斷", "원문 진단", "診断の原文")} · {payload.blockers.length}
          </summary>
          {payload.blockers.map((blocker) => (
            <p className="mt-1 break-words" key={blocker}>
              {blocker}
            </p>
          ))}
        </details>
      ) : null}
    </section>
  );
}
