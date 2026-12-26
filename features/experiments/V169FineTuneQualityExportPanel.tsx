"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Evidence = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: 15; passed: number; held: number };
    quality: null | {
      decision: "promote" | "hold" | "reject";
      observations: number;
      seeds: number;
      pairedMeanDifference: number;
    };
    package: null | {
      archiveBytes: number;
      archiveSha256: string;
      readBackVerified: boolean;
      rollbackVerified: boolean;
    };
    disclosure: string;
    error?: string;
  };
  error?: string;
};

export function V169FineTuneQualityExportPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (accept = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v169-finetune-quality-export", {
        method: accept ? "POST" : "GET",
        headers: accept ? { "content-type": "application/json" } : undefined,
        body: accept ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Evidence & { evidence?: Evidence };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Fine-tune quality/export acceptance failed.");
      }
      setEvidence(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Fine-tune quality/export acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const latest = evidence?.latest;
  const quality = latest?.quality;
  const packageEvidence = latest?.package;
  return (
    <section className="min-w-0 border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.6.9</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "配对评测与适配器安装包",
              "Paired evaluation and adapter package",
              "配對評測與適配器安裝包",
              "쌍별 평가와 어댑터 패키지",
              "ペア評価とアダプターパッケージ",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "将多种子评测绑定到选定检查点，核对同一份权重的复制、摘要、打包、安装回读和回滚。",
              "Link multi-seed tests to the selected checkpoint. Verify copies, digests, packaging, installation and rollback of the same weights.",
              "將多種子評測綁定到選定檢查點，核對同一份權重的複製、摘要、打包、安裝回讀和回復。",
              "여러 시드 평가를 선택한 체크포인트에 연결하고 같은 가중치의 복사, 요약값, 패키징, 설치 확인 및 롤백을 검증합니다.",
              "複数シードの評価を選択したチェックポイントに関連付け、同じ重みの複製、要約値、梱包、導入後の確認、復元を検証します。",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/20 disabled:opacity-60"
        >
          {pending
            ? tr("验证安装包…", "Verifying package…", "驗證安裝包…", "패키지 확인 중…", "パッケージを確認中…")
            : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["LOCAL", latest ? `${latest.totals.passed}/15` : "NOT RUN"],
          ["QUALITY", quality?.decision || "--"],
          ["PAIRS", quality ? `${quality.observations} / ${quality.seeds} ${term("seeds")}` : "--"],
          ["PACKAGE", packageEvidence ? `${(packageEvidence.archiveBytes / 1024 / 1024).toFixed(1)} MiB` : "--"],
          ["PRODUCTION", evidence?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold uppercase text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      {latest?.error ? (
        <VersionSource locale={locale} problem>
          {latest.error}
        </VersionSource>
      ) : latest?.disclosure ? (
        <VersionSource locale={locale}>{latest.disclosure}</VersionSource>
      ) : (
        <p className="mt-3 text-xs text-slate-400">
          {tr(
            "运行检查后可查看本机记录。",
            "Run the checks to see local results.",
            "執行檢查後可檢視本機記錄。",
            "검사를 실행하면 로컬 결과를 볼 수 있습니다.",
            "検査を実行するとローカルの結果を確認できます。",
          )}
        </p>
      )}
    </section>
  );
}
