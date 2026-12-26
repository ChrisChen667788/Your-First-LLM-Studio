"use client";

import { normalizeLocale } from "@/lib/i18n";
import type {
  AgentCompareIntent,
  AgentCompareOutputShape,
} from "@/lib/agent/types";
import {
  COMPARE_INTENT_META,
  OUTPUT_SHAPE_META,
} from "@/features/compare/workbench-options";

type CompareIntentOutputControlsProps = {
  locale: string;
  intentLabel: string;
  outputShapeLabel: string;
  compareIntent: AgentCompareIntent;
  compareOutputShape: AgentCompareOutputShape;
  onCompareIntentChange: (value: AgentCompareIntent) => void;
  onCompareOutputShapeChange: (value: AgentCompareOutputShape) => void;
};

export function CompareIntentOutputControls({
  locale,
  intentLabel,
  outputShapeLabel,
  compareIntent,
  compareOutputShape,
  onCompareIntentChange,
  onCompareOutputShapeChange,
}: CompareIntentOutputControlsProps) {
  const language = normalizeLocale(locale);
  const localeKey = language === "zh-CN" ? "zh" : language;
  const selectedIntentMeta = COMPARE_INTENT_META[compareIntent][localeKey];
  const selectedOutputShapeMeta = OUTPUT_SHAPE_META[compareOutputShape][localeKey];

  return (
    <>
      <section className="rounded-3xl border border-white/10 bg-black/20 p-4">
        <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
          {intentLabel}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(COMPARE_INTENT_META).map(([intent, meta]) => {
            const selected = compareIntent === intent;
            const labelSet = meta[localeKey];
            return (
              <button
                aria-pressed={selected}
                key={intent}
                type="button"
                onClick={() => onCompareIntentChange(intent as AgentCompareIntent)}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                  selected
                    ? "border-cyan-400/25 bg-cyan-400/10 text-cyan-100"
                    : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                }`}
              >
                {labelSet.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3">
          <p className="text-sm font-medium text-white">
            {selectedIntentMeta.label}
          </p>
          <p className="mt-1 text-xs leading-6 text-slate-400">
            {selectedIntentMeta.description}
          </p>
        </div>
      </section>

      <section className="rounded-3xl border border-white/10 bg-black/20 p-4">
        <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
          {outputShapeLabel}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(OUTPUT_SHAPE_META).map(([shape, meta]) => {
            const selected = compareOutputShape === shape;
            const labelSet = meta[localeKey];
            return (
              <button
                aria-pressed={selected}
                key={shape}
                type="button"
                onClick={() =>
                  onCompareOutputShapeChange(shape as AgentCompareOutputShape)
                }
                className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
                  selected
                    ? "border-violet-400/25 bg-violet-400/10 text-violet-100"
                    : "border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]"
                }`}
              >
                {labelSet.label}
              </button>
            );
          })}
        </div>
        <div className="mt-3 rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3">
          <p className="text-sm font-medium text-white">
            {selectedOutputShapeMeta.label}
          </p>
          <p className="mt-1 text-xs leading-6 text-slate-400">
            {selectedOutputShapeMeta.description}
          </p>
        </div>
      </section>
    </>
  );
}
