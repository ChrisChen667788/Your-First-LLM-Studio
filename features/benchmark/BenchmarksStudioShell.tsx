"use client";

import { UserManagedEndpointControl } from "./UserManagedEndpointControl";
import { BenchmarkModelEvidence } from "./BenchmarkModelEvidence";
import { PersonalRunReview } from "./PersonalRunReview";
import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { benchmarkDatasets, benchmarkMilestoneSuites } from "@/lib/agent/benchmark-datasets";
import { useBenchmarkRunMonitor } from "./use-benchmark-run-monitor";
import { useEvaluationTargets } from "./use-evaluation-targets";
import type {
  AgentBenchmarkModality,
  AgentBenchmarkPromptSet,
  AgentBenchmarkResponse,
  AgentProviderProfile,
  AgentThinkingMode,
} from "@/lib/agent/types";
import {
  BENCHMARK_EXPORT_API_PATH,
  PERSONAL_LOCAL_OUTPUT_LIMIT, STANDARD_OUTPUT_LIMIT,
  BENCHMARK_PROMPT_SETS_API_PATH,
  BENCHMARK_RUN_API_PATH,
  BENCHMARK_HISTORY_API_PATH,
  BENCHMARK_RESCUE_PATH,
  type BenchmarkHistoryListPage,
  type BenchmarkHistoryResponse,
  type BenchmarkHistoryRun,
} from "@/features/benchmark/contracts";
import { countBenchmarkRuleVerdicts } from "./history-metrics";
import { PersonalPromptSetEditor } from "./FiveQuestionPromptSetEditor";
import { BenchmarkStandardsPanel } from "@/features/benchmark/BenchmarkStandardsPanel";
import { Math500OfficialRunPanel } from "@/features/benchmark/Math500OfficialRunPanel";
import { Math500ReproducibilityPanel } from "@/features/benchmark/Math500ReproducibilityPanel";
import { BenchmarkDecisionIntelligencePanel } from "@/features/benchmark/BenchmarkDecisionIntelligencePanel";
import type { QualifiedBenchmarkDatasetSummary } from "@/features/benchmark/qualification-contracts";
import { assessBenchmarkTargetModality } from "@/features/benchmark/model-capabilities";
import { useLocale } from "@/components/layout/LocaleProvider";
import {
  StudioSurface,
} from "@/components/layout/StudioPageShell";

type BenchmarkPromptSetResponse = {
  promptSets?: AgentBenchmarkPromptSet[];
};

type BenchmarkRunMode = "prompt" | "prompt-set" | "dataset" | "suite" | "personal-pack";

const providerProfileOptions: AgentProviderProfile[] = ["speed", "balanced", "tool-first"];
const thinkingModeOptions: AgentThinkingMode[] = ["standard", "thinking"];

