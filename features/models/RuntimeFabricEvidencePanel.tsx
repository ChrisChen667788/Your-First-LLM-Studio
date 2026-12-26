"use client";

import { DiagnosticNotice } from "./DiagnosticNotice";
import { diagnosticLabel } from "./diagnostic-labels";

import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type BackendEvidence = {
  backend: "mlx" | "ollama" | "llama.cpp";
  status: "pass" | "hold";
  realProcess: boolean;
  model: string;
  discoveredModels: number;
  runtimeVersion: string | null;
  fingerprint: string | null;
  checks: Record<string, boolean>;
  metrics: {
    chatLatencyMs: number;
    streamLatencyMs: number;
    streamChunks: number;
    promptTokens: number;
    completionTokens: number;
  };
  error: { code: string; message: string } | null;
};

type AcceptanceReceipt = {
  status: "pass" | "hold";
  generatedAt: string;
  host: {
    platformKey: string;
    memoryGb: number;
    accelerator: string;
  };
  backends: BackendEvidence[];
  adapterContract: {
    implemented: number;
    conformant: number;
    planned: number;
    operationChecks: number;
    normalizedOperationChecks: number;
  };
  compatibilityMatrix: Array<{
    backend: string;
    modelFormat: string;
    compatible: boolean;
    codes: string[];
    reasons: string[];
  }>;
  totals: {
    realBackends: number;
    passingBackends: number;
    adapterContracts: number;
    compatibleProfiles: number;
    rejectedProfiles: number;
    promptTokens: number;
    completionTokens: number;
    averageLatencyMs: number;
  };
  blockers: string[];
  evidenceDigest: string;
};

type AcceptanceResponse = {
  latest: AcceptanceReceipt | null;
  latestPassing: AcceptanceReceipt | null;
  error?: string;
};

type PromotionResponse = {
  localStatus: "pass" | "evidence-needed";
  productionStatus: "hold";
  productionBlockers: string[];
  evidenceDigest: string;
};

function statusClass(status: "pass" | "hold" | "evidence-needed") {
  return status === "pass"
    ? "border-emerald-300/30 bg-emerald-300/10 text-emerald-200"
    : "border-amber-300/30 bg-amber-300/10 text-amber-100";
}

