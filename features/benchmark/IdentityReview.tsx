import React, { useMemo, useState } from "react";
import { interfaceText } from "@/components/layout/workspace-routes";
import {
  identityReview,
  filterIdentity,
  observedFields,
  type IdentityView,
  type ObservedField,
  type IdentityRow,
} from "./identity-review";
import { sides, type UpgradeSide } from "./upgrade-accounting";
import type { UpgradeReportInput } from "./upgrade-report";
import { CountPreview, ResultList, type ReviewProps } from "./ArchiveReviewControls";
import styles from "./AnswerContract.module.css";

type Copy = [string, string, string, string, string];
const filters: Record<IdentityView, Copy> = {
  all: ["全部题次", "All rounds", "全部題次", "모든 회차", "全件"],
  affected: [
    "有差异或绑定不明",
    "Differences or unbound",
    "有差異或綁定不明",
    "차이 또는 연결 미확인",
    "差異または紐付け不明",
  ],
  mixed: ["身份字段混用", "Mixed identities", "身分欄位混用", "모델 정보 혼재", "識別情報の混在"],
  sameName: [
    "同名不同版本",
    "Same name, multiple revisions",
    "同名不同版本",
    "동일 이름의 다른 버전",
    "同名で複数の版",
  ],
  conflict: ["声明冲突", "Declaration mismatch", "宣告衝突", "선언 불일치", "宣言と不一致"],
  conditions: ["运行条件变化", "Conditions differ", "執行條件變化", "실행 조건 차이", "実行条件に差異"],
  unbound: ["配置绑定不明", "Unbound configuration", "設定綁定不明", "설정 연결 미확인", "設定の紐付け不明"],
  uncovered: ["身份记录不全", "Incomplete identity", "身分記錄不全", "모델 정보 불완전", "識別情報が不足"],
  none: ["无身份记录", "No identity data", "無身分記錄", "모델 정보 없음", "識別情報なし"],
  partial: ["部分字段缺失", "Partial identity", "部分欄位缺失", "일부 정보 누락", "一部の情報が不足"],
  reused: ["复用存档", "Reused", "沿用存檔", "기록 재사용", "再利用"],
};
const labels: Record<ObservedField, Copy> = {
  model: ["实际型号", "Model", "實際型號", "모델", "モデル"],
  revision: ["制品版本", "Revision", "製品版本", "버전", "リビジョン"],
  quantization: ["量化", "Quantization", "量化", "양자화", "量子化"],
  context: ["上下文", "Context", "上下文", "문맥", "コンテキスト"],
  thinking: ["思考模式", "Thinking mode", "思考模式", "추론 모드", "思考モード"],
  budget: ["输出上限", "Output limit", "輸出上限", "출력 한도", "出力上限"],
};
export default function IdentityReview({
  items,
  locale,
  inspect,
  input,
}: ReviewProps & { input: UpgradeReportInput }) {
  const t = interfaceText(locale);
  const [side, setSide] = useState<UpgradeSide | "either">("either");
  const [view, setView] = useState<IdentityView>("all");
  const { rows, counts } = useMemo(() => identityReview(items, input), [items, input]);
  const matches = useMemo(() => filterIdentity(rows, side, view), [rows, side, view]);
  const names = {
    baseline: t("A 当前", "A Baseline", "A 目前", "A 현재", "A 現行"),
    candidate: t("B 候选", "B Candidate", "B 候選", "B 후보", "B 候補"),
  };
  function details(record: IdentityRow[UpgradeSide]) {
    const fieldList = (fields: ObservedField[]) => fields.map((f) => t(...labels[f])).join(" / ");
    const parts: string[] = [];
    if (record.issues.unbound) parts.push(t(...filters.unbound));
    if (record.issues.sameName) parts.push(t(...filters.sameName));
    if (record.mixed.length) parts.push(t(...filters.mixed) + " · " + fieldList(record.mixed));
    if (record.conflicts.length) parts.push(t(...filters.conflict) + " · " + fieldList(record.conflicts));
    if (record.varying.length) parts.push(t(...filters.conditions) + " · " + fieldList(record.varying));
    if (record.issues.none) parts.push(t(...filters.none));
    else if (record.missing.length)
      parts.push(t("缺少", "Missing", "缺少", "누락", "不足") + " · " + fieldList(record.missing));
    if (!parts.length)
      parts.push(
        t(
          "已记录字段未见差异",
          "No observed difference",
          "已記錄欄位未見差異",
          "기록된 차이 없음",
          "記録上の差異なし",
        ),
      );
    if (record.issues.reused) parts.push(t(...filters.reused));
    return parts.join(" · ");
  }
  return (
    <div className={styles.body} data-identity-review>
      <p>
        {t(
          "按目标分别核对型号、版本和量化。混用标出涉及的全部题次。记录一致也无法证明权重相同。",
          "Checks model, revision and quantization per target. Mixed values flag all affected rounds. Agreement cannot prove identical weights.",
          "按目標分別核對型號、版本和量化。混用標出涉及的所有題次。記錄一致也無法證明權重相同。",
          "대상별 모델, 버전, 양자화를 확인합니다. 혼재된 모든 회차를 표시합니다. 기록이 같아도 가중치가 같다는 보장은 없습니다.",
          "対象別にモデル、版、量子化を確認します。混在する全件を表示します。記録が一致しても同一の重みとは限りません。",
        )}
      </p>
      <div className={styles.cards}>
        {sides.map((target) => {
          const summary = counts[target];
          return (
            <div className={styles.card} key={target}>
              <div className={styles.flex}>
                <strong>{names[target]}</strong>
                <b>
                  {summary.complete} / {counts.total}
                </b>
              </div>
              <p>
                {t(
                  "三项齐全 / 题次",
                  "All three fields / rounds",
                  "三項齊全 / 題次",
                  "세 항목 기록 / 전체",
                  "3 項目あり / 全件",
                )}
              </p>
              <div className={styles.flex}>
                {(["mixed", "sameName", "conflict", "conditions", "none", "partial", "unbound"] as const).map(
                  (key) => (
                    <span key={key}>
                      {t(...filters[key])} · {summary.flags[key]}
                    </span>
                  ),
                )}
              </div>
              <div className={styles.row}>
                <strong>
                  {t(
                    "记录数 / 不同值数",
                    "Recorded / distinct",
                    "記錄數 / 不同值數",
                    "기록 수 / 고유값 수",
                    "記録数 / 値の種類",
                  )}
                </strong>
                {observedFields.map((key) => (
                  <div key={key} className={styles.flex}>
                    <span>{t(...labels[key])}</span>
                    <span>
                      {summary.covered[key]} / {summary.unique[key]}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <p>
        {t(
          "声明冲突核对计划、请求和实测中已有的值。各项可能重叠。",
          "Mismatches compare available plan, request and runtime values. Counts may overlap.",
          "宣告衝突核對計畫、請求與實測中已有的值。各項可能重疊。",
          "계획, 요청, 실행에 기록된 값을 비교합니다. 항목별 집계는 중복될 수 있습니다.",
          "計画、要求、実測の記録値を比較します。項目間で重複があります。",
        )}
      </p>
      <div className={styles.filters}>
        <label>
          {t("目标", "Target", "目標", "대상", "対象")}
          <select data-identity-target value={side} onChange={(e) => setSide(e.target.value as typeof side)}>
            <option value="either">{t("任一侧", "Either side", "任一側", "양쪽 모두", "どちらか")}</option>
            {sides.map((key) => (
              <option key={key} value={key}>
                {names[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("复查条件", "Review filter", "複查條件", "검토 필터", "確認条件")}
          <select data-identity-view value={view} onChange={(e) => setView(e.target.value as IdentityView)}>
            {(Object.keys(filters) as IdentityView[]).map((key) => (
              <option key={key} value={key}>
                {t(...filters[key])}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ResultList
        key={side + view}
        locale={locale}
        rows={matches}
        inspect={inspect}
        title={() => null}
        body={(row) =>
          sides.map((target) => (
            <span key={target}>
              <b>{names[target]}</b> · {details(row[target])}
            </span>
          ))
        }
      />
      <CountPreview locale={locale} kind="identity" counts={counts} />
    </div>
  );
}