function formatDateTime(value?: string) {
  if (!value) return "--";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function formatMetric(value?: number | null, suffix = "") {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${value.toFixed(value >= 100 ? 0 : 1)}${suffix}`;
}

function summarizeRun(run: BenchmarkHistoryRun, isEnglish: boolean) {
  if (run.benchmarkMode === "suite") {
    return run.suiteLabel || (isEnglish ? "Suite benchmark" : "评测集 benchmark");
  }
  if (run.benchmarkMode === "dataset") {
    return run.datasetLabel || (isEnglish ? "Dataset benchmark" : "Dataset benchmark");
  }
  if (run.promptSetLabel) {
    return run.promptSetLabel;
  }
  return run.prompt;
}

export function BenchmarksStudioShell({ requestedTargetId }: { requestedTargetId?: string } = {}) {
  const { locale } = useLocale();
  const isEnglish = locale.startsWith("en");
  const [data, setData] = useState<BenchmarkHistoryResponse | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(true);
  const { targets: agentTargets, loaded: targetsLoaded, error: targetError, refresh: refreshTargets } = useEvaluationTargets();
  const [selection, setSelection] = useState<string[] | null>(null);
  const availableIds = useMemo(() => new Set(agentTargets.map((target) => target.id)), [agentTargets]);
  const selectedTargets = useMemo(() => {
    const defaults = requestedTargetId ? [requestedTargetId] : agentTargets
      .filter((target) => target.execution === "local").slice(0, 2).map((target) => target.id);
    const ids = new Set(selection ?? defaults);
    return agentTargets.filter((target) => ids.has(target.id));
  }, [agentTargets, selection, requestedTargetId]);
  const selectedTargetIds = selectedTargets.map((target) => target.id);
  const missingTargets = targetsLoaded
    ? (selection ?? (requestedTargetId ? [requestedTargetId] : [])).filter((id) => !availableIds.has(id))
    : [];
  const [historyLimit, setHistoryLimit] = useState(6);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [earlierError, setEarlierError] = useState(false);
  const earlierRequest = useRef<AbortController | null>(null);
  const [formalOpen, setFormalOpen] = useState(false);
  const [reviewFirst, setReviewFirst] = useState(false);
  useEffect(() => {
    const openLinkedPanel = () => {
      const id = window.location.hash.slice(1);
      if (id === "math500-reproducibility-performance" || id === "math500-item-review") {
        // Keep late-loading panels below the linked review. Reorder visually
        // without remounting the user's selected runs or taking over scrolling.
        setReviewFirst(id === "math500-item-review");
        setFormalOpen(true);
        requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
      }
    };
    openLinkedPanel();
    window.addEventListener("hashchange", openLinkedPanel);
    return () => window.removeEventListener("hashchange", openLinkedPanel);
  }, []);
  const [runMode, setRunMode] = useState<BenchmarkRunMode>(requestedTargetId ? "prompt-set" : "prompt");
  const [prompt, setPrompt] = useState(
    "",
  );
  const [promptModality, setPromptModality] =
    useState<AgentBenchmarkModality>("text");
  const [promptMediaUrl, setPromptMediaUrl] = useState("");
  const [promptSets, setPromptSets] = useState<AgentBenchmarkPromptSet[]>([]);
  const [loadingPromptSets, setLoadingPromptSets] = useState(true);
  const [promptSetId, setPromptSetId] = useState("");
  const [datasetId, setDatasetId] = useState(benchmarkDatasets[0]?.id || "");
  const [datasetSampleLimit, setDatasetSampleLimit] = useState(
    benchmarkDatasets[0]?.sampleCount || 1,
  );
  const [qualifiedDataset, setQualifiedDataset] =
    useState<QualifiedBenchmarkDatasetSummary | null>(null);
  const [suiteId, setSuiteId] = useState(
    benchmarkMilestoneSuites.find((suite) => suite.reportTier === "milestone")?.id ||
      benchmarkMilestoneSuites[0]?.id ||
      "",
  );
  const outputBudgetLimit = selectedTargets.length && selectedTargets.every((target) => target.execution === "local")
    ? PERSONAL_LOCAL_OUTPUT_LIMIT : STANDARD_OUTPUT_LIMIT;
  const [personalMaxTokens, setPersonalMaxTokens] = useState("160");
  const selectedPack = runMode === "prompt-set" ? promptSets.find((set) => set.id === promptSetId) : undefined;
  const personalRun = Boolean(selectedPack?.personalCases || selectedPack?.fiveQuestionNotes);
  const [runs, setRuns] = useState(1);
  const [contextWindow, setContextWindow] = useState(4096);
  const [providerProfile, setProviderProfile] = useState<AgentProviderProfile>("speed");
  const [thinkingMode, setThinkingMode] = useState<AgentThinkingMode>("standard");
  const [runPending, setRunPending] = useState(false);
  const [runError, setRunError] = useState("");
  const historyRequest = useRef(0);

  const loadBenchmarks = useCallback(
    async (options?: { keepLoadingState?: boolean; signal?: AbortSignal }) => {
      const requestId = ++historyRequest.current;
      const isCurrent = () => requestId === historyRequest.current && !options?.signal?.aborted;
      if (!options?.keepLoadingState) {
        setPending(true);
      }
      setError("");
      try {
        const response = await fetch(BENCHMARK_HISTORY_API_PATH, {
          cache: "no-store",
          signal: options?.signal,
        });
        const payload = (await response.json()) as BenchmarkHistoryResponse & {
          error?: string;
        };
        if (!response.ok) {
          throw new Error(payload.error || "Failed to load benchmark data.");
        }
        if (isCurrent()) setData((current) => {
          // Keep the already loaded tail only where the refreshed page joins it.
          if (!payload.nextCursor || !current) return payload;
          const join = current.benchmarkHistory.findIndex((run) => run.id === payload.nextCursor);
          if (join < 0) return payload;
          return { ...payload, nextCursor: current.nextCursor,
            benchmarkHistory: [...payload.benchmarkHistory, ...current.benchmarkHistory.slice(join + 1)] };
        });
      } catch (loadError) {
        if (isCurrent()) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Failed to load benchmark data.",
          );
        }
      } finally {
        if (isCurrent()) {
          setPending(false);
        }
      }
    },
    [],
  );

  const loadPromptSets = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(BENCHMARK_PROMPT_SETS_API_PATH, {
        cache: "no-store",
        signal,
      });
      const payload = (await response.json()) as BenchmarkPromptSetResponse & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(payload.error || "Failed to load prompt sets.");
      }
      const nextPromptSets = payload.promptSets || [];
      setPromptSets(nextPromptSets);
      setPromptSetId((current) =>
        current && nextPromptSets.some((entry) => entry.id === current)
          ? current
          : (requestedTargetId ? nextPromptSets.find((set) => set.personalCases || set.fiveQuestionNotes) : nextPromptSets[0])?.id || "",
      );
      if (requestedTargetId && !nextPromptSets.some((set) => set.personalCases || set.fiveQuestionNotes)) {
        setRunMode("personal-pack");
      }
    } catch (loadError) {
      if (!(loadError instanceof DOMException && loadError.name === "AbortError")) {
        setError((current) =>
          current ||
          (loadError instanceof Error
            ? loadError.message
            : "Failed to load prompt sets."),
        );
      }
    } finally {
      if (!signal?.aborted) setLoadingPromptSets(false);
    }
  }, [requestedTargetId]);

  useEffect(() => {
    const controller = new AbortController();
    void loadBenchmarks({ signal: controller.signal });
    void loadPromptSets(controller.signal);
    return () => {
      controller.abort();
      earlierRequest.current?.abort();
    };
  }, [loadBenchmarks, loadPromptSets]);

  const refreshHistory = useCallback(() => { void loadBenchmarks({ keepLoadingState: true }); }, [loadBenchmarks]);
  const monitor = useBenchmarkRunMonitor(refreshHistory);
  const runProgress = monitor.progress;
  const runBusy = runPending || Boolean(monitor.runId);

  const latestRuns = useMemo(
    () => (data?.benchmarkHistory || []).slice(0, historyLimit),
    [data?.benchmarkHistory, historyLimit],
  );
  async function showEarlierRuns() {
    if (!data || earlierRequest.current) return;
    const nextLimit = historyLimit + 6;
    const cursor = data.nextCursor;
    if (nextLimit <= data.benchmarkHistory.length || !cursor) {
      setHistoryLimit(nextLimit);
      return;
    }
    const controller = new AbortController();
    earlierRequest.current = controller;
    setLoadingEarlier(true);
    setEarlierError(false);
    try {
      const query = new URLSearchParams({ beforeId: cursor });
      const response = await fetch(`${BENCHMARK_HISTORY_API_PATH}?${query}`, { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error("History page unavailable");
      const page: BenchmarkHistoryListPage = await response.json();
      if (controller.signal.aborted) return;
      setData((current) => {
        if (!current || current.nextCursor !== cursor) return current;
        const seen = new Set(current.benchmarkHistory.map((run) => run.id));
        return { ...current, nextCursor: page.nextCursor,
          benchmarkHistory: [...current.benchmarkHistory, ...page.benchmarkHistory.filter((run) => !seen.has(run.id))] };
      });
      setHistoryLimit(nextLimit);
    } catch {
      if (!controller.signal.aborted) setEarlierError(true);
    } finally {
      earlierRequest.current = null;
      if (!controller.signal.aborted) setLoadingEarlier(false);
    }
  }
  const releaseEvidence = useMemo(
    () => (data?.benchmarkReleaseEvidenceSummary?.entries || [])
      .filter((entry) => entry.status === "matched").slice(0, 4),
    [data?.benchmarkReleaseEvidenceSummary],
  );
  const availableDatasets = useMemo(
    () => (qualifiedDataset ? [...benchmarkDatasets, qualifiedDataset] : benchmarkDatasets),
    [qualifiedDataset],
  );
  const selectedTargetCapabilities = useMemo(
    () =>
      selectedTargets.map((target) => ({
        target,
        assessment: assessBenchmarkTargetModality(target, promptModality),
      })),
    [promptModality, selectedTargets],
  );
  const selectedDataset = useMemo(
    () => availableDatasets.find((dataset) => dataset.id === datasetId) || null,
    [availableDatasets, datasetId],
  );
  const progressPercent =
    runProgress && runProgress.totalSamples > 0
      ? Math.max(0, Math.min(100, Math.round((runProgress.completedSamples / runProgress.totalSamples) * 100)))
      : null;

  function toggleTarget(targetId: string) {
    const ids = selection ?? [...selectedTargetIds, ...missingTargets];
    setSelection(ids.includes(targetId) ? ids.filter((id) => id !== targetId) : [...ids, targetId]);
  }

  async function handleRunBenchmark(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (runBusy || missingTargets.length || runMode === "personal-pack") return;
    setRunError("");
    const normalizedPrompt = prompt.trim();
    if (!selectedTargetIds.length) {
      setRunError(isEnglish ? "Select at least one target." : "请至少选择一个模型。");
      return;
    }
    if (runMode === "prompt" && !normalizedPrompt) {
      setRunError(isEnglish ? "Prompt is required." : "请输入评测问题。");
      return;
    }
    if (runMode === "prompt" && promptModality !== "text" && !promptMediaUrl.trim()) {
      setRunError(
        isEnglish
          ? `A ${promptModality} URL is required.`
          : `请填写${promptModality === "image" ? "图片" : "视频"}地址。`,
      );
      return;
    }
    if (runMode === "prompt-set" && !promptSetId) {
      setRunError(isEnglish ? "Select a prompt set." : "请选择一个已保存的题包。");
      return;
    }
    if (personalRun && (!Number.isInteger(Number(personalMaxTokens)) || Number(personalMaxTokens) < 32 || Number(personalMaxTokens) > outputBudgetLimit)) {
      setRunError(isEnglish ? "Enter a whole output token budget between 32 and " + outputBudgetLimit + "." : "每题最大输出 token 须为 32 至 " + outputBudgetLimit + " 之间的整数。");
      return;
    }
    if (runMode === "dataset" && !datasetId) {
      setRunError(isEnglish ? "Select a dataset." : "请选择数据集。");
      return;
    }
    if (runMode === "suite" && !suiteId) {
      setRunError(isEnglish ? "Select a milestone suite." : "请选择里程碑评测集。");
      return;
    }
    const runId = `bench-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    monitor.track(runId);
    setRunPending(true);
    try {
      const response = await fetch(BENCHMARK_RUN_API_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          runId,
          benchmarkMode:
            runMode === "dataset" ? "dataset" : runMode === "suite" ? "suite" : "prompt",
          prompt: runMode === "prompt" ? normalizedPrompt : undefined,
          media:
            runMode === "prompt" && promptModality !== "text"
              ? [
                  {
                    type: promptModality,
                    url: promptMediaUrl.trim(),
                    detail: "auto",
                    ...(promptModality === "video" ? { fps: 1 } : {}),
                  },
                ]
              : undefined,
          promptSetId: runMode === "prompt-set" ? promptSetId : undefined,
          maxTokens: personalRun ? Number(personalMaxTokens) : undefined,
          datasetId: runMode === "dataset" ? datasetId : undefined,
          datasetSampleLimit: runMode === "dataset" ? datasetSampleLimit : undefined,
          suiteId: runMode === "suite" ? suiteId : undefined,
          targetIds: selectedTargetIds,
          runs,
          contextWindow,
          providerProfile,
          thinkingMode,
          runNote: `Started from /benchmarks (${runMode}).`,
        }),
      });
      const payload = (await response.json()) as AgentBenchmarkResponse & {
        error?: string;
        warning?: string;
      };
      if (!response.ok || payload.ok === false) {
        monitor.finish(runId);
        throw new Error(payload.error || payload.warning || "Benchmark run failed.");
      }
      monitor.finish(runId);
      setData((current) => ({
        nextCursor: current?.nextCursor,
        generatedAt: payload.generatedAt,
        benchmarkHistory: [
          {
            id: payload.runId || runId,
            runId: payload.runId || runId,
            generatedAt: payload.generatedAt,
            prompt: payload.prompt,
            benchmarkMode: payload.benchmarkMode,
            promptSetId: payload.promptSetId,
            promptSetLabel: payload.promptSetLabel,
            hasFiveQuestionReview: payload.fiveQuestionSnapshot?.length === 5,
            personalQuestionCount: payload.personalCaseSnapshot?.length,
            datasetLabel: payload.datasetLabel,
            suiteLabel: payload.suiteLabel,
            contextWindow: payload.contextWindow,
            runs: payload.runs,
            providerProfile: payload.providerProfile,
            thinkingMode: payload.thinkingMode,
            results: payload.results.map((result) => ({ ...result, ruleVerdicts: countBenchmarkRuleVerdicts(result.samples) })),
          },
          ...(current?.benchmarkHistory || []),
        ],
        benchmarkReleaseEvidenceSummary: current?.benchmarkReleaseEvidenceSummary ?? null,
      }));
      void loadBenchmarks({ keepLoadingState: true });
    } catch (submitError) {
      setRunError(
        submitError instanceof Error
          ? submitError.message
          : "Benchmark run failed.",
      );
    } finally {
      setRunPending(false);
    }
  }

  return (
    <StudioSurface
      accent="amber"
      className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)] 2xl:grid-cols-[400px_minmax(0,1fr)]"
    >
        <aside className="rounded-[28px] border border-white/10 bg-slate-950/75 p-5 shadow-[0_26px_70px_rgba(2,6,23,0.45)] backdrop-blur">
          <div className="pb-1">
            <h1 className="text-2xl font-semibold text-white">{isEnglish ? "Evaluate models" : "模型评测"}</h1>
            <p className="mt-2 text-sm text-slate-400">{isEnglish
              ? "Run your own questions on the models you choose, then review the answers side by side."
              : "选择任务和模型，运行后逐题查看回答。"}</p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/benchmarks/upgrade" className="rounded-full bg-amber-200 px-4 py-2 text-sm font-semibold text-slate-950">
              {isEnglish ? "Compare an upgrade" : "换模评测"}
            </Link>
            <Link href="/benchmarks/device-check" className="rounded-full border border-cyan-300/30 px-4 py-2 text-sm text-cyan-100">
              {isEnglish ? "Device & load check" : "设备与并发测试"}
            </Link>
            <a href="#benchmark-history" className="rounded-full border border-amber-300/25 px-4 py-2 text-sm text-amber-100">
              {isEnglish ? "Run history" : "历史答卷"}
            </a>
            <Link
              href={BENCHMARK_RESCUE_PATH}
              className="rounded-full border border-white/15 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-white/10"
            >
              {isEnglish ? "Simple suite runner" : "简易评测"}
            </Link>
            <Link
              href="/compare"
              className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm font-medium text-cyan-100 transition hover:bg-cyan-400/20"
            >
              {isEnglish ? "Compare" : "对比"}
            </Link>
          </div>
          <UserManagedEndpointControl isEnglish={isEnglish} />
          <form
            onSubmit={handleRunBenchmark}
            className="mt-5 space-y-4 border-t border-white/10 pt-5"
          >
            <div>
              <label className="text-xs uppercase tracking-[0.2em] text-slate-500">
                {isEnglish ? "Workload" : "运行模式"}
              </label>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    ["personal-pack", isEnglish ? "My task packs" : "我的任务包"],
                    ["prompt", isEnglish ? "Single question" : "单题"],
                    ["prompt-set", isEnglish ? "Run a saved pack" : "已存题包"],
                    ["dataset", isEnglish ? "Dataset" : "数据集"],
                    ["suite", isEnglish ? "Suite" : "评测集"],
                  ] as Array<[BenchmarkRunMode, string]>
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={runMode === mode}
                    disabled={mode === "personal-pack" && loadingPromptSets}
                    onClick={() => {
                      setRunMode(mode);
                      setRunError("");
                    }}
                    className={`${mode === "personal-pack" ? "col-span-2 " : ""}min-h-9 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      runMode === mode
                        ? "border-amber-300/35 bg-amber-300/15 text-amber-100"
                        : "border-white/10 bg-white/[0.04] text-slate-400 hover:bg-white/[0.07]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {runMode === "prompt" ? (
              <div>
                <label htmlFor="benchmark-single-question" className="text-xs uppercase tracking-[0.2em] text-slate-500">
                  {isEnglish ? "Question" : "评测问题"}
                </label>
                <textarea
                  id="benchmark-single-question"
                  placeholder={isEnglish ? "Enter a question for the selected models" : "输入要发给所选模型的问题"}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  rows={4}
                  className="mt-2 w-full resize-none rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-amber-300/40"
                />
                <div className="mt-3">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500">
                    {isEnglish ? "Native input" : "输入类型"}
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {(["text", "image", "video"] as AgentBenchmarkModality[]).map(
                      (modality) => (
                        <button
                          key={modality}
                          type="button"
                          onClick={() => setPromptModality(modality)}
                          className={`min-h-9 rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                            promptModality === modality
                              ? "border-cyan-300/35 bg-cyan-300/15 text-cyan-100"
                              : "border-white/10 bg-white/[0.04] text-slate-400 hover:bg-white/[0.07]"
                          }`}
                        >
                          {isEnglish ? modality : ({text:"文本", image:"图片", video:"视频", audio:"音频", document:"文档"})[modality]}
                        </button>
                      ),
                    )}
                  </div>
                </div>
                {promptModality !== "text" ? (
                  <label className="mt-3 block text-[11px] uppercase tracking-[0.18em] text-slate-500">
                    {promptModality} URL
                    <input
                      type="url"
                      value={promptMediaUrl}
                      onChange={(event) => setPromptMediaUrl(event.target.value)}
                      placeholder="https://..."
                      className="mt-2 w-full rounded-lg border border-white/10 bg-slate-950/80 px-3 py-2 text-sm normal-case text-slate-100 outline-none placeholder:text-slate-600 focus:border-cyan-300/40"
                    />
                  </label>
                ) : null}
                {promptModality !== "text" && selectedTargetCapabilities.length ? (
                  <div className="mt-3 space-y-1.5">
                    {selectedTargetCapabilities.map(({ target, assessment }) => (
                      <div
                        key={target.id}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="truncate text-slate-400">{target.label}</span>
                        <span
                          className={
                            assessment.supported ? "text-emerald-200" : "text-amber-200"
                          }
                        >
                          {assessment.supported
                            ? isEnglish
                              ? "verified"
                              : "已验证"
                            : isEnglish
                              ? "will skip"
                              : "将跳过"}
                          {assessment.officialDocsUrl ? (
                            <a
                              href={assessment.officialDocsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="ml-1 underline decoration-white/30 underline-offset-2"
                            >
                              docs
                            </a>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {runMode === "personal-pack" ? (
              <PersonalPromptSetEditor
                isEnglish={isEnglish}
                sets={promptSets}
                selectedId={promptSetId}
                onSaved={(saved) => {
                  setPromptSets((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
                  setPromptSetId(saved.id);
                  setRunMode((mode) => mode === "personal-pack" ? "prompt-set" : mode);
                  setRunError("");
                }}
              />
            ) : null}

            {runMode === "prompt-set" ? (
              <label className="block text-xs uppercase tracking-[0.2em] text-slate-500">
                {isEnglish ? "Select a pack version" : "选择题包版本"}
                <select
                  value={promptSetId}
                  id="benchmark-prompt-set"
                  onChange={(event) => setPromptSetId(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm normal-case text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {promptSets.map((promptSet) => (
                    <option key={promptSet.id} value={promptSet.id}>
                      {promptSet.label} · {promptSet.prompts.length}{(promptSet.personalCases || promptSet.fiveQuestionNotes) && ` · ${promptSet.id.slice(-8)}`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {personalRun && <label className="block text-xs text-slate-300">
              {isEnglish ? "Maximum output tokens per question" : "每题最大输出 token"}
              <input type="number" min={32} max={outputBudgetLimit} step={1} value={personalMaxTokens}
                onChange={(event) => setPersonalMaxTokens(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100" />
              <span className="mt-1 block text-xs text-slate-400">32–{outputBudgetLimit} tokens · {isEnglish
                ? "Longer answers may take more time. The runtime’s context window must fit the input and output."
                : "长输出可能耗时更久。输入和输出共用上下文窗口，必要时请调大运行实例的窗口。"}</span>
            </label>}

            {runMode === "dataset" ? (
              <div className="space-y-3">
                <label className="block text-xs uppercase tracking-[0.2em] text-slate-500">
                  Dataset
                  <select
                    value={datasetId}
                    onChange={(event) => {
                      const nextId = event.target.value;
                      const nextDataset = availableDatasets.find((entry) => entry.id === nextId);
                      setDatasetId(nextId);
                      setDatasetSampleLimit(nextDataset?.sampleCount || 1);
                    }}
                    className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm normal-case text-slate-100 outline-none focus:border-amber-300/40"
                  >
                    {availableDatasets.map((dataset) => (
                      <option key={dataset.id} value={dataset.id}>
                        {dataset.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs uppercase tracking-[0.2em] text-slate-500">
                  {isEnglish ? "Samples" : "采样数"}
                  <input
                    type="number"
                    min={1}
                    max={selectedDataset?.sampleCount || 1}
                    value={datasetSampleLimit}
                    onChange={(event) =>
                      setDatasetSampleLimit(
                        Math.max(
                          1,
                          Math.min(
                            selectedDataset?.sampleCount || 1,
                            Number(event.target.value) || 1,
                          ),
                        ),
                      )
                    }
                    className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm normal-case text-slate-100 outline-none focus:border-amber-300/40"
                  />
                </label>
              </div>
            ) : null}

            {runMode === "suite" ? (
              <label className="block text-xs uppercase tracking-[0.2em] text-slate-500">
                {isEnglish ? "Milestone suite" : "里程碑评测集"}
                <select
                  value={suiteId}
                  onChange={(event) => setSuiteId(event.target.value)}
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm normal-case text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {benchmarkMilestoneSuites.map((suite) => (
                    <option key={suite.id} value={suite.id}>
                      {suite.label} · {suite.workloads.length}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-sm font-semibold text-white">
                  {isEnglish ? "Run controls" : "运行控制"}
                </label>
                <span className="text-xs text-slate-500">
                  {selectedTargets.length} {isEnglish ? "selected" : "已选"}
                </span>
              </div>
              <div className="mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
                {targetError && <p role="alert">{targetError} <button type="button" onClick={refreshTargets}>{isEnglish ? "Retry" : "重试"}</button></p>}
                {missingTargets.length > 0 && <p role="alert" className="text-amber-200">
                  {isEnglish ? "Unknown target" : "找不到目标模型"} · {missingTargets.join(", ")}
                  <button type="button" className="ml-2 underline" onClick={() => setSelection(selectedTargetIds)}>
                    {isEnglish ? "Remove missing targets" : "移除失效选择"}
                  </button>
                </p>}
                {agentTargets.map((target) => (
                  <label
                    key={target.id}
                    className="flex cursor-pointer items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5 transition hover:bg-white/[0.07]"
                  >
                    <input
                      type="checkbox"
                      checked={selectedTargetIds.includes(target.id)}
                      onChange={() => toggleTarget(target.id)}
                      className="mt-1 h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-300"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-100">
                        {target.label}
                      </span>
                      <span className="mt-0.5 block text-[11px] uppercase tracking-[0.16em] text-slate-500">
                        {target.execution} · {target.providerLabel} · {target.modelDefault}{target.quantizationLabel && ` · ${target.quantizationLabel}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {isEnglish ? "Runs" : "每题次数"}
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={runs}
                  onChange={(event) =>
                    setRuns(Math.max(1, Number(event.target.value) || 1))
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                />
              </label>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {isEnglish ? "Context" : "上下文长度"}
                <input
                  type="number"
                  min={1024}
                  step={1024}
                  value={contextWindow}
                  onChange={(event) =>
                    setContextWindow(Math.max(1024, Number(event.target.value) || 4096))
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {isEnglish ? "Provider" : "运行策略"}
                <select
                  value={providerProfile}
                  onChange={(event) =>
                    setProviderProfile(event.target.value as AgentProviderProfile)
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {providerProfileOptions.map((option) => (
                    <option key={option} value={option}>
                      {isEnglish ? option : ({speed:"速度优先",balanced:"均衡","tool-first":"工具优先",standard:"标准",thinking:"思考"})[option]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {isEnglish ? "Thinking" : "思考模式"}
                <select
                  value={thinkingMode}
                  onChange={(event) =>
                    setThinkingMode(event.target.value as AgentThinkingMode)
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {thinkingModeOptions.map((option) => (
                    <option key={option} value={option}>
                      {isEnglish ? option : ({speed:"速度优先",balanced:"均衡","tool-first":"工具优先",standard:"标准",thinking:"思考"})[option]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {runProgress || runBusy ? (
              <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-3 py-3">
                <div className="flex items-center justify-between gap-3 text-xs text-amber-100">
                  <span role="status">{runProgress
                    ? (isEnglish ? runProgress.status : { pending: "准备中", running: "评测中", completed: "已完成", failed: "评测失败", stopped: "已停止", abandoned: "已放弃" }[runProgress.status])
                    : (isEnglish ? "Starting" : "启动中")}</span>
                  {progressPercent !== null && <span>{progressPercent}%</span>}
                </div>
                <div role="progressbar" aria-label={isEnglish ? "Evaluation progress" : "评测完成进度"}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent ?? undefined}
                  className="mt-2 h-2 overflow-hidden rounded-full bg-slate-950/70">
                  {progressPercent !== null && <div className="h-full rounded-full bg-amber-300 transition-all"
                    style={{ width: `${progressPercent}%` }} />}
                </div>
                {runProgress ? (
                  <p className="mt-2 text-xs text-amber-100/80">
                    {runProgress.completedSamples}/{runProgress.totalSamples} {isEnglish ? "samples" : "份答卷"}
                    {runProgress.lastCompletedTargetLabel
                      ? ` · ${runProgress.lastCompletedTargetLabel}`
                      : ""}
                  </p>
                ) : null}
              </div>
            ) : null}

            {runProgress?.error && !runError && <p role="alert" className="text-sm text-rose-200">{runProgress.error}</p>}
            {monitor.monitorError && <div className="space-y-2 text-sm text-amber-200">
              <p role="status">{monitor.monitorError === "disconnected"
                ? (isEnglish ? "Connection lost. Retrying this run automatically…" : "进度连接中断，正在自动重新连接这次评测…")
                : monitor.monitorError === "stop-unconfirmed"
                  ? (isEnglish ? "The stop request was not confirmed. Tracking continues. You can retry stopping this run." : "尚未收到停止确认，仍在跟踪这次评测。可以再次点击“停止本次评测”。")
                : monitor.monitorError === "awaiting-record"
                  ? (isEnglish ? "Waiting for the server to register this run…" : "正在等待服务端登记这次评测…")
                  : monitor.monitorError === "missing"
                    ? (isEnglish ? "The server still has no progress record. Tracking continues. Leaving this view will not stop a server job." : "服务端仍未找到进度记录。页面将继续重试；结束跟踪后，服务端已接收的任务仍可继续执行。")
                    : monitor.monitorError}</p>
              {monitor.monitorError === "missing" && !runPending && <button type="button"
                className="rounded-xl border border-amber-300/30 px-3 py-2 text-sm"
                onClick={() => monitor.finish(monitor.runId)}>
                {isEnglish ? "End tracking in this tab" : "结束本页跟踪"}
              </button>}
            </div>}
            {monitor.runId && runProgress && <button type="button" disabled={monitor.stopping || Boolean(runProgress.controlAction)}
              onClick={() => void monitor.stop()} className="rounded-xl border border-amber-300/30 px-3 py-2 text-sm disabled:opacity-50">
              {monitor.stopping || runProgress.controlAction ? (isEnglish ? "Stopping…" : "正在停止…") : (isEnglish ? "Stop this run" : "停止本次评测")}
            </button>}
            {runError ? (
              <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
                {runError}
              </div>
            ) : null}

            {personalRun && selectedPack && selectedTargetIds.length > 0 && <p className="text-sm text-slate-300" aria-live="polite">
              {isEnglish
                ? `${selectedPack.prompts.length} questions × ${selectedTargetIds.length} models × ${runs} rounds = ${selectedPack.prompts.length * selectedTargetIds.length * runs} planned answers`
                : `${selectedPack.prompts.length} 题 × ${selectedTargetIds.length} 个模型 × ${runs} 轮，共 ${selectedPack.prompts.length * selectedTargetIds.length * runs} 份答卷`}
            </p>}
            <button
              type="submit"
              disabled={runBusy || Boolean(missingTargets.length) || runMode === "personal-pack" || !selectedTargetIds.length || (runMode === "prompt-set" && !promptSetId)}
              className="w-full rounded-full border border-amber-300/30 bg-amber-300 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {runMode === "personal-pack"
                ? isEnglish ? "Save your questions before running" : "先保存题集，再开始评测"
                : runBusy
                ? isEnglish
                  ? "Running..."
                  : "运行中..."
                : isEnglish
                  ? "Start benchmark"
                  : "开始评测"}
            </button>
          </form>
        </aside>

        <section id="benchmark-history" className="min-w-0 scroll-mt-16 rounded-[28px] border border-white/10 bg-slate-950/75 p-5 shadow-[0_26px_70px_rgba(2,6,23,0.45)] backdrop-blur">
          <div className="flex flex-col gap-3 border-b border-white/10 pb-4 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <p className="text-sm text-slate-300">
                {isEnglish ? "Run history" : "历史答卷"}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                {pending
                  ? isEnglish
                    ? "Loading..."
                    : "加载中..."
                  : `${isEnglish ? "Updated" : "更新于"} ${formatDateTime(data?.generatedAt)}`}
              </p>
            </div>
            {error ? (
              <div className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
                {error}
              </div>
            ) : null}
          </div>

          <details className="mt-3 rounded-xl border border-white/10 p-3" open={formalOpen}
            onToggle={(event) => setFormalOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer text-sm text-slate-300">
              {isEnglish ? "Benchmark standards, official runs and reproducibility" : "正式评测、标准与复现"}
            </summary>
            <div className="flex min-w-0 flex-col">
              {(formalOpen || runMode === "dataset") && <BenchmarkStandardsPanel
                isEnglish={isEnglish} onQualifiedDatasetChange={setQualifiedDataset} />}
              {formalOpen && <>
                <Math500OfficialRunPanel isEnglish={isEnglish} />
                <Math500ReproducibilityPanel isEnglish={isEnglish} />
                <div className={reviewFirst ? "order-first min-w-0" : "min-w-0"}>
                  <BenchmarkDecisionIntelligencePanel isEnglish={isEnglish} />
                </div>
              </>}
            </div>
          </details>

          <div className="mt-5 grid min-w-0 gap-4">
            <div className="space-y-3">
              {latestRuns.length ? (
                latestRuns.map((run, runIndex) => (
                  <article
                    key={run.id}
                    id={runIndex === 0 ? "latest-live-benchmark-run" : undefined}
                    data-evidence-ready={runIndex === 0 ? true : undefined}
                    className="rounded-3xl border border-white/10 bg-black/20 p-4"
                  >
                    <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-base font-semibold text-white">
                            {summarizeRun(run, isEnglish)}
                          </p>
                          <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">
                            {run.benchmarkMode || "prompt"}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-slate-500">
                          {formatDateTime(run.generatedAt)} · {run.runs} runs ·{" "}
                          {run.contextWindow >= 1024
                            ? `${Math.round(run.contextWindow / 1024)}K`
                            : run.contextWindow}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                          {run.providerProfile || "default"}
                        </span>
                        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                          {run.thinkingMode || "standard"}
                        </span>
                        <a
                          href={`${BENCHMARK_EXPORT_API_PATH}?format=issue-summary&runId=${encodeURIComponent(run.id)}`}
                          className="border border-cyan-300/20 bg-cyan-300/10 px-2.5 py-1 font-semibold text-cyan-100 hover:bg-cyan-300/20"
                        >
                          {isEnglish ? "Issue summary" : "问题摘要"}
                        </a>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 lg:grid-cols-2">
                      {run.results.slice(0, 4).map((result) => (
                        <div
                          key={`${run.id}:${result.targetId}:${result.providerProfile || "default"}:${result.thinkingMode || "standard"}`}
                          className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <p className="text-sm font-medium text-white">
                                {result.targetLabel}
                              </p>
                              <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-slate-500">
                                {result.execution || (isEnglish ? "Unknown runtime" : "运行时未知")} · {isEnglish ? "Execution completed" : "执行成功"} {result.okRuns}/{result.runs}
                              </p>
                            </div>
                            <div className="text-right text-xs text-slate-200">
                              {result.ruleVerdicts?.judged ? <>
                                <p className="font-semibold">{isEnglish ? "Rule passes" : "规则通过"} {result.ruleVerdicts.passed}/{result.ruleVerdicts.judged}</p>
                                {result.ruleVerdicts.judged < result.runs && <p className="text-slate-400">
                                  {isEnglish ? "Unscored" : "未评分"} {result.runs - result.ruleVerdicts.judged}
                                </p>}
                              </> : !result.ruleVerdicts && typeof result.passRate === "number" ? (
                                <p>{isEnglish ? "Recorded rule pass rate" : "历史规则通过率"} {result.passRate.toFixed(0)}%</p>
                              ) : <p className="text-slate-400">{isEnglish ? "Rules unscored" : "规则未评分"}</p>}
                            </div>
                          </div>
                          <BenchmarkModelEvidence identity={result.modelIdentity} isEnglish={isEnglish} />
                          <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-400">
                            <div>
                              <p className="text-slate-500">{isEnglish ? "First response" : "首段响应"}</p>
                              <p className="mt-1 text-slate-100">
                                {formatMetric(result.avgFirstTokenLatencyMs, "ms")}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">{isEnglish ? "Total time" : "总耗时"}</p>
                              <p className="mt-1 text-slate-100">
                                {formatMetric(result.avgLatencyMs, "ms")}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">tokens/s</p>
                              <p className="mt-1 text-slate-100">
                                {formatMetric(result.avgTokenThroughputTps)}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {run.promptSetId && promptSets.some((set) => set.id === run.promptSetId) && (
                      <button type="button" className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-xs"
                        onClick={() => {
                          setPromptSetId(run.promptSetId!);
                          setRunMode("prompt-set");
                          setRunError("");
                          requestAnimationFrame(() => document.getElementById("benchmark-prompt-set")?.focus());
                        }}>
                        {isEnglish ? "Use this task pack version" : "选用这版题包"}
                      </button>
                    )}
                    {(run.hasFiveQuestionReview || Boolean(run.personalQuestionCount)) && (
                      <PersonalRunReview sets={promptSets} logId={run.id} isEnglish={isEnglish} questionCount={run.personalQuestionCount} />
                    )}
                  </article>
                ))
              ) : (
                <div className="rounded-3xl border border-white/10 bg-black/20 px-4 py-5 text-sm text-slate-500">
                  {pending
                    ? isEnglish
                      ? "Loading benchmark history..."
                      : "正在读取答卷…"
                    : isEnglish
                      ? "No benchmark runs yet."
                      : "还没有答卷。运行一次评测后，可在这里查看每个模型的回答和耗时。"}
                </div>
              )}
              {earlierError && <p role="alert" className="text-sm text-rose-200">
                {isEnglish ? "Could not load earlier runs. Try again below." : "未能读取更早的记录，请重试。"}
              </p>}
              {((data?.benchmarkHistory.length ?? 0) > historyLimit || data?.nextCursor) && (
                <button type="button" disabled={loadingEarlier} className="w-full rounded-xl border border-white/15 p-2 text-sm disabled:opacity-60"
                  onClick={showEarlierRuns}>
                  {loadingEarlier ? (isEnglish ? "Loading earlier runs…" : "正在读取更早的记录…")
                    : (isEnglish ? "Show earlier runs" : "加载更多")}
                </button>
              )}
            </div>

            {releaseEvidence.length > 0 && <details className="space-y-3 rounded-lg border border-white/10 p-4">
              <summary className="text-sm">{isEnglish ? "Pinned results" : "已选发布记录"} · {releaseEvidence.length}</summary>
              {data?.benchmarkReleaseEvidenceSummary ? (
                <div className="rounded-3xl border border-cyan-300/15 bg-cyan-300/10 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {isEnglish ? "Release note summary" : "发布说明摘要"}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-cyan-100/70">
                        {isEnglish
                          ? "Pinned evidence grouped from stored benchmark runs."
                          : "按已选评测记录汇总。"}
                      </p>
                    </div>
                    <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-[11px] text-cyan-100">
                      {data.benchmarkReleaseEvidenceSummary.totals.groupCount}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                        {isEnglish ? "Matched" : "已匹配"}
                      </p>
                      <p className="mt-1 font-semibold text-white">
                        {data.benchmarkReleaseEvidenceSummary.totals.matchedRunCount}/
                        {data.benchmarkReleaseEvidenceSummary.totals.evidenceCount}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                        {isEnglish ? "Success" : "成功率"}
                      </p>
                      <p className="mt-1 font-semibold text-white">
                        {data.benchmarkReleaseEvidenceSummary.totals.successRatePct}%
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 space-y-2">
                    {data.benchmarkReleaseEvidenceSummary.releaseNoteDraft.slice(0, 2).map((line) => (
                      <p
                        key={line}
                        className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs leading-5 text-slate-300"
                      >
                        {line}
                      </p>
                    ))}
                  </div>
                </div>
              ) : null}
              <div className="rounded-3xl border border-white/10 bg-black/20 p-4">
                <p className="text-sm font-semibold text-white">
                  {isEnglish ? "Release evidence" : "发布证据"}
                </p>
                <div className="mt-3 space-y-3">
                  {releaseEvidence.length ? (
                    releaseEvidence.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-2xl border border-white/10 bg-slate-950/70 px-3 py-3"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm text-slate-100">
                            {entry.label || entry.runId || entry.id}
                          </p>
                          <span className="rounded-full border border-amber-300/20 bg-amber-300/10 px-2 py-0.5 text-[11px] text-amber-100">
                            {entry.matchSource || "recent"}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-slate-500">
                          {formatDateTime(entry.generatedAt)}
                        </p>
                        {entry.note ? (
                          <p className="mt-2 text-xs leading-5 text-slate-400">
                            {entry.note}
                          </p>
                        ) : null}
                      </div>
                    ))
                  ) : (
                    <p className="text-sm text-slate-500">
                      {pending
                        ? isEnglish
                          ? "Loading..."
                          : "加载中..."
                        : isEnglish
                          ? "No pinned evidence yet."
                          : "暂无固定发布证据。"}
                    </p>
                  )}
                </div>
              </div>
            </details>}
          </div>
        </section>
    </StudioSurface>
  );
}
