"use client";
import React, { useEffect, useState } from "react";
import type { RegressionObservation } from "./upgrade-regression-types";
import { compileRuleInput } from "./PersonalJsonRuleEditor";

type CollectSource =
  | {
      action: "history";
      logId: string;
      itemId: string;
      targetId: string;
      profile?: string;
      thinkingMode?: string;
      run: number;
    }
  | { action: "benchmark"; sessionId: string; pairId: string; side: "baseline" | "candidate" }
  | { action: "compare"; runId: string; targetId: string; prompt: string; output: string };
export async function regressionRequest(body?: object, signal?: AbortSignal) {
  const response = await fetch(
    "/api/benchmarks/regressions",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
        }
      : { cache: "no-store", signal },
  );
  const value = await response.json();
  if (!response.ok) throw new Error(value.error ?? "无法读取错例库。");
  return value;
}
export function UpgradeRegressionControl({
  source,
  initialReason = "",
  isEnglish = false,
}: {
  source: CollectSource;
  initialReason?: string;
  isEnglish?: boolean;
}) {
  const t = (zh:string, en:string) => isEnglish ? en : zh;
  const [reason, setReason] = useState(initialReason),
    [scene, setScene] = useState(t("给熟人回消息","Personal messages")),
    [group, setGroup] = useState(""),
    [stratum, setStratum] = useState(t("旧错例","Past mistakes")),
    [answer, setAnswer] = useState("");
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  async function save() {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const data = await regressionRequest({
        ...source,
        reason,
        scenario: scene,
        source: group,
        stratum,
        ...(source.action === "compare" &&
          answer.trim() && { rule: compileRuleInput({ mode: "answer", text: answer }, isEnglish) }),
      });
      setStatus(
        (!data.scope ? t("已收录，请到新建比较的“待确认归属”中选择项目和题包。","Saved. Assign the project and task pack in the next comparison.") :
          data.active ? t("已收录，同项目、同题包系列和场景换模时自动复测。","Saved. Included next time for this project, task series and scenario.") : t("错例已停用，可在新建比较时重新启用。","This example is inactive. Enable it in a new comparison.")) +
          (data.review ? (data.review.passed === true ? t(" 原答复判通过。"," Saved answer passed on replay.") :
            data.review.passed === false ? t(" 原答复判未通过。"," Saved answer failed on replay.") :
              t(" 原答复判待核实。"," Replay unverified.")) : "") +
          t(" 新推理 0 次。"," No new model calls."),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : t("收录失败。","Unable to save."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="my-2 rounded-md border border-white/15 p-2 text-sm">
      <summary className="cursor-pointer text-cyan-200">{t("收录这份原答为回归错例","Save this answer for retesting")}</summary>
      {source.action === "compare" && (
        <div className="mt-2 grid gap-2">
          <p>{t("保存本次 Compare 的输入与原答。下次按单轮文本任务重测，工具与历史对话仅属于原运行。","Save this prompt and answer. Retests use one text turn without tools or chat history.")}</p>
          <label>
            {t("回归场景","Scenario")}{" "}
            <input className="bg-slate-900 p-1" value={scene} onChange={(e) => setScene(e.target.value)} />
          </label>
          <label>
            {t("材料来源（同一材料共用名称）","Source name (use the same name for related items)")}{" "}
            <input className="bg-slate-900 p-1" value={group} onChange={(e) => setGroup(e.target.value)} />
          </label>
          <label>
            {t("分层","Stratum")}{" "}
            <input
              className="bg-slate-900 p-1"
              value={stratum}
              onChange={(e) => setStratum(e.target.value)}
            />
          </label>
          <label>
            {t("参考 JSON 对象（可选）","Expected JSON object (optional)")}{" "}
            <textarea
              className="block bg-slate-900 p-1"
              value={answer}
              onChange={(e) => setAnswer(e.target.value)}
            />
          </label>
        </div>
      )}
      <label className="mt-2 block">
        {t("错在哪里","What went wrong")}{" "}
        <input
          dir="auto" className="block w-full rounded bg-slate-900 p-1"
          value={reason}
          maxLength={1000}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <button
        className="mt-2 rounded border px-2 py-1 disabled:opacity-50"
        type="button"
        disabled={
          busy ||
          !reason.trim() ||
          (source.action === "compare" && (!group.trim() || !scene.trim() || !stratum.trim()))
        }
        onClick={() => void save()}
      >
        {t("保存原答并加入错例库","Add to regression cases")}
      </button>
      {status && <p role="status">{status}</p>}
    </details>
  );
}

export function RegressionOriginals({ id, isEnglish=false }: { id: string; isEnglish?: boolean }) {
  return <OriginalAnswers key={id} id={id} isEnglish={isEnglish} />;
}

function OriginalAnswers({ id, isEnglish }: { id: string; isEnglish: boolean }) {
  const t = (zh:string, en:string) => isEnglish ? en : zh;
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<RegressionObservation[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    fetch("/api/benchmarks/regressions?id=" + encodeURIComponent(id), { signal: ctrl.signal, cache: "no-store" })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (!ctrl.signal.aborted) {
          setRows(data.observations);
          setError("");
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [open, id]);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="text-xs">
      <summary className="cursor-pointer text-cyan-200">{t("回看收录时的原答","View the original failure")}</summary>
      {error && <p role="alert">{error}</p>}
      {!error && !rows && open && <p role="status">{t("读取原答中…","Loading original answers…")}</p>}
      {!error && rows?.length === 0 && <p role="status">{t("没有收录的原答。","No saved answers.")}</p>}
      {!error && rows?.map((r) => (
        <div
          className="mt-2 border-t border-white/10 py-2"
          key={JSON.stringify([r.runId, r.targetId, r.round, r.at])}
        >
          <p>
            {r.origin === "compare" ? "Compare" : "Benchmarks"} · <bdi>{r.targetId}</bdi> · {t("轮次","Round")} {r.round} · <bdi>{r.reason}</bdi>
          </p>
          <p dir="auto" className="whitespace-pre-wrap break-words">{r.output}</p>
        </div>
      ))}
    </details>
  );
}
