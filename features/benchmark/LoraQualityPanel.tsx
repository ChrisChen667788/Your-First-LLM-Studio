"use client";

import { reportIndex } from "./report-labels";
import type { AppLocale } from "@/lib/i18n";
import { interfaceText } from "@/components/layout/workspace-routes";
import React, { useMemo, useState } from "react";
import { explanation } from "./decision-copy";
import Link from "next/link";
import { inspectLoraQuality } from "./lora-quality";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";

type Props = { locale?: AppLocale; isEnglish?: boolean; input: UpgradeReportInput; pairs: UpgradePair[] };
type Analysis = ReturnType<typeof inspectLoraQuality>;

function reason(result: Analysis, en: boolean, locale?: AppLocale) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const { rows, wrongValue, candidateCounts } = result;
  if (!rows.some(r => r.checksValues)) return t("这里只检查了格式。补上字段预期值后，才能判断业务内容是否改善。", "Format only. Specify expected field values to check content quality.", "這裡只檢查了格式。補上字段預期值後，才能判斷業務內容是否改善。", "형식만 검사했습니다. 필드의 예상 값을 지정해야 내용 개선을 평가할 수 있습니다.", "書式だけを確認しています。内容の改善を判断するにはフィールドの期待値を追加してください。");
  if (wrongValue) return t("候选有 " + wrongValue + " 份答卷格式合格，业务值却有误。请先核对下方差异。",
    "Candidate answers with valid format but wrong field values · " + wrongValue,
    "候選有 " + wrongValue + " 份答卷格式合格，但欄位值有誤。請先核對下方差異。",
    "형식은 맞지만 필드 값이 잘못된 후보 답변 · " + wrongValue,
    "書式は正しくてもフィールド値が誤っている候補の回答 · " + wrongValue);
  if (candidateCounts.unknownValue === rows.length) return t("候选的业务值均无法核对。请先检查原答、字段类型与判分条件。", "Field values are unverified. Inspect the answers, types and rules.", "候選的業務值均無法核對。請先檢查原答、字段類型與判分條件。", "후보의 필드 값을 확인할 수 없습니다. 답변, 필드 형식, 채점 기준을 확인하세요.", "候補のフィールド値を確認できません。元の回答、フィールド型、採点条件を確認してください。");
  const improved = rows.filter(r => r.baseline.value === false && r.candidate.value === true).length;
  const regressed = rows.filter(r => r.baseline.value === true && r.candidate.value === false).length;
  const both = rows.filter(r => r.baseline.value !== null && r.candidate.value !== null).length;
  return t("有 " + both + " 对能同时核对业务值，其中 " + improved + " 对改对，" + regressed + " 对改错。",
    "Comparable fields across " + both + " pairs · improved " + improved + " · regressed " + regressed,
    "可核對欄位值 " + both + " 對 · 改對 " + improved + " · 改錯 " + regressed,
    "필드 값 비교 가능 " + both + "쌍 · 개선 " + improved + " · 악화 " + regressed,
    "値を比較できるペア " + both + " · 改善 " + improved + " · 悪化 " + regressed);
}

