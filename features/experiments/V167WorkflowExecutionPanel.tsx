"use client";

import { versionText, VersionSource } from "./VersionPanelText";
import { useCallback, useEffect, useState } from "react";

type Evidence = {
  ok: boolean;
  localStatus: "pass" | "hold" | "evidence-needed";
  productionStatus: "hold";
  latest: null | {
    totals: { slices: 15; passed: number; held: number };
    evidenceDigest: string;
    disclosure: string;
    error?: string;
  };
  capabilities: {
    executors: string[];
    protectedSideEffects: {
      automaticKinds: string[];
      blockedKinds: string[];
    };
  };
  error?: string;
};

export function V167WorkflowExecutionPanel({ locale }: { locale: string }) {
  const { tr, term } = versionText(locale);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (accept = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/v167-workflow-execution-closure", {
        method: accept ? "POST" : "GET",
        headers: accept ? { "content-type": "application/json" } : undefined,
        body: accept ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Evidence & { evidence?: Evidence };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Workflow execution acceptance failed.");
      }
      setEvidence(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Workflow execution acceptance failed.");
    } finally {
      setPending(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="min-w-0 border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase text-cyan-300">V1.6.7</p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {tr(
              "工作流节点执行检查",
              "Workflow node execution",
              "工作流節點執行檢查",
              "워크플로 노드 실행",
              "ワークフローノードの実行",
            )}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {tr(
              "核对检索、只读工具、执行限制、引用判分、服务上下文与受保护操作。",
              "Review retrieval, read-only tools, execution limits, citation scoring, service context and protected actions.",
              "核對檢索、只讀工具、執行限制、引用判分、服務上下文與受保護操作。",
              "검색, 읽기 전용 도구, 실행 제한, 인용 채점, 서비스 맥락 및 보호 작업을 확인합니다.",
              "検索、読み取り専用ツール、実行制限、引用の採点、サービスの文脈、保護対象の操作を確認します。",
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
            ? tr("运行中…", "Running…", "執行中…", "실행 중…", "実行中…")
            : tr("运行 15 项检查", "Run 15 checks", "執行 15 項檢查", "검사 15개 실행", "15 項目を検証")}
        </button>
      </div>

      {error ? (
        <VersionSource locale={locale} problem>
          {error}
        </VersionSource>
      ) : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["LOCAL", evidence?.latest ? `${evidence.latest.totals.passed}/15` : "NOT RUN"],
          ["EXECUTORS", String(evidence?.capabilities.executors.length || 0)],
          ["AUTO EFFECTS", evidence?.capabilities.protectedSideEffects.automaticKinds.join(" / ") || "--"],
          ["PRODUCTION", evidence?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <article key={label} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{term(String(label))}</p>
            <p className="mt-1 break-words text-sm font-semibold uppercase text-white">{term(String(value))}</p>
          </article>
        ))}
      </div>

      {evidence?.latest?.error ? (
        <VersionSource locale={locale} problem>
          {evidence?.latest.error}
        </VersionSource>
      ) : evidence?.latest?.disclosure ? (
        <VersionSource locale={locale}>{evidence?.latest.disclosure}</VersionSource>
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
