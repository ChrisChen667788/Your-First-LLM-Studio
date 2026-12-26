"use client";

import { reviewMessage as label } from "./activation-review/presentation";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useRef, useState } from "react";
import type { createActivationIntakeService } from "@/features/evidence/activation-intake/service";

type Summary = ReturnType<ReturnType<typeof createActivationIntakeService>["summary"]>;
const endpoint = "/api/experiments/activation-intake";
const button = "rounded-md border border-white/20 px-3 py-2 text-xs text-slate-100 hover:bg-white/10 disabled:opacity-40";

export function ActivationIntakeControls({ locale }: { locale: string }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [mode, setMode] = useState<"import" | "restore" | "register-manifest">("import");
  const [input, setInput] = useState<unknown>(null);
  const [filename, setFilename] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<"" | "saved" | { added: number; duplicates: number }>("");
  const [error, setError] = useState("");
  const mounted = useRef(true);
  const load = useCallback(async () => {
    const response = await fetch(endpoint, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || "Evidence intake unavailable.");
    if (mounted.current) setSummary(data);
  }, []);
  useEffect(() => {
    mounted.current = true;
    void load().catch((err: Error) => { if (mounted.current) setError(err.message); });
    return () => { mounted.current = false; };
  }, [load]);
  async function run(dryRun = false) {
    if (!summary || input === null) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const body = mode === "import" ? { action: mode, expectedRevision: summary.revision, dryRun, envelopes: input }
        : mode === "restore" ? { action: mode, expectedRevision: summary.revision, backup: input } : { action: mode, manifest: input };
      const response = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.code || data.error || "Import rejected.");
      setMessage(dryRun ? { added: data.added, duplicates: data.deduplicated } : "saved");
    } catch (err) { setError(err instanceof Error ? err.message : "Import failed."); }
    finally { await load().catch((err: Error) => setError(err.message)); setBusy(false); }
  }
  async function exportBackup() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}?export=true`);
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || "Export rejected."); }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a"); link.href = url; link.download = "activation-intake-backup.json"; link.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : "Export failed."); }
    finally { setBusy(false); }
  }
  return (
    <div id="activation-intake" className="min-w-0 scroll-mt-40 border-b border-white/10 px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-slate-100">{diagnosticText(locale, "signedEvidenceInbox")}</h3>
        <span className={`text-xs ${summary?.configured ? "text-emerald-200" : "text-amber-200"}`}>
          {summary ? summary.configured ? (diagnosticText(locale, "trustConfigured")) : (diagnosticText(locale, "trustConfigurationRequired")) : (diagnosticText(locale, "loading"))}
        </span>
      </div>
      <dl className="my-4 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        {[[diagnosticText(locale, "revision"), summary?.revision], [diagnosticText(locale, "signedRecords"), summary?.records], [diagnosticText(locale, "currentRecords"), summary?.currentRecords], [diagnosticText(locale, "openQuarantine"), summary?.openQuarantines]].map(([label, value]) => <div key={label}><dt className="text-slate-400">{label}</dt><dd className="mt-1 text-base font-semibold text-slate-100">{value ?? "--"}</dd></div>)}
      </dl>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="text-xs text-slate-300">{diagnosticText(locale, "operation")}
          <select aria-label={diagnosticText(locale, "evidenceOperation")} value={mode} disabled={busy} onChange={(event) => { setMode(event.target.value as typeof mode); setError(""); setMessage(""); }} className="ml-2 rounded-md border border-white/20 bg-[#10151f] p-2">
            <option value="import">{diagnosticText(locale, "importEvidence")}</option><option value="restore">{diagnosticText(locale, "mergeBackup")}</option><option value="register-manifest">{diagnosticText(locale, "registerManifest")}</option>
          </select>
        </label>
        <label className={`${button} max-w-full cursor-pointer break-all`}>
          {filename || (diagnosticText(locale, "chooseJson"))}
          <input aria-label={diagnosticText(locale, "evidenceJsonFile")} className="sr-only" type="file" accept="application/json,.json" disabled={busy} onChange={async (event) => {
            const file = event.target.files?.[0]; event.target.value = ""; setInput(null); setFilename(""); setError(""); setMessage("");
            if (!file) return;
            if (file.size > 2 * 1024 * 1024) { setError("fileExceeds2Mib"); return; }
            try { const parsed: unknown = JSON.parse(await file.text()); setInput(parsed); setFilename(file.name); } catch { setError("invalidJson"); }
          }} />
        </label>
        {mode === "import" ? <button type="button" className={button} disabled={busy || !summary?.configured || input === null} onClick={() => void run(true)}>{diagnosticText(locale, "preview")}</button> : null}
        <button type="button" className={button} disabled={busy || !summary?.configured || input === null} onClick={() => void run()}>{diagnosticText(locale, "apply")}</button>
        <button type="button" className={button} disabled={busy || !summary?.configured} onClick={() => void exportBackup()}>{diagnosticText(locale, "exportBackup")}</button>
        <button type="button" className={button} disabled={busy} onClick={() => { setBusy(true); setError(""); setMessage(""); void load().catch((err: Error) => setError(err.message)).finally(() => setBusy(false)); }}>{diagnosticText(locale, "refresh")}</button>
      </div>
      {error ? <div role="alert" className="mt-3 break-words text-xs leading-5 text-rose-200">
        {error === "fileExceeds2Mib" || error === "invalidJson" ? diagnosticText(locale, error) :
          label(error, locale) !== error ? label(error, locale) : <>
            {label("failure", locale)}
            <details><summary className="cursor-pointer">{label("original", locale)}</summary>{error}</details>
          </>}
      </div> : null}
      {message ? <p role="status" className="mt-3 text-xs text-emerald-200">{message === "saved" ? diagnosticText(locale, "saved") :
        `${diagnosticText(locale, "preview")} · ${label("newRecords", locale)} ${message.added} · ${label("duplicates", locale)} ${message.duplicates}`}</p> : null}
    </div>
  );
}
