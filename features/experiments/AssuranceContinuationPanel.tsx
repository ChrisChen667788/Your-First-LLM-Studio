"use client";

import { DiagnosticRecords, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText, type DiagnosticKey } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Version = {
  version: string;
  label: string;
  evidenceStatus: "missing" | "invalid" | "verified";
  sourceContracts: string[];
  blockers: string[];
  externalBlocker: string;
};

type TrainPayload = {
  ok: boolean;
  productionStatus: "blocked";
  summary: {
    verifiedVersions: number;
    requiredVersions: number;
    chainComplete: boolean;
    anchorVerified: boolean;
  };
  versions: Version[];
  error?: string;
};

type TrainDefinition = {
  id: "continuous" | "closure";
  endpoint: string;
  eyebrow: string;
  title: DiagnosticKey;
  description: DiagnosticKey;
};

const TRAINS: TrainDefinition[] = [
  {
    id: "continuous",
    endpoint: "/api/experiments/continuous-assurance-train",
    eyebrow: "V2.2.0-V2.2.9",
    title: "trainContinuousComplianceAndCustomerTrust",
    description: "trainContinuousComplianceAndCustomerTrustDetail",
  },
  {
    id: "closure",
    endpoint: "/api/experiments/assurance-closure-train",
    eyebrow: "V2.3.0-V2.3.4",
    title: "trainPortableEvidenceAndIndependentClosure",
    description: "trainPortableEvidenceAndIndependentClosureDetail",
  },
];

export function AssuranceContinuationPanel({ locale }: { locale: string }) {
  const [payloads, setPayloads] = useState<Partial<Record<TrainDefinition["id"], TrainPayload>>>({});
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const entries = await Promise.all(
        TRAINS.map(async (train) => {
          const response = await fetch(train.endpoint, { cache: "no-store" });
          const payload = (await response.json()) as TrainPayload;
          if (!response.ok || !payload.ok) {
            throw new Error(payload.error || `${train.eyebrow} could not be loaded.`);
          }
          return [train.id, payload] as const;
        }),
      );
      setPayloads(Object.fromEntries(entries));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Assurance evidence failed.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="min-w-0 border border-emerald-300/20 bg-slate-950/75 p-4 backdrop-blur">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-emerald-300">{diagnosticText(locale, "captionAssuranceUpper")} </p>
          <h2 className="mt-2 text-xl font-semibold text-white">
            {diagnosticText(locale, "fifteenSourceCompleteExternallyControlled")}
          </h2>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            {diagnosticText(locale, "theStudioValidatesStrictSchemas")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="border border-emerald-300/25 bg-emerald-400/10 px-4 py-2 text-sm font-semibold text-emerald-50 hover:bg-emerald-400/20"
        >
          {diagnosticText(locale, "refreshEvidence")}
        </button>
      </div>

      {error ? (
        <DiagnosticFailure locale={locale} message={error} />
      ) : null}

      <div className="mt-4 grid gap-4">
        {TRAINS.map((train) => {
          const payload = payloads[train.id];
          return (
            <article key={train.id} className="min-w-0 border border-white/10 bg-black/25 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase text-emerald-300">{train.eyebrow}</p>
                  <h3 className="mt-1 text-base font-semibold text-white">{diagnosticText(locale, train.title)}</h3>
                  <p className="mt-2 max-w-4xl text-xs leading-5 text-slate-400">
                    {diagnosticText(locale, train.description)}
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2 text-right text-xs">
                  <div><p className="text-slate-500">{diagnosticText(locale, "captionSourceUpper")} </p><p className="mt-1 font-semibold text-white">{diagnosticText(locale, "captionPassedUpper")} </p></div>
                  <div><p className="text-slate-500">{diagnosticText(locale, "captionVerifiedUpper")} </p><p className="mt-1 font-semibold text-white">{payload ? `${payload.summary.verifiedVersions}/${payload.summary.requiredVersions}` : "--"}</p></div>
                  <div><p className="text-slate-500">{diagnosticText(locale, "captionProductionUpper")} </p><p className="mt-1 font-semibold text-amber-100">{diagnosticText(locale, "captionBlockedUpper")} </p></div>
                </div>
              </div>

              <DiagnosticRecords locale={locale}><div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                {payload?.versions.map((version) => (
                  <div key={version.version} className="min-w-0 border border-white/10 bg-slate-950/70 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-white">{version.version} · {version.label}</p>
                      <span className="shrink-0 text-[10px] font-semibold uppercase text-amber-100">
                        {version.evidenceStatus}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-300">{version.sourceContracts.join(" · ")}</p>
                    <p className="mt-2 text-xs leading-5 text-slate-500">
                      {version.blockers[0] || version.externalBlocker}
                    </p>
                  </div>
                ))}
              </div></DiagnosticRecords>
            </article>
          );
        })}
      </div>
    </section>
  );
}