function RowReview({ locale, rows, en }: { locale?: AppLocale; en: boolean; rows: Analysis["rows"] }) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const [id, setId] = useState("");
  const selected = rows.find(r => r.pair.id === id) ??
    rows.find(r => r.candidate.format && r.candidate.value === false) ??
    rows.find(r => r.candidate.strict !== r.baseline.strict) ?? rows[0];
  const { pair } = selected;
  return <details className="mt-3">
    <summary className="cursor-pointer font-medium text-cyan-200">{t("逐题核对格式和业务值", "Check format and field values by task", "逐題核對格式和業務值", "문제별 형식과 필드 값 확인", "問題別に書式とフィールド値を確認")}</summary>
    <label className="mt-3 block">
      {t("选择题目与轮次", "Task and round", "選擇題目與輪次", "문제와 회차 선택", "問題と回を選択")}
      <select className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 p-2"
        value={pair.id} onChange={e => setId(e.target.value)}>
        {rows.map(({ pair: p }, i) => <option key={p.id} value={p.id}>
          {i + 1}. {p.prompt.slice(0, 48)} · {t("第 " + p.round + " 轮", "Round " + p.round, "第 " + p.round + " 輪", p.round + "회차", "第 " + p.round + " 回")}{p.regressionId ? (t(" · 旧错", " · Prior failure", " · 舊錯", " · 이전 오답", " · 過去の誤答")) : p.holdout ? (t(" · 留出", " · Holdout", " · 留出", " · 검증", " · 検証用")) : ""}
        </option>)}
      </select>
    </label>
    <p dir="auto" className="my-2 whitespace-pre-wrap break-words">{pair.prompt}</p>
    <div className="grid gap-2 md:grid-cols-2">
      {(["baseline", "candidate"] as const).map(side => <div key={side} className="min-w-0 rounded-xl bg-slate-950 p-3">
        <div className="font-semibold">{side === "baseline" ? (t("当前", "Baseline", "當前", "현재", "現行")) : (t("候选", "Candidate", "候選", "후보", "候補"))}</div>
        <p className="my-2 break-words text-slate-300">{selected[side].strict === null
          ? t(selected[side].note, "Replay unavailable", "無法重算", "재계산 불가", "再計算不可")
          : selected[side].strict ? t(selected[side].note, "Replay passed", "重算通過", "재계산 통과", "再計算で合格")
          : selected[side].format ? t(selected[side].note, "Incorrect field value", "欄位值錯誤", "필드 값 오류", "フィールド値の誤り")
          : t(selected[side].note, "Invalid format or field type", "格式或欄位型別錯誤", "형식 또는 필드 유형 오류", "書式またはフィールド型の誤り")}</p>
        <pre dir="auto" className="max-h-48 overflow-y-auto whitespace-pre-wrap break-all text-xs">{pair[side]?.outputText || (t("没有保存原答", "No saved answer", "沒有儲存原答", "저장된 원본 답변 없음", "元の回答なし"))}</pre>
      </div>)}
    </div>
  </details>;
}

