"use client";

import { useState } from "react";
import type { ActivationReview } from "@/features/evidence/activation-operations/review";
import { reviewButton as button, reviewInput as input, reviewMessage as label } from "./presentation";

type Query = { recordOffset: number; recordStatus: string; kind: string; caseStatus: string };
export function ActivationReviewDetails({ detail, en, busy, owner, query, onQuery, onCommand, revision }: {
  detail: NonNullable<ActivationReview["selected"]>; en: boolean; busy: boolean; owner: string; query: Query;
  onQuery: (changes: Partial<Query>) => void; onCommand: (action: string, input: Record<string, unknown>) => void; revision: number;
}) {
  const [tab, setTab] = useState("coverage");
  const tabs = [["coverage", en ? "Coverage" : "覆盖矩阵"], ["records", en ? "Evidence" : "证据明细"], ["cases", en ? "Quarantine" : "隔离事项"], ["conflicts", en ? "Conflicts" : "冲突"], ["decisions", en ? "Admissions" : "接收记录"]];
  return <div className="mt-5 min-w-0 border-t border-white/10 pt-4">
    <h4 className="break-all font-medium text-slate-100">{detail.id}</h4><p className="mt-1 break-all font-mono text-[11px] text-slate-400">{detail.digest}</p>
    <div role="tablist" aria-label={en ? "Manifest details" : "清单明细"} className="my-3 flex flex-wrap gap-1 border-b border-white/10">
      {tabs.map(([id, title]) => <button key={id} type="button" role="tab" id={`activation-tab-${id}`} aria-controls="activation-detail-panel" aria-selected={tab === id} className={`border-b-2 px-3 py-2 text-xs ${tab === id ? "border-cyan-300 text-cyan-200" : "border-transparent text-slate-400"}`} onClick={() => setTab(id)}>{title}</button>)}
    </div>
    <div role="tabpanel" id="activation-detail-panel" aria-labelledby={`activation-tab-${tab}`}>
      {tab === "coverage" ? <>
        <div className="mb-4 grid gap-2 sm:grid-cols-2">{detail.stageCoverage.map((entry) => <div key={entry.stage} className="flex min-w-0 items-center justify-between gap-2 text-xs"><span className="break-words text-slate-300">{entry.stage}</span><span className={entry.present ? "text-emerald-200" : "text-amber-200"}>{en ? entry.present ? "Present" : "Missing" : entry.present ? "已具备" : "缺失"}</span></div>)}</div>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="text-slate-400"><tr>{[en ? "Domain" : "领域", en ? "Observers" : "观察方", en ? "Verifiers" : "核验方", en ? "Pairing" : "配对"].map((title) => <th className="p-2 font-medium" key={title}>{title}</th>)}</tr></thead>
          <tbody>{detail.domainCoverage.map((entry) => <tr key={entry.milestone} className="border-t border-white/10"><td className="p-2 text-slate-300">{entry.milestone}</td><td className="p-2 text-slate-300" title={entry.observers.join(", ")}>{entry.observers.length}</td><td className="p-2 text-slate-300" title={entry.verifiers.join(", ")}>{entry.verifiers.length}</td><td className={`p-2 ${entry.covered ? "text-emerald-200" : "text-amber-200"}`}>{en ? entry.covered ? "Matched" : "Missing" : entry.covered ? "匹配" : "缺失"}</td></tr>)}</tbody></table></div>
      </> : null}
      {tab === "records" ? <>
        <div className="mb-3 flex flex-wrap gap-2">{(["recordStatus", "kind"] as const).map((key) => <select key={key} aria-label={en ? key === "kind" ? "Record kind" : "Record status" : key === "kind" ? "记录类型" : "记录状态"} className={input} disabled={busy} value={query[key]} onChange={(event) => onQuery({ [key]: event.target.value, recordOffset: 0 })}>
          {(key === "kind" ? ["all", "observation", "rotation", "decision", "revocation", "resolution"] : ["all", "current", "expired", "revoked", "superseded", "invalid"]).map((value) => <option key={value} value={value}>{label(value, en)}</option>)}</select>)}</div>
        {detail.records.map((record) => <div key={record.digest} className="border-t border-white/10 py-3 text-xs">
          <div className="flex flex-wrap justify-between gap-2"><span className="text-slate-100">{label(record.kind, en)} · {label(record.status, en)}</span><span className="break-all text-slate-400">{record.issuerId}</span></div>
          <p className="my-1 break-all font-mono text-[11px] text-slate-400">{record.digest}</p>
          <p className="text-slate-400">{en ? "Expires" : "有效期至"} {new Date(record.expiresAt).toLocaleString(en ? "en-US" : "zh-CN")}</p>
          <details className="mt-2 text-slate-300"><summary className="cursor-pointer">{en ? "Lineage" : "来源关联"}</summary><dl className="mt-2 grid gap-1">{Object.entries(record.body).map(([key, value]) => <div className="min-w-0" key={key}><dt className="text-slate-400">{key}</dt><dd className="break-all">{String(value ?? "--")}</dd></div>)}</dl></details>
          {["rotation", "decision"].includes(record.kind) ? <button type="button" className={button + " mt-2"} disabled={busy || record.status !== "current"} onClick={() => onCommand(`preflight-${record.kind}`, { envelopeDigest: record.digest })}>{en ? "Preflight" : "预检"}</button> : null}
        </div>)}
        {!detail.records.length ? <p className="py-4 text-xs text-slate-400">{en ? "No matching evidence." : "暂无匹配证据。"}</p> : null}
        <div className="mt-3 flex justify-end gap-2"><button type="button" className={button} disabled={busy || query.recordOffset === 0} onClick={() => onQuery({ recordOffset: Math.max(0, query.recordOffset - 10) })}>{en ? "Previous evidence" : "上一页证据"}</button><button type="button" className={button} disabled={busy || !detail.recordPage.hasMore} onClick={() => onQuery({ recordOffset: query.recordOffset + 10 })}>{en ? "Next evidence" : "下一页证据"}</button></div>
      </> : null}
      {tab === "cases" ? <>
        <select aria-label={en ? "Case status" : "隔离状态"} className={input} disabled={busy} value={query.caseStatus} onChange={(event) => onQuery({ caseStatus: event.target.value })}>{["all", "open", "claimed", "resolved"].map((value) => <option key={value} value={value}>{label(value, en)}</option>)}</select>
        {detail.quarantineCases.map((item) => <div key={item.id} className="border-b border-white/10 py-3 text-xs">
          <p className="break-all text-slate-300">{item.code} · {label(item.status, en)}</p><p className="mt-1 break-all font-mono text-[11px] text-slate-400">{item.id}</p>
          {item.claimedBy ? <p className="my-1 break-all text-slate-400">{item.claimedBy} · {new Date(item.leaseUntil!).toLocaleString(en ? "en-US" : "zh-CN")}</p> : null}
          <button type="button" className={button + " mt-2"} disabled={busy || !/^[a-zA-Z0-9][a-zA-Z0-9._:@/-]{2,127}$/.test(owner) || item.status === "resolved" || (item.status === "claimed" && item.claimedBy !== owner)} onClick={() => onCommand(item.status === "claimed" ? "release-quarantine" : "claim-quarantine", { caseId: item.id, expectedRevision: revision })}>{en ? item.status === "claimed" ? "Release" : "Claim case" : item.status === "claimed" ? "释放认领" : "认领事项"}</button>
        </div>)}
        {!detail.quarantineCases.length ? <p className="py-4 text-xs text-slate-400">{en ? "No matching cases." : "暂无匹配事项。"}</p> : null}
      </> : null}
      {tab === "conflicts" ? detail.conflicts.length ? detail.conflicts.map((item) => <div key={item.conflictDigest} className="border-b border-white/10 py-3 text-xs"><p className="break-all text-amber-200">{item.scope}</p>{item.evidenceDigests.map((digest) => <p className="mt-1 break-all font-mono text-slate-400" key={digest}>{digest}</p>)}</div>) : <p className="py-4 text-xs text-slate-400">{en ? "No current conflicts." : "当前无冲突。"}</p> : null}
      {tab === "decisions" ? detail.admissions.length ? detail.admissions.map((item) => <div key={item.id} className="border-b border-white/10 py-3 text-xs"><p className="break-all text-slate-100">{item.requestId} · {label(item.decision, en)}</p><p className="mt-1 break-all text-slate-400">{item.envelopeDigest}</p><p className="mt-1 text-slate-400">{en ? "Consumed" : "已消费"} · {new Date(item.admittedAt).toLocaleString(en ? "en-US" : "zh-CN")}</p></div>) : <p className="py-4 text-xs text-slate-400">{en ? "No admitted decisions." : "暂无接收记录。"}</p> : null}
    </div>
  </div>;
}
