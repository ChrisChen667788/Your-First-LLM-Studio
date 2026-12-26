"use client";

import { DiagnosticNotice } from "./DiagnosticNotice";
import { diagnosticLabel } from "./diagnostic-labels";

import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type AcceptanceSlice = {
  id: string;
  title: string;
  status: "pass" | "hold";
  evidence: string;
};
type AcceptanceReceipt = {
  status: "pass" | "hold";
  generatedAt: string;
  model: string;
  runtime: {
    version: string | null;
    realProcess: boolean;
    realModel: boolean;
  };
  slices: AcceptanceSlice[];
  totals: {
    slices: number;
    passed: number;
    held: number;
    requests: number;
    promptTokens: number;
    completionTokens: number;
    averageLatencyMs: number;
  };
  blockers: string[];
  evidenceDigest: string;
};
type AcceptanceEvidence = {
  schemaVersion: string;
  latest: AcceptanceReceipt | null;
  latestPassing: AcceptanceReceipt | null;
  capabilities: string[];
  error?: string;
};

function metric(
  label: string,
  value: string | number,
  accent = false,
) {
  return (
    <div className="min-w-0 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-3">
      <p className="text-[10px] uppercase text-slate-500">{label}</p>
      <p
        className={`mt-1 text-sm font-semibold ${
          accent ? "text-emerald-200" : "text-slate-100"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

export function LocalServerAcceptancePanel() {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const state = diagnosticLabel(locale);
  const [evidence, setEvidence] = useState<AcceptanceEvidence | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/models/local-server-acceptance", {
        cache: "no-store",
      });
      const payload = (await response.json()) as AcceptanceEvidence;
      if (!response.ok) {
        throw new Error(payload.error || "Local Server evidence request failed.");
      }
      setEvidence(payload);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Local Server evidence request failed.",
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
      const response = await fetch("/api/models/local-server-acceptance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "qwen3.5:0.8b" }),
      });
      const payload = (await response.json()) as {
        receipt?: AcceptanceReceipt;
        evidence?: AcceptanceEvidence;
        error?: string;
      };
      if (!response.ok && !payload.receipt) {
        throw new Error(payload.error || "Local Server acceptance failed.");
      }
      if (payload.evidence) setEvidence(payload.evidence);
      if (payload.receipt?.status === "hold") {
        setError(
          ui("部分检查未通过。请核对下方记录。", "Some checks are pending. Review the records below.", "部分檢查未通過。請核對下方記錄。", "보류 중인 확인 항목이 있습니다. 아래 기록을 확인하세요.", "保留中の確認項目があります。下の記録を確認してください。"),
        );
      }
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Local Server acceptance failed.",
      );
    } finally {
      setRunning(false);
    }
  }

  const receipt = evidence?.latest || null;
  const status = receipt?.status || "hold";

  return (
    <section
      id="local-server-live-acceptance"
      data-evidence-ready={Boolean(receipt)}
      className="border border-cyan-300/15 bg-slate-950/55 px-5 py-5 shadow-[0_20px_70px_rgba(2,6,23,0.24)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-cyan-300">
            {ui("本地服务", "Local service", "本機服務", "로컬 서비스", "ローカルサービス")}
          </p>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {ui("Ollama 与 OpenAI 兼容接口检查", "Ollama and OpenAI-compatible API checks", "Ollama 與 OpenAI 兼容接口檢查", "Ollama 및 OpenAI 호환 API 검사", "Ollama と OpenAI 互換 API の確認")}
          </h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-400">
            {ui("15 项本机检查覆盖模型驻留、流式响应、并发、计量和恢复。局域网跨设备访问与长期运行另行验证。", "15 local checks cover model residency, streaming, concurrency, metering and recovery. LAN access from another device and long-running services require separate tests.", "15 項本機檢查覆蓋模型駐留、流式回應、並行、計量和復原。局域網跨設備訪問與長期執行另行驗證。", "로컬 검사 15개로 모델 상주, 스트리밍, 동시 요청, 사용량과 복구를 확인합니다. 다른 기기의 LAN 접근과 장기 실행은 별도로 확인합니다.", "ローカルの 15 項目で常駐、ストリーミング、同時実行、計測、復旧を確認します。別端末からの LAN 接続と長時間稼働は別途確認します。")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`border px-2.5 py-1 text-xs font-semibold uppercase ${
              status === "pass"
                ? "border-emerald-300/30 bg-emerald-300/10 text-emerald-200"
                : "border-amber-300/30 bg-amber-300/10 text-amber-100"
            }`}
          >
            {state(loading ? "checking" : receipt ? status : "evidence-needed")}
          </span>
          <button
            type="button"
            onClick={() => void runAcceptance()}
            disabled={loading || running}
            className="h-8 border border-cyan-300/20 bg-cyan-300/10 px-3 text-xs font-semibold text-cyan-100 transition hover:bg-cyan-300/15 disabled:opacity-50"
          >
            {running
              ? ui("正在检查 15 项…", "Running 15 checks…", "正在檢查 15 項…", "15개 항목 확인 중…", "15 項目を確認中…")
              : ui("运行检查", "Run checks", "執行檢查", "검사 실행", "確認を実行")}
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
            {metric(ui("运行时", "Runtime", "執行環境", "실행 환경", "実行環境"), `Ollama ${receipt.runtime.version || "--"}`, true)}
            {metric(ui("模型", "Model", "模型", "모델", "モデル"), receipt.model)}
            {metric(
              ui("检查项", "Slices", "檢查項目", "검사 항목", "確認項目"),
              `${receipt.totals.passed}/${receipt.totals.slices}`,
              receipt.status === "pass",
            )}
            {metric(ui("请求", "Requests", "請求", "요청", "リクエスト"), receipt.totals.requests)}
            {metric(
              ui("令牌", "Tokens", "權杖", "토큰", "トークン"),
              receipt.totals.promptTokens + receipt.totals.completionTokens,
            )}
            {metric(ui("平均延迟", "Avg latency", "平均延遲", "평균 지연", "平均遅延"), `${receipt.totals.averageLatencyMs} ms`)}
          </div>

          <div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {receipt.slices.map((slice, index) => (
              <div
                key={slice.id}
                className={`border px-3 py-3 ${
                  slice.status === "pass"
                    ? "border-emerald-300/15 bg-emerald-300/[0.045]"
                    : "border-amber-300/20 bg-amber-300/[0.06]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-slate-100">
                    {String(index + 1).padStart(2, "0")} · {slice.title}
                  </p>
                  <span
                    className={
                      slice.status === "pass"
                        ? "text-[10px] font-semibold text-emerald-300"
                        : "text-[10px] font-semibold text-amber-200"
                    }
                  >
                    {state(slice.status)}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
                  {slice.evidence}
                </p>
              </div>
            ))}
          </div>

          <p className="mt-3 break-all text-[11px] text-slate-500">
            SHA-256 · {receipt.evidenceDigest}
          </p>
        </>
      ) : (
        <p className="mt-4 border border-white/10 bg-white/[0.025] px-3 py-3 text-sm text-slate-400">
          {ui("尚无本地服务检查记录。", "No local service checks recorded.", "尚無本地服務檢查記錄。", "로컬 서비스 검사 기록이 없습니다.", "ローカルサービスの確認記録はありません。")}
        </p>
      )}
    </section>
  );
}
