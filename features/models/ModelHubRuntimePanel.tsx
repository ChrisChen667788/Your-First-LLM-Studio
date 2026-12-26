"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { ModelMark } from "./ModelMark";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type RuntimeProfile = {
  id: string;
  label: string;
  description: string;
  targetId: string;
  temperature: number;
  contextWindow: number;
  enableTools: boolean;
  enableRetrieval: boolean;
  thinkingMode: "standard" | "thinking";
  providerProfile: "speed" | "balanced" | "tool-first";
  hardwareBudget: string;
  ragPolicy: string;
  source: "builtin" | "user";
  createdAt: string;
  updatedAt: string;
};

type RuntimeProfileRegistry = {
  generatedAt: string;
  profiles: RuntimeProfile[];
};

type IdleUnloadConfig = {
  enabled: boolean;
  idleMinutes: number;
  memoryPressureRelease: boolean;
  preserveAdapters: boolean;
  applyMode: "config-only" | "daemon-managed";
  updatedAt: string;
  notes: string[];
};

type RequestLogEntry = {
  id: string;
  targetId: string;
  targetLabel: string;
  providerLabel: string;
  resolvedModel: string;
  resolvedBaseUrl: string;
  completedAt: string;
  latencyMs: number;
  firstTokenLatencyMs?: number;
  tokenThroughputTps?: number;
  ok: boolean;
  inputPreview: string;
  outputPreview: string;
  toolRunsCount: number;
  usage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  warning?: string;
};

type RequestLogSummary = {
  total: number;
  ok: number;
  failed: number;
  avgLatencyMs: number | null;
  totalTokens: number;
  entries: RequestLogEntry[];
};

type RuntimePaths = {
  profileRegistryFile: string;
  idleUnloadConfigFile: string;
  chatHistoryFile: string;
};

type DeveloperApiGuide = {
  endpoint: string;
  chatCompletionsUrl: string;
  modelsUrl: string;
  apiKeyEnv: string;
  keyStatus: "configured" | "missing" | "not-required";
  curlExample: string;
  openaiSdkExample: string;
  tokenAccountingFields: string[];
  latencyFields: string[];
};

type RuntimeTargetServerAction = {
  id: "hot-switch" | "unload" | "restart" | "read-log";
  label: string;
  description: string;
  endpoint: string;
  method: "POST";
  enabled: boolean;
};

type RuntimeTargetCard = {
  targetId: string;
  label: string;
  providerLabel: string;
  execution: string;
  resolvedModel: string;
  endpoint: string;
  chatCompletionsUrl: string;
  modelsUrl: string;
  apiKeyEnv?: string;
  keyStatus: "configured" | "missing" | "not-required";
  recommendedContext?: string;
  recommendedContextWindow?: number;
  memoryProfile?: string;
  profileCount: number;
  profileLabels: string[];
  toolEnabledProfileCount: number;
  ragEnabledProfileCount: number;
  idleUnloadEnabled: boolean;
  idleMinutes: number;
  requestCount: number;
  failureCount: number;
  totalTokens: number;
  avgLatencyMs: number | null;
  lastRequestAt?: string;
  serverActions: RuntimeTargetServerAction[];
};

type RuntimeActionResponse = {
  ok?: boolean;
  targetId?: string;
  targetLabel?: string;
  message?: string;
  status?: string;
  loadMs?: number;
  warmupMs?: number;
  releasedAlias?: string | null;
  logExcerpt?: string;
  logSummary?: {
    totalLines: number;
    matchedLines: number;
    errorLines: number;
    warningLines: number;
    restartMentions: number;
    loadingMentions: number;
  };
  error?: string;
};

type ModelHubRuntimePanelProps = {
  embedded?: boolean;
  english?: boolean;
};

type RuntimeProfileDraft = Pick<
  RuntimeProfile,
  | "id"
  | "label"
  | "description"
  | "targetId"
  | "temperature"
  | "contextWindow"
  | "enableTools"
  | "enableRetrieval"
  | "thinkingMode"
  | "providerProfile"
  | "hardwareBudget"
  | "ragPolicy"
>;

const EMPTY_PROFILE: RuntimeProfileDraft = {
  id: "",
  label: "",
  description: "",
  targetId: "local-qwen35-4b-4bit",
  temperature: 0.2,
  contextWindow: 16384,
  enableTools: true,
  enableRetrieval: false,
  thinkingMode: "standard",
  providerProfile: "balanced",
  hardwareBudget: "",
  ragPolicy: "",
};

function formatNumber(value?: number | null, suffix = "") {
  if (typeof value !== "number" || !Number.isFinite(value)) return "--";
  return `${value.toFixed(value < 10 ? 1 : 0)}${suffix}`;
}

function formatDate(value?: string) {
  if (!value) return "--";
  try {
    return new Date(value).toLocaleString();
  } catch {
    return value;
  }
}

