"use client";

import { DiagnosticNotice } from "./DiagnosticNotice";
import { diagnosticLabel } from "./diagnostic-labels";

import { interfaceText } from "@/components/layout/workspace-routes";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/components/layout/LocaleProvider";

type Profile = {
  id: string;
  label: string;
  targetId: string;
};

type TargetCard = {
  targetId: string;
  label: string;
};

type Evidence = {
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  performance: {
    completeReceipts: number;
    comparison: {
      status: "comparable" | "baseline-needed" | "incomplete";
      receiptIds: string[];
      blockers: string[];
    };
    receipts: Array<{
      id: string;
      generatedAt: string;
      targetLabel: string;
      resolvedModel: string;
      completionState: "complete" | "incomplete";
      comparisonKey: string;
      metrics: {
        firstTokenLatencyMs: number | null;
        tokenThroughputTps: number | null;
        memoryBytes: number | null;
        queueWaitMs: number | null;
      };
      receiptDigest: string;
    }>;
  };
  recovery: {
    restartSafe: boolean;
    observedOperations: string[];
    checkpoints: Array<{
      id: string;
      operation: string;
      targetLabel: string;
      state: "ready-to-resume" | "resumed" | "completed" | "cancelled" | "failed";
      safeBoundary: { kind: string; summary: string };
      updatedAt: string;
    }>;
  };
  blockers: string[];
  receiptPath: string;
  error?: string;
};

function statusTone(status: string) {
  return status === "pass" || status === "comparable" || status === "complete" || status === "completed"
    ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-100"
    : "border-amber-300/25 bg-amber-300/10 text-amber-100";
}

function numberValue(value: string, multiplier = 1) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed * multiplier : null;
}

function formatDate(value: string, locale: string) {
  try {
    return new Date(value).toLocaleString(locale);
  } catch {
    return value;
  }
}

