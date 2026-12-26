"use client";

import { StudioIcon } from "@/components/layout/StudioIcon";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { DrawSummary } from "./public-adapter";
import { publicSubjectName } from "./public-subject-names";

export function PublicDistribution({ sample, balanced }: { sample: DrawSummary; balanced: boolean }) {
  const ui = useInterfaceText();
  const title = ui("抽题预览", "Sample preview", "抽題預覽", "추출 미리 보기", "抽出プレビュー");
  const repeated = sample.items - sample.sources;
  return (
    <div className="analysis-pane public-distribution" role="group" aria-label={title}>
      <div className="analysis-head">
        <h4 className="analysis-title"><StudioIcon name="bars" size={16}/>{title}</h4>
        <span className="analysis-badge">
          {balanced ? ui("学科均衡", "Balanced subjects", "學科均衡", "분야별 균등", "分野別に均等")
            : ui("来源优先", "Distinct sources first", "來源優先", "출처 다양성 우선", "出典の重複を最小化")}
        </span>
      </div>
      <div role="status" aria-atomic="true"><dl className="distribution-counts">
        <div><dt>{ui("每种语言", "Per language", "每種語言", "언어별", "言語ごと")}</dt><dd>{sample.items}</dd></div>
        <div><dt>{ui("任务总数", "Total tasks", "任務總數", "총 작업", "課題数")}</dt><dd>{sample.tasks}</dd></div>
        <div><dt>{ui("独立来源", "Distinct sources", "獨立來源", "독립 출처", "個別の出典")}</dt><dd>{sample.sources}</dd></div>
        {sample.eligibleSubjects > 0 && <div><dt>{ui("学科覆盖", "Subjects covered", "學科覆蓋", "포함된 분야", "対象分野")}</dt>
          <dd>{sample.subjects.length} <small>/ {sample.eligibleSubjects}</small></dd></div>}
      </dl></div>
      {repeated > 0 && <p className="analysis-note">
        {ui(`每种语言有 ${repeated} 道题与其他题共用材料，不能当作独立来源。`,
          repeated === 1 ? "One item per language repeats a passage. It adds no independent source." : `${repeated} items per language reuse a passage and add no independent sources.`,
          `每種語言有 ${repeated} 道題與其他題共用材料，不能當作獨立來源。`,
          `언어당 ${repeated}개 문제는 같은 지문을 사용하므로 독립 출처에 추가하지 않습니다.`,
          `各言語で ${repeated} 問が同じ資料を使うため、独立した出典には数えません。`)}
      </p>}
      {sample.subjects.length > 0 && (
        <details open={sample.subjects.length <= 6}>
          <summary>{ui("各学科题数（每种语言）", "Items by subject per language", "各學科題數（每種語言）", "언어별 분야당 문제 수", "各言語の分野別問題数")}</summary>
          <dl className="distribution-list">
            {sample.subjects.map(({id, count}) => <div key={id}><dt>{publicSubjectName(id, ui)}</dt><dd>{count}</dd></div>)}
          </dl>
        </details>
      )}
      <p className="analysis-note">
        {ui("选用时会核对题序。当前题单尚未更改。", "Order will be checked on selection. Your worksheet is unchanged.",
          "選用時會核對題序。目前題單尚未變更。", "선택할 때 순서를 확인합니다. 현재 문제 목록은 그대로입니다.", "選択時に出題順を照合します。現在の問題一覧は変更していません。")}
      </p>
    </div>
  );
}
