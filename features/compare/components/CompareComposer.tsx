import type { ComponentProps } from "react";
import { MAX_COMPARE_LANES } from "../workbench-copy";
import { COMPARE_INTENT_META, OUTPUT_SHAPE_META } from "../workbench-options";
import { ComparePromptEditor } from "./ComparePromptEditor";
import { CompareLaneMatrix } from "./CompareLaneMatrix";
import { CompareIntentOutputControls } from "./CompareIntentOutputControls";
import { CompareLockedControls } from "./CompareLockedControls";
import {
  formatContextWindowLabel,
  formatProviderProfile,
  formatThinkingMode,
} from "./compare-utils";

type CompareComposerProps = Omit<
  ComponentProps<typeof ComparePromptEditor>,
  "selectedIntentMeta" | "selectedOutputShapeMeta"
> &
  Omit<ComponentProps<typeof CompareLaneMatrix>, "maxCompareLanes"> &
  Omit<
    ComponentProps<typeof CompareIntentOutputControls>,
    "intentLabel" | "outputShapeLabel"
  > &
  ComponentProps<typeof CompareLockedControls>;

export function CompareComposer(props: CompareComposerProps) {
  const {
    locale,
    compareIntent,
    compareOutputShape,
    contextWindow,
    providerProfile,
    thinkingMode,
    copy,
  } = props;
  const localeKey = locale.startsWith("en") ? "en" : "zh";
  const selectedIntentMeta = COMPARE_INTENT_META[compareIntent][localeKey];
  const selectedOutputShapeMeta =
    OUTPUT_SHAPE_META[compareOutputShape][localeKey];

  return (
    <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-[0.22em] text-slate-500">
            {locale.startsWith("en") ? "Compare composer" : "对比编排"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] text-slate-200">
          <span className="rounded-full border border-cyan-400/20 bg-cyan-400/10 px-3 py-1.5">
            {selectedIntentMeta.label}
          </span>
          <span className="rounded-full border border-violet-400/20 bg-violet-400/10 px-3 py-1.5">
            {selectedOutputShapeMeta.label}
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
            {formatContextWindowLabel(contextWindow)}
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
            {formatProviderProfile(locale, providerProfile)}
          </span>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
            {formatThinkingMode(locale, thinkingMode)}
          </span>
        </div>
      </div>

      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,1.18fr)_minmax(340px,0.72fr)] 2xl:items-start">
        <div className="space-y-4">
          <ComparePromptEditor
            {...props}
            selectedIntentMeta={selectedIntentMeta}
            selectedOutputShapeMeta={selectedOutputShapeMeta}
          />

          <CompareLaneMatrix {...props} maxCompareLanes={MAX_COMPARE_LANES} />
        </div>

        <div className="space-y-4">
          <CompareIntentOutputControls
            {...props}
            intentLabel={copy.recipe}
            outputShapeLabel={copy.outputShape}
          />

          <CompareLockedControls {...props} />
        </div>
      </div>
    </section>
  );
}
