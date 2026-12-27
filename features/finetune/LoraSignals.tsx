"use client";
import { useMemo, useState } from "react";
import type { LoraRetest } from "./lora-retest";
import { trainingText } from "./localized-copy";
import { loraSignals, signals, type LoraSignal } from "./lora-signals";

const button = "rounded-lg border border-current/25 px-3 py-2 hover:bg-current/10 disabled:opacity-50";

export function LoraSignals({ report, locale, jump }: {
  report: LoraRetest;
  locale: string;
  jump: (index: number) => void;
}) {
  const t = trainingText(locale);
  const [language,setLanguage] = useState("*");
  const [signal,setSignal] = useState<LoraSignal>();
  const [cursor,setCursor] = useState(0);
  const languages = Array.from(new Set(report.data.cases.map(c => c.language ?? ""))).sort();
  const details = useMemo(() => loraSignals(report, language === "*" ? undefined : language), [report, language]);
  const s = details.summary;
  const labels: Record<LoraSignal,string> = {
    gain: t("值改对","Value corrected","值改對","값 개선","値が改善"),
    loss: t("值改错","Value regressed","值改錯","값 악화","値が悪化"),
    rescued: t("仅恢复合规","Compliance recovered","僅恢復合規","규칙 충족으로 복구","要件を満たすように改善"),
    damaged: t("失去合规","Compliance lost","失去合規","규칙 미충족","要件を満たさなくなった"),
    unknown: t("值不可比","Values not comparable","值不可比","값 비교 불가","値を比較不可"),
    mixed: t("同源有升有降","Mixed within source","同源有升有降","같은 출처 내 혼재","同じ出典で増減"),
    drift: t("卸载待查","Inspect rollback","卸載待查","해제 확인 필요","解除を確認"),
    unverified: t("配对不完整","Incomplete pair","配對不完整","불완전한 쌍","不完全なペア"),
    overlap: t("来源重合","Source overlap","來源重合","출처 중복","出典の重複"),
  };
  const matches = signal ? details.matches(signal) : [];
  function saveCounts() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(s, null, 2)], {type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "lora-counts.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <details data-lora-signals className="min-w-0 space-y-3 rounded-lg border border-current/20 p-3 text-sm">
    <summary className="cursor-pointer font-medium">
      {t("有多少回答能比较业务值？","How many values can be compared?","有多少回答能比較業務值？","값을 비교할 수 있는 응답은?","値を比較できる回答は？")}{" "}
      <b className="tabular-nums">{s.comparable} / {s.planned}</b>
    </summary>
    <label className="block min-w-0">
      {t("题目语言","Task language","題目語言","문항 언어","課題の言語")}
      <select data-lora-language value={language} onChange={e=>{setLanguage(e.target.value); setSignal(undefined); setCursor(0);}}
        className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 p-2">
        <option value="*">{t("全部语言","All languages","全部語言","전체 언어","すべての言語")}</option>
        {languages.map(lang=><option key={lang} value={lang}>{lang || t("未标注","Unlabelled","未標註","미지정","未指定")}</option>)}
      </select>
    </label>
    <p role="status" className="text-xs leading-5">
      {t("可比配对","Comparable pairs","可比配對","비교 가능한 쌍","比較可能なペア")} {s.comparable}/{s.planned} ·{" "}
      {t("全部可比的来源","Fully comparable sources","全部可比的來源","전체 비교 가능한 출처","全件比較可能な出典")} {s.comparableSources}/{s.sources}
      <br/>
      {t("来源改善 / 退步 / 有升有降","Sources improved / regressed / mixed","來源改善 / 退步 / 有升有降","개선 / 악화 / 혼재 출처","改善 / 悪化 / 混在の出典")} {s.improved} / {s.regressed} / {s.mixed}
    </p>
    <p className="text-xs leading-5">
      {t("仅恢复合规表示严格判分从不通过变为通过，但无法证明值改对。只统计无重合的有效配对。下列次数可重叠。筛选不改变整份结论。",
        "Recovered compliance means the strict check now passes without a confirmed value correction. Only valid, non-overlapping pairs count toward gains. Flags may overlap. Filtering leaves the verdict unchanged.",
        "僅恢復合規表示嚴格判分從未通過變為通過，但無法證明值改對。只統計無重合的有效配對。下列次數可重疊。篩選不改變整份結論。",
        "규칙 충족으로 복구된 경우 엄격한 검사는 통과했지만 값이 개선된 근거는 없습니다. 중복 없는 유효한 쌍만 개선에 포함합니다. 항목은 중복될 수 있고 필터는 전체 판정을 바꾸지 않습니다.",
        "要件の改善は厳密な判定に合格したものの、値の改善を確認できない場合です。重複のない有効なペアで改善を集計します。項目は重複し、絞り込んでも全体の結論は変わりません。")}
    </p>
    <div className="flex flex-wrap gap-2">
      {signals.map(flag=>{
        const count = details.matches(flag).length;
        if (flag==="drift" && !report.roundTrip) return null;
        return <button className={button+" aria-pressed:ring-2"} type="button" key={flag} data-signal={flag}
          disabled={!count} aria-pressed={signal===flag}
          onClick={()=>{setSignal(flag);setCursor(0);}}>
          {labels[flag]} · {count}
        </button>;
      })}
    </div>
    {!!matches.length && <div className="flex flex-wrap items-center gap-2">
      <button className={button} type="button" data-signal-jump onClick={()=> {
        jump(matches[cursor]);
        setCursor((cursor + 1) % matches.length);
      }}>
        {t("查看原答","Inspect answers","查看原答","원문 확인","原文を確認")} · {cursor+1}/{matches.length}
      </button>
      <bdi>{report.planned[matches[cursor]].task.id}</bdi> · {t("种子","Seed","種子","시드","シード")} {report.planned[matches[cursor]].seed}
    </div>}
    <button className={button} type="button" data-counts onClick={saveCounts}>
      {t("仅导出当前计数","Export current counts only","僅匯出目前計數","현재 집계만 내보내기","現在の集計のみ書き出す")}
    </button>
  </details>;
}