function Scene({ locale, input, pairs, isEnglish: en = false }: Props) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const result = useMemo(() => inspectLoraQuality(input, pairs), [input, pairs]);
  const { rows, choices, problems, template } = result;
  const identity = (label:string) => label === "基座" ? t(label, "Base", "基座", "기반 모델", "ベース") : label.includes("未知") ? t(label, "Unverified", "待核實", "미확인", "未確認") : label;
  const templateLabel = template === "一致" ? t(template, "matched", "一致", "일치", "一致")
    : template === "不一致" ? t(template, "different", "不一致", "불일치", "不一致")
    : t(template, "unknown", "未知", "미상", "不明");
  return <div className="min-w-0 border-t border-white/10 pt-3">
    <p className="font-medium"><bdi>{pairs[0].scenario}</bdi> · {identity(result.baseline)} → {identity(result.candidate)}</p>
    <p className={"mt-1 text-xs leading-5 " + (problems.length ? "text-amber-200" : "text-slate-300")}>
      {problems.length ? t("无法单独归因于 LoRA。", "LoRA attribution unavailable. ", "無法單獨歸因於 LoRA。", "LoRA만의 영향으로 판단할 수 없습니다. ", "LoRA 単独の影響は特定できません。") + problems.map(issue=>explanation(issue,en, locale)).join(" · ") :
        t("基座引用、量化、运行环境与适配器挂载已核对", "Base reference, quantization, runtime and adapter checked", "基座引用、量化、執行環境與適配器掛載已核對", "기반 모델 참조, 양자화, 실행 환경과 어댑터 적용 확인", "ベース参照、量子化、実行環境とアダプター適用を確認済み")} · {t("模板文件", "Template file", "模板檔案", "템플릿 파일", "テンプレートファイル")} {templateLabel}
      {" · "}{t("基座引用摘要不能证明完整权重相同。", "Reference hashes cannot verify full model weights.", "基座引用摘要不能證明完整權重相同。", "참조 해시만으로 전체 가중치가 같다고 입증할 수 없습니다.", "ベース参照のハッシュだけでは重み全体の一致は確認できません。")}
    </p>
    {choices.planned > 0 && <section className="mt-3 space-y-2">
      <p className="font-medium">{t("公开选择题的质量变化", "Public multiple-choice changes", "公開選擇題的品質變化", "공개 선택형 문제의 품질 변화", "公開選択問題の品質変化")}</p>
      {choices.languages.map(group => <p key={group.shardId} className="break-words text-xs tabular-nums">
        <bdi>{group.shardId}</bdi> · {t("计划", "Planned", "計劃", "계획", "予定")} {group.planned}
        {" · "}{t("改对", "Fixed", "改對", "개선", "正解に改善")} {group.improved}
        {" · "}<span className={group.regressed ? "text-rose-300" : ""}>{t("改错", "Regressed", "改錯", "악화", "不正解に悪化")} {group.regressed}</span>
        {" · "}{t("都通过", "Both passed", "都通過", "모두 통과", "両方合格")} {group.bothPassed}
        {" · "}{t("都失败", "Both failed", "都失敗", "모두 실패", "両方失敗")} {group.bothFailed}
        {" · "}{t("待核实", "Unverified", "待覈實", "확인 필요", "要確認")} {group.unknown}
      </p>)}
      <p className="text-xs text-slate-300">
        {t("可核对的材料", "Verified source groups", "可核對的材料", "확인 가능한 자료", "確認できる資料")} {choices.sources} · {t("旧错另计", "Prior failures excluded", "舊錯另計", "이전 오답 별도", "過去の誤答は別集計")} {choices.regressions}
        {" · "}{t("未匹配题库", "Unmatched", "未匹配題庫", "문제 은행 불일치", "問題集と不一致")} {choices.unassigned}
      </p>
      <p className="text-xs text-amber-200">{t("只描述这批答卷的差异。多种译本和重复轮次共用来源。请用未参与训练与选优的个人任务确认 LoRA 收益。", "Descriptive only. Translations and repeats share a source. Confirm LoRA gains with private tasks held out from training and selection.", "只描述這批答卷的差異。多種譯本和重復輪次共用來源。請用未參與訓練與選優的個人任務確認 LoRA 收益。", "이번 답변의 차이만 나타냅니다. 번역본과 반복 회차는 같은 출처입니다. 학습과 선택에 사용하지 않은 개인 문제로 LoRA 효과를 확인하세요.", "今回の回答の差だけを示します。翻訳と繰り返しは同じ出典です。学習と選定に使っていない個人問題で LoRA の効果を確認してください。")}</p>
    </section>}
    {rows.length ? <>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
          <thead className="text-slate-400"><tr>
            {[
              ["配置", "JSON 可解析", "类型正确", "格式合格", "业务值正确", "业务值未知", "复算通过", "复算待核实"],
              ["Configuration", "Valid JSON", "Type", "Format", "Value", "Unknown value", "Replay pass", "Unverified replay"],
              ["設定", "JSON 可解析", "型別正確", "格式合格", "欄位值正確", "欄位值未知", "重算通過", "重算待核實"],
              ["설정", "유효한 JSON", "유형", "형식", "값", "알 수 없는 값", "재계산 통과", "재계산 미확인"],
              ["設定", "有効な JSON", "型", "書式", "値", "不明な値", "再計算合格", "再計算未確認"],
            ][reportIndex(locale, en)].map(col =>
              <th key={col} className="px-2 py-1 font-normal first:text-left">{col}</th>)}
          </tr></thead>
          <tbody>{(["baseline", "candidate"] as const).map(side => {
            const n = side === "baseline" ? result.baselineCounts : result.candidateCounts;
            return <tr key={side} className="border-t border-white/10">
              <th scope="row" className="px-2 py-2 text-left">{side === "baseline" ? (t("当前", "Baseline", "當前", "현재", "現行")) : (t("候选", "Candidate", "候選", "후보", "候補"))}</th>
              {[rows.filter(r => r[side].parse).length, rows.filter(r => r[side].types).length, n.format, n.value, n.unknownValue, n.strict, n.unknownStrict].map((v, i) =>
                <td key={i} className={"px-2 py-2 " + ((i === 4 || i === 6) && v ? "text-amber-200" : "")}>{v} / {rows.length}</td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>
      <p className="mt-2 text-sm text-cyan-100">{reason(result, en, locale)}</p>
      <p className="mt-1 text-xs leading-5 text-slate-400">
        {t("JSON 来源", "JSON sources", "JSON 來源", "JSON 출처", "JSON 出典")} {result.sources} · {t("计划配对", "Planned pairs", "計畫配對", "계획된 쌍", "予定ペア")} {rows.length} · {t("留出来源", "Holdout sources", "保留來源", "검증 출처", "検証出典")} {result.holdoutSources} · {t("旧错配对", "Prior failure pairs", "舊錯配對", "이전 오답 쌍", "過去の誤答ペア")} {result.regressions}
        {" · "}{t("留出标记不能证明来源未参与训练或检查点选择。格式检查 JSON 结构和类型，业务值按预期值或金额容差核对。复算要求原答完整且与原判一致。待核实项保留在分母中，不计通过。",
          "Holdout tags do not establish independence from training or checkpoint selection. Format covers structure and types. Value checks use expected values or amount tolerances. Replay requires complete answers and matching grades. Unverified pairs stay in the denominator.",
          "保留標記無法證明來源未參與訓練或檢查點選擇。格式檢查 JSON 結構與型別，欄位依預期值或金額容差核對。重算要求原答完整且與原判一致。待核實項保留在分母中，不計通過。",
          "검증 표시만으로 학습이나 체크포인트 선택과 독립적임을 알 수 없습니다. 형식은 구조와 유형을, 값은 예상 값이나 금액 허용 오차를 확인합니다. 재계산에는 전체 답변과 일치하는 판정이 필요합니다. 미확인 쌍은 분모에 남습니다.",
          "検証用の印だけでは学習やチェックポイント選択からの独立性は分かりません。書式では構造と型を、値は期待値や金額の許容差で確認します。再計算には完全な回答と元の判定との一致が必要です。未確認のペアは分母に残します。")}
      </p>
      <RowReview locale={locale} en={en} rows={rows} />
    </> : !choices.planned && <p className="mt-2 text-slate-300">{t("此场景只有偏好题，按盲评结果判断。", "Only subjective tasks here. Use the blind review.", "此場景只有偏好題，按盲評結果判斷。", "이 시나리오는 선호 문제만 있어 익명 평가로 판단합니다.", "好みの問題だけの場面です。匿名評価で判断します。")}</p>}
  </div>;
}

export function LoraQualityPanel({ locale, input, pairs, isEnglish: en = false }: Props) {
  const t = interfaceText(locale ?? (en ? "en" : "zh-CN"));
  const groups = useMemo(() => {
    const scenes = new Map<string, UpgradePair[]>();
    for (const pair of pairs) {
      if (!scenes.has(pair.scenario)) scenes.set(pair.scenario, []);
      scenes.get(pair.scenario)!.push(pair);
    }
    return scenes;
  }, [pairs]);
  if (input.changeKind !== "lora" || !groups.size) return null;
  return <section aria-label={t("LoRA 质量归因", "LoRA attribution", "LoRA 品質歸因", "LoRA 효과 분석", "LoRA の効果分析")} className="my-3 space-y-3 rounded-2xl border border-cyan-300/20 bg-slate-950/40 p-4 text-sm text-slate-100 sm:p-5">
    <h4 className="text-lg font-semibold">{t("LoRA 质量归因", "LoRA attribution", "LoRA 品質歸因", "LoRA 효과 분석", "LoRA の効果分析")}</h4>
    {[...groups].map(([name, group]) => <Scene locale={locale} isEnglish={en} key={name} input={input} pairs={group} />)}
    <Link className="inline-block text-cyan-200 underline" href="/fine-tune#lora-retest">{t("用独立材料和 3 个种子复测 LoRA，检查开销与卸载结果", "Retest LoRA with independent material and 3 seeds. Check overhead and unloading.", "用獨立材料和 3 個種子復測 LoRA，檢查開銷與卸載結果", "독립 자료와 시드 3개로 LoRA를 재평가하고 오버헤드와 해제 결과 확인", "独立資料と3つのシードで LoRA を再評価し、負荷と解除結果を確認")}</Link>
  </section>;
}
