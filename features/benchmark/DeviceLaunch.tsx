"use client";

import { useInterfaceText } from "@/components/layout/LocaleProvider";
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
  const ui = useInterfaceText();
  const [enabled, setEnabled] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [state, setState] = useState<"idle" | "busy" | "stopping" | "blocked">("idle");
  const [message, setMessage] = useState<Parameters<typeof ui> | null>(null);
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
    setMessage(["正在检查本机压力和模型目录。最多等待 60 秒。", "Checking memory pressure and installed models. This can take up to 60 seconds.", "正在檢查記憶體壓力和模型目錄，最多等待 60 秒。", "메모리 부하와 설치된 모델을 확인합니다. 최대 60초 걸립니다.", "メモリ負荷とモデル一覧を確認中です。最大60秒かかります。"]);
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
        setMessage(["内存压力未确认正常，未发起推理。请检查内存后重试。", "Memory pressure could not be verified. No inference started. Check memory and try again.", "記憶體壓力未確認正常，未啟動推論。請檢查後重試。", "메모리 상태를 확인하지 못해 추론을 시작하지 않았습니다. 확인 후 다시 시도하세요.", "メモリ負荷を確認できず推論は開始していません。確認後に再試行してください。"]);
        return;
      }
      if (!res.ok) throw Error();
      const receipt = await parseDeviceReceipt(new File([await res.blob()], "local-check.json"));
      if (active.current !== job) return;
      if (receipt.stopped === "cancelled") {
        setState("idle");
        setMessage(["已停止派发。请先确认推理服务已空闲。", "Stopped sending requests. Check that the server is idle before continuing.", "已停止傳送。請先確認推論服務已閒置。", "요청 전송을 중지했습니다. 서버가 유휴 상태인지 확인하세요.", "送信を停止しました。サービスが待機中か確認してください。"]);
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
        setMessage(["未能确认启动、停止或摘要。请先检查服务状态，再用下方命令单独测试。", "Could not confirm the run status or verify its summary. Check the server before running the command below.", "無法確認執行狀態或驗證摘要。請先檢查服務，再用下方指令測試。", "실행 상태 또는 요약을 확인하지 못했습니다. 서버 상태 확인 후 아래 명령어로 테스트하세요.", "実行状態または概要を確認できません。サービスを確認して下のコマンドでテストしてください。"]);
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
    setMessage(["正在停止派发，等待本机确认。", "Stopping requests. Waiting for confirmation from this device…", "正在停止傳送，等待本機確認。", "요청을 중지하고 기기 확인을 기다리는 중…", "送信を停止し、デバイスの確認を待っています。"]);
    if (!job.ticket) {
      job.abort.abort();
      active.current = null;
      setState("idle");
      setMessage(["已取消，未发起推理。", "Cancelled before inference started.", "已取消，未啟動推論。", "추론을 시작하기 전에 취소했습니다.", "推論開始前にキャンセルしました。"]);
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
      <h2 className="text-lg font-semibold">{ui("在本机试跑 4 道收据题", "Try 4 Chinese receipt tasks locally", "在本機試跑 4 道收據題", "로컬에서 영수증 4문제 시범 실행", "ローカルでレシート4問を試行")}</h2>
      <p className="text-sm leading-6">
        {ui("固定使用 Ollama 的 qwen3.5:0.8b。预热一次，单请求交替测试长短中文收据，每题限时 5 秒。内存警告即停。结果只用于检查运行状态。", "This quick check always uses qwen3.5:0.8b on Ollama. After one warmup it alternates long and short Chinese receipts, one request at a time, with a 5-second limit per task. It stops on a memory warning. Use this only to check that inference works.", "固定使用 Ollama 的 qwen3.5:0.8b。預熱一次，單請求交替測試長短中文收據，每題限時 5 秒。記憶體警告即停。結果只用於檢查執行狀態。", "Ollama의 qwen3.5:0.8b를 1회 예열한 후 중국어 영수증을 길이별로 번갈아 한 건씩 테스트합니다. 제한은 5초이며 메모리 경고 시 중지합니다. 실행 상태 점검용입니다.", "Ollama の qwen3.5:0.8b を1回ウォームアップし、長短の中国語レシートを交互に1件ずつ試します。各5秒でメモリ警告時は停止します。動作確認専用です。")}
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
            {ui("我已确认 11434 端口只在本机推理，未转发至远端。", "I verified that port 11434 runs inference locally and does not forward requests.", "我已確認 11434 端口只在本機推理，未轉發至遠端。", "11434 포트에서 원격 전달 없이 로컬 추론만 실행됨을 확인했습니다.", "ポート11434で外部転送せずローカル推論のみを行うことを確認しました。")}
          </label>
          <button
            className="rounded-lg bg-teal-800 px-4 py-2 text-sm text-white disabled:opacity-50"
            type="button"
            disabled={state === "stopping" || (!busy && !confirmed)}
            onClick={() => void (busy ? stop() : start())}
          >
            {busy ? ui("停止试跑", "Stop trial", "停止試跑", "시범 실행 중지", "試行を停止") : ui("开始试跑", "Start trial", "開始試跑", "시범 실행 시작", "試行を開始")}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="text-sm">
          {ui(...message)}
        </p>
      )}
    </section>
  );
}
