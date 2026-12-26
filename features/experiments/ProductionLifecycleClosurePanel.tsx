"use client";

import { diagnosticValue, DiagnosticFailure } from "./DiagnosticRecords";
import { diagnosticText } from "./diagnostic-text";
import { useCallback, useEffect, useState } from "react";

type Stage = {
  status: "missing" | "invalid" | "verified";
  checks: Record<string, boolean>;
  blockers: string[];
};
type Payload = {
  productionStatus: "blocked";
  stages: { transition: Stage; rollback: Stage; closure: Stage };
  summary: { verifiedStages: number; requiredStages: 3; chainComplete: boolean };
  blockers: string[];
  error?: string;
};

export function ProductionLifecycleClosurePanel({ locale }: { locale: string }) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try {
      const response = await fetch("/api/experiments/production-lifecycle-closure", {
        cache: "no-store",
      });
      const body = (await response.json()) as Payload;
      if (!response.ok) throw new Error(body.error || "Production lifecycle could not be loaded.");
      setPayload(body);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Production lifecycle failed.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const stages = [
    ["v2.0.3", diagnosticText(locale, "transitionWitness"), payload?.stages.transition],
    ["v2.0.4", diagnosticText(locale, "rollbackWitness"), payload?.stages.rollback],
    ["v2.0.5", diagnosticText(locale, "closureArchive"), payload?.stages.closure],
  ] as const;
  return (
    <section className="border border-cyan-300/30 bg-slate-950/70 p-4">
      <div>
        <p className="text-xs font-semibold uppercase text-cyan-300">
          {diagnosticText(locale, "captionProductionLifecycleUpper")} </p>
        <h2 className="mt-2 text-xl font-semibold text-white">
          {diagnosticText(locale, "independentTransitionRollbackAndArchive")}
        </h2>
        <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
          {diagnosticText(locale, "eachStageReadsASeparately")}
        </p>
      </div>
      {error ? <DiagnosticFailure locale={locale} message={error} /> : null}
      <div className="mt-4 grid gap-2 sm:grid-cols-4">
        <Stat label={diagnosticValue(locale, "VERIFIED")} value={diagnosticValue(locale, payload ? `${payload.summary.verifiedStages}/3` : "--")} />
        <Stat label={diagnosticValue(locale, "CHAIN")} value={diagnosticValue(locale, payload?.summary.chainComplete ? "complete" : "hold")} />
        <Stat label={diagnosticValue(locale, "PRODUCTION")} value={diagnosticValue(locale, payload?.productionStatus || "blocked")} />
        <Stat label={diagnosticValue(locale, "MODE")} value={diagnosticValue(locale, "read-only")} />
      </div>
      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        {stages.map(([version, label, stage]) => (
          <article key={version} className="border border-white/10 bg-black/20 p-3">
            <p className="text-[10px] uppercase text-slate-500">{version}</p>
            <p className="mt-1 font-semibold text-white">{label}</p>
            <p className="mt-2 text-xs text-cyan-100">{stage?.status || "missing"}</p>
            <p className="mt-2 text-xs leading-5 text-slate-400">
              {stage ? `${Object.values(stage.checks).filter(Boolean).length}/${Object.keys(stage.checks).length} checks` : "--"}
            </p>
            {stage?.blockers[0] ? <p className="mt-2 text-xs leading-5 text-cyan-100">{diagnosticText(locale, "captionOnHoldUpper")} {stage.blockers[0]}</p> : null}
          </article>
        ))}
      </div>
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
