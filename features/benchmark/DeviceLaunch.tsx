"use client";

import { useEffect, useRef, useState } from "react";
import { BENCHMARK_DEVICE_API_PATH } from "./contracts";
import { parseDeviceReceipt, type Receipt } from "./device-receipt";

function control(action: string, ticket?: string, signal?: AbortSignal) {
  return fetch(BENCHMARK_DEVICE_API_PATH, {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    mode: "same-origin",
    headers: {
      "x-studio-lab": "device-check",
      "x-device-action": action,
      ...(ticket && { "x-device-ticket": ticket }),
      ...(action === "start" && { "x-device-confirm": "local-ollama" }),
    },
    signal: signal ?? AbortSignal.timeout(4000),
  });
}

export function DeviceLaunch({ loaded }: { loaded: (r: Receipt) => void }) {
  const [enabled, setEnabled] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "stopping" | "blocked">("idle");
  const [message, setMessage] = useState("");
  const active = useRef<{ abort: AbortController; ticket?: string } | null>(null);
  useEffect(() => {
    if (location.hostname !== "127.0.0.1") return;
    let alive = true;
    void control("available")
      .then(async (r) => {
        if (r.ok && (await r.json()).enabled && alive) setEnabled(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
      const job = active.current;
      active.current = null;
      if (job?.ticket) void control("stop", job.ticket).catch(() => {});
      job?.abort.abort();
    };
  }, []);
  async function start() {
    if (!confirmed || state !== "idle" || active.current) return;
    const job: { abort: AbortController; ticket?: string } = { abort: new AbortController() };
    active.current = job;
    setState("busy");
    setMessage("正在检查本机压力和模型目录。最多等待 60 秒。");
    try {
      const auth = await control("prepare");
      if (!auth.ok) throw Error();
      const { ticket } = await auth.json();
      if (active.current !== job || typeof ticket !== "string" || job.abort.signal.aborted) throw Error();
      job.ticket = ticket;
      const res = await control(
        "start",
        ticket,
        AbortSignal.any([job.abort.signal, AbortSignal.timeout(65000)]),
      );
      if (active.current !== job) return;
      if (res.status === 412) {
        setState("idle");
        setMessage("内存压力未确认正常，未发起推理。请检查内存后重试。");
        return;
      }
      if (!res.ok) throw Error();
      const receipt = await parseDeviceReceipt(new File([await res.blob()], "local-check.json"));
      if (active.current !== job) return;
      if (receipt.stopped === "cancelled") {
        setState("idle");
        setMessage("已停止派发。请先确认推理服务已空闲。");
        return;
      }
      if (
        receipt.recipe.id !== "zh-receipt-amount-mixed.v1" ||
        receipt.recipe.requests !== 4 ||
        receipt.recipe.levels.join(",") !== "1" ||
        receipt.recipe.windows !== 1 ||
        receipt.recipe.rate !== null ||
        receipt.execution.source !== "user-declared-local"
      )
        throw Error();
      loaded(receipt);
    } catch {
      if (active.current === job) {
        setState("blocked");
        setMessage("未能确认启动、停止或摘要。请先检查服务状态，再用下方命令单独测试。");
      }
    } finally {
      if (active.current === job) {
        active.current = null;
        setConfirmed(false);
      }
    }
  }
  async function stop() {
    const job = active.current;
    if (!job || state !== "busy") return;
    setState("stopping");
    setMessage("正在停止派发，等待本机确认。");
    if (!job.ticket) {
      job.abort.abort();
      active.current = null;
      setState("idle");
      setMessage("已取消，未发起推理。");
      return;
    }
    try {
      const response = await control("stop", job.ticket);
      if (!response.ok) throw Error();
    } catch {
      job.abort.abort();
    }
  }
  if (!enabled) return null;
  const busy = state === "busy" || state === "stopping";
  return (
    <section className="space-y-3 rounded-2xl border border-teal-200 bg-teal-50 p-5">
      <h2 className="text-lg font-semibold">在本机试跑 4 道收据题</h2>
      <p className="text-sm leading-6">
        固定使用 Ollama 的 qwen3.5:0.8b。预热一次，单请求交替测试长短中文收据，每题限时 5
        秒。内存警告即停。结果只用于检查运行状态。
      </p>
      {state !== "blocked" && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            <input
              type="checkbox"
              className="mr-2 accent-teal-700"
              checked={confirmed}
              disabled={busy}
              onChange={(e) => setConfirmed(e.target.checked)}
            />
            我已确认 11434 端口只在本机推理，未转发至远端。
          </label>
          <button
            className="rounded-lg bg-teal-800 px-4 py-2 text-sm text-white disabled:opacity-50"
            type="button"
            disabled={state === "stopping" || (!busy && !confirmed)}
            onClick={() => void (busy ? stop() : start())}
          >
            {busy ? "停止试跑" : "开始试跑"}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
    </section>
  );
}
