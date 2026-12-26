import React from "react";
import { materialKinds, type ScoreBreakdown } from "./upgrade-score-breakdown";

const labels = {
  regression: ["旧错复测", "Prior failures"],
  seen: ["已见私题", "Seen private"],
  fresh: ["新私题", "New private"],
  public: ["公开参考", "Public reference"],
  unknown: ["来源待核", "Unknown exposure"],
};

export function UpgradeScoreBreakdown({ value, en = false }: { value?: ScoreBreakdown; en?: boolean }) {
  if (!value) return null;
  const t = (zh: string, english: string) => en ? english : zh;
  const kinds = materialKinds.filter(key => key !== "unknown" || value.unknown.planned);
  const manual = kinds.some(key => value[key].planned > value[key].rules);
  return <div className="rounded-xl bg-white/[0.04] p-3 text-sm">
    <table className="w-full table-fixed break-words text-right tabular-nums">
      <caption className="pb-2 text-left font-semibold text-slate-100">
        {t("严格通过 / 计划规则题", "Paired passes / planned rule tests")}
      </caption>
      <thead className="break-words text-[11px] text-slate-300 sm:text-xs">
        <tr>
          <th className="w-[32%] text-left">{t("材料", "Material")}</th>
          <th>{t("来源", "Sources")}</th>
          <th>{t("当前", "Baseline")}</th>
          <th>{t("候选", "Candidate")}</th>
          <th>{t("待核", "Pending")}</th>
        </tr>
      </thead>
      <tbody>
        {kinds.map(key => {
          const group = value[key];
          return <tr key={key} className={"border-t border-white/10 " + (group.planned ? "text-slate-100" : "text-slate-400")}>
            <th scope="row" className="py-2 text-left font-medium">
              {labels[key][en ? 1 : 0]}
              {group.planned > group.rules && <span className="block text-xs text-slate-300">
                {t("已人评", "Reviewed")} {group.reviewed}/{group.planned - group.rules}
              </span>}
            </th>
            <td>{group.sources || "—"}</td>
            <td>{group.rules ? group.baseline + "/" + group.rules : "—"}</td>
            <td>{group.rules ? group.candidate + "/" + group.rules : "—"}</td>
            <td className={group.rules > group.comparable ? "text-amber-200" : ""}>
              {group.rules ? group.rules - group.comparable : "—"}
            </td>
          </tr>;
        })}
      </tbody>
    </table>
    <p className="mt-1 text-xs leading-5 text-slate-300">
      {t("每题每轮算一对。缺答或不可比的配对保留在分母，列为待核。同源译本和多轮作答只计一个来源。",
        "Each round counts as one pair. Missing or incomparable pairs stay in the denominator as pending. Translations and repeats share one source.")}
      {manual && t(" 人评单列。", " Human reviews are separate.")}
    </p>
  </div>;
}
