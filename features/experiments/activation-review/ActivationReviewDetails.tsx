"use client";

import { useId, useState } from "react";
import type { ActivationReview } from "@/features/evidence/activation-operations/review";
import { reviewButton as button, reviewInput as input, reviewMessage as label } from "./presentation";

type Query = { recordOffset: number; recordStatus: string; kind: string; caseStatus: string };
export function ActivationReviewDetails({ detail, locale, busy, owner, query, onQuery, onCommand, revision }: {
  detail: NonNullable<ActivationReview["selected"]>; locale: string; busy: boolean; owner: string; query: Query;
  onQuery: (changes: Partial<Query>) => void; onCommand: (action: string, input: Record<string, unknown>) => void; revision: number;
}) {
  const group = useId();
  const [tab, setTab] = useState("coverage");
  const tabs = [["coverage", label("coverage", locale)], ["records", label("records", locale)], ["cases", label("quarantine", locale)], ["conflicts", label("conflicts", locale)], ["decisions", label("admissions", locale)]];
  return <div className="mt-5 min-w-0 border-t border-white/10 pt-4">
    <h4 className="break-all font-medium text-slate-100">{detail.id}</h4><p className="mt-1 break-all font-mono text-[11px] text-slate-400">{detail.digest}</p>
    <div role="tablist" aria-label={label("manifestDetails", locale)} className="my-3 flex flex-wrap gap-1 border-b border-white/10">
      {tabs.map(([id, title], index) => <button key={id} type="button" role="tab" id={`${group}-${id}`} aria-controls={`${group}-panel`} tabIndex={tab === id ? 0 : -1}
        onKeyDown={event => {
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 :
            event.key === "ArrowRight" ? (index + 1) % tabs.length :
            event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length : -1;
          if (next < 0) return;
          event.preventDefault();
          const target = tabs[next][0];
          setTab(target);
          document.getElementById(`${group}-${target}`)?.focus();
        }} aria-selected={tab === id} className={`border-b-2 px-3 py-2 text-xs ${tab === id ? "border-cyan-300 text-cyan-200" : "border-transparent text-slate-400"}`} onClick={() => setTab(id)}>{title}</button>)}
    </div>
    <div role="tabpanel" id={`${group}-panel`} tabIndex={0} aria-labelledby={`${group}-${tab}`}>
      {tab === "coverage" ? <>
        <div className="mb-4 grid gap-2 sm:grid-cols-2">{detail.stageCoverage.map((entry) => <div key={entry.stage} className="flex min-w-0 items-center justify-between gap-2 text-xs"><span className="break-words text-slate-300">{entry.stage}</span><span className={entry.present ? "text-emerald-200" : "text-amber-200"}>{label(entry.present ? "present" : "missing", locale)}</span></div>)}</div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label("coverage", locale)}><table className="w-full text-left text-xs"><thead className="text-slate-400"><tr>{[label("domain", locale), label("observers", locale), label("verifiers", locale), label("pairing", locale)].map((title) => <th scope="col" className="p-2 font-medium" key={title}>{title}</th>)}</tr></thead>
          <tbody>{detail.domainCoverage.map((entry) => <tr key={entry.milestone} className="border-t border-white/10"><td className="p-2 text-slate-300">{entry.milestone}</td><td className="p-2 text-slate-300" title={entry.observers.join(", ")}>{entry.observers.length}</td><td className="p-2 text-slate-300" title={entry.verifiers.join(", ")}>{entry.verifiers.length}</td><td className={`p-2 ${entry.covered ? "text-emerald-200" : "text-amber-200"}`}>{label(entry.covered ? "matched" : "missing", locale)}</td></tr>)}</tbody></table></div>
      </> : null}
      {tab === "records" ? <>
        <div className="mb-3 flex flex-wrap gap-2">{(["recordStatus", "kind"] as const).map((key) => <select key={key} aria-label={label(key === "kind" ? "recordKind" : "recordState", locale)} className={input} disabled={busy} value={query[key]} onChange={(event) => onQuery({ [key]: event.target.value, recordOffset: 0 })}>
          {(key === "kind" ? ["all", "observation", "rotation", "decision", "revocation", "resolution"] : ["all", "current", "expired", "revoked", "superseded", "invalid"]).map((value) => <option key={value} value={value}>{label(value, locale)}</option>)}</select>)}</div>
        {detail.records.map((record) => <div key={record.digest} className="border-t border-white/10 py-3 text-xs">
          <div className="flex flex-wrap justify-between gap-2"><span className="text-slate-100">{label(record.kind, locale)} · {label(record.status, locale)}</span><span className="break-all text-slate-400">{record.issuerId}</span></div>
          <p className="my-1 break-all font-mono text-[11px] text-slate-400">{record.digest}</p>
          <p className="text-slate-400">{label("expires", locale)} {new Date(record.expiresAt).toLocaleString(locale)}</p>
          <details className="mt-2 text-slate-300"><summary className="cursor-pointer">{label("lineage", locale)}</summary><dl className="mt-2 grid gap-1">{Object.entries(record.body).map(([key, value]) => <div className="min-w-0" key={key}><dt className="text-slate-400">{key}</dt><dd className="break-all">{String(value ?? "--")}</dd></div>)}</dl></details>
          {["rotation", "decision"].includes(record.kind) ? <button type="button" className={button + " mt-2"} disabled={busy || record.status !== "current"} onClick={() => onCommand(`preflight-${record.kind}`, { envelopeDigest: record.digest })}>{label("preflight", locale)}</button> : null}
        </div>)}
        {!detail.records.length ? <p className="py-4 text-xs text-slate-400">{label("noResults", locale)}</p> : null}
        <div className="mt-3 flex flex-wrap justify-end gap-2"><button type="button" className={button} disabled={busy || query.recordOffset === 0} onClick={() => onQuery({ recordOffset: Math.max(0, query.recordOffset - 10) })}>{label("back", locale)}</button><button type="button" className={button} disabled={busy || !detail.recordPage.hasMore} onClick={() => onQuery({ recordOffset: query.recordOffset + 10 })}>{label("more", locale)}</button></div>
      </> : null}
      {tab === "cases" ? <>
        <select aria-label={label("caseStatus", locale)} className={input} disabled={busy} value={query.caseStatus} onChange={(event) => onQuery({ caseStatus: event.target.value })}>{["all", "open", "claimed", "resolved"].map((value) => <option key={value} value={value}>{label(value, locale)}</option>)}</select>
        {detail.quarantineCases.map((item) => <div key={item.id} className="border-b border-white/10 py-3 text-xs">
          <p className="break-all text-slate-300">{item.code} · {label(item.status, locale)}</p><p className="mt-1 break-all font-mono text-[11px] text-slate-400">{item.id}</p>
          {item.claimedBy ? <p className="my-1 break-all text-slate-400">{item.claimedBy} · {new Date(item.leaseUntil!).toLocaleString(locale)}</p> : null}
          <button type="button" className={button + " mt-2"} disabled={busy || !/^[a-zA-Z0-9][a-zA-Z0-9._:@/-]{2,127}$/.test(owner) || item.status === "resolved" || (item.status === "claimed" && item.claimedBy !== owner)} onClick={() => onCommand(item.status === "claimed" ? "release-quarantine" : "claim-quarantine", { caseId: item.id, expectedRevision: revision })}>{label(item.status === "claimed" ? "release" : "claim", locale)}</button>
        </div>)}
        {!detail.quarantineCases.length ? <p className="py-4 text-xs text-slate-400">{label("noCases", locale)}</p> : null}
      </> : null}
      {tab === "conflicts" ? detail.conflicts.length ? detail.conflicts.map((item) => <div key={item.conflictDigest} className="border-b border-white/10 py-3 text-xs"><p className="break-all text-amber-200">{item.scope}</p>{item.evidenceDigests.map((digest) => <p className="mt-1 break-all font-mono text-slate-400" key={digest}>{digest}</p>)}</div>) : <p className="py-4 text-xs text-slate-400">{label("noConflicts", locale)}</p> : null}
      {tab === "decisions" ? detail.admissions.length ? detail.admissions.map((item) => <div key={item.id} className="border-b border-white/10 py-3 text-xs"><p className="break-all text-slate-100">{item.requestId} · {label(item.decision, locale)}</p><p className="mt-1 break-all text-slate-400">{item.envelopeDigest}</p><p className="mt-1 text-slate-400">{label("consumed", locale)} · {new Date(item.admittedAt).toLocaleString(locale)}</p></div>) : <p className="py-4 text-xs text-slate-400">{label("noAdmissions", locale)}</p> : null}
    </div>
  </div>;
}
