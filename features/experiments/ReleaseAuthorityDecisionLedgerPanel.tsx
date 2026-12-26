"use client";

import { diagnosticValue, DiagnosticRecords, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Payload = {
  decisionStatus: "missing" | "invalid" | "approved" | "rejected";
  authorizationStatus: "not-authorized";
  productionStatus: "blocked";
  checks: Record<string, boolean>;
  summary: {
    decisionId: string | null;
    declaredDecision: string | null;
    issuerOrganizationId: string | null;
  };
  blockers: string[];
  error?: string;
};

export function ReleaseAuthorityDecisionLedgerPanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/experiments/release-authority-decision", {
        cache: "no-store",
      });
      const body = (await response.json()) as Payload;
      if (!response.ok) {
        throw new Error(body.error || "Release-authority decision could not be loaded.");
      }
      setPayload(body);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Release-authority decision failed.",
      );
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const passed = Object.values(payload?.checks || {}).filter(Boolean).length;
  const total = Object.keys(payload?.checks || {}).length;
  return (
    <section className="border border-fuchsia-300/30 bg-slate-950/70 p-4">
      <div>
        <p className="text-xs font-semibold uppercase text-fuchsia-300">
          {diagnosticText(locale, "captionReleaseDecisionsUpper")} </p>
        <h2 className="mt-2 text-xl font-semibold text-white">
          {diagnosticText(locale, "readAnIndependentDecisionWithout")}
        </h2>
        <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
          {diagnosticText(locale, "aDecisionMustBeSeparately")}
        </p>
      </div>
      {error ? (
        <DiagnosticFailure locale={locale} message={error} />
      ) : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <Stat label={diagnosticValue(locale, "DECISION")} value={diagnosticValue(locale, payload?.decisionStatus || "missing")} />
        <Stat label={diagnosticValue(locale, "AUTHORIZATION")} value={diagnosticValue(locale, payload?.authorizationStatus || "not-authorized")} />
        <Stat label={diagnosticValue(locale, "PRODUCTION")} value={diagnosticValue(locale, payload?.productionStatus || "blocked")} />
        <Stat label={diagnosticValue(locale, "CHECKS")} value={payload ? `${passed}/${total}` : "--"} />
      </div>
      <DiagnosticRecords locale={locale}><div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {Object.entries(payload?.checks || {}).map(([label, value]) => (
          <div
            key={label}
            className={`border p-2 text-xs ${
              value
                ? "border-emerald-300/20 bg-emerald-400/5 text-emerald-100"
                : "border-fuchsia-300/20 bg-fuchsia-400/5 text-fuchsia-100"
            }`}
          >
            {value ? "VERIFIED" : "HOLD"}
            <p className="mt-1 break-words text-slate-300">
              {label.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)}
            </p>
          </div>
        ))}
      </div></DiagnosticRecords>
      {payload?.blockers.slice(0, 3).map((blocker) => (
        <p key={blocker} className="mt-3 text-xs leading-5 text-fuchsia-100">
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