export function RuntimeFabricEvidencePanel() {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const state = diagnosticLabel(locale);
  const [acceptance, setAcceptance] =
    useState<AcceptanceResponse | null>(null);
  const [promotion, setPromotion] = useState<PromotionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [acceptanceResponse, promotionResponse] = await Promise.all([
        fetch("/api/runtime/fabric-acceptance", { cache: "no-store" }),
        fetch("/api/runtime/fabric-promotion", { cache: "no-store" }),
      ]);
      const [acceptancePayload, promotionPayload] = (await Promise.all([
        acceptanceResponse.json(),
        promotionResponse.json(),
      ])) as [AcceptanceResponse, PromotionResponse];
      if (!acceptanceResponse.ok) {
        throw new Error(
          acceptancePayload.error || "Runtime Fabric evidence failed.",
        );
      }
      setAcceptance(acceptancePayload);
      setPromotion(promotionPayload);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Runtime Fabric evidence failed.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAcceptance() {
    setRunning(true);
    setError("");
    try {
      const response = await fetch("/api/runtime/fabric-acceptance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          models: {
            mlx: "local-qwen35-0.8b-4bit",
            ollama: "qwen3.5:0.8b",
            "llama.cpp": "qwen3-0.6b-llamacpp",
          },
        }),
      });
      const payload = (await response.json()) as {
        receipt?: AcceptanceReceipt;
        evidence?: AcceptanceResponse;
        error?: string;
      };
      if (!response.ok && !payload.receipt) {
        throw new Error(payload.error || "Runtime Fabric acceptance failed.");
      }
      if (payload.evidence) setAcceptance(payload.evidence);
      await load();
      if (payload.receipt?.status === "hold") {
        setError(
          ui("部分后端未通过检查。请核对错误详情。", "Some backends did not pass. Review the error details.", "部分後端未通過檢查。請核對錯誤詳情。", "일부 백엔드가 통과하지 못했습니다. 오류를 확인하세요.", "未通過のバックエンドがあります。エラーを確認してください。"),
        );
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Runtime Fabric acceptance failed.",
      );
    } finally {
      setRunning(false);
    }
  }

  const receipt = acceptance?.latest || null;
  const localStatus = promotion?.localStatus || "evidence-needed";

  return (
    <section
      id="runtime-fabric-live-performance"
      data-evidence-ready={Boolean(receipt && promotion)}
      className="border border-sky-300/15 bg-slate-950/55 px-5 py-5 shadow-[0_20px_70px_rgba(2,6,23,0.24)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-sky-300">
            {ui("运行时", "Runtime", "執行環境", "실행 환경", "実行環境")}
          </p>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {ui("推理后端兼容性", "Inference backend compatibility", "推理後端兼容性", "추론 백엔드 호환성", "推論バックエンドの互換性")}
          </h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-400">
            {ui("检查服务状态、模型发现、对话、流式响应、计量和失败处理。端点或硬件不符合要求时将跳过对应后端。", "Check service health, model discovery, chat, streaming, metering and errors. Backends with unsupported endpoints or hardware are skipped.", "檢查服務狀態、模型發現、對話、流式回應、計量和失敗處理。端點或硬體不符合要求時將跳過對應後端。", "서비스 상태, 모델 검색, 대화, 스트리밍, 사용량과 오류를 확인합니다. 엔드포인트나 하드웨어가 맞지 않으면 해당 백엔드를 건너뜁니다.", "状態、モデル検出、会話、ストリーミング、計測、エラーを確認します。接続先やハードウェアが非対応の場合は対象外です。")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-2.5 py-1 text-xs font-semibold uppercase ${statusClass(localStatus)}`}
          >
            {ui("本机","Local","本機","로컬","ローカル")} · {state(loading ? "checking" : localStatus)}
          </span>
          <span className={`border px-2.5 py-1 text-xs font-semibold uppercase ${statusClass("hold")}`}>
            {ui("发布","Release","發布","출시","リリース")} · {state(promotion?.productionStatus || "hold")}
          </span>
          <button
            type="button"
            onClick={() => void runAcceptance()}
            disabled={loading || running}
            className="h-8 border border-sky-300/20 bg-sky-300/10 px-3 text-xs font-semibold text-sky-100 transition hover:bg-sky-300/15 disabled:opacity-50"
          >
            {running
              ? ui("正在检查…", "Checking…", "正在檢查…", "확인 중…", "確認中…")
              : ui("检查后端", "Check backends", "檢查後端", "백엔드 확인", "バックエンドを確認")}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || running}
            className="h-8 border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            {ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
          </button>
        </div>
      </div>

      {error && <DiagnosticNotice detail={error} />}

      {receipt ? (
        <>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-6">
            {[
              [ui("主机", "Host", "主機", "호스트", "ホスト"), `${receipt.host.platformKey} · ${receipt.host.accelerator}`],
              [ui("内存", "Memory", "記憶體", "메모리", "メモリ"), `${receipt.host.memoryGb} GB`],
              [ui("实测后端", "Real backends", "實測後端", "실측 백엔드", "実測バックエンド"), `${receipt.totals.passingBackends}/${receipt.totals.realBackends}`],
              [ui("适配器协议", "Adapter contracts", "介面協定", "어댑터 규약", "アダプター仕様"), `${receipt.adapterContract.conformant}/${receipt.adapterContract.implemented}`],
              [ui("操作", "Operations", "操作", "작업", "操作"), `${receipt.adapterContract.normalizedOperationChecks}/${receipt.adapterContract.operationChecks}`],
              [ui("平均延迟", "Avg latency", "平均延遲", "평균 지연", "平均遅延"), `${receipt.totals.averageLatencyMs} ms`],
            ].map(([label, value]) => (
              <div
                key={label}
                className="min-w-0 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-3"
              >
                <p className="text-[10px] uppercase text-slate-500">{label}</p>
                <p className="mt-1 text-sm font-semibold text-slate-100">
                  {value}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-2 lg:grid-cols-3">
            {receipt.backends.map((backend) => (
              <div
                key={backend.backend}
                className={`border px-3 py-3 ${
                  backend.status === "pass"
                    ? "border-emerald-300/15 bg-emerald-300/[0.045]"
                    : "border-amber-300/20 bg-amber-300/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-100">
                      {backend.backend}
                    </p>
                    <p className="mt-0.5 text-[10px] text-slate-500">
                      {backend.model}
                    </p>
                  </div>
                  <span
                    className={
                      backend.status === "pass"
                        ? "text-[10px] font-semibold text-emerald-300"
                        : "text-[10px] font-semibold text-amber-200"
                    }
                  >
                    {state(backend.status)}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <p className="text-slate-500">{ui("对话", "CHAT", "對話", "대화", "会話")}</p>
                    <p className="mt-1 text-slate-200">
                      {backend.metrics.chatLatencyMs} ms
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{ui("流式", "STREAM", "串流", "스트리밍", "ストリーム")}</p>
                    <p className="mt-1 text-slate-200">
                      {backend.metrics.streamChunks} chunks
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">{ui("令牌", "TOKENS", "權杖", "토큰", "トークン")}</p>
                    <p className="mt-1 text-slate-200">
                      {backend.metrics.promptTokens +
                        backend.metrics.completionTokens}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-1">
                  {Object.entries(backend.checks).map(([check, passed]) => (
                    <span
                      key={check}
                      className={`border px-1.5 py-0.5 text-[9px] uppercase ${
                        passed
                          ? "border-emerald-300/15 text-emerald-200"
                          : "border-amber-300/20 text-amber-100"
                      }`}
                    >
                      {check.replace(/([a-z])([A-Z])/gu, "$1 $2")}
                    </span>
                  ))}
                </div>
                {backend.error ? (
                  <p className="mt-2 text-[10px] leading-4 text-amber-100">
                    {backend.error.code} · {backend.error.message}
                  </p>
                ) : null}
              </div>
            ))}
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {receipt.compatibilityMatrix.map((profile) => (
              <div
                key={profile.backend}
                className="flex items-start justify-between gap-3 border border-white/10 bg-white/[0.02] px-3 py-2.5"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-200">
                    {profile.backend}
                  </p>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">
                    {profile.modelFormat}
                    {profile.codes.length ? ` · ${profile.codes.join(", ")}` : ""}
                  </p>
                </div>
                <span
                  className={`text-[10px] font-semibold uppercase ${
                    profile.compatible ? "text-emerald-300" : "text-amber-200"
                  }`}
                >
                  {profile.compatible ? ui("兼容","Compatible","相容","호환","対応") : ui("不兼容","Not compatible","不相容","호환 안 됨","非対応")}
                </span>
              </div>
            ))}
          </div>

          <p className="mt-3 break-all text-[10px] text-slate-600">
            SHA-256 · {receipt.evidenceDigest}
          </p>
        </>
      ) : (
        <p className="mt-4 text-sm text-slate-500">
          {loading
            ? ui("正在读取后端记录…", "Loading backend records…", "正在讀取後端記錄…", "백엔드 기록 로드 중…", "バックエンド記録を読み込み中…")
            : ui("尚无后端检查记录。", "No backend checks recorded.", "尚無後端檢查記錄。", "백엔드 확인 기록이 없습니다.", "バックエンドの確認記録はありません。")}
        </p>
      )}
    </section>
  );
}
