"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivationReview } from "@/features/evidence/activation-operations/review";
import { ActivationReviewDetails } from "./activation-review/ActivationReviewDetails";
import { reviewButton as button, reviewInput as input, reviewMessage as label } from "./activation-review/presentation";

const endpoint = "/api/experiments/activation-operations";
type Preview = { ok: boolean; revision: number; stateDigest: string; checks?: Record<string, boolean>; additions?: Record<string, number>; action: string; envelopeDigest?: string };

export function ActivationOperationsPanel({ locale }: { locale: string }) {
  const en = locale.startsWith("en");
  const [data, setData] = useState<ActivationReview | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState({ search: "", status: "all", offset: 0, manifestDigest: "", recordOffset: 0, recordStatus: "all", kind: "all", caseStatus: "all" });
  const [token, setToken] = useState(""); const [owner, setOwner] = useState("");
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0); const [preview, setPreview] = useState<Preview | null>(null);
  const [backup, setBackup] = useState<unknown>(null); const [filename, setFilename] = useState("");
  const credentials = useRef({ token, owner }); credentials.current = { token, owner };
  const headers = useCallback(() => ({ "content-type": "application/json",
    ...(credentials.current.token ? { authorization: "Bearer " + credentials.current.token } : {}),
    ...(credentials.current.owner ? { "x-first-llm-operator-id": credentials.current.owner } : {}),
  }), []);
  const refresh = () => { setPreview(null); setTick((value) => value + 1); };
  const changeQuery = (changes: Partial<typeof query>) => { setPreview(null); setQuery((value) => ({ ...value, ...changes })); };
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "review" });
    Object.entries(query).forEach(([key, value]) => { if (value !== "") params.set(key, String(value)); });
    setLoading(true); setError("");
    void fetch(endpoint + "?" + params, { headers: headers(), cache: "no-store", signal: controller.signal })
      .then(async (response) => { const payload = await response.json(); if (!response.ok) throw new Error(payload.code || "unavailable"); return payload as ActivationReview; })
      .then((payload) => { if (!controller.signal.aborted) setData(payload); })
      .catch((err: Error) => { if (!controller.signal.aborted) { setData(null); setError(err.message); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [query, tick, headers]);
  async function command(action: string, extra: Record<string, unknown> = {}) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: headers(), body: JSON.stringify({ action, ...extra }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.code || "unavailable");
      if (action.startsWith("preflight-") || action === "preview-restore") setPreview({ ...payload, action, envelopeDigest: extra.envelopeDigest });
      else {
        if (action === "export") {
          const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
          const link = document.createElement("a"); link.href = url; link.download = "activation-operations-export.json"; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        setMessage(en ? "Completed." : "操作已完成。"); refresh();
      }
    } catch (err) { setPreview(null); setError(err instanceof Error ? err.message : "unavailable"); }
    finally { setBusy(false); }
  }
  const disabled = busy || loading;
  const apply = () => {
    if (!preview?.ok) return;
    const action = preview.action === "preview-restore" ? "restore" : preview.action.replace("preflight-", "admit-");
    void command(action, { expectedRevision: preview.revision, expectedStateDigest: preview.stateDigest,
      ...(action === "restore" ? { bundle: backup } : { envelopeDigest: preview.envelopeDigest }) });
  };
  return <section id="activation-operations" aria-busy={disabled} className="min-w-0 scroll-mt-40 border-b border-white/10 px-5 py-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold text-slate-100">{en ? "Activation operations" : "激活运营控制"}</h3>
      <div className="flex items-center gap-3"><span className="text-xs text-amber-200">{en ? "Distribution HOLD / Production BLOCKED" : "分发 HOLD / 生产 BLOCKED"}</span>
        <button type="button" className={button} title={en ? "Refresh" : "刷新"} aria-label={en ? "Refresh" : "刷新"} disabled={disabled} onClick={refresh}>↻</button></div>
    </div>
    <details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer">{en ? "Operator access" : "操作员身份"}</summary>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); refresh(); }}>
        <label className="flex min-w-0 flex-1 flex-col gap-1">{en ? "Operator ID" : "操作员 ID"}<input className={input} disabled={disabled} value={owner} autoComplete="off" onChange={(event) => { setPreview(null); setOwner(event.target.value); }} /></label>
        <label className="flex min-w-0 flex-1 flex-col gap-1">{en ? "Access token" : "访问令牌"}<input className={input} disabled={disabled} value={token} type="password" autoComplete="off" onChange={(event) => { setPreview(null); setToken(event.target.value); }} /></label>
        <button type="submit" className={button + " self-end"} disabled={disabled}>{en ? "Connect" : "连接"}</button>
      </form>
    </details>
    <dl className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {[[en ? "Manifests" : "清单", data?.totals.manifests], [en ? "Ready for review" : "可审阅", data?.totals.eligible], [en ? "Needs attention" : "待处理", data?.totals.blocked], [en ? "Expired" : "已过期", data?.totals.expired]].map(([name, value]) => <div key={name}><dt className="text-xs text-slate-400">{name}</dt><dd className="mt-1 text-lg font-semibold text-slate-100">{value ?? "--"}</dd></div>)}
    </dl>
    {data && !data.configured ? <p className="my-4 text-amber-200">{en ? "Organization trust and policy configuration required." : "待配置组织受信公钥与运营策略。"}</p> : null}
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); changeQuery({ search, offset: 0, manifestDigest: "" }); }}>
      <input aria-label={en ? "Search manifests" : "搜索清单"} placeholder={en ? "Manifest name or digest" : "清单名称或摘要"} className={input + " min-w-0 flex-1"} value={search} disabled={disabled} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label={en ? "Manifest status" : "清单状态"} className={input} disabled={disabled} value={query.status} onChange={(event) => changeQuery({ status: event.target.value, offset: 0, manifestDigest: "" })}>
        {["all", "eligible", "blocked", "expired"].map((status) => <option key={status} value={status}>{label(status, en)}</option>)}
      </select><button className={button} disabled={disabled}>{en ? "Search" : "搜索"}</button>
    </form>
    <div className="my-4 divide-y divide-white/10 border-y border-white/10">
      {data?.manifests.map((manifest) => <button key={manifest.digest} type="button" disabled={disabled} aria-pressed={data.selected?.digest === manifest.digest} onClick={() => changeQuery({ manifestDigest: manifest.digest, recordOffset: 0 })} className={"flex w-full min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-3 text-left hover:bg-white/5 " + (data.selected?.digest === manifest.digest ? "bg-white/5" : "")}>
        <span className="min-w-0 break-all text-slate-100">{manifest.id}</span><span className="text-xs text-slate-400">{manifest.coveredMilestones.length}/14 · {label(manifest.status, en)}</span>
      </button>)}
      {!loading && !data?.manifests.length ? <p className="py-6 text-center text-xs text-slate-400">{en ? "No matching manifests." : "没有匹配的清单。"}</p> : null}
      {loading ? <p role="status" className="py-3 text-xs text-slate-400">{en ? "Loading" : "读取中"}</p> : null}
    </div>
    <div className="flex items-center justify-between text-xs text-slate-400"><span>{data?.page.total ?? 0} {en ? "results" : "条结果"}</span><div className="flex gap-2">
      <button type="button" title={en ? "Previous page" : "上一页"} aria-label={en ? "Previous page" : "上一页"} className={button} disabled={disabled || query.offset === 0} onClick={() => changeQuery({ offset: Math.max(0, query.offset - 10) })}>←</button>
      <button type="button" title={en ? "Next page" : "下一页"} aria-label={en ? "Next page" : "下一页"} className={button} disabled={disabled || !data?.page.hasMore} onClick={() => changeQuery({ offset: query.offset + 10 })}>→</button></div></div>
    {data?.selected ? <ActivationReviewDetails key={data.selected.digest} detail={data.selected} en={en} busy={disabled} owner={owner} query={query} onQuery={changeQuery} onCommand={(action, extra) => void command(action, extra)} revision={data.revision} /> : null}
    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
      <button type="button" className={button} disabled={disabled || !data?.configured} onClick={() => void command("export")}>{en ? "Export audit" : "导出审计"}</button>
      <label className={button + " max-w-full cursor-pointer break-all"}>
        {filename || (en ? "Choose backup" : "选择备份")}<input className="sr-only" aria-label={en ? "Operations backup" : "运营备份"} type="file" accept=".json,application/json" disabled={disabled || !data?.configured} onChange={async (event) => {
          const file = event.target.files?.[0]; setBackup(null); setFilename(""); setPreview(null); setError("");
          if (!file) return;
          if (file.size > 2 * 1024 * 1024) { setError("capacity-exceeded"); return; }
          try { setBackup(JSON.parse(await file.text())); setFilename(file.name); } catch { setError("schema-invalid"); }
        }} />
      </label><button type="button" className={button} disabled={disabled || backup === null || !data?.configured} onClick={() => void command("preview-restore", { bundle: backup, expectedRevision: data?.revision })}>{en ? "Preview merge" : "预览合并"}</button>
      <span className="ml-auto text-xs text-slate-400">{en ? "Revision" : "修订"} {data?.revision ?? "--"}</span>
    </div>
    {preview ? <div className="mt-4 border-l-2 border-cyan-300 pl-3" role="status">
      <p className="mb-2 text-xs text-slate-200">{label(preview.action, en)}</p>
      {Object.entries(preview.checks || {}).map(([key, value]) => <p key={key} className={"text-xs " + (value ? "text-emerald-200" : "text-rose-200")}>{label(key, en)}: {en ? value ? "Pass" : "Blocked" : value ? "通过" : "未通过"}</p>)}
      {Object.entries(preview.additions || {}).map(([key, value]) => <p key={key} className="text-xs text-slate-300">{label(key, en)}: +{value}</p>)}
      <button type="button" className={button + " mt-3"} disabled={disabled || !preview.ok} onClick={apply}>{en ? "Confirm operation" : "确认操作"}</button>
    </div> : null}
    {error ? <p role="alert" className="mt-3 break-words text-xs text-rose-200">{label(error, en)}</p> : null}
    {message ? <p role="status" className="mt-3 text-xs text-emerald-200">{message}</p> : null}
  </section>;
}
