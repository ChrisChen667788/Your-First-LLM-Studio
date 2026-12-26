"use client";

import { useEffect, useRef, useState } from "react";
import type { UserManagedEndpoint } from "@/features/runtime/user-managed-endpoints";
import { notifyEvaluationTargetsChanged } from "./use-evaluation-targets";
import { BENCHMARK_ENDPOINTS_API_PATH } from "./contracts";

const buttonClass = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-50";

const messages = {
  read: ["无法读取已保存的连接。检查数据目录后重新打开。", "Cannot read saved connections. Check the data folder and reopen this panel."],
  skipped: ["没有可用的本机对话模型。核对服务类型并加载本机文本模型后刷新。", "No eligible local chat model. Check the service type, load a text model and refresh."],
  empty: ["服务目录为空。请在服务中添加模型后刷新。", "Empty catalog. Add a model in the service, then refresh."],
  single: ["此服务列出 1 个模型。再添加一份不同的配置即可对照。", "This service lists one model. Select a different configuration to compare it with."],
  removed: ["已从此工作区移除连接。", "Disconnected from this workspace."],
  refreshed: ["模型目录已刷新。选择模型后可试跑，核对实际回答与运行配置。", "Catalog refreshed. Select models, then run a pilot to check answers and runtime details."],
  offline: ["无法连接。请确认本机服务已启动，核对地址和端口后重试。", "Cannot reach the service. Start the local server, check its address and port, then retry."],
  url: ["请填写本机地址，例如 http://127.0.0.1:11434/v1。", "Use a local address such as http://127.0.0.1:11434/v1."],
  auth: ["推理服务要求单独认证。请勿在此输入服务密钥。", "The server requires its own authentication. Do not enter its API key here."],
  workspace: ["请输入有效的工作区操作令牌，然后重试。", "Enter a valid workspace operator token, then retry."],
  conflict: ["连接信息已变更。请刷新目录后重试。", "The connection changed. Refresh its catalog and try again."],
  catalog: ["无法确认模型目录。核对服务类型、版本和端口后刷新。", "Cannot confirm the model catalog. Check service type, version and port, then refresh."],
  failed: ["连接未更新。检查本机服务和工作区权限后重试。", "Connection update failed. Check the local service and workspace permissions, then retry."],
} as const;
type Message = keyof typeof messages;

function connectionError(reason: string): Message {
  if (/own authentication/i.test(reason)) return "auth";
  if (/loopback|invalid url/i.test(reason)) return "url";
  if (/fetch failed|failed to fetch|econn|timeout|aborted|network|timed out|transport failed|deadline exceeded/i.test(reason)) return "offline";
  if (/catalog|ambiguous|discovery/i.test(reason)) return "catalog";
  return "failed";
}

