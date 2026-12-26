import type { ComponentProps } from "react";
import { MAX_COMPARE_LANES } from "../workbench-copy";
import { COMPARE_INTENT_META, OUTPUT_SHAPE_META } from "../workbench-options";
import { ComparePromptEditor } from "./ComparePromptEditor";
import { CompareLaneMatrix } from "./CompareLaneMatrix";
import { CompareIntentOutputControls } from "./CompareIntentOutputControls";
import { CompareLockedControls } from "./CompareLockedControls";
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
    copy,
  } = props;
  const localeKey = locale.startsWith("en") ? "en" : "zh";
  const selectedIntentMeta = COMPARE_INTENT_META[compareIntent][localeKey];
  const selectedOutputShapeMeta =
    OUTPUT_SHAPE_META[compareOutputShape][localeKey];

  return (
    <section>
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
