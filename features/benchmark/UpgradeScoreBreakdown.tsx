import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import { reportIndex } from "./report-labels";
import React from "react";
import { materialKinds, type ScoreBreakdown } from "./upgrade-score-breakdown";

export const materialLabels = {
  regression: ["旧错复测", "Prior failures", "舊錯復測", "이전 오답 재검사", "過去の誤答を再テスト"],
  seen: ["已见私题", "Seen private", "已見私題", "이미 본 개인 문제", "既出の個人問題"],
  fresh: ["新私题", "New private", "新私題", "새 개인 문제", "新しい個人問題"],
  public: ["公开参考", "Public reference", "公開參考", "공개 참고 자료", "公開参考資料"],
  unknown: ["来源待核", "Unknown exposure", "來源待核", "출처 미확인", "出典未確認"],
};

export function UpgradeScoreBreakdown({ locale, value, en = false }: { locale?: AppLocale; value?: ScoreBreakdown; en?: boolean }) {
  if (!value) return null;
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const kinds = materialKinds.filter(key => key !== "unknown" || value.unknown.planned);
  const manual = kinds.some(key => value[key].planned > value[key].rules);
  return <div className="up-breakdown text-sm">
    <table className="w-full table-fixed break-words text-right tabular-nums">
      <caption className="pb-2 text-left font-semibold text-slate-100">
        {t("严格通过 / 计划规则题", "Paired passes / planned rule tests", "嚴格通過 / 計劃規則題", "엄격 통과 / 계획된 규칙 문제", "厳密合格 / 予定したルール問題")}
      </caption>
      <thead className="break-words text-[11px] text-slate-300 sm:text-xs">
        <tr>
          <th className="w-[32%] text-left">{t("材料", "Material", "材料", "자료", "資料")}</th>
          <th>{t("来源", "Sources", "來源", "출처", "出典")}</th>
          <th>{t("当前", "Baseline", "當前", "현재", "現行")}</th>
          <th>{t("候选", "Candidate", "候選", "후보", "候補")}</th>
          <th>{t("待核", "Pending", "待核", "확인 대기", "未確認")}</th>
        </tr>
      </thead>
      <tbody>
        {kinds.map(key => {
          const group = value[key];
          return <tr key={key} className={"border-t border-white/10 " + (group.planned ? "text-slate-100" : "text-slate-400")}>
            <th scope="row" className="py-2 text-left font-medium">
              {materialLabels[key][reportIndex(locale, en)]}
              {group.planned > group.rules && <span className="block text-xs text-slate-300">
                {t("已人评", "Reviewed", "已人評", "직접 검토함", "人が確認済み")} {group.reviewed}/{group.planned - group.rules}
              </span>}
            </th>
            <td>{group.sources || "—"}</td>
            {(["baseline","candidate"] as const).map(side => <td key={side}>
              {group.rules ? <>
                {group[side]}/{group.rules}
                <span className="score-rail" data-side={side} aria-hidden="true">
                  <i style={{width: (100 * group[side] / group.rules) + "%"}} />
                </span>
              </> : "—"}
            </td>)}
            <td className={group.rules > group.comparable ? "text-amber-200" : ""}>
              {group.rules ? group.rules - group.comparable : "—"}
            </td>
          </tr>;
        })}
      </tbody>
    </table>
    <p className="mt-1 text-xs leading-5 text-slate-300">
      {t("每题每轮算一对。缺答或不可比的配对保留在分母，列为待核。同源译本和多轮作答只计一个来源。", "Each round counts as one pair. Missing or incomparable pairs stay in the denominator as pending. Translations and repeats share one source.", "每題每輪算一對。缺答或不可比的配對保留在分母，列為待核。同源譯本和多輪作答只計一個來源。", "문제별 회차마다 한 쌍입니다. 답변 누락이나 비교 불가 항목도 분모에 포함하고 확인 대기로 표시합니다. 같은 자료의 번역과 반복 답변은 출처 하나로 셉니다.", "1問1回につき1ペアです。未回答や比較不能のペアも分母に残し、未確認とします。同じ資料の翻訳や繰り返しは1つの出典として数えます。")}
      {manual && t(" 人评单列。", " Human reviews are separate.", " 人評單列。", " 직접 평가는 별도로 표시합니다.", " 人の評価は別に表示します。")}
    </p>
  </div>;
}
