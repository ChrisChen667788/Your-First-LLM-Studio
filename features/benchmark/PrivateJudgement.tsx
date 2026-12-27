"use client";

import { useId, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { StoredBenchmarkLog } from "@/lib/agent/log-store";
import { DeviceCountExport } from "./DeviceCountExport";
import type { UpgradePack, UpgradePlan } from "./upgrade-planner";
import type { UpgradeSession } from "./upgrade-session";
import {
  judgementChanges,
  judgementCounts,
  judgementPairs,
  judgementProblem,
  pilotCalls,
  ruleProblem,
  type JudgementMark,
  type JudgementRule,
} from "./private-judgement";
import css from "./DeviceInsight.module.css";
import styles from "./PrivateJudgement.module.css";

function useLabels() {
  const t = useInterfaceText();
  return {
    t,
    title: t(
      "私题试评",
      "Private pilot",
      "私題試評",
      "개인 문제 예비 평가",
      "個人問題の試行",
    ),
    question: t("题目", "Task", "題目", "문제", "問題"),
    criterion: t(
      "成功条件",
      "Success criterion",
      "成功條件",
      "성공 조건",
      "成功条件",
    ),
    required: t(
      "必须包含的短语",
      "Required phrase",
      "必須包含的短語",
      "필수 문구",
      "必須の語句",
    ),
    forbidden: t(
      "禁止出现的短语",
      "Forbidden phrase",
      "禁止出現的短語",
      "금지 문구",
      "禁止する語句",
    ),
    blind: t(
      "匿名看答案",
      "Review blind",
      "匿名檢視答案",
      "익명 답변 검토",
      "匿名で回答を確認",
    ),
    selection: t(
      "请移除题单中已不存在的试题，或重新选择。",
      "Remove missing tasks or choose again.",
      "請移除題單中已不存在的試題，或重新選擇。",
      "없어진 문제를 삭제하거나 다시 선택하세요.",
      "削除された問題を外すか、選び直してください。",
    ),
    privacy: t(
      "请去掉凭据、个人信息或无效字符。",
      "Remove credentials, personal data or invalid characters.",
      "請移除憑證、個人資料或無效字元。",
      "인증 정보, 개인정보 또는 잘못된 문자를 삭제하세요.",
      "認証情報、個人情報、無効な文字を削除してください。",
    ),
    missing: t(
      "请先说明什么样的答案算通过。",
      "Describe what a passing answer looks like.",
      "請先說明什麼樣的答案算通過。",
      "통과할 답변의 조건을 먼저 적어 주세요.",
      "合格とする回答の条件を入力してください。",
    ),
    conflict: t(
      "必含短语中有禁用内容，请修改。",
      "The required phrase contains forbidden text.",
      "必含短語中有禁用內容，請修改。",
      "필수 문구에 금지 문구가 포함되어 있습니다.",
      "必須の語句に禁止する語句が含まれています。",
    ),
  };
}

export function JudgementSetup({
  pack,
  prior,
  rules,
  onChange,
}: {
  pack: UpgradePack;
  prior?: UpgradePlan;
  rules: JudgementRule[];
  onChange: (next: JudgementRule[]) => void;
}) {
  const l = useLabels(),
    { t } = l;
  const id = useId();
  const [undo, setUndo] = useState<{
    before: JudgementRule[];
    after: JudgementRule[];
  }>();
  const selected = new Set(rules.map((r) => r.caseId));
  const counts = judgementChanges(prior, pack, rules);
  const problem = rules.length ? judgementProblem(rules, pack) : null;
  const revise = (next: JudgementRule[]) => {
    setUndo({ before: rules, after: next });
    onChange(next);
  };
  const patch = (i: number, changes: Partial<JudgementRule>) =>
    onChange(rules.map((r, j) => (i === j ? { ...r, ...changes } : r)));
  const picker = useRef<HTMLSelectElement>(null);
  const capacity = pack.cases.filter(
    (c) => !c.choiceRule && !selected.has(c.caseId),
  ).length;
  return (
    <details
      data-judgement-setup=""
      className={`analysis-pane ${css.pane} ${styles.pane}`}
    >
      <summary>
        {l.title} · {rules.length} / 3{" "}
        {problem &&
          " · " +
            t("待修正", "Needs attention", "待修正", "수정 필요", "要修正")}
      </summary>
      <p>
        {t(
          "可选 1–3 题。先写成功条件，再匿名看答案。试过的整组材料只用于开发，试评结果不计入正式成绩。",
          "Pick 1–3 tasks. Define success before reviewing blind. Their source groups stay in development. Pilot ratings do not affect scores.",
          "可選 1–3 題。先寫成功條件，再匿名檢視答案。試過的整組材料只用於開發，試評結果不計入正式成績。",
          "1~3개를 선택하고 성공 조건을 정한 뒤 익명으로 검토하세요. 같은 출처는 개발용으로만 쓰며 본 점수에 반영하지 않습니다.",
          "1～3 問を選び、成功条件を書いて匿名で確認します。同じ資料の問題は開発専用になり、試行結果は本評価に含めません。",
        )}
      </p>
      <div className={css.box}>
        <label>
          {t(
            "添加试题",
            "Add a pilot task",
            "新增試題",
            "문제 추가",
            "問題を追加",
          )}
          <select
            ref={picker}
            value=""
            disabled={rules.length === 3 || !capacity}
            onChange={(e) => {
              if (!e.target.value) return;
              const index = Number(e.target.value) - 1,
                task = pack.cases[index];
              if (
                !task ||
                task.choiceRule ||
                selected.has(task.caseId) ||
                rules.length >= 3
              )
                return;
              revise([
                ...rules,
                {
                  caseId: task.caseId,
                  criterion: "",
                  required: "",
                  forbidden: "",
                },
              ]);
              requestAnimationFrame(() =>
                document.getElementById(id + "-rule-" + rules.length)?.focus(),
              );
            }}
          >
            <option value="">
              {t(
                "按题号选择",
                "Choose by number",
                "按題號選擇",
                "번호로 선택",
                "番号で選択",
              )}
            </option>
            {pack.cases.map(
              (c, i) =>
                !c.choiceRule &&
                !selected.has(c.caseId) && (
                  <option key={c.caseId} value={i + 1}>
                    {l.question} {i + 1}
                  </option>
                ),
            )}
          </select>
        </label>
      </div>
      {rules.map((rule, i) => {
        const index = pack.cases.findIndex(
          (c) => c.caseId === rule.caseId && !c.choiceRule,
        );
        const task = pack.cases[index];
        const error = task ? ruleProblem(rule) : "selection";
        const messageId = id + "-error-" + i;
        return (
          <fieldset className={css.row} key={rule.caseId}>
            <legend>
              {l.question} {index >= 0 ? index + 1 : "—"}
            </legend>
            {task && (
              <>
                <p dir="auto" className={styles.body}>
                  {task.prompt}
                </p>
                <label>
                  {l.criterion}
                  <textarea
                    id={id + "-rule-" + i}
                    required
                    rows={2}
                    maxLength={600}
                    dir="auto"
                    value={rule.criterion}
                    aria-invalid={error === "criterion" || error === "privacy"}
                    aria-describedby={error ? messageId : undefined}
                    onChange={(e) => patch(i, { criterion: e.target.value })}
                  />
                </label>
                <div className={css.box}>
                  {(["required", "forbidden"] as const).map((k) => (
                    <label key={k}>
                      {l[k]} · {t("可选", "optional", "選填", "선택", "任意")}
                      <input
                        dir="auto"
                        maxLength={120}
                        value={rule[k]}
                        aria-invalid={error === "conflict"}
                        aria-describedby={error ? messageId : undefined}
                        onChange={(e) => patch(i, { [k]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
            <div className={css.flex}>
              <button
                type="button"
                className="analysis-action"
                onClick={() => {
                  revise(rules.filter((_, j) => j !== i));
                  requestAnimationFrame(() => picker.current?.focus());
                }}
              >
                {t(
                  "移除试题",
                  "Remove task",
                  "移除試題",
                  "문제 삭제",
                  "問題を外す",
                )}{" "}
                {index >= 0 ? index + 1 : ""}
              </button>
              {error && (
                <p role="status" id={messageId}>
                  <strong>
                    {error === "criterion" ? l.missing : l[error]}
                  </strong>
                </p>
              )}
            </div>
          </fieldset>
        );
      })}
      {undo && undo.after === rules && (
        <button
          type="button"
          className="analysis-action"
          onClick={() => {
            onChange(undo.before);
            setUndo(undefined);
            requestAnimationFrame(() => picker.current?.focus());
          }}
        >
          {t(
            "撤销选题变更",
            "Undo selection change",
            "復原選題變更",
            "문제 선택 실행 취소",
            "選択を元に戻す",
          )}
        </button>
      )}
      {!!rules.length && (
        <p>
          {t(
            "判据随题单冻结，仅供人评。短语检查只识别字面冲突。",
            "Criteria freeze with the plan for human review. Phrase checks only detect literal conflicts.",
            "判據隨題單凍結，僅供人評。短語檢查只辨識字面衝突。",
            "기준은 계획과 함께 고정되며 사람이 평가합니다. 문구의 직접적인 충돌만 검사합니다.",
            "基準は計画とともに固定し、人が判定します。語句の矛盾は文字列のみ確認します。",
          )}
        </p>
      )}
      {!!(rules.length || prior?.input.judgement) && (
        <div className={css.row}>
          <p role="status">
            {t("新增", "Added", "新增", "추가", "追加")} {counts.added} ·{" "}
            {t("修改", "Changed", "修改", "변경", "変更")} {counts.changed} ·{" "}
            {t("移除", "Removed", "移除", "삭제", "削除")} {counts.removed} ·{" "}
            {t("沿用", "Unchanged", "沿用", "유지", "継続")} {counts.unchanged}
          </p>
          {prior && !!(counts.changed || counts.added || counts.removed) && (
            <p>
              {t(
                "题目或判据有变化。旧评语不沿用，保留的试题需重测。",
                "Tasks or criteria changed. Previous ratings are cleared. Run the remaining pilot tasks again.",
                "題目或判據有變化。舊評語不沿用，保留的試題需重測。",
                "문제 또는 기준이 변경되었습니다. 이전 평가를 사용하지 않고 남은 문제를 다시 실행합니다.",
                "問題または条件が変わりました。以前の判定は引き継がず、残った問題を再試行します。",
              )}
            </p>
          )}
          <DeviceCountExport
            preview={JSON.stringify(counts, null, 2)}
            file="judgement-changes.json"
          />
        </div>
      )}
    </details>
  );
}

export function JudgementLabel({
  plan,
  hint = false,
}: {
  plan: UpgradePlan;
  hint?: boolean;
}) {
  const { t, title } = useLabels();
  const n = pilotCalls(plan);
  return hint
    ? t(
        "请先完成私题试评，再开始正式评测。重试只补缺失或失败的请求。",
        "Complete the private pilot before evaluating. Retry only missing or failed requests.",
        "請先完成私題試評，再開始正式評測。重試只補缺失或失敗的請求。",
        "개인 문제 예비 평가를 먼저 완료하세요. 누락되거나 실패한 요청만 재시도됩니다.",
        "本評価の前に個人問題の試行を完了してください。未実行または失敗したリクエストのみ再試行します。",
      )
    : title +
        " · " +
        t(
          `额外 ${n} 次调用`,
          `${n} extra calls`,
          `額外 ${n} 次呼叫`,
          `${n}회 추가 호출`,
          `追加 ${n} 回`,
        );
}

export function PrivateJudgementReview({
  session,
  pilot,
}: {
  session: UpgradeSession;
  pilot: StoredBenchmarkLog;
}) {
  const { t, title, blind, required, forbidden, criterion, question } =
    useLabels();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [order, setOrder] = useState<Uint8Array>();
  const [marks, setMarks] = useState(new Map<number, JudgementMark>());
  const pairs = judgementPairs(session, pilot);
  const counts = judgementCounts(pairs, marks);
  const labels = {
    met: t("符合", "Meets", "符合", "충족", "満たす"),
    missed: t("未达标", "Misses", "未達標", "미달", "満たさない"),
    unclear: t("无法判定", "Cannot judge", "無法判定", "판정 불가", "判定不能"),
    pending: t("待判", "Pending", "待判", "미평가", "未判定"),
    unavailable: t(
      "答案缺失或不完整",
      "Missing or incomplete",
      "答案缺失或不完整",
      "없거나 불완전함",
      "未取得または不完全",
    ),
  };
  const summary = (
    <p role="status">
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <span key={k}>
          {labels[k]} {counts[k]}{" "}
        </span>
      ))}
    </p>
  );
  return (
    <section
      data-judgement-review=""
      className={`analysis-pane ${css.pane} ${styles.pane}`}
      aria-labelledby={id + "-title"}
    >
      <h2 id={id + "-title"}>{title}</h2>
      {!pairs.length ? (
        <p role="status">
          {t(
            "试评答卷与当前计划不匹配，无法判定。",
            "The pilot record does not match this plan. Review is unavailable.",
            "試評答卷與目前計畫不匹配，無法判定。",
            "예비 평가 기록이 현재 계획과 일치하지 않아 검토할 수 없습니다.",
            "試行記録が現在の計画と一致しないため、判定できません。",
          )}
        </p>
      ) : (
        <>
          {summary}
          <button
            type="button"
            className="analysis-action"
            onClick={() => {
              if (!order)
                setOrder(crypto.getRandomValues(new Uint8Array(pairs.length)));
              dialog.current?.showModal();
            }}
          >
            {blind}
          </button>
          <dialog ref={dialog} aria-labelledby={id} className={styles.dialog}>
            <div className={styles.toolbar}>
              <h3 id={id}>{blind}</h3>
              <button
                type="button"
                className="analysis-action"
                onClick={() => dialog.current?.close()}
              >
                {t("关闭", "Close", "關閉", "닫기", "閉じる")}
              </button>
            </div>
            <p>
              {t(
                "每题随机排序，隐藏型号标签。答案原文可能透露身份。标记只保留到本页关闭或刷新。",
                "Order is randomized per task. Labels are hidden but answers may reveal identity. Marks last until you leave or reload.",
                "每題隨機排序，隱藏型號標籤。答案原文可能透露身分。標記只保留到本頁關閉或重新整理。",
                "문제별로 순서를 무작위로 섞습니다. 모델명은 숨기지만 내용에서 드러날 수 있습니다. 페이지를 닫거나 새로 고치면 표시가 지워집니다.",
                "問題ごとに順序を無作為化し、モデル名を隠します。本文から分かる場合があります。ページを閉じるか再読み込みすると判定は消えます。",
              )}
            </p>
            {summary}
            {order &&
              pairs.map(({ rule, prompt, answers }, i) => (
                <fieldset key={rule.caseId} className={css.row}>
                  <legend>
                    {question} {i + 1}
                  </legend>
                  <p dir="auto" className={styles.body}>
                    {prompt}
                  </p>
                  <p>
                    <strong>{criterion}</strong> · <bdi>{rule.criterion}</bdi>
                  </p>
                  {rule.required && (
                    <p>
                      {required} · <bdi>{rule.required}</bdi>
                    </p>
                  )}
                  {rule.forbidden && (
                    <p>
                      {forbidden} · <bdi>{rule.forbidden}</bdi>
                    </p>
                  )}
                  <div className={styles.columns}>
                    {(order[i] % 2 ? [1, 0] : [0, 1]).map((side, j) => {
                      const slot = i * 2 + side,
                        answer = answers[side],
                        letter = j ? "B" : "A";
                      return (
                        <div key={slot}>
                          <strong>{letter}</strong>
                          <p dir="auto" className={styles.body}>
                            {answer ?? labels.unavailable}
                          </p>
                          {answer && (
                            <label>
                              {letter} ·{" "}
                              {t("判定", "Rating", "判定", "판정", "判定")}
                              <select
                                value={marks.get(slot) ?? ""}
                                onChange={(e) => {
                                  const value = e.currentTarget.value as
                                    JudgementMark | "";
                                  setMarks((old) => {
                                    const next = new Map(old);
                                    if (value) next.set(slot, value);
                                    else next.delete(slot);
                                    return next;
                                  });
                                }}
                              >
                                <option value="">{labels.pending}</option>
                                {(["met", "missed", "unclear"] as const).map(
                                  (k) => (
                                    <option key={k} value={k}>
                                      {labels[k]}
                                    </option>
                                  ),
                                )}
                              </select>
                            </label>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
          </dialog>
        </>
      )}
    </section>
  );
}