function profileTone(source: RuntimeProfile["source"]) {
  return source === "builtin"
    ? "border-cyan-300/20 bg-cyan-400/10 text-cyan-100"
    : "border-emerald-300/20 bg-emerald-400/10 text-emerald-100";
}

function targetActionKey(targetId: string, actionId: RuntimeTargetServerAction["id"]) {
  return `target-action:${targetId}:${actionId}`;
}

function mapRuntimeAction(actionId: RuntimeTargetServerAction["id"]) {
  if (actionId === "unload") return "release";
  if (actionId === "read-log") return "read_log";
  return actionId;
}

export function ModelHubRuntimePanel({ embedded = false, english = true }: ModelHubRuntimePanelProps) {
  const ui = useInterfaceText();
  const [registry, setRegistry] = useState<RuntimeProfileRegistry | null>(null);
  const [idleConfig, setIdleConfig] = useState<IdleUnloadConfig | null>(null);
  const [logs, setLogs] = useState<RequestLogSummary | null>(null);
  const [paths, setPaths] = useState<RuntimePaths | null>(null);
  const [developerApi, setDeveloperApi] = useState<DeveloperApiGuide | null>(null);
  const [targetCards, setTargetCards] = useState<RuntimeTargetCard[]>([]);
  const [profileDraft, setProfileDraft] = useState(EMPTY_PROFILE);
  const logDialog = useRef<HTMLDialogElement>(null);
  const profileInput = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<"local" | "remote" | "profiles" | "api" | "idle">("local");
  const [logError, setLogError] = useState("");
  const credentialLabel = (status: RuntimeTargetCard["keyStatus"]) => ({
    "not-required": ui("无需密钥", "No key required", "無需密鑰", "키 불필요", "キー不要"),
    configured: ui("已配置密钥", "Key configured", "已設定密鑰", "키 설정됨", "キー設定済み"),
    missing: ui("缺少密钥", "Missing key", "缺少密鑰", "키 없음", "キーなし"),
  })[status];
  const actionLabels = {
    "read-log": ui("网关日志", "Logs", "閘道記錄", "게이트웨이 로그", "ゲートウェイログ"),
    "hot-switch": ui("切换模型", "Hot switch", "切換模型", "모델 전환", "モデルを切り替え"),
    restart: ui("重启服务", "Restart", "重新啟動服務", "서비스 재시작", "サービスを再起動"),
    unload: ui("卸载模型", "Unload", "卸載模型", "모델 해제", "モデルを解放"),
  };
  const actionHints = {
    "read-log": ui("查看该模型的本地网关日志。", "Show the recent gateway log for this model.", "檢視此模型的本機閘道記錄。", "이 모델의 로컬 게이트웨이 로그를 확인합니다.", "このモデルのローカルゲートウェイログを表示します。"),
    "hot-switch": ui("载入此模型，或切换至此模型。", "Load or switch to this model.", "載入此模型或切換至此模型。", "이 모델을 불러오거나 전환합니다.", "このモデルを読み込むか、切り替えます。"),
    restart: ui("重启本地网关。", "Restart the local gateway.", "重新啟動本機閘道。", "로컬 게이트웨이를 다시 시작합니다.", "ローカルゲートウェイを再起動します。"),
    unload: ui("释放本地网关当前加载的模型。", "Release the model currently loaded by the gateway.", "釋放本機閘道目前載入的模型。", "현재 로드한 모델을 해제합니다.", "現在読み込まれているモデルを解放します。"),
  };
  const targets = targetCards.filter(target => target.execution === section);
  const [pending, setPending] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [runtimeLog, setRuntimeLog] = useState<{
    targetId: string;
    targetLabel: string;
    excerpt: string;
    summary?: RuntimeActionResponse["logSummary"];
  } | null>(null);

  const userProfiles = useMemo(
    () => registry?.profiles.filter((profile) => profile.source === "user") || [],
    [registry],
  );

  const builtinProfiles = useMemo(
    () => registry?.profiles.filter((profile) => profile.source === "builtin") || [],
    [registry],
  );

  const loadLogs = useCallback(async () => {
    const response = await fetch("/api/models/local-server/logs?limit=60", { cache: "no-store" });
    const payload = (await response.json()) as {
      logs?: RequestLogSummary;
      paths?: RuntimePaths;
      error?: string;
    };
    if (!response.ok || !payload.logs) throw new Error(payload.error || "Failed to load request logs.");
    setLogs(payload.logs);
    if (payload.paths) setPaths(payload.paths);
  }, []);

  const loadAll = useCallback(async () => {
    setPending("load");
    setError("");
    try {
      const response = await fetch("/api/models/runtime-operations?limit=60", { cache: "no-store" });
      const payload = (await response.json()) as {
        operations?: {
          registry: RuntimeProfileRegistry;
          idleUnload: IdleUnloadConfig;
          requestLogs: RequestLogSummary;
          developerApi: DeveloperApiGuide;
          targetCards: RuntimeTargetCard[];
          paths: RuntimePaths;
        };
        error?: string;
      };
      if (!response.ok || !payload.operations) {
        throw new Error(payload.error || "Failed to load Model Hub runtime operations.");
      }
      setRegistry(payload.operations.registry);
      setIdleConfig(payload.operations.idleUnload);
      setLogs(payload.operations.requestLogs);
      setDeveloperApi(payload.operations.developerApi);
      setTargetCards(payload.operations.targetCards || []);
      setPaths(payload.operations.paths);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Failed to load Model Hub runtime panel.");
    } finally {
      setPending("");
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function editProfile(profile: RuntimeProfile) {
    profileInput.current?.focus();
    setProfileDraft({
      id: profile.source === "builtin" ? `${profile.id}-custom` : profile.id,
      label: profile.source === "builtin" ? `${profile.label} custom` : profile.label,
      description: profile.description,
      targetId: profile.targetId,
      temperature: profile.temperature,
      contextWindow: profile.contextWindow,
      enableTools: profile.enableTools,
      enableRetrieval: profile.enableRetrieval,
      thinkingMode: profile.thinkingMode,
      providerProfile: profile.providerProfile,
      hardwareBudget: profile.hardwareBudget,
      ragPolicy: profile.ragPolicy,
    });
  }

  async function saveProfile() {
    if (!profileDraft.label.trim()) {
      setError(ui("请输入配置名称。", "Enter a profile name.", "請輸入設定名稱。", "설정 이름을 입력하세요.", "設定名を入力してください。"));
      return;
    }
    setPending("save-profile");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/models/runtime-profiles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileDraft),
      });
      const payload = (await response.json()) as {
        registry?: RuntimeProfileRegistry;
        paths?: RuntimePaths;
        error?: string;
      };
      if (!response.ok || !payload.registry) throw new Error(payload.error || "Failed to save profile.");
      setRegistry(payload.registry);
      if (payload.paths) setPaths(payload.paths);
      setProfileDraft(EMPTY_PROFILE);
      setMessage("Runtime profile saved to the backend registry.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save profile.");
    } finally {
      setPending("");
    }
  }

  async function deleteProfile(profileId: string) {
    if (!window.confirm(ui(`确定删除服务配置 ${profileId}？`, `Delete runtime profile ${profileId}?`, `刪除服務設定 ${profileId}？`, `${profileId} 설정을 삭제할까요?`, `設定 ${profileId} を削除しますか？`))) return;
    setPending(`delete:${profileId}`);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/models/runtime-profiles?id=${encodeURIComponent(profileId)}`, {
        method: "DELETE",
      });
      const payload = (await response.json()) as {
        registry?: RuntimeProfileRegistry;
        paths?: RuntimePaths;
        error?: string;
      };
      if (!response.ok || !payload.registry) throw new Error(payload.error || "Failed to delete profile.");
      setRegistry(payload.registry);
      if (payload.paths) setPaths(payload.paths);
      setMessage("Runtime profile removed from the backend registry.");
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Failed to delete profile.");
    } finally {
      setPending("");
    }
  }

  async function saveIdleConfig() {
    if (!idleConfig) return;
    setPending("save-idle");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/models/local-server/idle-unload", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(idleConfig),
      });
      const payload = (await response.json()) as {
        config?: IdleUnloadConfig;
        paths?: RuntimePaths;
        error?: string;
      };
      if (!response.ok || !payload.config) throw new Error(payload.error || "Failed to save idle config.");
      setIdleConfig(payload.config);
      if (payload.paths) setPaths(payload.paths);
      setMessage("Idle-unload config saved for the local server daemon.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Failed to save idle config.");
    } finally {
      setPending("");
    }
  }

  async function runTargetAction(target: RuntimeTargetCard, action: RuntimeTargetServerAction) {
    if (!action.enabled || target.execution !== "local") return;
    if (action.id !== "read-log" && !window.confirm(
      actionLabels[action.id] + " · " + target.label + "\n" + ui(
        "可能中断当前请求。继续吗？", "This may interrupt active requests. Continue?",
        "可能中斷目前的請求。要繼續嗎？", "진행 중인 요청이 중단될 수 있습니다. 계속할까요?", "実行中のリクエストが中断される場合があります。続けますか？",
      ),
    )) return;
    const pendingKey = targetActionKey(target.targetId, action.id);
    setPending(pendingKey);
    setError("");
    setMessage("");
    try {
      const response = await fetch(action.endpoint, {
        method: action.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action.id === "hot-switch"
            ? { targetId: target.targetId }
            : {
                targetId: target.targetId,
                action: mapRuntimeAction(action.id),
              },
        ),
      });
      const payload = (await response.json()) as RuntimeActionResponse;
      if (!response.ok) {
        throw new Error(payload.error || payload.message || `${action.label} failed.`);
      }
      const timing = [
        typeof payload.loadMs === "number" ? `load ${payload.loadMs.toFixed(0)} ms` : "",
        typeof payload.warmupMs === "number" ? `warm ${payload.warmupMs.toFixed(0)} ms` : "",
      ]
        .filter(Boolean)
        .join(" · ");
      if (action.id === "read-log" && payload.logExcerpt) {
        setRuntimeLog({
          targetId: target.targetId,
          targetLabel: target.label,
          excerpt: payload.logExcerpt,
          summary: payload.logSummary,
        });
      }
      setMessage(`${target.label}: ${payload.message || `${action.label} completed.`}${timing ? ` · ${timing}` : ""}`);
      await loadAll();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : `${action.label} failed.`);
    } finally {
      setPending("");
    }
  }

  async function showLogs() {
    setLogError("");
    setPending("logs");
    if (!logDialog.current?.open) logDialog.current?.showModal();
    try {
      await loadLogs();
    } catch (reason) {
      setLogError(reason instanceof Error ? reason.message : ui("日志读取失败。", "Could not load logs.", "記錄讀取失敗。", "로그를 읽을 수 없습니다.", "ログを読み込めません。"));
    } finally {
      setPending("");
    }
  }

  return (
    <section className={embedded ? "mw-runtime" : "mw-runtime p-5"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" className="mw-switch" aria-label={ui("运行服务", "Runtime", "執行服務", "실행 서비스", "実行サービス")}>
          {([
            ["local", ui("本地服务", "Local", "本地服務", "로컬 서비스", "ローカルサービス")],
            ["remote", ui("远程接口", "Remote", "遠端接口", "원격 API", "外部 API")],
            ["profiles", ui("服务配置", "Profiles", "服務設定", "서비스 설정", "サービス設定")],
            ["api", ui("API 与日志", "API and logs", "API 與記錄", "API 및 로그", "API とログ")],
            ["idle", ui("空闲卸载", "Idle unload", "空閒卸載", "유휴 시 해제", "待機時の解放")],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-pressed={id === section} onClick={() => setSection(id)}>
              {label}
            </button>
          ))}
        </div>
        {!embedded && <a href="/models" className="mw-action">{ui("返回模型", "Back to models", "返回模型", "모델로 돌아가기", "モデルに戻る")}</a>}
        <button type="button" className="mw-action" disabled={!!pending} onClick={() => void loadAll()}>
          <StudioIcon name="refresh" size={15}/> {pending === "load" ? ui("刷新中…", "Refreshing…", "重新整理中…", "새로고침 중…", "更新中…") : ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
        </button>
      </div>
      {(message || error) && <div role={error ? "alert" : "status"} className="mw-feedback">{error || message}</div>}
      {!registry && pending === "load" && <p className="mw-empty" role="status">{ui("正在读取配置…", "Loading settings…", "正在讀取設定…", "설정을 읽는 중…", "設定を読み込み中…")}</p>}
      {registry && (section === "local" || section === "remote") && (
        <section>
          {!targets.length && (
            <div className="mw-empty">
              <StudioIcon name="monitor" size={26} />
              <strong>{ui("暂无服务配置", "No services configured", "暫無服務設定", "서비스 설정 없음", "サービス設定なし")}</strong>
              <button type="button" className="mw-action" onClick={() => setSection("profiles")}>{ui("查看服务配置", "Review profiles", "檢視服務設定", "서비스 설정 보기", "サービス設定を表示")}</button>
            </div>
          )}
          <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
            {targets.map((target) => (
              <article
                key={target.targetId}
                className="mw-service"
              >
                <div className="flex items-start justify-between gap-3">
                  <ModelMark external={target.execution === "remote"}/>
                  <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold text-white">{target.label}</p>
                    <p className="mt-1 text-xs text-slate-400">{target.resolvedModel}</p>
                  </div>
                  <span className="mw-type">
                    {target.execution === "local" ? ui("本地", "Local", "本地", "로컬", "ローカル") : ui("远程", "Remote", "遠端", "원격", "リモート")}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.14em] text-slate-300">
                  <span className="mw-type">{target.providerLabel}</span>
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                    {ui("建议上下文", "Context", "建議上下文", "권장 컨텍스트", "推奨コンテキスト")} · {target.recommendedContext || (target.recommendedContextWindow ? `${Math.round(target.recommendedContextWindow / 1024)}K` : "context --")}
                  </span>
                  <span className={`rounded-full border px-2.5 py-1 ${
                    target.keyStatus === "missing"
                      ? "border-amber-300/20 bg-amber-300/10 text-amber-100"
                      : "border-cyan-300/20 bg-cyan-400/10 text-cyan-100"
                  }`}>
                    {credentialLabel(target.keyStatus)}
                  </span>
                </div>
                <details className="mw-candidate">
                  <summary>{ui("请求与配置", "Requests and settings", "請求與設定", "요청 및 설정", "リクエストと設定")} · {target.requestCount}</summary>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-300">
                  <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">{ui("请求次数", "Requests", "請求次數", "요청 수", "リクエスト数")}</p>
                    <p className="mt-1 font-semibold text-white">{target.requestCount}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">{ui("延迟", "Latency", "延遲", "지연 시간", "遅延")}</p>
                    <p className="mt-1 font-semibold text-white">{formatNumber(target.avgLatencyMs, " ms")}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-slate-500">Tokens</p>
                    <p className="mt-1 font-semibold text-white">{target.totalTokens}</p>
                  </div>
                </div>
                <div className="mt-3 rounded-2xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-slate-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{ui("配置", "Profiles", "設定", "설정", "設定")} {target.profileCount}</span>
                    <span>{ui("工具", "Tools", "工具", "도구", "ツール")} {target.toolEnabledProfileCount} · RAG {target.ragEnabledProfileCount}</span>
                  </div>
                  <p className="mt-2 line-clamp-1 text-slate-500">
                    {target.profileLabels.length ? target.profileLabels.join(" · ") : ui("还没有保存的配置", "No saved profile", "還沒有儲存的設定", "저장된 설정 없음", "保存済み設定なし")}
                  </p>
                </div>
                <div className="mt-3 rounded-2xl border border-cyan-300/15 bg-cyan-400/10 px-3 py-2 text-xs leading-5 text-cyan-50/85">
                  <p className="break-all">{target.chatCompletionsUrl}</p>
                  <p className="mt-1 text-cyan-100/60">
                    {ui("空闲卸载", "Idle unload", "空閒卸載", "유휴 시 해제", "待機時の解放")} {target.idleUnloadEnabled ? `${target.idleMinutes} min` : "off"}
                    {target.failureCount ? ` · ${target.failureCount} failed` : ""}
                    {target.lastRequestAt ? ` · ${formatDate(target.lastRequestAt)}` : ""}
                  </p>
                </div>
                </details>
                {target.serverActions.length ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {target.serverActions.map((action) => {
                      const pendingKey = targetActionKey(target.targetId, action.id);
                      const isPending = pending === pendingKey;
                      return (
                        <button
                          key={action.id}
                          type="button"
                          title={actionHints[action.id]}
                          onClick={() => void runTargetAction(target, action)}
                          disabled={!action.enabled || pending !== "" || target.execution !== "local"}
                          className={action.id === "hot-switch" ? "mw-primary" : "mw-action"}
                        >
                          <StudioIcon size={15} name={action.id === "read-log" ? "file" : action.id === "hot-switch" ? "models" : action.id==="restart" ? "refresh" : "restore"}/>
                          {isPending ? ui("执行中…", "Running…", "執行中…", "실행 중…", "実行中…") : actionLabels[action.id]}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-3 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-xs leading-5 text-slate-500">
                    {ui("远程服务由供应商管理。", "Server controls are managed by the remote provider.", "遠端服務由供應商管理。", "원격 서비스는 제공자가 관리합니다.", "リモートサービスはプロバイダーが管理します。")}
                  </p>
                )}
                {runtimeLog?.targetId === target.targetId ? (
                  <div className="mt-3 rounded-2xl border border-white/10 bg-black/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] uppercase tracking-[0.14em] text-slate-400">
                      <span>{ui("网关日志", "Gateway logs", "網關記錄", "게이트웨이 로그", "ゲートウェイログ")}</span>
                      <span>
                        {runtimeLog.summary
                          ? `${runtimeLog.summary.errorLines} errors · ${runtimeLog.summary.warningLines} warnings`
                          : "latest excerpt"}
                      </span>
                    </div>
                    <pre tabIndex={0} className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs leading-5 text-slate-300">
                      {runtimeLog.excerpt}
                    </pre>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      )}
      {section === "profiles" && registry && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.62fr)]">
          <section className="rounded-3xl border border-white/10 bg-black/25 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-white">{ui("已保存的配置", "Runtime Profile Registry", "已儲存的設定", "저장된 설정", "保存済みの設定")}</p>
                <p className="mt-1 text-xs text-slate-400">{paths?.profileRegistryFile || "Loading profile registry path..."}</p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] uppercase tracking-[0.18em] text-slate-300">
                {(registry?.profiles.length || 0)} profiles
              </span>
            </div>

            <div className="mt-4 grid gap-3 lg:grid-cols-3">
              {[...builtinProfiles, ...userProfiles].map((profile) => (
                <article key={profile.id} className="rounded-[26px] border border-white/10 bg-slate-950/70 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-semibold text-white">{profile.label}</p>
                      <p className="mt-1 text-xs text-slate-400">{profile.targetId}</p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${profileTone(profile.source)}`}>
                      {profile.source}
                    </span>
                  </div>
                  <p className="mt-3 line-clamp-3 text-sm leading-6 text-slate-300">{profile.description}</p>
                  <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.16em] text-slate-300">
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">T {profile.temperature}</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">{Math.round(profile.contextWindow / 1024)}K</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">Tools {profile.enableTools ? "on" : "off"}</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">RAG {profile.enableRetrieval ? "on" : "off"}</span>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">{profile.thinkingMode}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => editProfile(profile)}
                      className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-50 hover:bg-cyan-400/15"
                    >
                      {profile.source === "builtin" ? ui("复制", "Clone", "複製", "복사", "コピー") : ui("编辑", "Edit", "編輯", "편집", "編集")}
                    </button>
                    {profile.source === "user" ? (
                      <button
                        type="button"
                        onClick={() => void deleteProfile(profile.id)}
                        disabled={pending === `delete:${profile.id}`}
                        className="rounded-full border border-rose-300/20 bg-rose-400/10 px-3 py-1.5 text-[11px] font-semibold text-rose-100 hover:bg-rose-400/15 disabled:opacity-60"
                      >
                        {ui("删除", "Delete", "刪除", "삭제", "削除")}
                      </button>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
            <section className="rounded-3xl border border-white/10 bg-black/25 p-4">
              <p className="text-sm font-semibold text-white">{ui("编辑配置", "Save Profile", "編輯設定", "설정 편집", "設定を編集")}</p>
              <div className="mt-3 space-y-3">
                <label className="block text-sm">{ui("配置 ID", "Profile ID", "設定 ID", "설정 ID", "設定 ID")}
                <input value={profileDraft.id} onChange={(event) => setProfileDraft((current) => ({ ...current, id: event.target.value }))} placeholder="profile-id" className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm outline-none" />
                </label>
                <label className="block text-sm">{ui("配置名称", "Profile name", "設定名稱", "설정 이름", "設定名")}
                <input ref={profileInput} value={profileDraft.label} onChange={(event) => setProfileDraft((current) => ({ ...current, label: event.target.value }))} placeholder={ui("配置名称", "Profile name", "設定名稱", "설정 이름", "設定名")} className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm outline-none" />
                </label>
                <datalist id="mw-runtime-targets">
                  {targetCards.map(target => <option key={target.targetId} value={target.targetId}>{target.label}</option>)}
                </datalist>
                <label className="block text-sm">{ui("模型 ID", "Target ID", "模型 ID", "모델 ID", "モデル ID")}
                <input list="mw-runtime-targets" value={profileDraft.targetId} onChange={(event) => setProfileDraft((current) => ({ ...current, targetId: event.target.value }))} placeholder="target id" className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm outline-none" />
                </label>
                <label className="block text-sm">{ui("说明", "Description", "說明", "설명", "説明")}
                <textarea value={profileDraft.description} onChange={(event) => setProfileDraft((current) => ({ ...current, description: event.target.value }))} placeholder={ui("说明", "Description", "說明", "설명", "説明")} rows={3} className="w-full rounded-2xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm outline-none" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs uppercase tracking-[0.16em] text-slate-500">
                    {ui("温度", "Temperature", "溫度", "온도", "温度")}
                    <input type="number" step="0.05" value={profileDraft.temperature} onChange={(event) => setProfileDraft((current) => ({ ...current, temperature: Number(event.target.value) }))} className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none" />
                  </label>
                  <label className="text-xs uppercase tracking-[0.16em] text-slate-500">
                    {ui("上下文", "Context", "上下文", "컨텍스트", "コンテキスト")}
                    <input type="number" step="1024" value={profileDraft.contextWindow} onChange={(event) => setProfileDraft((current) => ({ ...current, contextWindow: Number(event.target.value) }))} className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm text-slate-300">
                  <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2">
                    <input type="checkbox" checked={profileDraft.enableTools} onChange={(event) => setProfileDraft((current) => ({ ...current, enableTools: event.target.checked }))} />
                    {ui("工具", "Tools", "工具", "도구", "ツール")}
                  </label>
                  <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2">
                    <input type="checkbox" checked={profileDraft.enableRetrieval} onChange={(event) => setProfileDraft((current) => ({ ...current, enableRetrieval: event.target.checked }))} />
                    RAG
                  </label>
                </div>
                <button type="button" onClick={() => void saveProfile()} disabled={!!pending || !profileDraft.label.trim()} className="w-full rounded-2xl border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/15 disabled:opacity-60">
                  {pending === "save-profile" ? ui("保存中…", "Saving…", "儲存中…", "저장 중…", "保存中…") : ui("保存配置", "Save profile", "儲存設定", "설정 저장", "設定を保存")}
                </button>
              </div>
            </section>
        </div>
      )}
      {section === "api" && registry && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <section className="rounded-3xl border border-white/10 bg-black/25 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-semibold text-white">{ui("本地请求日志", "Local Server Request Logs", "本地請求記錄", "로컬 요청 로그", "ローカルのリクエストログ")}</p>
                <button type="button" onClick={() => { void showLogs(); }} className="rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-50 hover:bg-emerald-400/15">
                  {ui("查看日志", "Open drawer", "檢視記錄", "로그 보기", "ログを表示")}
                </button>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs text-slate-300">
                <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                  <p className="text-lg font-semibold text-white">{logs?.total || 0}</p>
                  <p className="uppercase tracking-[0.16em] text-slate-500">{ui("请求次数", "Requests", "請求次數", "요청 수", "リクエスト数")}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                  <p className="text-lg font-semibold text-white">{formatNumber(logs?.avgLatencyMs, " ms")}</p>
                  <p className="uppercase tracking-[0.16em] text-slate-500">{ui("平均延迟", "Avg latency", "平均延遲", "평균 지연 시간", "平均遅延")}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                  <p className="text-lg font-semibold text-white">{logs?.totalTokens || 0}</p>
                  <p className="uppercase tracking-[0.16em] text-slate-500">Tokens</p>
                </div>
              </div>
              <p className="mt-3 break-all text-xs text-slate-500">{paths?.chatHistoryFile || "chat-history.jsonl"}</p>
            </section>
            <section className="rounded-3xl border border-white/10 bg-black/25 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">Developer API</p>
                  <p className="mt-1 break-all text-xs text-slate-400">
                    {developerApi?.endpoint || "OpenAI-compatible endpoint"}
                  </p>
                </div>
                <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${
                  developerApi?.keyStatus === "missing"
                    ? "border-amber-300/20 bg-amber-300/10 text-amber-100"
                    : "border-emerald-300/20 bg-emerald-400/10 text-emerald-100"
                }`}>
                  {developerApi ? credentialLabel(developerApi.keyStatus) : "…"}
                </span>
              </div>
              <div className="mt-3 grid gap-2 text-xs text-slate-300">
                <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                  <p className="uppercase tracking-[0.16em] text-slate-500">Chat</p>
                  <p className="mt-1 break-all text-slate-100">{developerApi?.chatCompletionsUrl || "--"}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2">
                  <p className="uppercase tracking-[0.16em] text-slate-500">Models</p>
                  <p className="mt-1 break-all text-slate-100">{developerApi?.modelsUrl || "--"}</p>
                </div>
              </div>
              <pre tabIndex={0} className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-slate-950/80 p-3 text-xs leading-5 text-cyan-100">
                {developerApi?.curlExample || "curl ..."}
              </pre>
              <div className="mt-3 flex flex-wrap gap-2 text-[10px] uppercase tracking-[0.14em] text-slate-300">
                {(developerApi?.tokenAccountingFields || ["usage.totalTokens"]).map((field) => (
                  <span key={field} className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1">
                    {field}
                  </span>
                ))}
                {(developerApi?.latencyFields || ["latencyMs"]).map((field) => (
                  <span key={field} className="rounded-full border border-cyan-300/20 bg-cyan-400/10 px-2.5 py-1 text-cyan-100">
                    {field}
                  </span>
                ))}
              </div>
            </section>
        </div>
      )}
      {section === "idle" && registry && (
        <div className="max-w-2xl">
            <section className="rounded-3xl border border-white/10 bg-black/25 p-4">
              <p className="text-sm font-semibold text-white">{ui("空闲卸载设置", "Idle-unload Daemon Config", "空閒卸載設定", "유휴 시 해제 설정", "待機時の解放設定")}</p>
              {idleConfig ? (
                <div className="mt-3 space-y-3">
                  <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-slate-300">
                    {ui("启用", "Enabled", "啓用", "활성화", "有効")}
                    <input type="checkbox" checked={idleConfig.enabled} onChange={(event) => setIdleConfig((current) => current ? { ...current, enabled: event.target.checked } : current)} />
                  </label>
                  <label className="block text-xs uppercase tracking-[0.16em] text-slate-500">
                    {ui("空闲分钟数", "Idle minutes", "空閒分鐘數", "유휴 시간(분)", "待機時間（分）")}
                    <input type="number" value={idleConfig.idleMinutes} onChange={(event) => setIdleConfig((current) => current ? { ...current, idleMinutes: Number(event.target.value) } : current)} className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm text-white outline-none" />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-slate-300">
                    {ui("内存不足时释放模型", "Release on memory pressure", "記憶體不足時釋放模型", "메모리 부족 시 모델 해제", "メモリ不足時にモデルを解放")}
                    <input type="checkbox" checked={idleConfig.memoryPressureRelease} onChange={(event) => setIdleConfig((current) => current ? { ...current, memoryPressureRelease: event.target.checked } : current)} />
                  </label>
                  <label className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-slate-300">
                    {ui("保留适配器", "Preserve adapters", "保留適配器", "어댑터 유지", "アダプターを保持")}
                    <input type="checkbox" checked={idleConfig.preserveAdapters} onChange={(event) => setIdleConfig((current) => current ? { ...current, preserveAdapters: event.target.checked } : current)} />
                  </label>
                  <p className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-xs leading-5 text-amber-100">
                    {ui("生效方式", "Mode", "生效方式", "적용 방식", "適用方法")} · {idleConfig.applyMode} · {ui("此处仅保存配置，网关是否应用需单独确认。", "This saves the policy. Check the gateway to confirm it is applied.", "此處僅儲存設定，網關是否應用需單獨確認。", "설정만 저장합니다. 게이트웨이 적용 여부를 따로 확인하세요.", "設定のみを保存します。ゲートウェイでの適用状況は別途確認してください。")}
                  </p>
                  <button type="button" onClick={() => void saveIdleConfig()} disabled={!!pending} className="w-full rounded-2xl border border-cyan-300/20 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/15 disabled:opacity-60">
                    {pending === "save-idle" ? ui("保存中…", "Saving…", "儲存中…", "저장 중…", "保存中…") : ui("保存设置", "Save settings", "儲存設定", "설정 저장", "設定を保存")}
                  </button>
                  <p className="break-all text-xs text-slate-500">{paths?.idleUnloadConfigFile || "local-server-idle-unload.json"}</p>
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500">{ui("正在读取设置…", "Loading idle-unload config...", "正在讀取設定…", "설정을 읽는 중…", "設定を読み込み中…")}</p>
              )}
            </section>
        </div>
      )}
      <dialog ref={logDialog} aria-labelledby="mw-logs-title" className="mw-log-dialog">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="mw-logs-title">{ui("本地服务请求", "Local server requests", "本地服務請求", "로컬 서비스 요청", "ローカルサービスへのリクエスト")}</h2>
          <button type="button" onClick={() => logDialog.current?.close()} className="mw-action">
            {ui("关闭", "Close", "關閉", "닫기", "閉じる")}
          </button>
        </div>
        {logError && (
          <p className="mw-feedback" role="alert">
            {logError}
            <button type="button" className="mw-action" onClick={() => void showLogs()}>{ui("重试", "Retry", "重試", "다시 시도", "再試行")}</button>
          </p>
        )}
        {pending === "logs" && <p role="status">{ui("读取日志中…", "Reading logs…", "讀取記錄中…", "로그를 읽는 중…", "ログを読み込み中…")}</p>}
        {!logError && pending !== "logs" && (
            <div className="mt-5 space-y-3">
              {logs?.entries.length ? logs.entries.map((entry) => (
                <article key={entry.id} className="rounded-3xl border border-white/10 bg-white/[0.035] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{entry.targetLabel || entry.targetId}</p>
                      <p className="mt-1 text-xs text-slate-400">{entry.resolvedModel} · {formatDate(entry.completedAt)}</p>
                    </div>
                    <span className={`rounded-full border px-2.5 py-1 text-[10px] uppercase tracking-[0.16em] ${entry.ok ? "border-emerald-300/20 bg-emerald-400/10 text-emerald-100" : "border-rose-300/20 bg-rose-400/10 text-rose-100"}`}>
                      {entry.ok ? "ok" : "failed"}
                    </span>
                  </div>
                  <div className="mt-3 grid gap-2 text-xs text-slate-300 sm:grid-cols-4">
                    <span className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">Latency {formatNumber(entry.latencyMs, " ms")}</span>
                    <span className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">First token {formatNumber(entry.firstTokenLatencyMs, " ms")}</span>
                    <span className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">TPS {formatNumber(entry.tokenThroughputTps)}</span>
                    <span className="rounded-2xl border border-white/10 bg-black/20 px-3 py-2">Tokens {entry.usage?.totalTokens || 0}</span>
                  </div>
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    <pre tabIndex={0} className="max-h-40 overflow-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-black/20 p-3 text-xs leading-5 text-slate-300">{entry.inputPreview || "--"}</pre>
                    <pre tabIndex={0} className="max-h-40 overflow-auto whitespace-pre-wrap rounded-2xl border border-white/10 bg-black/20 p-3 text-xs leading-5 text-slate-300">{entry.outputPreview || entry.warning || "--"}</pre>
                  </div>
                </article>
              )) : (
                <p className="rounded-3xl border border-white/10 bg-white/[0.035] p-4 text-sm text-slate-400">
                  {ui("没有本地请求记录。", "No local server request logs yet.", "沒有本地請求記錄。", "로컬 요청 기록 없음", "ローカルのリクエスト履歴はありません。")}
                </p>
              )}
            </div>
        )}
      </dialog>
    </section>
  );
}