export function RuntimeRecoveryPerformanceEvidencePanel() {
  const { locale } = useLocale();
  const ui = interfaceText(locale);
  const state = diagnosticLabel(locale);
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [targets, setTargets] = useState<TargetCard[]>([]);
  const [profileId, setProfileId] = useState("");
  const [promptClass, setPromptClass] = useState("repeatable-runtime-smoke");
  const [memoryMb, setMemoryMb] = useState("");
  const [queueWaitMs, setQueueWaitMs] = useState("");
  const [repeatedContext, setRepeatedContext] = useState(false);
  const [operation, setOperation] = useState("restart");
  const [boundaryKind, setBoundaryKind] = useState("operator-confirmed-safe-boundary");
  const [boundarySummary, setBoundarySummary] = useState("");
  const [pending, setPending] = useState("");
  const [validation, setValidation] = useState<"profile" | "checkpoint" | "metrics" | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const selectedProfile = useMemo(
    () => profiles.find((profile) => profile.id === profileId) || null,
    [profileId, profiles],
  );
  const selectedTarget = useMemo(
    () => targets.find((target) => target.targetId === selectedProfile?.targetId) || null,
    [selectedProfile, targets],
  );

  const load = useCallback(async () => {
    setPending("load");
    setValidation(null);
    setError("");
    try {
      const [evidenceResponse, operationsResponse] = await Promise.all([
        fetch("/api/models/runtime-recovery-performance", { cache: "no-store" }),
        fetch("/api/models/runtime-operations?limit=20", { cache: "no-store" }),
      ]);
      const [nextEvidence, operations] = (await Promise.all([
        evidenceResponse.json(),
        operationsResponse.json(),
      ])) as [Evidence, { operations?: { registry?: { profiles?: Profile[] }; targetCards?: TargetCard[] }; error?: string }];
      if (!evidenceResponse.ok) throw new Error(nextEvidence.error || "Runtime evidence request failed.");
      if (!operationsResponse.ok) throw new Error(operations.error || "Runtime profile request failed.");
      setEvidence(nextEvidence);
      const nextProfiles = operations.operations?.registry?.profiles || [];
      setProfiles(nextProfiles);
      setTargets(operations.operations?.targetCards || []);
      setProfileId((current) => current ? (nextProfiles.some(profile => profile.id === current) ? current : "") : nextProfiles[0]?.id || "");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Runtime evidence request failed.");
    } finally {
      setPending("");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function mutate(action: string, body: Record<string, unknown>, pendingKey: string) {
    setPending(pendingKey);
    setValidation(null);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/models/runtime-recovery-performance", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...body }),
      });
      const payload = (await response.json()) as { evidence?: Evidence; error?: string };
      if (!response.ok || !payload.evidence) {
        throw new Error(payload.error || "Runtime evidence update failed.");
      }
      setEvidence(payload.evidence);
      setMessage(
        action === "capture-latest-request"
          ? (ui("已记录最近请求，未保存提示词原文。", "Latest request recorded without the original prompt.", "已記錄最近請求，未儲存提示詞原文。", "최근 요청을 기록했습니다. 프롬프트 원문은 저장하지 않았습니다.", "直近のリクエストを記録しました。プロンプト原文は保存していません。"))
          : (ui("恢复检查点已更新。", "Recovery checkpoint updated.", "復原檢查點已更新。", "복구 지점을 업데이트했습니다.", "復旧ポイントを更新しました。")),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Runtime evidence update failed.");
    } finally {
      setPending("");
    }
  }

  function captureLatestRequest() {
    if ([memoryMb, queueWaitMs].some(value => value.trim() && numberValue(value) === null)) {
      setValidation("metrics");
      return;
    }
    if (!selectedProfile) {
      setValidation("profile");
      return;
    }
    void mutate(
      "capture-latest-request",
      {
        profileId,
        promptClass,
        repeatedContext,
        memoryBytes: numberValue(memoryMb, 1024 ** 2),
        queueWaitMs: numberValue(queueWaitMs),
      },
      "capture",
    );
  }

  function createCheckpoint() {
    if (!selectedProfile || !boundarySummary.trim()) {
      setValidation("checkpoint");
      return;
    }
    void mutate(
      "create-checkpoint",
      {
        operation,
        targetId: selectedProfile.targetId,
        targetLabel: selectedTarget?.label || selectedProfile.targetId,
        runtimeProfileId: selectedProfile.id,
        boundaryKind,
        boundaryReference: `${selectedProfile.id}:${boundarySummary.trim()}`,
        boundarySummary,
      },
      "checkpoint",
    );
  }

  return (
    <section className="border border-cyan-300/15 bg-slate-950/55 px-5 py-5 shadow-[0_20px_70px_rgba(2,6,23,0.24)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-cyan-300">{ui("性能与恢复", "Performance and recovery", "效能與復原", "성능과 복구", "性能と復旧")}</p>
          <h2 className="mt-2 text-lg font-semibold text-white">
            {ui("请求性能与恢复记录", "Request performance and recovery", "請求性能與復原記錄", "요청 성능 및 복구", "リクエスト性能と復旧記録")}
          </h2>
          <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-400">
            {ui("记录运行环境、配置、硬件、首字时间、吞吐、内存、排队和缓存状态。提示词仅保存摘要。", "Records runtime, profile, hardware, first-token latency, throughput, memory, queue time and cache state. Only the prompt hash is saved.", "記錄執行環境、設定、硬體、首字時間、吞吐、記憶體、排隊和緩存狀態。提示詞僅儲存摘要。", "환경, 설정, 하드웨어, 첫 토큰 시간, 처리량, 메모리, 대기와 캐시를 기록합니다. 프롬프트는 해시만 저장합니다.", "実行環境、設定、ハードウェア、初回トークン、処理量、メモリ、待ち時間、キャッシュを記録します。プロンプトはハッシュのみ保存します。")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`border px-2.5 py-1 text-xs font-semibold uppercase ${statusTone(evidence?.localStatus || "hold")}`}>
            {ui("本机","Local","本機","로컬","ローカル")} · {state(pending === "load" ? "checking" : evidence?.localStatus || "hold")}
          </span>
          <span className="border border-amber-300/25 bg-amber-300/10 px-2.5 py-1 text-xs font-semibold uppercase text-amber-100">
            {ui("发布","Release","發布","출시","リリース")} · {state("hold")}
          </span>
          <button type="button" onClick={() => void load()} disabled={pending !== ""} className="h-8 border border-white/10 bg-white/5 px-3 text-xs font-medium text-slate-300 hover:bg-white/10 disabled:opacity-50">
            {ui("刷新", "Refresh", "重新整理", "새로고침", "更新")}
          </button>
        </div>
      </div>

      {validation && <p role="alert" className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
        {validation === "profile" ? ui("请先选择运行配置。", "Choose a runtime profile first.", "請先選擇執行設定。", "먼저 실행 설정을 선택하세요.", "先に実行設定を選択してください。") : validation === "checkpoint" ? ui("请选择配置并说明已保存的状态。", "Choose a profile and describe the saved state.", "請選擇設定並說明已儲存的狀態。", "설정을 선택하고 저장한 상태를 설명하세요.", "設定を選択し、保存済みの状態を記入してください。") :
          ui("内存和排队时间请填写非负数，未测量时留空。","Enter non-negative memory and queue time, or leave unmeasured fields blank.","記憶體和排隊時間請填寫非負數，未測量時留空。","메모리와 대기 시간은 0 이상으로 입력하거나 비워 두세요.","メモリと待ち時間は 0 以上の数値で入力し、未計測なら空欄にしてください。")}
      </p>}
      {error && !validation && <DiagnosticNotice detail={error} />}
      {message && !validation ? <p role="status" className="mt-4 border border-emerald-300/20 bg-emerald-300/10 px-3 py-2 text-sm text-emerald-100">{message}</p> : null}

      <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        {[
          [ui("可比性", "Comparable", "可比性", "비교 가능 여부", "比較可否"), evidence?.performance.comparison.status || "--"],
          [ui("完整记录", "Complete receipts", "完整記錄", "완전한 기록", "完全な記録"), `${evidence?.performance.completeReceipts || 0}`],
          [ui("恢复操作", "Recovery ops", "復原操作", "복구 작업", "復旧操作"), `${evidence?.recovery.observedOperations.length || 0}/6`],
          [ui("重启", "Restart", "重新啟動", "다시 시작", "再起動"), evidence?.recovery.restartSafe ? "safe" : "evidence-needed"],
          [ui("发布", "Production", "發布", "출시", "リリース"), evidence?.productionStatus || "hold"],
        ].map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-lg border border-white/10 bg-white/[0.025] px-3 py-3">
            <p className="text-[10px] uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-sm font-semibold text-slate-100">{state(value)}</p>
          </div>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-4">
          <p className="text-sm font-semibold text-white">{ui("记录请求", "Record a request", "記錄請求", "요청 기록", "リクエストを記録")}</p>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {ui("使用所选模型最近一次成功请求。内存和等待时间请填写实测值，留空将标记为待核验。", "Uses the last successful request. Enter observed memory and queue time. Missing values leave this record unverified.", "使用所選模型最近一次成功請求。記憶體和等待時間請填寫實測值，留空將標記為待核驗。", "최근 성공 요청을 사용합니다. 관측한 메모리와 대기 시간을 입력하세요. 누락 시 미확인으로 표시합니다.", "直近の成功したリクエストを使います。メモリと待ち時間の実測値を入力してください。空欄の場合は未確認になります。")}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <select aria-label={ui("运行配置", "Runtime profile", "執行設定", "실행 설정", "実行設定")} value={profileId} onChange={(event) => setProfileId(event.target.value)} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">{ui("选择配置", "Select profile", "選擇設定", "설정 선택", "設定を選択")}</option>
              {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.label} · {profile.targetId}</option>)}
            </select>
            <input value={promptClass} onChange={(event) => setPromptClass(event.target.value)} aria-label={ui("提示词类别", "Prompt category", "提示詞類別", "프롬프트 분류", "プロンプトの種類")} placeholder={ui("提示词类别", "Prompt category", "提示詞類別", "프롬프트 분류", "プロンプトの種類")} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white" />
            <input inputMode="decimal" value={memoryMb} onChange={(event) => setMemoryMb(event.target.value)} aria-label={ui("实测内存 (MB)", "Observed memory (MB)", "實測記憶體 (MB)", "측정 메모리 (MB)", "実測メモリ (MB)")} placeholder={ui("实测内存 (MB)", "Observed memory (MB)", "實測記憶體 (MB)", "측정 메모리 (MB)", "実測メモリ (MB)")} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white" />
            <input inputMode="decimal" value={queueWaitMs} onChange={(event) => setQueueWaitMs(event.target.value)} aria-label={ui("排队等待 (ms)", "Queue time (ms)", "排隊等待 (ms)", "대기 시간 (ms)", "待ち時間 (ms)")} placeholder={ui("排队等待 (ms)", "Queue time (ms)", "排隊等待 (ms)", "대기 시간 (ms)", "待ち時間 (ms)")} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white" />
          </div>
          <label className="mt-3 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={repeatedContext} onChange={(event) => setRepeatedContext(event.target.checked)} />{ui("重复上下文或热缓存", "Repeated context or warm cache", "重復上下文或熱緩存", "반복 문맥 또는 예열된 캐시", "文脈の再利用またはキャッシュ済み")}</label>
          <button type="button" onClick={captureLatestRequest} disabled={pending !== ""} className="mt-3 rounded-lg border border-cyan-300/25 bg-cyan-300/10 px-3 py-2 text-xs font-semibold text-cyan-100 hover:bg-cyan-300/15 disabled:opacity-50">
            {pending === "capture" ? (ui("正在记录…", "Recording…", "正在記錄…", "기록 중…", "記録中…")) : (ui("记录最近请求", "Record latest request", "記錄最近請求", "최근 요청 기록", "直近のリクエストを記録"))}
          </button>
        </section>

        <section className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-4">
          <p className="text-sm font-semibold text-white">{ui("记录恢复点", "Record a checkpoint", "記錄復原點", "복구 지점 기록", "復旧ポイントを記録")}</p>
          <p className="mt-1 text-xs leading-5 text-slate-400">
            {ui("这里只记录已确认的恢复点，不会重启服务。模型加载、卸载、重启、下载中断和续传、评测执行也会自动记录检查点。", "This only records a confirmed checkpoint. It does not restart the service. Load, unload, restart, download interruption, resume and evaluation also record checkpoints.", "這裡只記錄已確認的復原點，不會重啓服務。模型載入、卸載、重啓、下載中斷和續傳、評測執行也會自動記錄檢查點。", "확인된 복구 지점만 기록하고 서비스를 재시작하지 않습니다. 로드, 해제, 재시작, 다운로드 중단과 재개, 평가도 자동 기록합니다.", "確認した復旧ポイントだけを記録し、サービスを再起動しません。読み込み、解放、再起動、ダウンロード中断と再開、評価も記録します。")}
          </p>
          <div className="mt-3 grid gap-2 md:grid-cols-2">
            <select aria-label={ui("操作类型", "Operation", "操作類型", "작업 유형", "操作の種類")} value={operation} onChange={(event) => setOperation(event.target.value)} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white">
              {["cancel", "resume", "restart", "load", "unload", "benchmark"].map((item) => <option key={item} value={item}>{state(item)}</option>)}
            </select>
            <input value={boundaryKind} onChange={(event) => setBoundaryKind(event.target.value)} aria-label={ui("恢复点类型", "Checkpoint type", "復原點類型", "복구 지점 유형", "復旧ポイントの種類")} placeholder={ui("恢复点类型", "Checkpoint type", "復原點類型", "복구 지점 유형", "復旧ポイントの種類")} className="min-w-0 max-w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white" />
          </div>
          <textarea value={boundarySummary} onChange={(event) => setBoundarySummary(event.target.value)} rows={3} aria-label={ui("已保存哪些状态，可以安全恢复？", "Which saved state allows safe recovery?", "已儲存哪些狀態，可以安全復原？", "안전하게 복구할 수 있도록 어떤 상태를 저장했나요?", "安全に復旧できるよう、どの状態を保存しましたか？")} placeholder={ui("已保存哪些状态，可以安全恢复？", "Which saved state allows safe recovery?", "已儲存哪些狀態，可以安全復原？", "안전하게 복구할 수 있도록 어떤 상태를 저장했나요?", "安全に復旧できるよう、どの状態を保存しましたか？")} className="mt-2 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white" />
          <button type="button" onClick={createCheckpoint} disabled={pending !== ""} className="mt-3 rounded-lg border border-violet-300/25 bg-violet-300/10 px-3 py-2 text-xs font-semibold text-violet-100 hover:bg-violet-300/15 disabled:opacity-50">
            {pending === "checkpoint" ? (ui("正在保存…", "Saving…", "正在儲存…", "저장 중…", "保存中…")) : (ui("保存恢复点", "Save checkpoint", "儲存復原點", "복구 지점 저장", "復旧ポイントを保存"))}
          </button>
        </section>
      </div>

      <div className="mt-4 grid gap-3 xl:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-4">
          <p className="text-sm font-semibold text-white">{ui("最近的性能记录", "Recent performance records", "最近的性能記錄", "최근 성능 기록", "直近の性能記録")}</p>
          <div className="mt-3 space-y-2">
            {evidence?.performance.receipts.length ? evidence.performance.receipts.slice(0, 4).map((receipt) => (
              <article key={receipt.id} className="min-w-0 rounded-lg border border-white/10 bg-white/[0.025] p-3 text-xs text-slate-300">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-white">{receipt.targetLabel} · {receipt.resolvedModel}</span><span className={`border px-2 py-1 uppercase ${statusTone(receipt.completionState)}`}>{state(receipt.completionState)}</span></div>
                <p className="mt-2">TTFT {receipt.metrics.firstTokenLatencyMs ?? "--"} ms · TPS {receipt.metrics.tokenThroughputTps ?? "--"} · {ui("内存","Memory","記憶體","메모리","メモリ")} {receipt.metrics.memoryBytes === null ? "--" : `${Math.round(receipt.metrics.memoryBytes / 1024 ** 2)} MB`} · {ui("排队","Queue","排隊","대기","待ち時間")} {receipt.metrics.queueWaitMs ?? "--"} ms</p>
                <p className="mt-2 break-all text-slate-500">{formatDate(receipt.generatedAt, locale)} · {receipt.receiptDigest}</p>
              </article>
            )) : <p className="text-sm text-slate-500">{ui("尚无记录。", "No records yet.", "尚無記錄。", "기록이 없습니다.", "記録はありません。")}</p>}
          </div>
        </section>

        <section className="min-w-0 rounded-xl border border-white/10 bg-black/25 p-4">
          <p className="text-sm font-semibold text-white">{ui("恢复检查点", "Recovery checkpoints", "復原檢查點", "복구 지점", "復旧ポイント")}</p>
          <div className="mt-3 space-y-2">
            {evidence?.recovery.checkpoints.length ? evidence.recovery.checkpoints.slice(0, 4).map((checkpoint) => (
              <article key={checkpoint.id} className="min-w-0 rounded-lg border border-white/10 bg-white/[0.025] p-3 text-xs text-slate-300">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-white">{state(checkpoint.operation)} · {checkpoint.targetLabel}</span><span className={`border px-2 py-1 uppercase ${statusTone(checkpoint.state)}`}>{state(checkpoint.state)}</span></div>
                <p className="mt-2">{checkpoint.safeBoundary.kind} · {checkpoint.safeBoundary.summary}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {checkpoint.state === "ready-to-resume" ? <button type="button" disabled={pending !== ""} onClick={() => void mutate("advance-checkpoint", { checkpointId: checkpoint.id, state: "resumed", reason: "Operator resumed from the persisted boundary." }, `resume:${checkpoint.id}`)} className="border border-cyan-300/20 bg-cyan-300/10 px-2 py-1 text-cyan-100 disabled:opacity-50">{ui("恢复", "Resume", "復原", "재개", "再開")}</button> : null}
                  {checkpoint.state === "resumed" ? <button type="button" disabled={pending !== ""} onClick={() => void mutate("advance-checkpoint", { checkpointId: checkpoint.id, state: "completed", reason: "Operator confirmed recovery completion." }, `complete:${checkpoint.id}`)} className="border border-emerald-300/20 bg-emerald-300/10 px-2 py-1 text-emerald-100 disabled:opacity-50">{ui("完成", "Complete", "完成", "완료", "完了")}</button> : null}
                  {checkpoint.state === "resumed" ? <button type="button" disabled={pending !== ""} onClick={() => void mutate("advance-checkpoint", { checkpointId: checkpoint.id, state: "failed", reason: "Operator recorded recovery failure." }, `fail:${checkpoint.id}`)} className="border border-rose-300/20 bg-rose-300/10 px-2 py-1 text-rose-100 disabled:opacity-50">{ui("失败", "Failed", "失敗", "실패", "失敗")}</button> : null}
                </div>
              </article>
            )) : <p className="text-sm text-slate-500">{ui("尚无检查点。", "No checkpoints yet.", "尚無檢查點。", "복구 지점이 없습니다.", "復旧ポイントはありません。")}</p>}
          </div>
        </section>
      </div>

      {evidence && <details className="mt-4 border-t border-white/10 pt-3 text-xs leading-5 text-slate-400">
        <summary className="cursor-pointer">{ui("原始诊断", "Raw diagnostics", "原始診斷", "원문 진단", "診断の原文")} · {evidence.blockers.length}</summary>
        {evidence.blockers.map(note => <p className="mt-1 break-words" key={note}>{note}</p>)}
        <code className="break-all">{evidence.receiptPath}</code>
      </details>}
    </section>
  );
}
