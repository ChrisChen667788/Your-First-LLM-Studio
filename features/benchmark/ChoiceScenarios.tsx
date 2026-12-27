import { useRef, useState } from "react";
import { ChoiceProgress } from "./ChoiceProgress";
import type { ProgressContext } from "./choice-progress";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { advice, reportIndex } from "./report-labels";
import { followupCounts, sensitivity, type ChoiceTask, type ChoiceTrial, type ReviewQueue } from "./choice-review";
import css from "./ChoiceReview.module.css";

type Inspect = { inspect: (id: string) => void };

export function ChoiceSensitivity(props: ChoiceTrial & Inspect) {
  const t = useInterfaceText();
  const { locale } = useLocale(),
    col = reportIndex(locale);
  const [deadline, setDeadline] = useState(String(props.criteria.maxLatencyMs ?? 2000));
  const [samples, setSamples] = useState<ReturnType<typeof sensitivity>>();
  const [changedOnly, setChanged] = useState(false);
  const valid = /^[1-9]\d{0,7}$/.test(deadline) && Number(deadline) <= 86400000;
  if (props.criteria.decisionScope === "confirmation")
    return (
      <p>
        {t(
          "独立确认只按预先冻结的纯质量方案判定。",
          "Confirmation uses the precommitted quality-only plan.",
          "獨立確認僅依事先凍結的純品質方案判定。",
          "독립 검증에는 사전 고정한 품질 기준만 적용합니다.",
          "独立確認は事前固定の品質基準のみで判定します。",
        )}
      </p>
    );
  const quality = t("质量权重", "Quality weight", "品質權重", "품질 가중치", "品質の重み");
  const deadlineLabel = t("整题时限", "Per-answer limit", "整題時限", "문항별 제한", "設問別制限");
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 4 });
  const points = samples?.points.filter((p) => !changedOnly || p.verdict !== props.scene.verdict) ?? [];
  return (
    <div className={css.section}>
      <p>
        {t(
          "用保存的答卷交叉试算。质量以外的权重给速度。比较原时限和个人时限，原有关键题和来源要求不变。临时必保项单独核对。",
          "Replay saved answers under the original and personal limits. Speed gets the remaining weight. Original gates and source requirements stay in force. Added requirements are checked separately.",
          "用已存答卷交叉試算。其餘權重給速度。比較原時限和個人時限，保留原關鍵題和來源要求。暫選必保項另行核對。",
          "저장된 답변을 원래 기한과 개인 기한으로 비교합니다. 남은 가중치는 속도에 배분합니다. 기존 조건과 출처 기준을 유지하며 추가 조건은 따로 확인합니다.",
          "保存した回答を元の制限と個人の制限で比較します。残りの重みは速度に配分します。元の必須条件と出典要件は維持し、追加条件は別に確認します。",
        )}
      </p>
      <label>
        {deadlineLabel} · ms
        <input
          inputMode="numeric"
          autoComplete="off"
          data-choice-limit=""
          maxLength={9}
          value={deadline}
          aria-invalid={!valid}
          onChange={(e) => {
            setDeadline(e.target.value);
            setSamples(undefined);
            setChanged(false);
          }}
        />
      </label>
      {!valid && (
        <p role="alert">
          {t("请输入整数", "Enter an integer", "請輸入整數", "정수를 입력하세요", "整数を入力")} · 1–86400000 ms
        </p>
      )}
      <button
        className="analysis-action"
        type="button"
        data-choice-grid=""
        disabled={!valid}
        onClick={() => {
          try {
            setSamples(sensitivity(props, deadline));
          } catch {
            setSamples(null);
          }
        }}
      >
        {t(
          "比较权重与时限组合",
          "Compare weights and limits",
          "比較權重與時限組合",
          "가중치와 제한 조합 비교",
          "重みと制限の組み合わせを比較",
        )}
      </button>
      {samples === null && (
        <p role="alert">
          {t(
            "未能复现当前判定，已停止试算。",
            "The original decision could not be reproduced. Replay stopped.",
            "未能重現目前判定，已停止試算。",
            "기존 판정을 재현할 수 없어 중지했습니다.",
            "元の判定を再現できないため停止しました。",
          )}
        </p>
      )}
      {samples && (
        <>
          <div className={css.note} role="status">
            <strong>
              {t(
                "与原判不同的组合",
                "Settings changing the result",
                "與原判不同的組合",
                "기존과 다른 조합",
                "元と異なる組み合わせ",
              )}{" "}
              · {samples.changes} / {samples.points.length}
            </strong>
            {samples.nearest && (
              <p>
                {t(
                  "原时限下最近的改判采样点",
                  "Nearest tested change at the original limit",
                  "原時限下最近的改判取樣點",
                  "기존 제한에서 가장 가까운 판정 변화 표본",
                  "元の制限で最も近い変化点の試算",
                )}{" "}
                · {quality} {fmt.format(samples.original)}% → {fmt.format(samples.nearest.weight)}%
              </p>
            )}
            <p>
              {t(
                "仅描述已试组合，不能推断连续区间或换用概率。",
                "Only the tested combinations are shown. No continuous boundary or probability is implied.",
                "僅描述已試組合，不推斷連續區間或換用機率。",
                "검토한 조합만 표시합니다. 연속 경계나 확률이 아닙니다.",
                "試算した組み合わせのみです。連続的な境界や確率は示しません。",
              )}
            </p>
          </div>
          <label>
            <input
              type="checkbox"
              data-choice-changed=""
              checked={changedOnly}
              onChange={(e) => setChanged(e.target.checked)}
            />
            {t("只看判定变化", "Only changed decisions", "只看判定變化", "변경된 판정만", "判定の変化のみ")}
          </label>
          <div className={css.stack} tabIndex={0} role="group" aria-label={quality + " × " + deadlineLabel}>
            {points.map((p) => (
              <div className={css.row} data-limit-point="" key={JSON.stringify([p.weight, p.maxLatencyMs])}>
                <div>
                  <strong>
                    {quality} {fmt.format(p.weight)}% ·{" "}
                    {p.maxLatencyMs === null
                      ? t("不限时", "No limit", "不限時", "제한 없음", "制限なし")
                      : fmt.format(p.maxLatencyMs) + " ms"}
                  </strong>
                  <p>
                    {p.base && t("原判 · ", "Original · ", "原判 · ", "기존 · ", "元の判定 · ")}
                    {advice[p.verdict][col]} · Δ {p.score === null ? "—" : fmt.format(p.score)}
                  </p>
                  <p>
                    {t(
                      "候选未达硬门槛的题次 / 缺口数",
                      "Candidate gate failures / evidence gaps",
                      "候選未達硬門檻的題次 / 缺口數",
                      "후보 필수 조건 실패 / 근거 부족",
                      "候補の必須条件違反 / 根拠不足",
                    )}{" "}
                    · {p.hard} / {p.gaps}
                  </p>
                </div>
                {p.focus && (
                  <button type="button" className="analysis-action" onClick={() => props.inspect(p.focus!)}>
                    {p.changed.length
                      ? t("定位门槛变化", "Inspect gate change", "定位門檻變化", "조건 변화 확인", "条件の変化を確認")
                      : t("核对依据", "Inspect evidence", "核對依據", "근거 확인", "根拠を確認")}
                  </button>
                )}
              </div>
            ))}
            {!points.length && (
              <p>
                {t(
                  "已试组合均与原判一致。",
                  "All tested results agree with the original.",
                  "已試組合均與原判一致。",
                  "모든 조합이 기존 판정과 일치합니다.",
                  "すべて元の判定と一致します。",
                )}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

type NextProps = Inspect & {
  context: ProgressContext;
  queue: ReviewQueue;
  checked: Map<string, string>;
  setChecked: (n: Map<string, string>) => void;
  select: (task: ChoiceTask) => void;
  excluded: number;
  sources: number;
  minSources: number;
};

export function ChoiceNext({
  context,
  queue,
  checked,
  setChecked,
  select,
  inspect,
  excluded,
  sources,
  minSources,
}: NextProps) {
  const t = useInterfaceText();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [change, setChange] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const done = new Set(queue.filter((q) => checked.get(q.task.id) === q.reason).map((q) => q.task.id));
  const counts = followupCounts(queue, done, excluded, minSources, sources);
  const actions = {
    dispatch: t(
      "核对请求是否仍在执行，暂缓重试",
      "Check dispatch before retrying",
      "核對請求是否仍在執行，暫緩重試",
      "재시도 전 전송 상태 확인",
      "再試行前に実行状態を確認",
    ),
    critical: t(
      "先核必保项，再决定是否换用",
      "Check the requirement before switching",
      "先核必保項，再決定是否換用",
      "교체 전 필수 항목 확인",
      "切替前に必須タスクを確認",
    ),
    evidence: t(
      "核对原答与缺失证据",
      "Check original answers and missing evidence",
      "核對原答與缺漏證據",
      "원본 답변과 누락 근거 확인",
      "元の回答と不足した根拠を確認",
    ),
    failure: t(
      "核实失误，加入下一轮旧错复测",
      "Verify the failure for a future retest",
      "核實失誤，加入下一輪舊錯複測",
      "실패를 확인하여 재검사 준비",
      "失敗を確認して再テストに備える",
    ),
    trade: t(
      "确认质量改善是否值得额外等待",
      "Check whether the gain justifies the wait",
      "確認品質改善是否值得多等",
      "개선이 추가 대기만큼 유용한지 확인",
      "改善が待ち時間に見合うか確認",
    ),
    timing: t(
      "按自己的等待上限复核",
      "Check your wait limit",
      "依個人等候上限複核",
      "개인 대기 한도 확인",
      "待ち時間の上限を確認",
    ),
    swing: t(
      "按相同设置再测快慢反转",
      "Repeat the timing reversal under the same settings",
      "用相同設定重測快慢反轉",
      "같은 설정에서 속도 역전 재검사",
      "同じ設定で速度の逆転を再確認",
    ),
    coverage: t(
      "另找同层的新来源复核",
      "Check a fresh source in the same stratum",
      "另找同層的新來源複核",
      "같은 층의 새 출처로 확인",
      "同じ層の新しい出典で確認",
    ),
  };
  const exported = () => {
    const blob = URL.createObjectURL(new Blob([JSON.stringify(counts, null, 2)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = blob;
    anchor.download = "choice-review-counts.json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(blob), 1500);
  };
  return (
    <div className={css.section}>
      <div className={css.note} role="status" data-next-stats="">
        <strong>
          {t("待复查任务", "Tasks to review", "待複核任務", "검토할 작업", "要確認タスク")} · {counts.remaining} /{" "}
          {counts.total}
        </strong>
        <p>
          {t(
            "尚缺独立来源 / 计划外关键题",
            "Missing sources / excluded critical tasks",
            "尚缺獨立來源 / 計畫外關鍵題",
            "부족한 출처 / 제외된 필수 문항",
            "不足する出典 / 対象外の重要設問",
          )}{" "}
          · {counts.sourceShortfall} / {counts.excluded}
        </p>
      </div>
      <p>
        {t(
          "每题列最优先的一步。勾选只记查看进度，不会重跑、补票或改变必保状态。",
          "One next step per task. Checking a task records progress only. It does not rerun, vote or change requirements.",
          "每題只列最優先的一步。勾選僅記檢視進度，不會重跑、補票或改變必保狀態。",
          "문항마다 첫 조치를 표시합니다. 체크는 진행 표시로 재실행·투표·조건 변경을 하지 않습니다.",
          "設問ごとに優先する一手を表示します。チェックは進捗のみで、再実行・投票・条件変更はしません。",
        )}
      </p>
      <div className={css.toolbar}>
        <label>
          <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          {t("隐藏已查任务", "Hide checked tasks", "隱藏已查任務", "검토한 작업 숨기기", "確認済みを隠す")}
        </label>
        <button className="analysis-action" type="button" data-choice-export="" onClick={exported}>
          {t("仅下载匿名计数", "Download counts only", "僅下載匿名計數", "익명 집계만 저장", "集計のみ保存")}
        </button>
      </div>
      {queue.length > 0 && (
        <ChoiceProgress
          key={change}
          context={context}
          done={done}
          apply={setChecked}
          jump={(ordinal) => {
            const el = container.current?.querySelector<HTMLInputElement>(
              '[data-choice-item="' + ordinal + '"] [data-choice-done]',
            );
            el?.focus({ preventScroll: true });
            el?.scrollIntoView({ block: "center", behavior: "instant" });
          }}
        />
      )}
      <div
        ref={container}
        className={css.stack}
        tabIndex={0}
        role="group"
        aria-label={t("复查顺序", "Review order", "複核順序", "검토 순서", "確認順")}
      >
        {queue
          .filter((q) => !onlyOpen || !done.has(q.task.id))
          .map((q) => (
            <div className={css.row} key={q.task.ordinal} data-choice-item={q.task.ordinal}>
              <div>
                <strong>
                  #{q.task.ordinal} · {actions[q.reason]}
                </strong>
                <p>
                  <label>
                    <input
                      data-choice-done=""
                      type="checkbox"
                      checked={done.has(q.task.id)}
                      onChange={(e) => {
                        const next = new Map(checked);
                        if (e.target.checked) next.set(q.task.id, q.reason);
                        else next.delete(q.task.id);
                        setChecked(next);
                        setChange((n) => n + 1);
                        if (onlyOpen) e.target.closest<HTMLElement>('[role="group"]')?.focus();
                      }}
                    />
                    {t("已查看", "Checked", "已檢視", "검토함", "確認済み")} #{q.task.ordinal}
                  </label>
                </p>
              </div>
              <div className={css.toolbar}>
                <button className="analysis-action" type="button" data-choice-goto="" onClick={() => select(q.task)}>
                  {t("查看各轮", "Review rounds", "檢視各輪", "회차 보기", "各回を確認")}
                </button>
                <button className="analysis-action" type="button" data-choice-jump="" onClick={() => inspect(q.focus)}>
                  {t("定位原答", "Open answer", "定位原答", "원본 보기", "元の回答")}
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
