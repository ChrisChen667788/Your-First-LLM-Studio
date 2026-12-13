"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentBenchmarkProgress } from "@/lib/agent/types";
import { BENCHMARK_PROGRESS_API_PATH } from "./contracts";

const storageKey = "benchmarks.activeRun.v1";
const pollInterval = 1500;
const missingGraceMs = 30_000;
const requestTimeoutMs = 10_000;
const terminalStatuses = new Set(["completed", "failed", "stopped", "abandoned"]);

export function useBenchmarkRunMonitor(onTerminal: () => void) {
  const [runId, setRunId] = useState("");
  const [progress, setProgress] = useState<AgentBenchmarkProgress | null>(null);
  const [monitorError, setMonitorError] = useState("");
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState("");
  const stopRequest = useRef<AbortController | null>(null);
  const currentId = useRef("");

  const track = useCallback((id: string) => {
    currentId.current = id;
    setRunId(id);
    setProgress(null);
    stopRequest.current?.abort();
    stopRequest.current = null;
    setStopping(false);
    setStopError("");
    setMonitorError("");
    try { sessionStorage.setItem(storageKey, id); } catch { /* Optional reload recovery. */ }
  }, []);

  const finish = useCallback((id: string) => {
    if (currentId.current !== id) return;
    currentId.current = "";
    setRunId("");
    stopRequest.current?.abort();
    stopRequest.current = null;
    setStopping(false);
    setStopError("");
    setMonitorError("");
    try {
      if (sessionStorage.getItem(storageKey) === id) sessionStorage.removeItem(storageKey);
    } catch { /* The monitor also works in memory. */ }
    setProgress((last) => last?.status === "running" || last?.status === "pending" ? null : last);
  }, []);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey);
      if (saved) track(saved);
    } catch { /* Storage is optional. */ }
  }, [track]);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController | undefined;
    let retryAfterRequest = false;
    let missingSince: number | undefined;
    let failures = 0;
    const current = () => !cancelled && currentId.current === runId;
    async function poll() {
      if (!current() || request) return;
      request = new AbortController();
      const attempt = request;
      const deadline = setTimeout(() => attempt.abort(), requestTimeoutMs);
      let delay = pollInterval;
      try {
        const response = await fetch(BENCHMARK_PROGRESS_API_PATH + "?runId=" + encodeURIComponent(runId),
          { cache: "no-store", signal: attempt.signal });
        if (!current()) return;
        // Submission creates its progress file asynchronously. Even a sustained 404 cannot prove
        // the server stopped working; only a terminal record or the user's choice releases the ID.
        if (response.status === 404) {
          missingSince ??= performance.now();
          failures = 0;
          const prolonged = performance.now() - missingSince >= missingGraceMs;
          setMonitorError(prolonged ? "missing" : "awaiting-record");
          if (prolonged) delay = 5000;
          return;
        }
        if (!response.ok) throw new Error(String(response.status));
        const record = await response.json() as AgentBenchmarkProgress;
        if (!current()) return;
        if (record.runId !== runId || (record.status !== "pending" && record.status !== "running" && !terminalStatuses.has(record.status))) {
          throw new Error("Unexpected progress record.");
        }
        missingSince = undefined;
        failures = 0;
        setProgress(record);
        setMonitorError("");
        if (terminalStatuses.has(record.status)) {
          finish(runId);
          onTerminal();
        }
      } catch {
        if (!current()) return;
        missingSince = undefined;
        failures++;
        delay = Math.min(15_000, pollInterval * 2 ** Math.min(failures - 1, 4));
        setMonitorError("disconnected");
      } finally {
        clearTimeout(deadline);
        request = undefined;
        if (current()) timer = setTimeout(poll, retryAfterRequest ? 0 : delay);
        retryAfterRequest = false;
      }
    }
    function reconnect() {
      if (request) { retryAfterRequest = true; return; }
      clearTimeout(timer);
      void poll();
    }
    window.addEventListener("online", reconnect);
    void poll();
    return () => {
      cancelled = true;
      window.removeEventListener("online", reconnect);
      stopRequest.current?.abort();
      stopRequest.current = null;
      request?.abort();
      clearTimeout(timer);
    };
  }, [runId, finish, onTerminal]);

  async function stop() {
    if (!runId || stopRequest.current) return;
    const attempt = new AbortController();
    const current = () => currentId.current === runId && stopRequest.current === attempt;
    stopRequest.current = attempt;
    const deadline = setTimeout(() => attempt.abort(), requestTimeoutMs);
    setStopping(true);
    setStopError("");
    try {
      const response = await fetch(BENCHMARK_PROGRESS_API_PATH, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: attempt.signal,
        body: JSON.stringify({ runId, action: "stop" }),
      });
      const data = await response.json();
      if (!current()) return;
      if (!response.ok) {
        setStopError(data.error || `HTTP ${response.status}`);
      } else if (data.runId === runId && terminalStatuses.has(data.status)) {
        setProgress(data);
        finish(runId);
        onTerminal();
      } else if (data.runId === runId && (data.status === "pending" || data.status === "running") &&
        (data.controlAction === "stop-requested" || data.controlAction === "abandon-requested")) {
        setProgress(data);
      } else {
        setStopError("stop-unconfirmed");
      }
    } catch {
      if (current()) setStopError("stop-unconfirmed");
    } finally {
      clearTimeout(deadline);
      if (current()) {
        stopRequest.current = null;
        setStopping(false);
      }
    }
  }

  return { runId, progress, track, finish, stop, stopping, monitorError: monitorError || (!progress?.controlAction && stopError) || "" };
}
