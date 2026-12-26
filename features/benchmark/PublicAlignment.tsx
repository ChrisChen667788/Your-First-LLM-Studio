"use client";

import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { PublicCoverage } from "./public-adapter";
import { publicSubjectName } from "./public-subject-names";

type Coverage = PublicCoverage["all"];

// Classifications partition question IDs. Distinct sources are counted separately.
export function PublicAlignment({
  id, stats, count, subject, languages, setCount, setSubject,
}: {
  id: string;
  stats: Coverage;
  count: number;
  subject: string;
  languages: string[];
  setCount: (value: string) => void;
  setSubject: (value: string) => void;
}) {
  const ui = useInterfaceText();
  const { locale } = useLocale();
  const format = new Intl.NumberFormat(locale);
  const empty = stats.available === 0;
  const limit = Math.min(stats.available, 100);
  const excess = count > limit;
  const invalid = !Number.isInteger(count) || count < 1;
  const excluded = [
    [ui("缺项", "Incomplete", "缺項", "누락", "項目不足"), stats.incomplete],
    [ui("答案分歧", "Label conflicts", "答案分歧", "정답 불일치", "正解の不一致"), stats.conflicts],
    [ui("缺对照", "Unmatched", "缺對照", "대조 없음", "対応なし"), stats.missing],
  ] as const;
  const title = languages.length === 2
    ? ui("同题对照", "Paired questions", "同題對照", "동일 문제 대조", "共通問題の照合")
    : ui("题目核对", "Question check", "題目核對", "문제 확인", "問題の確認");
  const eligible = ui("可用题", "Eligible items", "可用題", "사용 가능", "利用可能");
  const message = empty
    ? ui("没有可用题，请切换语言或学科。", "No eligible items. Change the language or subject.", "沒有可用題，請切換語言或學科。", "사용 가능한 문제가 없습니다. 언어나 분야를 변경하세요.", "利用できる問題がありません。言語か分野を変更してください。")
    : excess || invalid
      ? ui(`每种语言可选 1–${limit} 题，请调整题数。`, `Choose 1–${limit} items per language.`, `每種語言可選 1–${limit} 題，請調整題數。`, `언어별로 1~${limit}개를 선택하세요.`, `言語ごとに 1〜${limit} 問を選んでください。`)
      : languages.length === 2
        ? ui("每道题在两种语言中各测一次，译本共用同一来源。", "Each item appears in both languages. Translations share a source.", "每道題在兩種語言中各測一次，譯本共用同一來源。", "두 언어에서 같은 문제를 평가합니다. 번역본의 출처는 동일합니다.", "両言語で同じ問題を評価します。翻訳は同じ出典として数えます。")
        : ui("仅核对本机文件，未调用模型。", "Checked local files only. No model calls.", "僅核對本機檔案，未呼叫模型。", "로컬 파일만 확인했습니다. 모델을 호출하지 않았습니다.", "ローカルファイルのみ確認しました。モデルは呼び出していません。");
  const warn = empty || excess || invalid;
  return (
    <div className="analysis-pane public-alignment" role="group" aria-label={title} data-warning={warn}>
      <div className="analysis-head">
        <h4 className="analysis-title"><StudioIcon name="test" size={16} />{title}</h4>
        <span className="alignment-scope">
          {subject && <span>{publicSubjectName(subject, ui)}</span>}
          <bdi dir="ltr">{languages.join(" ↔ ")}</bdi>
        </span>
      </div>
      <dl className="alignment-values">
        <div><dt>{eligible}</dt><dd>{format.format(stats.available)}</dd></div>
        <div><dt>{ui("独立来源", "Distinct sources", "獨立來源", "독립 출처", "個別の出典")}</dt><dd>{format.format(stats.sources)}</dd></div>
        {excluded.map(([label,n]) => (
          <div key={label} data-excluded={n > 0}><dt>{label}</dt><dd>{format.format(n)}</dd></div>
        ))}
      </dl>
      <div className="alignment-outcome">
        <p id={id} role="status" aria-atomic="true">
          <StudioIcon name={warn ? "alert" : "info"} size={16}/>
          <span><span className="sr-only">{eligible} {format.format(stats.available)}. </span>{message}</span>
        </p>
        {!empty && excess && (
          <button type="button" className="analysis-action" onClick={() => setCount(String(limit))}>
            {ui("改为每种语言", "Set items per language to", "改為每種語言", "언어별 문제 수 변경", "言語ごとの問題数を変更")} {limit}
          </button>
        )}
        {empty && subject && (
          <button type="button" className="analysis-action" onClick={() => setSubject("")}>
            {ui("清除学科筛选", "Clear subject", "清除學科篩選", "분야 필터 해제", "分野の絞り込みを解除")}
          </button>
        )}
      </div>
    </div>
  );
}
