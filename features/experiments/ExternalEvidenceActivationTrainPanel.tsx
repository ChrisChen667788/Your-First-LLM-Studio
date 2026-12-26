"use client";

import { diagnosticValue, DiagnosticRecords, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";
import { ActivationIntakeControls } from "@/features/experiments/ActivationIntakeControls";
import { ActivationOperationsPanel } from "@/features/experiments/ActivationOperationsPanel";

type VersionState = {
  version: string;
  label: string;
  track: string;
  localStatus: "pass" | "hold";
  externalStatus: "hold";
  coverage: number;
  blockers: string[];
};

type Payload = {
  totals: {
    versions: number;
    sourcePassed: number;
    localPassed: number;
    manifests: number;
    observations: number;
    quarantines: number;
    decisionRequests: number;
    decisionReceipts: number;
    coveredMilestones: number;
  };
  sourceStatus: "pass";
  localStatus: "pass" | "hold";
  externalStatus: "hold";
  productionStatus: "blocked";
  versions: VersionState[];
  stateDigest: string;
};

export function ExternalEvidenceActivationTrainPanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (record = false) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/evidence-external-activation-train", {
        method: record ? "POST" : "GET",
        headers: record ? { "content-type": "application/json" } : undefined,
        body: record ? "{}" : undefined,
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load external evidence activation.");
      setPayload((data.evidence || data) as Payload);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : String(loadError));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void load(false); }, [load]);

  return (
    <section className="overflow-hidden rounded-[8px] border border-emerald-300/15 bg-[#050b18]/90 shadow-[0_18px_70px_rgba(0,0,0,0.32)]">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-300">{diagnosticText(locale, "captionActivationUpper")} </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-50">{diagnosticText(locale, "independentEvidenceActivationBoundary")}</h2>
          <p className="mt-1 max-w-4xl text-xs leading-5 text-slate-400">
            {diagnosticText(locale, "activationManifestsNowBindRelay")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={busy}
          className="rounded-[6px] border border-emerald-300/25 bg-emerald-300/10 px-3 py-2 text-xs font-semibold text-emerald-50 hover:bg-emerald-300/15 disabled:opacity-50"
        >
          {busy ? (diagnosticText(locale, "checking")) : (diagnosticText(locale, "recordSourceGate"))}
        </button>
      </div>

      <div className="grid grid-cols-2 border-b border-white/10 sm:grid-cols-6">
        {[
          [diagnosticValue(locale, "SOURCE"), payload ? `${payload.totals.sourcePassed}/${payload.totals.versions}` : "--", "text-emerald-300"],
          [diagnosticValue(locale, "LOCAL"), payload ? `${payload.totals.localPassed}/${payload.totals.versions}` : "--", "text-amber-200"],
          [diagnosticValue(locale, "MANIFESTS"), payload ? String(payload.totals.manifests) : "--", "text-cyan-200"],
          [diagnosticValue(locale, "OBSERVATIONS"), payload ? String(payload.totals.observations) : "--", "text-violet-200"],
          [diagnosticValue(locale, "COVERAGE"), payload ? `${payload.totals.coveredMilestones}/14` : "--", "text-amber-200"],
          [diagnosticValue(locale, "PRODUCTION"), diagnosticValue(locale, "BLOCKED"), "text-rose-300"],
        ].map(([label, value, color]) => (
          <div key={label} className="border-r border-white/10 px-4 py-3 last:border-r-0">
            <p className="text-[9px] uppercase tracking-[0.15em] text-slate-500">{label}</p>
            <p className={`mt-1 text-sm font-semibold ${color}`}>{value}</p>
          </div>
        ))}
      </div>

      <ActivationIntakeControls locale={locale} />
      <ActivationOperationsPanel locale={locale} />
      {error ? <DiagnosticFailure locale={locale} message={error} /> : null}
      <DiagnosticRecords locale={locale}><div className="grid gap-px bg-white/10 md:grid-cols-2 xl:grid-cols-3">
        {(payload?.versions || []).map((version) => (
          <article key={version.version} className="min-h-[154px] bg-[#070d1c] p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">{version.version} · {version.track}</p>
                <h3 className="mt-1 text-sm font-semibold text-slate-100">{version.label}</h3>
              </div>
              <span className={`rounded-full border px-2 py-1 text-[9px] font-semibold uppercase tracking-[0.1em] ${version.localStatus === "pass" ? "border-emerald-300/25 bg-emerald-300/10 text-emerald-200" : "border-amber-300/25 bg-amber-300/10 text-amber-100"}`}>
                {diagnosticValue(locale, version.localStatus)}
              </span>
            </div>
            <div className="mt-4 flex items-center justify-between text-[10px] uppercase tracking-[0.12em] text-slate-500">
              <span>{diagnosticText(locale, "external")} <b className="ml-1 text-amber-200">{diagnosticText(locale, "captionOnHoldUpperWithSeparator")} </b></span>
              <span>{diagnosticText(locale, "coverage")} <b className="ml-1 text-cyan-200">{version.coverage}/14</b></span>
            </div>
            {version.blockers[0] ? <p className="mt-3 text-xs leading-5 text-slate-400">{version.blockers[0]}</p> : <p className="mt-3 text-xs leading-5 text-emerald-200/80">{diagnosticText(locale, "sourceContractIsCoveredExternal")}</p>}
          </article>
        ))}
      </div></DiagnosticRecords>
      <div className="border-t border-white/10 px-5 py-3 text-[11px] leading-5 text-slate-500">
        {diagnosticText(locale, "onlyDigestBoundMetadataIs")}
      </div>
    </section>
  );
}
