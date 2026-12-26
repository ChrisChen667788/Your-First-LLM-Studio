import { normalizeLocale } from "@/lib/i18n";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { WorkspaceSplit } from "@/components/layout/WorkspaceSplit";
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
  Omit<ComponentProps<typeof CompareIntentOutputControls>, "intentLabel" | "outputShapeLabel"> &
  ComponentProps<typeof CompareLockedControls>;

export function CompareComposer(props: CompareComposerProps) {
  const ui = useInterfaceText();
  const { locale, compareIntent, compareOutputShape, copy } = props;
  const language = normalizeLocale(locale);
  const localeKey = language === "zh-CN" ? "zh" : language;
  const selectedIntentMeta = COMPARE_INTENT_META[compareIntent][localeKey];
  const selectedOutputShapeMeta = OUTPUT_SHAPE_META[compareOutputShape][localeKey];

  return (
    <WorkspaceSplit layout="compare" className="cc-split">
      <CompareLaneMatrix {...props} maxCompareLanes={MAX_COMPARE_LANES} />
      <div className="cc-editor cc-card">
        <ComparePromptEditor
          {...props}
          selectedIntentMeta={selectedIntentMeta}
          selectedOutputShapeMeta={selectedOutputShapeMeta}
        />
        <details className="cc-disclosure">
          <summary>
            {ui("统一设置", "Shared settings", "統一設定", "공통 설정", "共通設定")}
            <span>{props.fairnessFingerprint}</span>
          </summary>
          <div className="cc-stack">
            <CompareIntentOutputControls
              {...props}
              intentLabel={copy.recipe}
              outputShapeLabel={copy.outputShape}
            />
            <CompareLockedControls {...props} />
          </div>
        </details>
      </div>
    </WorkspaceSplit>
  );
}
