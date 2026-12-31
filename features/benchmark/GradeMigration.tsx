"use client";

import { useMemo, useState } from "react";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { interfaceText } from "@/components/layout/workspace-routes";
import type { AppLocale } from "@/lib/i18n";
import { CountPreview } from "./ArchiveReviewControls";
import { gradeImpacts, gradeScopes, gradeSummary, hasGradeMigration, type GradeScope } from "./grade-migration";
import type { UpgradePair, UpgradeReportInput } from "./upgrade-report";
import styles from "./AnswerContract.module.css";

type Props = {
  input: UpgradeReportInput;
  pairs: UpgradePair[];
  inspect: (id: string) => void;
  locale: AppLocale;
};

export function GradeMigration(props: Props) {
  const [open, setOpen] = useState(false);
  const t = interfaceText(props.locale);
  if (!hasGradeMigration(props.input)) return null;
  return (
    <details className="analysis-pane mb-4" data-grade-impact
      onToggle={e => { if (e.target === e.currentTarget) setOpen(e.currentTarget.open); }}>
      <summary className="cursor-pointer">
        <span className="analysis-title"><StudioIcon name="activity" />
          {t("旧答重判", "Recheck archived grades", "舊答重判", "저장 답변 재채점", "保存した回答の再採点")}
        </span>
      </summary>
      {open && <ImpactResults {...props} />}
    </details>
  );
}

