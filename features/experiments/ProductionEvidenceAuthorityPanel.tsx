"use client";

import { diagnosticValue, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  evidenceStatus: "missing" | "invalid" | "verified";
  authorizationStatus: "not-authorized";
  productionStatus: "blocked";
  checks: Record<string, boolean>;
  summary: {
    receiptTypes: string[];
    requiredReceiptTypes: readonly string[];
    independentAttestorOrganizations: number;
  };
  blockers: string[];
  error?: string;
};

export function ProductionEvidenceAuthorityPanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/experiments/production-evidence-authority", {
        cache: "no-store",
      });
      const body = (await response.json()) as Payload;
      if (!response.ok) {
        throw new Error(body.error || "Production evidence authority could not be loaded.");
      }
      setPayload(body);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Production evidence authority failed.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const passed = Object.values(payload?.checks || {}).filter(Boolean).length;
  const total = Object.keys(payload?.checks || {}).length;
  return (
    <section className="border border-violet-300/30 bg-slate-950/70 p-4">
      <div>
        <p className="text-xs font-semibold uppercase text-violet-300">
          {diagnosticText(locale, "captionProductionCredentialsUpper")} </p>
        <h2 className="mt-2 text-xl font-semibold text-white">
          {diagnosticText(locale, "verifyIndependentlySignedEvidenceNever")}
        </h2>
        <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
          {diagnosticText(locale, "theVerifierReadsARelease")}
        </p>
      </div>
      {error ? (
        <DiagnosticFailure locale={locale} message={error} />
      ) : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <Stat label={diagnosticValue(locale, "EVIDENCE")} value={diagnosticValue(locale, payload?.evidenceStatus || "missing")} />
        <Stat label={diagnosticValue(locale, "AUTHORIZATION")} value={diagnosticValue(locale, payload?.authorizationStatus || "not-authorized")} />
        <Stat label={diagnosticValue(locale, "PRODUCTION")} value={diagnosticValue(locale, payload?.productionStatus || "blocked")} />
        <Stat label={diagnosticValue(locale, "CHECKS")} value={payload ? `${passed}/${total}` : "--"} />
      </div>
      <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {(payload?.summary.requiredReceiptTypes || []).map((type) => {
          const verified = payload?.summary.receiptTypes.includes(type) || false;
          return (
            <div
              key={type}
              className={`border p-2 text-xs ${
                verified
                  ? "border-emerald-300/20 bg-emerald-400/5 text-emerald-100"
                  : "border-violet-300/20 bg-violet-400/5 text-violet-100"
              }`}
            >
              {verified ? "BUNDLE CLAIM" : "REQUIRED"}
              <p className="mt-1 break-words text-slate-300">{type}</p>
            </div>
          );
        })}
      </div>
      {payload?.blockers.slice(0, 3).map((blocker) => (
        <p key={blocker} className="mt-3 text-xs leading-5 text-violet-100">
          {diagnosticText(locale, "captionOnHoldUpper")} {blocker}
        </p>
      ))}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <article className="border border-white/10 bg-black/20 p-3">
      <p className="text-[10px] uppercase text-slate-500">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-white">{value}</p>
    </article>
  );
}
