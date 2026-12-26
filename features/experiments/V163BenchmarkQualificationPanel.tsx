"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Slice = {
  id: string;
  label: string;
  status: "pass" | "hold";
  summary: string;
};

type Receipt = {
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  slices: Slice[];
  totals: { slices: 15; passed: number; held: number };
  manifest: {
    revision: string;
    sha256: string;
    rowCount: number;
    subjects: string[];
    levels: number[];
  };
  evidenceDigest: string;
};

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  snapshotIntegrity: "verified" | "missing" | "mismatch" | "unchecked";
  latest: Receipt | null;
  totals: { slices: 15; passed: number; held: number };
  productionBlockers: string[];
  error?: string;
};

export function V163BenchmarkQualificationPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (run = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v163-benchmark-qualification", {
        method: run ? "POST" : "GET",
        cache: "no-store",
        headers: run ? { "content-type": "application/json" } : undefined,
        body: run ? "{}" : undefined,
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "v1.6.3 qualification failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "v1.6.3 benchmark qualification failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-300">V1.6.3</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "MATH-500 官方数据快照",
              "Official MATH-500 snapshot",
              "MATH-500 官方資料快照",
              "공식 MATH-500 스냅샷",
              "MATH-500 公式スナップショット",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "固定上游版本，校验全部 500 条记录并保留原始 JSONL。判分器在 v1.6.4 单独检查。",
              "Pin the source revision, verify all 500 rows and keep the original JSONL. Check scoring separately in v1.6.4.",
              "固定上游版本，驗證全部 500 條記錄並保留原始 JSONL。判分器在 v1.6.4 單獨檢查。",
              "원본 버전을 고정하고 500개 행을 모두 확인한 후 원본 JSONL을 보존합니다. 채점은 v1.6.4에서 확인합니다.",
              "元のバージョンを固定し、全 500 行を検証して元の JSONL を保存します。採点は v1.6.4 で確認します。",
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="grid grid-cols-2 border border-white/10 bg-black/25 text-center">
            <div className="border-r border-white/10 px-4 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Local")}</p>
              <p className="mt-1 text-sm font-semibold text-emerald-100">
                {payload?.totals.passed || 0}/{payload?.totals.slices || 15}
              </p>
            </div>
            <div className="px-4 py-2">
              <p className="text-[10px] uppercase text-slate-500">{term("Official score")}</p>
              <p className="mt-1 text-sm font-semibold text-amber-100">{term("HOLD")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={pending}
            className="border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-50 transition hover:bg-emerald-400/20 disabled:cursor-wait disabled:opacity-60"
          >
            {pending
              ? tr("运行中…", "Running…", "執行中…", "실행 중…", "実行中…")
              : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
          </button>
        </div>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      {payload?.latest ? (
        <div className="mt-4 grid gap-2 border border-white/10 bg-black/20 p-3 md:grid-cols-4">
          <div>
            <p className="text-[10px] uppercase text-slate-500">{term("Rows")}</p>
            <p className="mt-1 font-mono text-sm text-white">{payload.latest.manifest.rowCount}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-500">{term("Revision")}</p>
            <p className="mt-1 truncate font-mono text-sm text-white">
              {payload.latest.manifest.revision.slice(0, 12)}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-500">{term("Integrity")}</p>
            <p className="mt-1 font-mono text-sm text-emerald-100">{term(String(payload.snapshotIntegrity))}</p>
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-500">{term("Coverage")}</p>
            <p className="mt-1 font-mono text-sm text-white">
              {payload.latest.manifest.subjects.length} {term("subjects ·")}{" "}
              {payload.latest.manifest.levels.length} {term("levels")}
            </p>
          </div>
        </div>
      ) : null}

      <details className="mt-3 min-w-0 border-t border-white/10 pt-2">
        <summary className="cursor-pointer py-2 text-sm font-medium text-cyan-200">
          {tr(
            "检查明细与原始记录",
            "Checks and source records",
            "檢查明細與原始記錄",
            "검사 세부 정보 및 원본 기록",
            "検査の詳細と元の記録",
          )}
        </summary>
        <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {payload?.latest?.slices.length ? (
            payload.latest.slices.map((entry) => (
              <article key={entry.id} className="min-w-0 border border-white/10 bg-black/25 p-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-sm font-semibold text-white">{entry.label}</h3>
                  <span
                    className={`border px-2 py-1 text-[10px] font-semibold uppercase ${
                      entry.status === "pass"
                        ? "border-emerald-300/25 bg-emerald-400/10 text-emerald-100"
                        : "border-amber-300/25 bg-amber-400/10 text-amber-100"
                    }`}
                  >
                    {term(String(entry.status))}
                  </span>
                </div>
                <VersionSource locale={locale}>{entry.summary}</VersionSource>
              </article>
            ))
          ) : (
            <div className="h-24 animate-pulse border border-white/10 bg-white/[0.025] md:col-span-2 xl:col-span-3" />
          )}
        </div>
      </details>

      {payload?.latest ? (
        <div className="mt-4 grid gap-2 border-t border-white/10 pt-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <VersionSource locale={locale} blocker>
            {payload.productionBlockers[0]}
          </VersionSource>
          <p className="text-[10px] uppercase text-slate-500">
            SHA-256 {payload.latest.evidenceDigest.slice(0, 16)}
          </p>
        </div>
      ) : null}
    </section>
  );
}
