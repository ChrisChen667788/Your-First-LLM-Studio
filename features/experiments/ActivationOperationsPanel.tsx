"use client";

import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivationReview } from "@/features/evidence/activation-operations/review";
import { ActivationReviewDetails } from "./activation-review/ActivationReviewDetails";
import { reviewButton as button, reviewInput as input, reviewMessage as label } from "./activation-review/presentation";

const endpoint = "/api/experiments/activation-operations";
type Preview = { ok: boolean; revision: number; stateDigest: string; checks?: Record<string, boolean>; additions?: Record<string, number>; action: string; envelopeDigest?: string };

export function ActivationOperationsPanel({ locale }: { locale: string }) {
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
        setMessage("completed"); refresh();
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
      <h3 className="font-semibold text-slate-100">{diagnosticText(locale, "activationOperations")}</h3>
      <div className="flex items-center gap-3"><span className="text-xs text-amber-200">{diagnosticText(locale, "distributionHoldProductionBlocked")}</span>
        <button type="button" className={button} title={diagnosticText(locale, "refresh")} aria-label={diagnosticText(locale, "refresh")} disabled={disabled} onClick={refresh}>↻</button></div>
    </div>
    <details className="mt-3 text-xs text-slate-300"><summary className="cursor-pointer">{diagnosticText(locale, "operatorAccess")}</summary>
      <form className="mt-3 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); refresh(); }}>
        <label className="flex min-w-0 flex-1 flex-col gap-1">{diagnosticText(locale, "operatorId")}<input className={input} disabled={disabled} value={owner} autoComplete="off" onChange={(event) => { setPreview(null); setOwner(event.target.value); }} /></label>
        <label className="flex min-w-0 flex-1 flex-col gap-1">{diagnosticText(locale, "accessToken")}<input className={input} disabled={disabled} value={token} type="password" autoComplete="off" onChange={(event) => { setPreview(null); setToken(event.target.value); }} /></label>
        <button type="submit" className={button + " self-end"} disabled={disabled}>{diagnosticText(locale, "connect")}</button>
      </form>
    </details>
    <dl className="my-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      {[[diagnosticText(locale, "manifests"), data?.totals.manifests], [diagnosticText(locale, "readyForReview"), data?.totals.eligible], [diagnosticText(locale, "needsAttention"), data?.totals.blocked], [diagnosticText(locale, "expired"), data?.totals.expired]].map(([name, value]) => <div key={name}><dt className="text-xs text-slate-400">{name}</dt><dd className="mt-1 text-lg font-semibold text-slate-100">{value ?? "--"}</dd></div>)}
    </dl>
    {data && !data.configured ? <p className="my-4 text-amber-200">{diagnosticText(locale, "organizationTrustAndPolicyConfiguration")}</p> : null}
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => { event.preventDefault(); changeQuery({ search, offset: 0, manifestDigest: "" }); }}>
      <input aria-label={diagnosticText(locale, "searchManifests")} placeholder={diagnosticText(locale, "manifestNameOrDigest")} className={input + " min-w-0 flex-1"} value={search} disabled={disabled} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label={diagnosticText(locale, "manifestStatus")} className={input} disabled={disabled} value={query.status} onChange={(event) => changeQuery({ status: event.target.value, offset: 0, manifestDigest: "" })}>
        {["all", "eligible", "blocked", "expired"].map((status) => <option key={status} value={status}>{label(status, locale)}</option>)}
      </select><button className={button} disabled={disabled}>{diagnosticText(locale, "search")}</button>
    </form>
    <div className="my-4 divide-y divide-white/10 border-y border-white/10">
      {data?.manifests.map((manifest) => <button key={manifest.digest} type="button" disabled={disabled} aria-pressed={data.selected?.digest === manifest.digest} onClick={() => changeQuery({ manifestDigest: manifest.digest, recordOffset: 0 })} className={"flex w-full min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-3 text-left hover:bg-white/5 " + (data.selected?.digest === manifest.digest ? "bg-white/5" : "")}>
        <span className="min-w-0 break-all text-slate-100">{manifest.id}</span><span className="text-xs text-slate-400">{manifest.coveredMilestones.length}/14 · {label(manifest.status, locale)}</span>
      </button>)}
      {!loading && !data?.manifests.length ? <p className="py-6 text-center text-xs text-slate-400">{diagnosticText(locale, "noMatchingManifests")}</p> : null}
      {loading ? <p role="status" className="py-3 text-xs text-slate-400">{diagnosticText(locale, "loading")}</p> : null}
    </div>
    <div className="flex items-center justify-between text-xs text-slate-400"><span>{data?.page.total ?? 0} {diagnosticText(locale, "results")}</span><div className="flex gap-2">
      <button type="button" title={diagnosticText(locale, "previousPage")} aria-label={diagnosticText(locale, "previousPage")} className={button} disabled={disabled || query.offset === 0} onClick={() => changeQuery({ offset: Math.max(0, query.offset - 10) })}>←</button>
      <button type="button" title={diagnosticText(locale, "nextPage")} aria-label={diagnosticText(locale, "nextPage")} className={button} disabled={disabled || !data?.page.hasMore} onClick={() => changeQuery({ offset: query.offset + 10 })}>→</button></div></div>
    {data?.selected ? <ActivationReviewDetails key={data.selected.digest} detail={data.selected} locale={locale} busy={disabled} owner={owner} query={query} onQuery={changeQuery} onCommand={(action, extra) => void command(action, extra)} revision={data.revision} /> : null}
    <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
      <button type="button" className={button} disabled={disabled || !data?.configured} onClick={() => void command("export")}>{diagnosticText(locale, "exportAudit")}</button>
      <label className={button + " max-w-full cursor-pointer break-all"}>
        {filename || (diagnosticText(locale, "chooseBackup"))}<input className="sr-only" aria-label={diagnosticText(locale, "operationsBackup")} type="file" accept=".json,application/json" disabled={disabled || !data?.configured} onChange={async (event) => {
          const file = event.target.files?.[0]; event.target.value = ""; setBackup(null); setFilename(""); setPreview(null); setError("");
          if (!file) return;
          if (file.size > 2 * 1024 * 1024) { setError("capacity-exceeded"); return; }
          try { setBackup(JSON.parse(await file.text())); setFilename(file.name); } catch { setError("schema-invalid"); }
        }} />
      </label><button type="button" className={button} disabled={disabled || backup === null || !data?.configured} onClick={() => void command("preview-restore", { bundle: backup, expectedRevision: data?.revision })}>{diagnosticText(locale, "previewMerge")}</button>
      <span className="ml-auto text-xs text-slate-400">{diagnosticText(locale, "revision")} {data?.revision ?? "--"}</span>
    </div>
    {preview ? <div className="mt-4 border-l-2 border-cyan-300 pl-3" role="status">
      <p className="mb-2 text-xs text-slate-200">{label(preview.action, locale)}</p>
      {Object.entries(preview.checks || {}).map(([key, value]) => <p key={key} className={"text-xs " + (value ? "text-emerald-200" : "text-rose-200")}>{label(key, locale)}: {label(value ? "pass" : "blockedCheck", locale)}</p>)}
      {Object.entries(preview.additions || {}).map(([key, value]) => <p key={key} className="text-xs text-slate-300">{label(key, locale)}: +{value}</p>)}
      <button type="button" className={button + " mt-3"} disabled={disabled || !preview.ok} onClick={apply}>{diagnosticText(locale, "confirmOperation")}</button>
    </div> : null}
    {error ? <div role="alert" className="mt-3 break-words text-xs leading-5 text-rose-200">
      {label(error, locale) === error ? <>
        {label("failure", locale)}
        <details><summary className="cursor-pointer">{label("original", locale)}</summary>{error}</details>
      </> : label(error, locale)}
    </div> : null}
    {message ? <p role="status" className="mt-3 text-xs text-emerald-200">{diagnosticText(locale, "completed")}</p> : null}
  </section>;
}
