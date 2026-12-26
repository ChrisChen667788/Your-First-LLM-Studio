"use client";

import { useCallback, useEffect, useState } from "react";
import type { AgentTarget } from "@/lib/agent/types";

const catalogEvent = "evaluation-targets-changed";

export function notifyEvaluationTargetsChanged() {
  window.dispatchEvent(new Event(catalogEvent));
  // Only a change token crosses tabs. The server remains the source of the catalog.
  try { window.localStorage.setItem(catalogEvent, crypto.randomUUID()); } catch { /* Storage may be unavailable. */ }
}

export function useEvaluationTargets({ observedOnly = false }: { observedOnly?: boolean } = {}) {
  const [targets, setTargets] = useState<AgentTarget[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(true);
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision((current) => current + 1), []);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === catalogEvent) refresh(); };
    window.addEventListener(catalogEvent, refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(catalogEvent, refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController();
    setRefreshing(true);
    async function load() {
      try {
        const response = await fetch("/api/agent/targets?scope=evaluation" + (observedOnly ? "&observed=1" : ""), { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || data.ok === false || !Array.isArray(data.targets)) {
          throw new Error(data.error || "Could not read model targets.");
        }
        if (!controller.signal.aborted) {
          setTargets(data.targets);
          setLoaded(true);
          setError("");
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          if (observedOnly) setTargets([]);
          setError(cause instanceof Error ? cause.message : "Could not read model targets.");
        }
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [revision, observedOnly]);
  return { targets, loaded, error, refresh, refreshing };
}
