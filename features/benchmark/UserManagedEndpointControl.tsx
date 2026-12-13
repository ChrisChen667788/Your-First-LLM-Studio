"use client";

import { useEffect, useRef, useState } from "react";
import type { UserManagedEndpoint } from "@/features/runtime/user-managed-endpoints";
import { notifyEvaluationTargetsChanged } from "./use-evaluation-targets";
import { BENCHMARK_ENDPOINTS_API_PATH } from "./contracts";

const buttonClass = "rounded-lg border border-white/15 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-50";

export function UserManagedEndpointControl({ isEnglish }: { isEnglish: boolean }) {
  const [baseUrl, setBaseUrl] = useState("http://127.0.0.1:11434/v1");
  const [endpoints, setEndpoints] = useState<UserManagedEndpoint[]>([]);
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState(false);
  const catalogRead = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [needsToken, setNeedsToken] = useState(false);
  const [token, setToken] = useState("");

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    catalogRead.current = controller;
    fetch(BENCHMARK_ENDPOINTS_API_PATH, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        if (!controller.signal.aborted) setEndpoints(data.endpoints);
      })
      .catch(error => { if (!controller.signal.aborted) setMessage(String(error)); });
    return () => controller.abort();
  }, [open]);

  async function update(method: "POST" | "DELETE", url: string) {
    catalogRead.current?.abort();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(BENCHMARK_ENDPOINTS_API_PATH, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { "x-first-llm-operator-key": token } : {}),
        },
        body: JSON.stringify({ baseUrl: url }),
      });
      const data = await response.json();
      if (response.status === 401) setNeedsToken(true);
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      setEndpoints(data.endpoints);
      notifyEvaluationTargetsChanged();
      if (data.discovered?.models.length === 0) {
        setMessage(isEnglish ? "Connected. The service lists no models. Add a model there, then refresh." : "已连接，服务当前列出 0 个模型。请在服务中添加模型后刷新。");
        return;
      }
      setMessage(method === "DELETE"
        ? (isEnglish ? "Disconnected from this workspace." : "已从此工作区移除连接。")
        : (isEnglish ? "Catalog refreshed. Select a model below." : "模型列表已刷新，可在下方勾选模型。"));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details onToggle={event => setOpen(event.currentTarget.open)} className="mt-3 rounded-xl border border-white/10 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-slate-200">
        {isEnglish ? "Connect a local inference service" : "连接本机推理服务"}
      </summary>
      <p className="mt-2 text-xs leading-5 text-slate-400">
        {isEnglish
          ? "Start Ollama or a compatible local server. Its settings control model loading and context length."
          : "先启动 Ollama 或兼容服务。模型加载、上下文长度由该服务管理。"}
      </p>
      <form onSubmit={e => { e.preventDefault(); void update("POST", baseUrl); }}>
        <label className="mt-2 block text-xs text-slate-300">
          {isEnglish ? "OpenAI-compatible base URL" : "OpenAI 兼容服务地址"}
          <input type="url" value={baseUrl} onChange={e => setBaseUrl(e.target.value)}
            className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950 px-2 py-2 text-sm text-slate-100" />
        </label>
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
          <span>{endpoint.baseUrl} · {endpoint.models.length} {isEnglish ? "models" : "个模型"}</span>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("POST", endpoint.baseUrl)}>
            {isEnglish ? "Refresh" : "刷新"}
          </button>
          <button type="button" className={buttonClass} disabled={busy} onClick={() => void update("DELETE", endpoint.baseUrl)}>
            {isEnglish ? "Disconnect" : "移除连接"}
          </button>
        </div>
      ))}
      {message && <p role="status" className="mt-2 text-xs text-slate-300">{message}</p>}
    </details>
  );
}
