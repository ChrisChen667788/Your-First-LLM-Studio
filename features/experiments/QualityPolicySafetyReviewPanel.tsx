"use client";

import { diagnosticValue, DiagnosticRecords, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  localStatus: "pass" | "hold";
  productionStatus: "hold";
  checks: Record<string, boolean>;
  summary: {
    qualityCiReceiptId: string | null;
    artifactBindingReceiptId: string | null;
    regressionReceiptId: string | null;
  };
  blockers: string[];
  error?: string;
};

export function QualityPolicySafetyReviewPanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (rehearse = false) => {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/evaluation/quality-policy-safety", {
        method: rehearse ? "POST" : "GET",
        headers: rehearse ? { "content-type": "application/json" } : undefined,
        body: rehearse ? "{}" : undefined,
        cache: "no-store",
      });
      const body = (await response.json()) as Payload & { evidence?: Payload };
      if (!response.ok && response.status !== 422) {
        throw new Error(body.error || "Quality policy evidence could not be loaded.");
      }
      setPayload(body.evidence || body);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Quality policy evidence failed.",
      );
    } finally {
      setPending(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const passed = Object.values(payload?.checks || {}).filter(Boolean).length;
  const total = Object.keys(payload?.checks || {}).length;
  return (
    <section className="border border-amber-300/20 bg-slate-950/70 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-amber-300">
            {diagnosticText(locale, "captionQualityAndSafetyUpper")} </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {diagnosticText(locale, "riskTierPolicySafetyGuardrails")}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {diagnosticText(locale, "localRehearsalProvesPolicyMechanics")}
          </p>
        </div>
        <button
          type="button"
          disabled={pending}
          onClick={() => void load(true)}
          className="border border-amber-300/30 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-100 disabled:opacity-50"
        >
          {pending
            ? diagnosticText(locale, "running")
            : diagnosticText(locale, "runPolicyRehearsal")}
        </button>
      </div>
      {error ? (
        <DiagnosticFailure locale={locale} message={error} />
      ) : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <Stat label={diagnosticValue(locale, "LOCAL")} value={diagnosticValue(locale, payload?.localStatus || "hold")} />
        <Stat label={diagnosticValue(locale, "QUALITY CI")} value={diagnosticValue(locale, payload?.summary.qualityCiReceiptId ? "bound" : "missing")} />
        <Stat label={diagnosticValue(locale, "ARTIFACT")} value={diagnosticValue(locale, payload?.summary.artifactBindingReceiptId ? "bound" : "missing")} />
        <Stat label={diagnosticValue(locale, "CHECKS")} value={payload ? `${passed}/${total}` : "--"} />
      </div>
      <DiagnosticRecords locale={locale}><div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(payload?.checks || {}).map(([label, value]) => (
          <div
            key={label}
            className={`border p-2 text-xs ${
              value
                ? "border-emerald-300/20 bg-emerald-400/5 text-emerald-100"
                : "border-amber-300/20 bg-amber-400/5 text-amber-100"
            }`}
          >
            {value ? "PASS" : "HOLD"}
            <p className="mt-1 break-words text-slate-300">
              {label.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}
            </p>
          </div>
        ))}
      </div></DiagnosticRecords>
      {payload?.blockers.slice(0, 2).map((blocker) => (
        <p key={blocker} className="mt-3 text-xs leading-5 text-amber-200">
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
      <p className="mt-1 text-sm font-semibold text-white">{value}</p>
    </article>
  );
}