export function UserManagedEndpointControl({ isEnglish, picker = false }: { isEnglish: boolean; picker?: boolean }) {
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:11434/v1");
  const [service, setService] = useState("");
  const [endpoints, setEndpoints] = useState<UserManagedEndpoint[]>([]);
  const [message, setMessage] = useState<Message | null>(null);
  const [open, setOpen] = useState(false);
  const catalogRead = useRef<AbortController | null>(null);
  const updating = useRef(false);
  const [busy, setBusy] = useState(false);
  const [needsToken, setNeedsToken] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    if (!open || updating.current) return;
    const controller = new AbortController();
    catalogRead.current = controller;
    fetch(BENCHMARK_ENDPOINTS_API_PATH, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!Array.isArray(data.endpoints)) throw new Error();
        if (!controller.signal.aborted) setEndpoints(data.endpoints);
      })
      .catch(() => { if (!controller.signal.aborted) setMessage("read"); });
    return () => controller.abort();
  }, [open]);

  async function update(method: "POST" | "DELETE", url: string, protocol?: string) {
    if (updating.current) return;
    updating.current = true;
    catalogRead.current?.abort();
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(BENCHMARK_ENDPOINTS_API_PATH, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { "x-first-llm-operator-key": token } : {}),
        },
        body: JSON.stringify({ baseUrl: url, ...(protocol && { service: protocol }) }),
      });
      if (response.status === 401) {
        setNeedsToken(true);
        setToken("");
        setMessage("workspace");
        return;
      }
      if (response.status === 409 || response.status === 503) {
        setMessage(response.status === 409 ? "conflict" : "read");
        return;
      }
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.endpoints)) throw new Error(data.error || "Endpoint update failed.");
      setEndpoints(data.endpoints);
      setToken("");
      setNeedsToken(false);
      notifyEvaluationTargetsChanged();
      const count = data.discovered?.models?.length;
      if (method === "DELETE") setMessage("removed");
      else if (count === 0) setMessage(data.discovered.excluded ? "skipped" : "empty");
      else if (picker && count === 1) setMessage("single");
      else setMessage("refreshed");
    } catch (error) {
      setMessage(connectionError(error instanceof Error ? error.message : String(error)));
    } finally {
      updating.current = false;
      setBusy(false);
    }
  }

  return (
    <details data-endpoint="" onToggle={event => setOpen(event.currentTarget.open)} className="mt-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-slate-200">
        {isEnglish ? "Connect a local inference service" : "连接本机推理服务"}
      </summary>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        {isEnglish
          ? "Start Ollama, LM Studio or a compatible server on this device. Check that a short prompt returns a complete answer before running a batch. The server controls loading and context length."
          : "先在本机启动 Ollama、LM Studio 或兼容服务。批量评测前，用一道短题确认能收到完整回答。模型加载和上下文长度由服务端管理。"}
      </p>
      {picker && <div className="mt-2 flex flex-wrap gap-2">
        {([["Ollama", "11434"], ["LM Studio", "1234"]] as const).map(([name, port]) => {
          const url = "http://127.0.0.1:" + port + "/v1";
          return <button key={name} className={buttonClass} type="button" disabled={busy}
            onClick={() => {setBaseUrl(url);setService("");setMessage(null);setToken("");}}>
            {name} · {port}
          </button>;
        })}
        <p className="basis-full text-xs leading-5 text-slate-400">{isEnglish ?
          "Use the port shown in your server. Discovery only reads the catalog. No model downloads or tasks are sent." :
          "端口以本机服务显示为准。点击「发现模型」只读取目录，不下载权重，也不发送题目。"}</p>
      </div>}
      <form onSubmit={e => { e.preventDefault(); void update("POST", baseUrl, service); }}>
        <label className="mt-2 block text-xs text-slate-300">
          {isEnglish ? "OpenAI-compatible base URL" : "OpenAI 兼容服务地址"}
          <input type="url" dir="ltr" autoComplete="off" disabled={busy} value={baseUrl} onChange={e => {setBaseUrl(e.target.value);setToken("");setMessage(null);}}
            className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-2 py-2 text-sm text-slate-100" />
        </label>
        <fieldset disabled={busy} className="mt-2 flex min-w-0 flex-wrap gap-x-4 gap-y-2 text-xs text-slate-200">
          <legend className="mb-1 text-slate-400">{isEnglish ? "Model discovery" : "模型目录类型"}</legend>
          {[
            ["", isEnglish ? "Automatic" : "自动"],
            ["ollama", "Ollama"], ["lm-studio", "LM Studio"],
            ["compatible", isEnglish ? "Other OpenAI-compatible" : "其他 OpenAI 兼容服务"],
          ].map(([value, label]) => (
            <label key={value} className="flex cursor-pointer items-center gap-1 py-1">
              <input type="radio" name="catalog-protocol" value={value} checked={service === value}
                onChange={() => { setService(value); setMessage(null); }} />
              {label}
            </label>
          ))}
        </fieldset>
        <p className="mt-1 text-xs leading-5 text-slate-400">{isEnglish ?
          "For custom ports, select the service. Verify that the server runs locally before sending private tasks." :
          "自定义端口请指定服务类型。使用私有任务前，请确认服务在本机推理。"}</p>
        {needsToken && (
          <label className="mt-2 block text-xs text-slate-300">
            {isEnglish ? "Workspace operator token" : "工作区操作令牌"}
            <input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)}
              className="mt-1 w-full rounded-lg bg-slate-950 px-2 py-2" />
          </label>
        )}
        <button type="submit" className={buttonClass + " mt-2"} disabled={busy || !baseUrl.trim()}>
          {busy ? (isEnglish ? "Updating…" : "更新中…") : (isEnglish ? "Discover models" : "发现模型")}
        </button>
      </form>
      {endpoints.map(endpoint => (
        <div key={endpoint.baseUrl} className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span className="break-all">{endpoint.service === "ollama" ? "Ollama · " :
            endpoint.service === "lm-studio" ? "LM Studio · " : ""}{endpoint.baseUrl} · {endpoint.models.length} {isEnglish ? "models" : "个模型"}</span>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("POST", endpoint.baseUrl)}>
            {isEnglish ? "Refresh" : "刷新"}
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("DELETE", endpoint.baseUrl)}>
            {isEnglish ? "Disconnect" : "移除连接"}
          </button>
          {endpoint.excluded ? <span className="basis-full">{isEnglish ?
            `Skipped ${endpoint.excluded} remote, incompatible or unmatched entries.` :
            `已排除 ${endpoint.excluded} 个远端、非对话或身份未匹配的条目。`}</span> : null}
          {!!endpoint.artifacts?.length && <details className="min-w-0 basis-full">
            <summary className="cursor-pointer">{isEnglish ? "Model catalog details" : "模型目录详情"}</summary>
            <p className="pt-1">{isEnglish ? "Catalog values only. Response details are recorded separately." :
              "以下为目录数据。每次生成实际返回的信息单独记录。"}</p>
            <ul className="mt-2 max-h-56 space-y-2 overflow-auto">
              {endpoint.artifacts.map(item => <li key={item.model} className="break-words">
                <bdi className="break-all text-slate-200">{item.model}</bdi>
                <div>{[item.parameters, item.quantizationLabel, item.bytes && (item.bytes / 2 ** 30).toFixed(2) + " GiB",
                  item.artifactRevision && item.artifactRevision.slice(0, 12),
                  item.loadedContext && (isEnglish ? "Loaded context " : "加载上下文 ") + item.loadedContext,
                  item.maxContext && (isEnglish ? "Maximum " : "最大上下文 ") + item.maxContext].filter(Boolean).join(" · ")}</div>
              </li>)}
            </ul>
          </details>}
        </div>
      ))}
      {message && <p role="status" className="mt-2 text-sm text-slate-200">{messages[message][isEnglish ? 1 : 0]}</p>}
    </details>
  );
}