function ImpactResults({ input, pairs, inspect, locale }: Props) {
  const t = interfaceText(locale);
  const rows = useMemo(() => gradeImpacts(input, pairs), [input, pairs]);
  const stats = useMemo(() => gradeSummary(rows), [rows]);
  const [scope, setScope] = useState<GradeScope>("all");
  const [position, setPosition] = useState(0);
  const matches = scope === "all" ? rows : rows.filter(row => row[scope]);
  const index = Math.min(position, matches.length - 1);
  const item = matches[index];
  const names = [
    t("当前模型", "Baseline", "目前模型", "기존 모델", "現行モデル"),
    t("候选模型", "Candidate", "候選模型", "후보 모델", "候補モデル"),
  ];
  const filters = {
    flipped: t("改判", "Result changed", "改判", "판정 변경", "判定の変化"),
    fieldsOnly: t("仅字段变化", "Fields only", "僅欄位變化", "필드만 변경", "項目のみ変化"),
    pending: t("待核", "Unverified", "待核", "미확인", "要確認"),
    shift: t("两侧优劣变化", "Relative result changed", "雙方優劣變化", "상대 결과 변경", "優劣の変化"),
    all: t("全部题轮", "All rounds", "所有題輪", "전체 회차", "全問・全回"),
  };
  const issues = {
    plan: t("找不到一致的冻结题目和规则。请核对原计划。", "Task or rule mismatch. Check the frozen plan.", "找不到一致的凍結題目和規則。請核對原計畫。", "문제나 규칙이 다릅니다. 확정 계획을 확인하세요.", "問題か規則が一致しません。確定した計画を確認してください。"),
    identity: t("运行配置无法确认。请核对模型和上下文。", "Check the model and context against the original settings.", "執行設定無法確認。請核對模型和上下文。", "모델과 문맥이 기존 설정과 일치하는지 확인하세요.", "モデルとコンテキストを元の設定と照合してください。"),
    answer: t("需要本轮唯一、完整的答卷。请检查中断和重复记录。", "One complete answer required. Check interruptions or duplicates.", "需要本輪唯一、完整的答卷。請檢查中斷和重複紀錄。", "완전한 답변 한 개가 필요합니다. 중단 및 중복을 확인하세요.", "完全な回答が1件必要です。中断や重複をご確認ください。"),
    conflict: t("原判无法复原。请核对原始文件和字段检查。", "Saved grade could not be reproduced. Check the original file and field checks.", "原判無法復原。請核對原始檔案和欄位檢查。", "기존 판정을 재현할 수 없습니다. 원본과 필드 검사를 확인하세요.", "元の判定を再現できません。元ファイルと項目の検査を確認してください。"),
    version: t("请检查题号和判分版本。仅支持已计分的 1.1 和 1.2。", "Check task ID and scorer. Only scored 1.1 and 1.2 records are supported.", "請檢查題號和判分版本。僅支援已計分的 1.1 和 1.2。", "문제 ID와 채점기를 확인하세요. 채점된 1.1 및 1.2만 지원합니다.", "問題 ID と採点版を確認してください。採点済みの 1.1 と 1.2 のみ対応します。"),
    manual: t("请人工核对长整数，编号建议按字符串比较。", "Review long integers manually. Compare IDs as strings.", "請人工核對長整數，編號建議按字串比較。", "긴 정수는 직접 확인하세요. ID는 문자열로 비교하세요.", "長い整数は手動で確認し、ID は文字列として比較してください。"),
  };
  const label = (passed: boolean) => passed
    ? t("通过", "Pass", "通過", "통과", "合格")
    : t("未通过", "Fail", "未通過", "실패", "不合格");
  const critical = t("必过题", "Required", "必過題", "필수 문제", "必須問題");
  const totals = { all: stats.pairs, flipped: stats.flips, fieldsOnly: stats.fieldsOnly, pending: stats.pending, shift: stats.shifts };
  return <div className={styles.body} data-grade-results>
    <p>{t(
      "用原答核对 JSON 1.1 → 1.2 的数字精度变化。只在本机重判，不调用模型或改写原结论。",
      "Check numeric precision changes in JSON 1.1 → 1.2 on saved answers. Local only. No model calls or changes to the verdict.",
      "用原答核對 JSON 1.1 → 1.2 的數字精度變化。只在本機重判，不呼叫模型或改寫原結論。",
      "저장 답변에서 JSON 1.1 → 1.2의 숫자 정밀도 차이를 확인합니다. 로컬에서만 재채점하며 모델 호출이나 기존 결론 변경은 없습니다.",
      "保存した回答で JSON 1.1 → 1.2 の数値精度の違いを確認します。ローカルで再採点し、モデルの呼び出しや結論の変更は行いません。",
    )}</p>
    <div className={styles.cards}>
      {[stats.baseline, stats.candidate].map((side, i) => <div className={styles.card} key={i}>
        <div className={styles.flex}><strong>{names[i]}</strong>
          <span>{t("已核", "Verified", "已核", "확인", "確認済み")} {side.verified}/{stats.pairs}</span>
        </div>
        {t("通过数", "Passes", "通過數", "통과 수", "合格数")}{" "}
        <b>{side.verified ? side.originalPassed + " → " + side.replayPassed : "—"}</b>
        <p className="analysis-note">{t("其中原判为 1.2", "Already on 1.2", "其中原判為 1.2", "기존 버전이 1.2", "元が 1.2")} · {side.current}</p>
      </div>)}
    </div>
    <div className={styles.flex}>
      <span className="analysis-badge" data-tone={stats.criticalFlips ? "warn" : undefined}>{critical} · {filters.flipped} {stats.criticalFlips}</span>
      <span>{filters.pending} {stats.pending}</span>
      <span>{filters.shift} {stats.shifts}</span>
    </div>
    <p className="analysis-note">{t(
      "通过数只统计各侧已核实的答卷。双侧都核实后才比较优劣。原答若被转存时舍入，无法恢复精度。",
      "Pass counts use verified answers per side. Relative results require both sides. Precision lost in transit cannot be restored.",
      "通過數只統計各側已核實的答卷。雙側都核實後才比較優劣。轉存時捨入的原答無法恢復精度。",
      "통과 수는 각 모델의 확인된 답변만 집계하며 양쪽 모두 확인돼야 비교합니다. 저장 시 반올림된 값은 복원할 수 없습니다.",
      "合格数はモデルごとに確認済みの回答のみ集計し、双方を確認できた場合のみ比較します。保存時の丸めは復元できません。",
    )}</p>
    <label>
      {t("筛选题轮", "Filter rounds", "篩選題輪", "회차 필터", "回の絞り込み")}
      <select value={scope} onChange={e => { setPosition(0); setScope(e.target.value as GradeScope); }}>
        {gradeScopes.map(key => <option key={key} value={key}>{filters[key]} · {totals[key]}</option>)}
      </select>
    </label>
    <div className={styles.flex}>
      <button className="analysis-action" data-grade-prev type="button" disabled={index <= 0} onClick={() => setPosition(index - 1)}>
        {t("上一题", "Previous", "上一題", "이전", "前へ")}
      </button>
      <span role="status" aria-atomic="true">{index + 1} / {matches.length}
        {item && <> · #{item.task} · {t("轮次", "Round", "輪次", "회차", "回")} {item.round}</>}
        {!item && <> · {t("无匹配题轮", "No matching rounds", "無符合題輪", "일치하는 회차 없음", "該当する回がありません")}</>}
      </span>
      <button className="analysis-action" data-grade-next type="button" disabled={index >= matches.length - 1} onClick={() => setPosition(index + 1)}>
        {t("下一题", "Next", "下一題", "다음", "次へ")}
      </button>
    </div>
    {item && <div className={styles.row} key={scope + item.id} data-grade-row>
      <div className={styles.flex}>
        {item.critical && <strong>{critical}</strong>}
        {gradeScopes.map(name => name !== "all" && item[name] && <span className="analysis-badge" key={name}>{filters[name]}</span>)}
      </div>
      {item.incomparable && <p data-grade-incomparable>{t(
        "两侧运行条件不同或对照依据不足。仅核对单侧判分，请查看原报告中的配置差异。",
        "Settings differ or comparison evidence is missing. Check each side separately and review the run settings.",
        "兩側執行條件不同或對照依據不足。僅核對單側判分，請查看原報告中的設定差異。",
        "실행 조건이 다르거나 비교 근거가 부족합니다. 각 판정을 따로 검토하고 실행 설정을 확인하세요.",
        "実行条件の差異または比較資料の不足があります。各判定を個別に確認し、元の設定を見直してください。",
      )}</p>}
      <div className={styles.cards}>
        {item.grades.map((grade, i) => <div className={styles.card} key={i} data-grade-side={grade.issue ?? "verified"}>
          <strong>{names[i]}</strong>
          {grade.issue ? <p>{issues[grade.issue]}</p> : <>
            <p>{grade.version} {label(grade.original)} → {stats.current} {label(grade.replay)}</p>
            {grade.changes.map((change, n) => <div className={styles.row} key={n}>
              <span>{change.amount ? t("金额容差", "Amount tolerance", "金額容差", "금액 허용 오차", "金額の許容差")
                : t("精确值", "Exact value", "精確值", "정확한 값", "厳密一致")}</span>
              <code dir="auto">{change.path}</code>
              <details data-grade-values><summary className="cursor-pointer">{t("查看数值预览", "Show value previews", "查看數值預覽", "값 미리 보기", "値のプレビュー")}</summary>
                <p>{t("原判", "Original", "原判", "기존", "元の判定")} · <bdi>{change.before}</bdi></p>
                <p>{t("重判", "Recheck", "重判", "재채점", "再採点")} · <bdi>{change.after}</bdi></p>
                <p>{t("期望", "Expected", "預期", "기대값", "期待値")} · <bdi>{change.expected}</bdi></p>
              </details>
            </div>)}
          </>}
        </div>)}
      </div>
      <div className={styles.flex}>
        <button className="analysis-action" type="button" data-grade-jump onClick={() => inspect(item.id)}>
          {t("定位原答", "Open original answers", "定位原答", "원본 답변 보기", "元の回答を確認")} #{item.task}
        </button>
      </div>
    </div>}
    <CountPreview locale={locale} kind="grade-impact" counts={stats} />
  </div>;
}
