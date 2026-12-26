"use client";

import { diagnosticValue, DiagnosticRecords, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Version = {
  version: string;
  label: string;
  sourceStatus: "pass";
  localStatus: "pass" | "hold";
  externalStatus: "hold";
  contract: string;
  localEvidence: string;
  remainingGate: string;
};

type Payload = {
  ok: boolean;
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  versions: Version[];
  totals: { sourcePassed: number; localPassed: number; localHeld: number; externalHeld: number };
  freshness: { freshSources: number; staleSources: number; reviewRequired: number; promotionEligible: boolean };
  disclosure: string;
  error?: string;
};

export function CompetitiveProductTrainPanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (record = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/experiments/competitive-product-train", {
        method: record ? "POST" : "GET",
        headers: record ? { "content-type": "application/json" } : undefined,
        body: record ? "{}" : undefined,
        cache: "no-store",
      });
      const body = await response.json() as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Competitive product train request failed.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Competitive product train request failed.");
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="min-w-0 border border-cyan-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-cyan-300">{diagnosticText(locale, "captionProductVersionsUpper")} </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {diagnosticText(locale, "competitiveCapabilityImplementationAndPromotion")}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {diagnosticText(locale, "fifteenSourceContractsAreComplete")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="shrink-0 border border-cyan-300/25 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-50 hover:bg-cyan-400/20 disabled:opacity-60"
        >
          {pending ? (diagnosticText(locale, "recording")) : (diagnosticText(locale, "recordLocalGate"))}
        </button>
      </div>
      {error ? <DiagnosticFailure locale={locale} message={error} /> : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        {[
          [diagnosticValue(locale, "SOURCE"), payload ? `${payload.totals.sourcePassed}/15` : "--"],
          [diagnosticValue(locale, "LOCAL"), payload ? `${payload.totals.localPassed}/15` : "--"],
          [diagnosticValue(locale, "FRESHNESS"), diagnosticValue(locale, payload?.freshness.promotionEligible ? "PASS" : "HOLD")],
          [diagnosticValue(locale, "PRODUCTION"), diagnosticValue(locale, "HOLD")],
        ].map(([label, value]) => (
          <div key={label} className="border border-white/10 bg-black/25 p-3">
            <p className="text-[10px] uppercase text-slate-500">{label}</p>
            <p className="mt-1 text-sm font-semibold text-white">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        <span className="border border-emerald-300/20 bg-emerald-400/10 px-2 py-1 text-emerald-100">{payload?.freshness.freshSources ?? "--"} {diagnosticText(locale, "captionCurrentSources")} </span>
        <span className="border border-amber-300/20 bg-amber-400/10 px-2 py-1 text-amber-100">{payload?.freshness.staleSources ?? "--"} {diagnosticText(locale, "captionStale")} </span>
        <span className="border border-rose-300/20 bg-rose-400/10 px-2 py-1 text-rose-100">{payload?.freshness.reviewRequired ?? "--"} {diagnosticText(locale, "captionReviewRequired")} </span>
      </div>
      <DiagnosticRecords locale={locale}><div className="mt-4 grid gap-3 xl:grid-cols-2">
        {payload?.versions.map((version) => (
          <article key={version.version} className="min-w-0 border border-white/10 bg-black/25 p-3">
            <p className="text-sm font-semibold text-white">{version.version} · {version.label}</p>
            <p className="mt-1 text-xs text-cyan-200">{diagnosticText(locale, "captionSourcePassedLocalUpper")} {version.localStatus.toUpperCase()} {diagnosticText(locale, "captionExternalReviewPendingUpper")} </p>
            <p className="mt-3 break-all text-[11px] text-slate-500">{version.contract}</p>
            <p className="mt-2 text-xs leading-5 text-slate-300">{version.localEvidence}</p>
            <p className="mt-2 text-xs leading-5 text-amber-200">{version.remainingGate}</p>
          </article>
        ))}
      </div></DiagnosticRecords>
      <p className="mt-4 border-t border-white/10 pt-3 text-xs leading-5 text-amber-100">
        {payload?.disclosure || (diagnosticText(locale, "loadingProductTrainEvidence"))}
      </p>
    </section>
  );
}
