import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { CompareReviewRow } from "../review-view-model";
import { hasReviewTokens } from "./compare-utils";

export function CompareLaneDiff({ row, base, copy, locale }: {
  row: CompareReviewRow;
  base: CompareReviewRow;
  copy: Record<string, string>;
  locale: string;
}) {
  const ui = useInterfaceText();
  if (!base.lane.ok || !row.lane.ok || !base.lane.content || !row.lane.content) {
    return <small>{ui("两份回答均成功返回后才能计算差异。", "Two complete answers are needed to compare.", "兩份回答均成功返回後才能計算差異。", "두 답변을 모두 받아야 차이를 계산할 수 있습니다.", "差分の計算には両方の回答が必要です。")}</small>;
  }
  const matching = row.lane.content === base.lane.content;
  const overlapAvailable = hasReviewTokens(row.lane.content) && hasReviewTokens(base.lane.content);
  return (
    <div className="cc-diff">
      <strong>
        {matching
          ? ui("与基准文本相同", "Identical to baseline", "與基準文本相同", "기준과 같은 텍스트", "基準と同じテキスト")
          : ui("与基准文本不同", "Different from baseline", "與基準文本不同", "기준과 다른 텍스트", "基準と異なるテキスト")}
      </strong>
      {overlapAvailable && <span>{copy.overlap} {(row.overlap * 100).toFixed(0)}%</span>}
      <span>{copy.lengthDelta} {row.lengthDelta > 0 ? "+" : ""}{row.lengthDelta}</span>
      {row.schemaStatus !== copy.schemaUnavailable && <span>{copy.schema} {row.schemaStatus}</span>}
    </div>
  );
}
