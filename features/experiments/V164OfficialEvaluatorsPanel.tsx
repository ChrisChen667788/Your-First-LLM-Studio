"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

const LAUNCH_HEARTBEAT_DELAY_MS = 750;

function waitForLaunchHeartbeat() {
  return new Promise((resolve) => window.setTimeout(resolve, LAUNCH_HEARTBEAT_DELAY_MS));
}

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: number; passed: number; held: number };
    evidenceDigest: string;
  };
  acceptance: {
    totals: { slices: number; passed: number; held: number };
  };
  mathRuntime: { available: boolean; evaluatorVersion: string };
  officialRun: {
    active: boolean;
    latestProgress: null | {
      runId: string;
      status: string;
      completedSamples: number;
      totalSamples: number;
      estimatedRemainingMs: number | null;
    };
    latestEvidence: null | {
      runId: string;
      resolvedModel: string;
      scoredSamples: number;
      correctSamples: number;
      accuracy: number | null;
      complete: boolean;
    };
  };
  protocols: Array<{
    id: string;
    label: string;
    adapterStatus: string;
    executionStatus: string;
    detail: string;
  }>;
  productionBlockers: string[];
  error?: string;
};

export function V164OfficialEvaluatorsPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (runChecks = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v164-official-evaluators", {
        method: runChecks ? "POST" : "GET",
        headers: runChecks ? { "content-type": "application/json" } : undefined,
        body: runChecks ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Official evaluator check failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Official evaluator check failed.");
    } finally {
      setPending(false);
    }
  }, []);

  const launch = useCallback(
    async (resume = false) => {
      setPending(true);
      setError("");
      try {
        const response = await fetch("/api/benchmarks/official-runs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: resume ? "resume" : "start",
            runId: resume ? payload?.officialRun.latestProgress?.runId : undefined,
            targetId: "local-qwen35-0.8b-4bit",
            maxTokens: 512,
          }),
        });
        const body = (await response.json()) as { error?: string };
        if (!response.ok) throw new Error(body.error || "Full run launch failed.");
        await waitForLaunchHeartbeat();
        await load();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Full run launch failed.");
      } finally {
        setPending(false);
      }
    },
    [load, payload?.officialRun.latestProgress?.runId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!payload?.officialRun.active) return;
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
  }, [load, payload?.officialRun.active]);

  const progress = payload?.officialRun.latestProgress;
  const percent = progress?.totalSamples
    ? Math.round((progress.completedSamples / progress.totalSamples) * 100)
    : 0;

  return (
    <section className="border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.6.4</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "数学等价判分与断点续跑",
              "Math equivalence and resumable runs",
              "數學等價判分與斷點續跑",
              "수학적 동치 채점과 실행 재개",
              "数学的同値の採点と実行再開",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "使用 Math-Verify 逐题判分并保存进度。多模态协议适配与全量实测分开验收。",
              "Score each task with Math-Verify and save progress. Verify multimodal protocols separately from full runs.",
              "使用 Math-Verify 逐題判分並儲存進度。多模態協議適配與全量實測分開驗收。",
              "Math-Verify로 문항별 채점과 진행 상황을 저장합니다. 멀티모달 프로토콜과 전체 실행은 별도로 검증합니다.",
              "Math-Verify で問題ごとに採点し、進捗を保存します。マルチモーダルの規約対応と全件実行は別に検証します。",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={pending}
            className="border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/20 disabled:opacity-60"
          >
            {pending
              ? tr("检查中…", "Checking…", "檢查中…", "확인 중…", "確認中…")
              : tr("检查判分器", "Check evaluator", "檢查判分器", "채점기 확인", "採点器を確認")}
          </button>
          <button
            type="button"
            onClick={() => void launch(false)}
            disabled={pending || payload?.officialRun.active}
            className="border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-50 hover:bg-emerald-400/20 disabled:opacity-60"
          >
            {tr(
              "运行全部 500 题",
              "Run all 500 tasks",
              "執行全部 500 題",
              "500문항 모두 실행",
              "全 500 問を実行",
            )}
          </button>
          {progress && !payload?.officialRun.active && progress.status !== "completed" ? (
            <button
              type="button"
              onClick={() => void launch(true)}
              disabled={pending}
              className="border border-amber-300/25 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-50 hover:bg-amber-400/20 disabled:opacity-60"
            >
              {tr("断点续跑", "Resume", "斷點續跑", "이어서 실행", "続きから実行")}
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        <div className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">Math-Verify</p>
          <p
            className={`mt-1 text-sm font-semibold ${payload?.mathRuntime.available ? "text-emerald-100" : "text-amber-100"}`}
          >
            {payload?.mathRuntime.available
              ? `${term("ready")} · ${payload.mathRuntime.evaluatorVersion}`
              : term("HOLD")}
          </p>
        </div>
        <div className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Acceptance")}</p>
          <p className="mt-1 text-sm font-semibold text-white">
            {payload?.acceptance
              ? `${payload.acceptance.totals.passed}/${payload.acceptance.totals.slices}`
              : term("not run")}
          </p>
        </div>
        <div className="border border-white/10 bg-black/25 p-3">
          <p className="text-[10px] uppercase text-slate-500">{term("Full MATH-500")}</p>
          <p
            className={`mt-1 text-sm font-semibold ${payload?.officialRun.latestEvidence?.complete ? "text-emerald-100" : "text-amber-100"}`}
          >
            {payload?.officialRun.latestEvidence?.complete
              ? `${payload.officialRun.latestEvidence.accuracy}% · 500/500`
              : progress
                ? `${term(progress.status)} · ${progress.completedSamples}/${progress.totalSamples}`
                : term("EVIDENCE NEEDED")}
          </p>
        </div>
      </div>

      {progress ? (
        <div className="mt-3 border border-white/10 bg-black/20 p-3">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="truncate font-mono">{progress.runId}</span>
            <span>{percent}%</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden bg-slate-900">
            <div className="h-full bg-cyan-300 transition-all" style={{ width: `${percent}%` }} />
          </div>
        </div>
      ) : null}

      <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {(payload?.protocols || []).map((protocol) => (
          <article key={protocol.id} className="border border-white/10 bg-black/25 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">{protocol.label}</h3>
              <span className="border border-emerald-300/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-100">
                {" "}
                {term("adapter")} {term(String(protocol.adapterStatus))}
              </span>
            </div>
            <VersionSource locale={locale}>{protocol.detail}</VersionSource>
            <p className="mt-2 text-[10px] uppercase text-amber-200">
              {term("full run")} {term(String(protocol.executionStatus))}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
