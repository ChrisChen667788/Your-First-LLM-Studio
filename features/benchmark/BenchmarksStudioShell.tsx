"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { UpgradeArtwork } from "./UpgradeArtwork";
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

function summarizeRun(run: BenchmarkHistoryRun, ui: ReturnType<typeof useInterfaceText>) {
  if (run.benchmarkMode === "suite") {
    return run.suiteLabel || (ui("评测集", "Suite benchmark", "評測集", "평가 모음", "評価スイート"));
  }
  if (run.benchmarkMode === "dataset") {
    return run.datasetLabel || (ui("数据集评测", "Dataset benchmark", "資料集評測", "데이터 세트 평가", "データセット評価"));
  }
  if (run.promptSetLabel) {
    return run.promptSetLabel;
  }
  return run.prompt;
}

export function BenchmarksStudioShell({ requestedTargetId }: { requestedTargetId?: string } = {}) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const isEnglish = !locale.startsWith("zh");
  const inputLabels = {
    text: ui("文本", "Text", "文字", "텍스트", "テキスト"),
    image: ui("图片", "Image", "圖片", "이미지", "画像"),
    video: ui("视频", "Video", "影片", "동영상", "動画"),
    audio: ui("音频", "Audio", "音訊", "오디오", "音声"),
    document: ui("文档", "Document", "文件", "문서", "文書"),
  };
  const strategyLabels = {
    speed: ui("速度优先", "Speed first", "速度優先", "속도 우선", "速度優先"),
    balanced: ui("均衡", "Balanced", "均衡", "균형", "バランス"),
    "tool-first": ui("工具优先", "Tools first", "工具優先", "도구 우선", "ツール優先"),
    standard: ui("标准", "Standard", "標準", "표준", "標準"),
    thinking: ui("思考", "Thinking", "思考", "심층 추론", "思考"),
  };
  const progressLabels = {
    pending: ui("准备中", "Preparing", "準備中", "준비 중", "準備中"),
    running: ui("评测中", "Running", "評測中", "평가 중", "評価中"),
    completed: ui("已完成", "Completed", "已完成", "완료", "完了"),
    failed: ui("评测失败", "Benchmark failed", "評測失敗", "평가 실패", "評価失敗"),
    stopped: ui("已停止", "Stopped", "已停止", "중지됨", "停止"),
    abandoned: ui("已放弃", "Abandoned", "已放棄", "취소됨", "中止"),
  };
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
  const [modelFilter, setModelFilter] = useState("");
  const [showModels, setShowModels] = useState(false);
  const search = modelFilter.trim().toLowerCase();
  const filteredTargets = search ? agentTargets.filter(target =>
    [target.label, target.id, target.modelDefault, target.providerLabel, target.quantizationLabel]
      .some(field => field?.toLowerCase().includes(search))) : agentTargets;
  const visibleTargets = showModels ? filteredTargets : filteredTargets.slice(0, 4);
  const shownIds = new Set(visibleTargets.map(target => target.id));
  const hiddenSelection = selectedTargets.filter(target => !shownIds.has(target.id));
  const providers = selectedTargets.filter(target => target.execution !== "local");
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
      setRunError(ui("请至少选择一个模型。", "Select at least one target.", "請至少選擇一個模型。", "모델을 하나 이상 선택하세요.", "モデルを1つ以上選択してください。"));
      return;
    }
    if (runMode === "prompt" && !normalizedPrompt) {
      setRunError(ui("请输入评测问题。", "Prompt is required.", "請輸入評測問題。", "평가 질문을 입력하세요.", "評価する質問を入力してください。"));
      return;
    }
    if (runMode === "prompt" && promptModality !== "text" && !promptMediaUrl.trim()) {
      setRunError(
        ui(`请填写${inputLabels[promptModality]}地址。`, `Enter a URL for the selected input (${inputLabels[promptModality]}).`, `請填寫${inputLabels[promptModality]}網址。`, `${inputLabels[promptModality]} URL을 입력하세요.`, `${inputLabels[promptModality]}の URL を入力してください。`),
      );
      return;
    }
    if (runMode === "prompt-set" && !promptSetId) {
      setRunError(ui("请选择一个已保存的题包。", "Select a prompt set.", "請選擇一個已儲存的題包。", "저장한 문제 묶음을 선택하세요.", "保存済みの問題セットを選択してください。"));
      return;
    }
    if (personalRun && (!Number.isInteger(Number(personalMaxTokens)) || Number(personalMaxTokens) < 32 || Number(personalMaxTokens) > outputBudgetLimit)) {
      setRunError(ui(`每题最大输出 token 须为 32 至 ${outputBudgetLimit} 之间的整数。`, `Enter a whole output token budget between 32 and ${outputBudgetLimit}.`, `每題最大輸出 token 須為 32 至 ${outputBudgetLimit} 之間的整數。`, `최대 출력 토큰은 32~${outputBudgetLimit} 사이의 정수여야 합니다.`, `最大出力トークンは32〜${outputBudgetLimit}の整数で指定してください。`));
      return;
    }
    if (runMode === "dataset" && !datasetId) {
      setRunError(ui("请选择数据集。", "Select a dataset.", "請選擇資料集。", "데이터 세트를 선택하세요.", "データセットを選択してください。"));
      return;
    }
    if (runMode === "suite" && !suiteId) {
      setRunError(ui("请选择里程碑评测集。", "Select a milestone suite.", "請選擇里程碑評測集。", "마일스톤 평가 모음을 선택하세요.", "マイルストーン評価を選択してください。"));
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
    <StudioSurface className="eval-studio">
        <header className="eval-heading">
          <div>
            <h1>{ui("模型评测", "Benchmarks", "模型評測", "벤치마크", "ベンチマーク")}</h1>
            <p>{ui("用同一组任务测试多个模型，逐题核对回答和耗时。", "Run the same tasks across models, then inspect each answer and its response time.", "用同一組任務測試多個模型，逐題核對回答和耗時。", "여러 모델에 같은 문제를 주고 각 답변과 응답 시간을 비교합니다.", "複数のモデルに同じ課題を与え、回答と所要時間を1問ずつ比較します。")}</p>
          </div>
          <nav aria-label={ui("评测快捷入口", "Evaluation shortcuts", "評測快捷入口", "평가 바로가기", "評価のショートカット")}>
            <Link href="/benchmarks/upgrade"><StudioIcon name="upgrade" size={16}/>{ui("换模评测", "Evaluate upgrade", "換模評測", "모델 교체 평가", "モデル切替の評価")}</Link>
            <Link href="/benchmarks/device-check"><StudioIcon name="device" size={16}/>{ui("设备与并发测试", "Device & load check", "裝置與並行測試", "기기 및 부하 테스트", "デバイスと負荷のテスト")}</Link>
            <a className="eval-jump" href="#benchmark-history"><StudioIcon name="history" size={16}/>{ui("历史答卷", "Run history", "歷程答卷", "실행 기록", "実行履歴")}</a>
            <Link href={BENCHMARK_RESCUE_PATH}><StudioIcon name="play" size={16}/>{ui("简易评测", "Basic benchmark", "簡易評測", "간편 평가", "簡易評価")}</Link>
            <Link href="/compare"><StudioIcon name="compare" size={16}/>{ui("对比", "Compare", "對比", "비교", "比較")}</Link>
          </nav>
        </header>
        <section className="eval-panel eval-builder" aria-labelledby="eval-setup">
          <form onSubmit={handleRunBenchmark} className="space-y-4">
            {(runProgress || runBusy || runError || monitor.monitorError) && (
              <div className="eval-watch" data-active={runBusy} data-status={runProgress?.status ?? "pending"}>
              {(runProgress || runBusy) && <div className="eval-live">
                <div className="eval-live-title">
                  <StudioIcon name={runProgress?.status === "completed" ? "check" : runProgress?.status === "failed" ? "alert" : runProgress?.status === "stopped" ? "info" : "clock"} size={17}/>
                  <span role="status">{runProgress
                    ? (progressLabels[runProgress.status])
                    : (ui("启动中", "Starting", "啓動中", "시작 중", "起動中"))}</span>
                  {progressPercent !== null && <span>{progressPercent}%</span>}
                </div>
                <div role="progressbar" aria-label={ui("评测完成进度", "Evaluation progress", "評測完成進度", "평가 진행률", "評価の進捗")}
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent ?? undefined}
                  className="eval-track">
                  {progressPercent !== null && <div className="eval-fill"
                    style={{ width: `${progressPercent}%` }} />}
                </div>
                {runProgress ? (
                  <p>
                    {runProgress.completedSamples}/{runProgress.totalSamples} {ui("份答卷", "samples", "份答卷", "개 답변", "件の回答")}
                    {runProgress.lastCompletedTargetLabel
                      ? ` · ${runProgress.lastCompletedTargetLabel}`
                      : ""}
                  </p>
                ) : null}
              </div>}

            {runProgress?.error && !runError && <p role="alert" className="text-sm text-rose-200">{runProgress.error}</p>}
            {monitor.monitorError && <div className="space-y-2 text-sm text-amber-200">
              <p role="status">{monitor.monitorError === "disconnected"
                ? (ui("进度连接中断，正在自动重新连接这次评测…", "Connection lost. Retrying this run automatically…", "進度連線中斷，正在自動重新連線這次評測…", "연결이 끊어졌습니다. 진행 상황을 다시 불러오는 중…", "接続が切れました。進捗を再取得しています…"))
                : monitor.monitorError === "stop-unconfirmed"
                  ? (ui("尚未收到停止确认，仍在跟踪这次评测。可以再次点击“停止本次评测”。", "The stop request was not confirmed. Tracking continues. You can retry stopping this run.", "尚未收到停止確認，仍在跟蹤這次評測。可以再次點擊「停止本次評測」。", "중지가 확인되지 않아 계속 추적합니다. 중지를 다시 요청할 수 있습니다.", "停止を確認できないため追跡を続けます。再度停止をリクエストできます。"))
                : monitor.monitorError === "awaiting-record"
                  ? (ui("正在等待服务端登记这次评测…", "Waiting for the server to register this run…", "正在等待伺服器端登記這次評測…", "서버에 실행이 등록되기를 기다리는 중…", "サーバーへの登録を待っています…"))
                  : monitor.monitorError === "missing"
                    ? (ui("服务端仍未找到进度记录。页面将继续重试；结束跟踪后，服务端已接收的任务仍可继续执行。", "The server still has no progress record. Tracking continues. Leaving this view will not stop a server job.", "伺服器端仍未找到進度記錄。頁面將繼續重試；結束跟蹤後，伺服器端已接收的任務仍可繼續執行。", "서버에 아직 기록이 없어 다시 조회합니다. 추적을 종료해도 서버에서 접수한 작업은 계속됩니다.", "サーバーに進捗の記録がないため再確認します。追跡を終了しても受付済みの処理は続きます。"))
                    : monitor.monitorError}</p>
              {monitor.monitorError === "missing" && !runPending && <button type="button"
                className="rounded-xl border border-amber-300/30 px-3 py-2 text-sm"
                onClick={() => monitor.finish(monitor.runId)}>
                {ui("结束本页跟踪", "End tracking in this tab", "結束本頁跟蹤", "이 탭에서 추적 종료", "このタブでの追跡を終了")}
              </button>}
            </div>}
            {monitor.runId && runProgress && <button type="button" disabled={monitor.stopping || Boolean(runProgress.controlAction)}
              onClick={() => void monitor.stop()} className="eval-stop">
              <i aria-hidden="true"/>
              {monitor.stopping || runProgress.controlAction ? (ui("正在停止…", "Stopping…", "正在停止…", "중지 중…", "停止中…")) : (ui("停止本次评测", "Stop this run", "停止本次評測", "이번 실행 중지", "この評価を停止"))}
            </button>}
            {runError ? (
              <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
                {runError}
              </div>
            ) : null}
              </div>
            )}

            <div>
              <h2 id="eval-setup">{ui("运行模式", "Workload", "執行模式", "실행 모드", "実行モード")}</h2>
              <div className="eval-switch" role="group" aria-labelledby="eval-setup">
                {(
                  [
                    ["prompt", ui("单题", "Single question", "單題", "단일 질문", "単一の質問")],
                    ["personal-pack", ui("我的任务包", "My task packs", "我的任務包", "내 문제 묶음", "自分の問題セット")],
                    ["prompt-set", ui("已存题包", "Saved pack", "已存題包", "저장된 묶음", "保存済みセット")],
                    ["dataset", ui("数据集", "Dataset", "資料集", "데이터 세트", "データセット")],
                    ["suite", ui("评测集", "Suite", "評測集", "평가 모음", "評価スイート")],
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
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {runMode === "prompt" ? (
              <div>
                <label htmlFor="benchmark-single-question" className="text-xs uppercase tracking-[0.2em] text-slate-500">
                  {ui("评测问题", "Question", "評測問題", "평가 질문", "評価する質問")}
                </label>
                <textarea
                  id="benchmark-single-question"
                  placeholder={ui("输入要发给所选模型的问题", "Enter a question for the selected models", "輸入要發給所選模型的問題", "선택한 모델에 보낼 질문을 입력하세요", "選択したモデルに送る質問を入力")}
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  rows={3}
                  dir="auto"
                  className="mt-2 w-full resize-y rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-amber-300/40"
                />
                <div className="eval-input">
                  <span id="eval-modality">{ui("输入类型", "Native input", "輸入類型", "입력 형식", "入力形式")}</span>
                  <div className="eval-switch" role="group" aria-labelledby="eval-modality">
                    {(["text", "image", "video"] as AgentBenchmarkModality[]).map(
                      (modality) => (
                        <button
                          key={modality}
                          type="button"
                          onClick={() => setPromptModality(modality)}
                          aria-pressed={promptModality === modality}
                        >
                          {inputLabels[modality]}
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
                            ? ui("已验证", "verified", "已驗證", "확인됨", "確認済み")
                            : ui("将跳过", "will skip", "將跳過", "건너뛸 예정", "スキップ予定")}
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
                {ui("选择题包版本", "Select a pack version", "選擇題包版本", "문제 묶음 버전 선택", "問題セットのバージョンを選択")}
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
              {ui("每题最大输出 token", "Maximum output tokens per question", "每題最大輸出 token", "문제당 최대 출력 토큰", "1問あたりの最大出力トークン")}
              <input type="number" min={32} max={outputBudgetLimit} step={1} value={personalMaxTokens}
                onChange={(event) => setPersonalMaxTokens(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100" />
              <span className="mt-1 block text-xs text-slate-400">32–{outputBudgetLimit} tokens · {ui("长输出可能耗时更久。输入和输出共用上下文窗口，必要时请调大运行实例的窗口。", "Longer answers may take more time. The runtime’s context window must fit the input and output.", "長輸出可能耗時更久。輸入和輸出共用上下文窗口，必要時請調大執行實例的窗口。", "출력이 길면 시간이 더 걸릴 수 있습니다. 입력과 출력이 같은 컨텍스트를 사용하므로 필요하면 늘리세요.", "長い回答は時間がかかります。入出力でコンテキストを共有するため、必要に応じて実行環境の上限を増やしてください。")}</span>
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
                  {ui("采样数", "Samples", "採樣數", "샘플 수", "サンプル数")}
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
                {ui("里程碑评测集", "Milestone suite", "里程碑評測集", "마일스톤 평가 모음", "マイルストーン評価")}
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

            <div className="eval-models">
              <div className="eval-input">
                <h2 id="eval-models">{ui("选择模型", "Models", "選擇模型", "모델 선택", "モデルを選択")}</h2>
                <div className="eval-filter">
                  <span className="eval-count" role="status">
                    {ui(`已选 ${selectedTargets.length} / ${agentTargets.length}`, `${selectedTargets.length} of ${agentTargets.length} selected`, `已選 ${selectedTargets.length} / ${agentTargets.length}`, `${selectedTargets.length} / ${agentTargets.length} 선택`, `${agentTargets.length}件中${selectedTargets.length}件を選択`)}
                  </span>
                  {filteredTargets.length > 4 && <button type="button" aria-controls="eval-model-list" aria-expanded={showModels} onClick={() => setShowModels(open => !open)}>
                    {showModels ? ui("收起", "Collapse", "收起", "접기", "折りたたむ") : ui("展开全部", "Show all", "展開全部", "모두 표시", "すべて表示")}
                  </button>}
                </div>
              </div>
              {(agentTargets.length > 4 || modelFilter) && <div className="eval-search">
                <StudioIcon name="search" size={16}/>
                <input type="search"
                aria-label={ui("搜索模型", "Search models", "搜尋模型", "모델 검색", "モデルを検索")}
                placeholder={ui("按模型、服务商或量化方式搜索", "Search by model, provider or quantization", "按模型、服務商或量化方式搜尋", "모델, 공급자 또는 양자화 방식 검색", "モデル、プロバイダー、量子化方式で検索")}
                value={modelFilter} onChange={event => setModelFilter(event.currentTarget.value)} />
              </div>}
              <div className="eval-options" id="eval-model-list" role="group" aria-labelledby="eval-models">
                {!targetError && !targetsLoaded && <span role="status">{ui("正在检查模型…", "Checking models…", "正在檢查模型…", "모델 확인 중…", "モデルを確認中…")}</span>}
                {!targetError && targetsLoaded && !filteredTargets.length && <p role="status">
                  {search ? ui("没有符合条件的模型。", "No models match your search.", "沒有符合條件的模型。", "조건에 맞는 모델이 없습니다.", "条件に一致するモデルがありません。") : ui("请在下方连接推理服务。", "Connect a model server below.", "請在下方連線推理服務。", "아래에서 추론 서버를 연결하세요.", "下で推論サービスに接続してください。")}
                </p>}
                {targetError && <p role="alert">{targetError} <button type="button" onClick={refreshTargets}>{ui("重试", "Retry", "重試", "다시 시도", "再試行")}</button></p>}
                {missingTargets.length > 0 && <p role="alert" className="text-amber-200">
                  {ui("找不到目标模型", "Unknown target", "找不到目標模型", "모델을 찾을 수 없습니다", "対象モデルが見つかりません")} · {missingTargets.join(", ")}
                  <button type="button" className="ml-2 underline" onClick={() => setSelection(selectedTargetIds)}>
                    {ui("移除失效选择", "Remove missing targets", "移除失效選擇", "사용할 수 없는 항목 제외", "無効な選択を解除")}
                  </button>
                </p>}
                {visibleTargets.map((target) => (
                  <label key={target.id}>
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
                      <span className="eval-meta" title={[target.providerLabel, target.modelDefault, target.quantizationLabel].filter(Boolean).join(" · ")}>
                        {target.execution === "local" ? ui("本机", "Local", "本機", "로컬", "ローカル") : ui("服务端", "Service", "伺服器端", "서버", "サーバー")} · {target.providerLabel}
                        {target.modelDefault && <span> · {target.modelDefault}</span>}
                        {target.quantizationLabel && !target.label.includes(target.quantizationLabel) && ` · ${target.quantizationLabel}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {(search || hiddenSelection.length > 0) && <div className="eval-filter">
                {search && <button type="button" onClick={() => setModelFilter("")}>{ui("清空搜索", "Clear search", "清空搜尋", "검색어 지우기", "検索をクリア")}</button>}
                {hiddenSelection.length > 0 && <>
                  <span role="status">{ui("以下模型仍已选中", "Also selected", "以下模型仍已選中", "선택이 유지된 모델", "選択中の他のモデル")} · {hiddenSelection.map(item => item.label).join(" · ")}</span>
                  <button type="button" onClick={() => {
                    setModelFilter("");
                    setShowModels(true);
                    const index = agentTargets.findIndex(target => target.id === hiddenSelection[0].id);
                    requestAnimationFrame(() => {
                      const match = document.querySelectorAll<HTMLInputElement>("#eval-model-list input")[index];
                      match?.focus({ preventScroll: true });
                      match?.scrollIntoView({ block: "center" });
                    });
                  }}>{ui("核对已选模型", "Review selection", "核對已選模型", "선택 검토", "選択内容を確認")}</button>
                </>}
              </div>}
            </div>

            <div className="eval-settings" role="group" aria-label={ui("运行控制", "Run controls", "執行控制", "실행 설정", "実行設定")}>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {ui("每题次数", "Runs", "每題次數", "문제당 실행 횟수", "1問あたりの実行回数")}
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
                {ui("上下文长度", "Context", "上下文長度", "컨텍스트 길이", "コンテキスト長")}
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
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {ui("运行策略", "Provider", "執行策略", "실행 전략", "実行方針")}
                <select
                  value={providerProfile}
                  onChange={(event) =>
                    setProviderProfile(event.target.value as AgentProviderProfile)
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {providerProfileOptions.map((option) => (
                    <option key={option} value={option}>
                      {strategyLabels[option]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs uppercase tracking-[0.18em] text-slate-500">
                {ui("思考模式", "Thinking", "思考模式", "추론 모드", "思考モード")}
                <select
                  value={thinkingMode}
                  onChange={(event) =>
                    setThinkingMode(event.target.value as AgentThinkingMode)
                  }
                  className="mt-2 w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-amber-300/40"
                >
                  {thinkingModeOptions.map((option) => (
                    <option key={option} value={option}>
                      {strategyLabels[option]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {personalRun && selectedPack && selectedTargetIds.length > 0 && <p className="text-sm text-slate-300" aria-live="polite">
              {isEnglish
                ? `${selectedPack.prompts.length} questions × ${selectedTargetIds.length} models × ${runs} rounds = ${selectedPack.prompts.length * selectedTargetIds.length * runs} planned answers`
                : `${selectedPack.prompts.length} 题 × ${selectedTargetIds.length} 个模型 × ${runs} 轮，共 ${selectedPack.prompts.length * selectedTargetIds.length * runs} 份答卷`}
            </p>}
            {!runBusy && runMode !== "personal-pack" && (
              <div className="eval-notes" role="status">
                {!selectedTargetIds.length && <p>{ui("至少选择一个模型后即可运行。", "Select at least one model to run.", "至少選擇一個模型後即可執行。", "모델을 하나 이상 선택하면 실행할 수 있습니다.", "モデルを1つ以上選択すると実行できます。")}</p>}
                {runMode === "prompt-set" && !promptSetId && <p>{ui("请选择已存题包，或进入「我的任务包」创建。", "Select a saved pack or create one in My task packs.", "請選擇已存題包，或進入「我的任務包」創建。", "저장한 묶음을 선택하거나 내 문제 묶음에서 만드세요.", "保存済みのセットを選択するか、「自分の問題セット」で作成してください。")}</p>}
                {providers.length > 0 && <p className="text-amber-200">{ui("任务会发送给以下服务", "Tasks will also be sent to these services", "任務會發送給以下服務", "문제를 보낼 서비스", "課題の送信先")} · {providers.map(target => target.label).join(" · ")}</p>}
              </div>
            )}
            <button
              type="submit"
              disabled={runBusy || Boolean(missingTargets.length) || runMode === "personal-pack" || !selectedTargetIds.length || (runMode === "prompt-set" && !promptSetId)}
              className="studio-primary w-full disabled:opacity-60"
            >
              {runMode !== "personal-pack" && <StudioIcon name={runBusy ? "clock" : "play"} size={17}/>}
              {runMode === "personal-pack"
                ? ui("先保存题集，再开始评测", "Save your questions before running", "先儲存題集，再開始評測", "먼저 문제 묶음을 저장하세요", "先に問題セットを保存してください")
                : runBusy
                ? ui("运行中...", "Running...", "執行中…", "실행 중…", "実行中…")
                : ui("开始评测", "Start benchmark", "開始評測", "평가 시작", "評価を開始")}
            </button>
          </form>
          <UserManagedEndpointControl isEnglish={isEnglish} />
        </section>

        <section id="benchmark-history" tabIndex={-1} className="eval-panel" aria-labelledby="eval-history">
          <div className="flex flex-col gap-3 border-b border-white/10 pb-4 xl:flex-row xl:items-end xl:justify-between">
            <div>
              <h2 id="eval-history"><StudioIcon name="history" size={17}/>{ui("历史答卷", "Run history", "歷程答卷", "실행 기록", "実行履歴")}</h2>
              <p className="mt-1 text-xs text-slate-500">
                {pending
                  ? ui("加载中...", "Loading...", "載入中…", "불러오는 중…", "読み込み中…")
                  : `${ui("更新于", "Updated", "更新於", "업데이트", "更新日時")} ${formatDateTime(data?.generatedAt)}`}
              </p>
            </div>
            {error ? (
              <div role="alert" className="rounded-2xl border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
                {error}
                <button type="button" className="ml-2 underline" disabled={pending} onClick={() => void loadBenchmarks()}>{ui("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
              </div>
            ) : null}
          </div>

          <details className="mt-3 rounded-xl border border-white/10 p-3" open={formalOpen}
            onToggle={(event) => setFormalOpen(event.currentTarget.open)}>
            <summary className="cursor-pointer text-sm text-slate-300">
              {ui("正式评测、标准与复现", "Benchmark standards, official runs and reproducibility", "正式評測、標準與復現", "공식 평가, 표준 및 재현", "公式評価、規格と再現性")}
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
                            {summarizeRun(run, ui)}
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
                          {ui("问题摘要", "Issue summary", "問題摘要", "질문 요약", "質問の要約")}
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
                                {result.execution || (ui("运行时未知", "Unknown runtime", "執行時未知", "런타임 정보 없음", "ランタイム不明"))} · {ui("执行成功", "Execution completed", "執行成功", "실행 성공", "実行成功")} {result.okRuns}/{result.runs}
                              </p>
                            </div>
                            <div className="text-right text-xs text-slate-200">
                              {result.ruleVerdicts?.judged ? <>
                                <p className="font-semibold">{ui("规则通过", "Rule passes", "規則通過", "규칙 통과", "ルールに合格")} {result.ruleVerdicts.passed}/{result.ruleVerdicts.judged}</p>
                                {result.ruleVerdicts.judged < result.runs && <p className="text-slate-400">
                                  {ui("未评分", "Unscored", "未評分", "채점 전", "未採点")} {result.runs - result.ruleVerdicts.judged}
                                </p>}
                              </> : !result.ruleVerdicts && typeof result.passRate === "number" ? (
                                <p>{ui("历史规则通过率", "Recorded rule pass rate", "歷程規則通過率", "이전 규칙 통과율", "過去のルール合格率")} {result.passRate.toFixed(0)}%</p>
                              ) : <p className="text-slate-400">{ui("规则未评分", "Rules unscored", "規則未評分", "규칙 미채점", "ルール未採点")}</p>}
                            </div>
                          </div>
                          <BenchmarkModelEvidence identity={result.modelIdentity} isEnglish={isEnglish} />
                          <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-400">
                            <div>
                              <p className="text-slate-500">{ui("首段响应", "First response", "首段響應", "첫 응답", "初回応答")}</p>
                              <p className="mt-1 text-slate-100">
                                {formatMetric(result.avgFirstTokenLatencyMs, "ms")}
                              </p>
                            </div>
                            <div>
                              <p className="text-slate-500">{ui("总耗时", "Total time", "總耗時", "총 소요 시간", "合計時間")}</p>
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
                        {ui("选用这版题包", "Use this task pack version", "選用這版題包", "이 버전 선택", "このバージョンを選択")}
                      </button>
                    )}
                    {(run.hasFiveQuestionReview || Boolean(run.personalQuestionCount)) && (
                      <PersonalRunReview sets={promptSets} logId={run.id} isEnglish={isEnglish} questionCount={run.personalQuestionCount} />
                    )}
                  </article>
                ))
              ) : (
                !error && <div className="eval-empty" role="status">
                  <UpgradeArtwork kind="history" />
                  {pending ? <p>{ui("正在读取答卷…", "Loading benchmark history...", "正在讀取答卷…", "답변 불러오는 중…", "回答を読み込み中…")}</p> : <>
                    <h3>{ui("还没有答卷", "No benchmark runs yet.", "還沒有答卷", "아직 실행 기록이 없습니다", "まだ実行履歴がありません")}</h3>
                    <p>{ui("运行评测后，在这里按题查看各模型的回答、耗时与判分。", "After you run a test, open an answer here to check quality and response time.", "執行評測後，在這裡按題檢視各模型的回答、耗時與判分。", "실행 후 각 모델의 답변, 응답 시간과 점수를 문제별로 확인하세요.", "実行後に各モデルの回答、所要時間、採点結果を1問ずつ確認できます。")}</p>
                    <Link href="/benchmarks/upgrade?example=1">{ui("查看离线对照示例", "View an offline comparison", "檢視離線對照示例", "오프라인 비교 예시 보기", "オフラインの比較例を見る")} <StudioIcon name="arrow" size={15}/></Link>
                  </>}
                </div>
              )}
              {earlierError && <p role="alert" className="text-sm text-rose-200">
                {ui("未能读取更早的记录，请重试。", "Could not load earlier runs. Try again below.", "未能讀取更早的記錄，請重試。", "이전 기록을 불러오지 못했습니다. 다시 시도하세요.", "過去の履歴を取得できません。もう一度お試しください。")}
              </p>}
              {((data?.benchmarkHistory.length ?? 0) > historyLimit || data?.nextCursor) && (
                <button type="button" disabled={loadingEarlier} className="w-full rounded-xl border border-white/15 p-2 text-sm disabled:opacity-60"
                  onClick={showEarlierRuns}>
                  {loadingEarlier ? (ui("正在读取更早的记录…", "Loading earlier runs…", "正在讀取更早的記錄…", "이전 기록 불러오는 중…", "過去の履歴を読み込み中…"))
                    : (ui("加载更多", "Show earlier runs", "載入更多", "더 보기", "さらに表示"))}
                </button>
              )}
            </div>

            {releaseEvidence.length > 0 && <details className="space-y-3 rounded-lg border border-white/10 p-4">
              <summary className="text-sm">{ui("已选发布记录", "Pinned results", "已選發布記錄", "선택한 릴리스 기록", "選択したリリース履歴")} · {releaseEvidence.length}</summary>
              {data?.benchmarkReleaseEvidenceSummary ? (
                <div className="rounded-3xl border border-cyan-300/15 bg-cyan-300/10 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">
                        {ui("发布说明摘要", "Release note summary", "發布說明摘要", "릴리스 노트 요약", "リリースノートの概要")}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-cyan-100/70">
                        {ui("按已选评测记录汇总。", "Pinned evidence grouped from stored benchmark runs.", "按已選評測記錄匯總。", "선택한 평가 기록을 집계합니다.", "選択した評価記録を集計します。")}
                      </p>
                    </div>
                    <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-[11px] text-cyan-100">
                      {data.benchmarkReleaseEvidenceSummary.totals.groupCount}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                        {ui("已匹配", "Matched", "已匹配", "일치", "一致")}
                      </p>
                      <p className="mt-1 font-semibold text-white">
                        {data.benchmarkReleaseEvidenceSummary.totals.matchedRunCount}/
                        {data.benchmarkReleaseEvidenceSummary.totals.evidenceCount}
                      </p>
                    </div>
                    <div className="rounded-2xl border border-white/10 bg-slate-950/60 px-3 py-2">
                      <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500">
                        {ui("成功率", "Success", "成功率", "성공률", "成功率")}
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
                  {ui("发布证据", "Release evidence", "發布證據", "릴리스 근거", "リリースの根拠")}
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
                        ? ui("加载中...", "Loading...", "載入中…", "불러오는 중…", "読み込み中…")
                        : ui("暂无固定发布证据。", "No pinned evidence yet.", "暫無固定發布證據。", "고정된 릴리스 근거가 없습니다.", "固定したリリースの根拠はありません。")}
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
