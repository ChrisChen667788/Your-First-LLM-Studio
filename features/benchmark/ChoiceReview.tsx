"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import {
  choiceTasks,
  filterTasks,
  filters,
  mayProtect,
  omissionBlock,
  omitTask,
  reviewQueue,
  safetyCheck,
  type ChoiceTask,
  type ChoiceTrial,
  type Omission,
  type TaskFilter,
} from "./choice-review";
import { ChoiceSensitivity, ChoiceNext } from "./ChoiceScenarios";
import { advice, reportIndex } from "./report-labels";
import { outcomes } from "./decision-insights";
import type { UpgradeReportInput } from "./upgrade-report";
import { materialLabels } from "./UpgradeScoreBreakdown";
import css from "./ChoiceReview.module.css";

type Props = ChoiceTrial & { input: UpgradeReportInput; inspect: (id: string) => void };

export function ChoiceReview(props: Props) {
  const t = useInterfaceText();
  const [open, setOpen] = useState(false);
  // A replacement snapshot never inherits extra protections or checked tasks.
  const [anchor, setAnchor] = useState(props.scene);
  const [revision, setRevision] = useState(0);
  if (anchor !== props.scene) {
    setAnchor(props.scene);
    setRevision(revision + 1);
  }
  return (
    <details
      className={"analysis-pane " + css.review}
      data-choice-review=""
      onToggle={(e) => {
        if (e.currentTarget === e.target) setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        {t(
          "哪些任务会改变我的选择？",
          "Which tasks could change my choice?",
          "哪些任務會改變我的選擇？",
          "어떤 작업이 내 선택을 바꿀까요?",
          "選択を左右するタスクは？",
        )}
      </summary>
      {open && <ReviewBody key={revision} {...props} />}
    </details>
  );
}

function ReviewBody(props: Props) {
  const t = useInterfaceText();
  const { locale } = useLocale(),
    col = reportIndex(locale);
  const { scene, pairs, runs, criteria, inspect } = props;
  const [view, setView] = useState<"tasks" | "limits" | "next">("tasks");
  const tasks = useMemo(() => choiceTasks({ scene, pairs, runs, criteria }), [scene, pairs, runs, criteria]);
  const [source, setSource] = useState<number | null>(null);
  const [selected, setSelected] = useState<number>();
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [required, setRequired] = useState(new Set<string>());
  const [omissions, setOmissions] = useState(new Map<string, Omission>());
  const [checked, setChecked] = useState(new Map<string, string>());
  const [show, setShow] = useState(false);
  const epoch = useRef({ value: 0 });
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    setRunning(false);
    setError(false);
    const active = epoch.current;
    return () => {
      active.value++;
    };
  }, [filter, source, required, view]);
  const safety = safetyCheck(tasks, required, scene.excludedRequired?.length ?? 0);
  const pivot = new Set(
    Array.from(omissions)
      .filter(([, r]) => r.status === "flip" || r.status === "coverage")
      .map(([id]) => id),
  );
  const queue = reviewQueue(tasks, required, pivot);
  const visible = filterTasks(tasks, filter, required, source);
  const task = visible.find((x) => x.ordinal === selected) ?? visible[0];
  const sourceLabel = t("来源", "Source", "來源", "출처", "出典");
  const name = (item: ChoiceTask) =>
    "#" +
    item.ordinal +
    " · " +
    materialLabels[item.material][col] +
    (item.source ? " · " + sourceLabel + " " + item.source : "");
  const labels = {
    all: t("全部任务", "All tasks", "全部任務", "모든 작업", "全タスク"),
    fasterLoss: t("更快却退步", "Faster but worse", "更快卻退步", "빠르지만 품질 저하", "高速化したが悪化"),
    slowerWin: t("更好但更慢", "Better but slower", "更好但更慢", "개선됐지만 지연", "改善したが低速化"),
    saved: t(
      "两边都过，候选更快",
      "Both accepted, candidate faster",
      "兩邊都過，候選更快",
      "둘 다 통과, 후보가 빠름",
      "両方合格、候補が速い",
    ),
    waited: t(
      "两边都过，候选更慢",
      "Both accepted, candidate slower",
      "兩邊都過，候選更慢",
      "둘 다 통과, 후보가 느림",
      "両方合格、候補が遅い",
    ),
    swings: t(
      "都通过，快慢反转",
      "Speed order reversed on passes",
      "都通過，快慢反轉",
      "통과 시 속도 순위 역전",
      "合格時の速度が逆転",
    ),
    missingTime: t("缺可比耗时", "Missing comparable timing", "缺可比耗時", "비교 시간 누락", "比較可能な時間なし"),
    unknown: t("证据需核对", "Evidence to check", "證據需核對", "근거 확인 필요", "要確認"),
    reuse: t("含复用回答", "Reused answers", "含沿用回答", "재사용 답변 포함", "再利用回答あり"),
    protected: t("我的必保任务", "My requirements", "我的必保任務", "내 필수 작업", "必須タスク"),
    privateScore: t("纳入得分范围", "In scoring scope", "納入計分範圍", "점수 대상", "集計対象"),
    reference: t("不计入均分", "Outside the average", "不計入均分", "평균 제외", "平均対象外"),
  };
  const scope = t(
    "只作复核，不改原判。收起此面板后清空临时选择。",
    "Review only. The original decision stays unchanged. Closing this panel clears selections.",
    "僅供複核，不改原判。收合後清空暫選。",
    "검토 전용입니다. 원래 판단은 유지하며 닫으면 선택을 지웁니다.",
    "確認用です。元の判定は維持し、閉じると選択を消去します。",
  );
  const candidates = visible.filter((x) => !omissionBlock(x, criteria, required));
  const pending = candidates.filter((x) => !omissions.has(x.id));
  const changed = candidates.filter((x) => omissions.get(x.id)?.status === "flip");
  const coverage = candidates.filter((x) => omissions.get(x.id)?.status === "coverage");
  async function scan() {
    const stamp = ++epoch.current.value;
    setRunning(true);
    setError(false);
    try {
      for (const item of pending) {
        // Yield between full counterfactuals so closing or filtering can stop a long report.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (epoch.current.value !== stamp) return;
        const result = omitTask(props, props.input, item, required);
        if (!result) throw Error();
        setOmissions((rows) => new Map(rows).set(item.id, result));
      }
    } catch {
      if (epoch.current.value === stamp) setError(true);
    } finally {
      if (epoch.current.value === stamp) setRunning(false);
    }
  }
  const action = (item: ChoiceTask) => {
    setFilter("all");
    setSource(null);
    setSelected(item.ordinal);
    setView("tasks");
  };
  function protect(items: ChoiceTask[], on: boolean) {
    const next = new Set(required);
    const results = new Map(omissions);
    for (const item of items)
      if (mayProtect(item)) {
        if (on) {
          next.add(item.id);
          results.delete(item.id);
        } else next.delete(item.id);
      }
    setRequired(next);
    setOmissions(results);
  }
  const tabs = {
    tasks: t("逐题权衡", "Trade-offs", "逐題權衡", "문항별 절충", "設問ごとの比較"),
    limits: t("偏好变化", "Preference shifts", "偏好變化", "선호도 변화", "優先度の変化"),
    next: t("下次复查", "Next review", "下次複核", "다음 검토", "次の確認"),
  };
  const summary = {
    failed: t("有必保项未通过", "A requirement failed", "有必保項未通過", "필수 항목 실패", "必須条件に不合格あり"),
    unknown: t("必保项未核全", "Requirements unverified", "必保項未核全", "필수 항목 미확인", "必須条件を未確認"),
    passed: t("必保项全部满足", "All requirements met", "必保項全部滿足", "필수 항목 모두 충족", "必須条件をすべて満たす"),
    empty: t("尚无必保项", "No requirements selected", "尚無必保項", "필수 항목 없음", "必須条件なし"),
  };
  const eligible = visible.filter(mayProtect);
  return (
    <div className={css.section}>
      <p>
        {t("原判", "Original", "原判", "기존 판단", "元の判定")} · <strong>{advice[scene.verdict][col]}</strong> · {scope}
      </p>
      <div
        className={css.toolbar}
        role="group"
        aria-label={t("复查方式", "Review mode", "複核方式", "검토 방식", "確認方法")}
      >
        {(["tasks", "limits", "next"] as const).map((id) => (
          <button
            className="analysis-action"
            type="button"
            key={id}
            data-choice-view={id}
            aria-pressed={view === id}
            onClick={() => setView(id)}
          >
            {tabs[id]}
            {id === "next" ? " · " + queue.length : ""}
          </button>
        ))}
      </div>
      <div className={css.note} data-choice-safety={safety.state} role="status">
        <strong>{summary[safety.state]}</strong>
        <p>
          {t(
            "候选全轮满足 / 选中任务",
            "Candidate met every round / selected tasks",
            "候選每輪滿足 / 選取任務",
            "후보 전 회차 충족 / 선택 작업",
            "候補が全回合格 / 選択数",
          )}{" "}
          · {safety.passed.length} / {safety.selected.length}
        </p>
        <p>
          {t(
            "未通过 / 证据待核 / 未纳入原计划",
            "Failed / unverified / outside original plan",
            "未通過 / 證據待核 / 原計畫未納入",
            "실패 / 미확인 / 계획 제외",
            "不合格 / 要確認 / 元の計画外",
          )}{" "}
          · {safety.failed.length} / {safety.unknown.length} / {safety.excluded}
        </p>
        {(safety.unknown.length > 0 || safety.failed.length > 0) && (
          <p>
            {t(
              "同一题可同时有失败和缺失轮次。",
              "A task may have both failed and missing rounds.",
              "同一題可同時有失敗與缺漏輪次。",
              "실패와 누락이 한 문항에 함께 있을 수 있습니다.",
              "同じ設問に不合格と未確認の回がある場合があります。",
            )}
          </p>
        )}
      </div>
      <div hidden={view !== "tasks"} className={css.section}>
        <div className={css.controls}>
          <label>
            {sourceLabel}
            <select
              data-choice-source=""
              value={source ?? ""}
              onChange={(e) => {
                setSource(Number(e.target.value) || null);
                setSelected(undefined);
              }}
            >
              <option value="">{t("全部来源", "All sources", "全部來源", "모든 출처", "すべての出典")}</option>
              {[...new Set(tasks.map((x) => x.source))].map(
                (n) =>
                  n !== null && (
                    <option value={n} key={n}>
                      {sourceLabel} {n}
                    </option>
                  ),
              )}
            </select>
          </label>
          <label>
            {t("关注点", "Focus", "關注點", "관심 항목", "着眼点")}
            <select
              data-choice-filter=""
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as TaskFilter);
                setSelected(undefined);
              }}
            >
              {filters.map((key) => (
                <option key={key} value={key}>
                  {labels[key]} ({filterTasks(tasks, key, required, source).length})
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className={css.toolbar} role="status" data-choice-count="">
          <span>
            {visible.length} / {tasks.length} ·{" "}
            {t(
              "按题计数，同题多轮只计一次。",
              "Repeated rounds count once per task.",
              "按題計數，同題多輪只算一次。",
              "반복 회차는 문항당 한 번만 셉니다.",
              "同一設問は複数回でも 1 件です。",
            )}
          </span>
        </div>
        <div className={css.toolbar}>
          <button
            className="analysis-action"
            data-protect-visible=""
            type="button"
            disabled={!eligible.some((x) => !required.has(x.id))}
            onClick={() => protect(eligible, true)}
          >
            {t("加入可选必保项", "Protect eligible tasks", "加入可選必保項", "추가 가능한 항목 보호", "対象を必須に追加")}{" "}
            · {eligible.filter((x) => !required.has(x.id)).length}
          </button>
          <button
            className="analysis-action"
            type="button"
            data-protect-reset=""
            disabled={!required.size}
            onClick={() => protect(tasks, false)}
          >
            {t("清除临时必保项", "Clear added requirements", "清除暫選必保項", "추가 조건 지우기", "追加分を解除")}
          </button>
        </div>
        <p>
          {t(
            "原关键题保留。公开参考和来源不明的任务不可新增为必保项。",
            "Original critical tasks stay protected. Public references and unknown sources cannot be added.",
            "原關鍵題保留。公開參考與來源不明的任務無法新增。",
            "기존 필수 작업은 유지합니다. 공개 참고와 출처 미확인 작업은 추가할 수 없습니다.",
            "元の重要設問は維持します。公開参考と出典不明のタスクは追加できません。",
          )}
        </p>
        {!!candidates.length && (
          <div className={css.note}>
            <div className={css.toolbar}>
              <button
                type="button"
                data-choice-scan=""
                disabled={!pending.length && !running}
                className="analysis-action"
                onClick={() => {
                  if (running) {
                    epoch.current.value++;
                    setRunning(false);
                  } else void scan();
                }}
              >
                {running
                  ? t("停止试算", "Stop analysis", "停止試算", "계산 중지", "試算を停止")
                  : t(
                      "逐一试算去掉可选题",
                      "Test each optional omission",
                      "逐一試算移除可選題",
                      "선택 문항을 하나씩 제외해 계산",
                      "任意設問を一つずつ除外して試算",
                    )}
              </button>
              <span data-choice-progress="" role="status">
                {candidates.length - pending.length} / {candidates.length}
              </span>
            </div>
            <p>
              {t(
                "每次只去掉一题的全部轮次，其他任务不变。",
                "Each trial omits one task and all its rounds. Other tasks stay in place.",
                "每次只移除一題的全部輪次，其餘任務不變。",
                "매번 한 문항의 모든 회차만 제외합니다. 다른 작업은 유지합니다.",
                "毎回 1 問の全回だけを除き、他の設問は維持します。",
              )}
            </p>
            {error && (
              <p role="alert">
                {t(
                  "答卷未对齐，试算中止。",
                  "Answer mismatch. Analysis stopped.",
                  "答卷未對齊，試算中止。",
                  "답변 불일치로 중지했습니다.",
                  "回答が不一致のため中止しました。",
                )}
              </p>
            )}
            {pending.length < candidates.length && (
              <div className={css.toolbar}>
                {[
                  { list: changed, label: t("判定改变", "Result changes", "判定改變", "판정 변화", "判定が変化") },
                  { list: coverage, label: t("覆盖不足", "Coverage gaps", "涵蓋不足", "범위 부족", "網羅性不足") },
                ].map(({ list, label }) => (
                  <span key={label}>
                    {label} · {list.length}{" "}
                    {list.map((item) => (
                      <button
                        className="analysis-action"
                        key={item.ordinal}
                        type="button"
                        onClick={() => setSelected(item.ordinal)}
                      >
                        #{item.ordinal}
                      </button>
                    ))}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
        {!task ? (
          <button
            className="analysis-action"
            type="button"
            onClick={() => {
              setFilter("all");
              setSource(null);
            }}
          >
            {t(
              "没有符合项，清除筛选",
              "No matches. Clear filters",
              "無符合項，清除篩選",
              "일치 항목 없음. 필터 지우기",
              "該当なし。絞り込みを解除",
            )}
          </button>
        ) : (
          <>
            <label>
              {t("任务", "Task", "任務", "작업", "タスク")}
              <select data-choice-task="" value={task.ordinal} onChange={(e) => setSelected(Number(e.target.value))}>
                {visible.map((x) => (
                  <option value={x.ordinal} key={x.ordinal}>
                    {name(x)}
                    {show ? " · " + Array.from(x.row.prompt.slice(0, 120)).slice(0, 52).join("") : ""}
                  </option>
                ))}
              </select>
            </label>
            <div className={css.toolbar}>
              <label>
                <input type="checkbox" data-choice-prompts="" checked={show} onChange={(e) => setShow(e.target.checked)} />
                {t("显示本机题面", "Show local prompts", "顯示本機題面", "로컬 문항 보기", "ローカル設問を表示")}
              </label>
              <label>
                <input
                  type="checkbox"
                  data-protect-task=""
                  disabled={!mayProtect(task)}
                  checked={task.critical || required.has(task.id)}
                  onChange={(e) => protect([task], e.target.checked)}
                />
                {t("每轮必须满足", "Require every round", "每輪必須滿足", "모든 회차 필수", "毎回必須")}
              </label>
            </div>
            {show && (
              <p className={css.prompt} tabIndex={0} dir="auto">
                {task.row.prompt}
              </p>
            )}
            <TaskReview task={task} inspect={inspect} />
            <OmissionView
              task={task}
              required={required}
              props={props}
              result={omissions.get(task.id)}
              save={(value) => setOmissions((current) => new Map(current).set(task.id, value))}
            />
          </>
        )}
      </div>
      <div hidden={view !== "limits"}>
        <ChoiceSensitivity {...props} />
      </div>
      {view === "next" && (
        <ChoiceNext
          queue={queue}
          context={{ evidence: props, queue, required, pivots: pivot, runId: props.input.log.runId ?? props.input.log.id }}
          checked={checked}
          setChecked={setChecked}
          inspect={inspect}
          select={action}
          excluded={safety.excluded}
          sources={scene.sources}
          minSources={criteria.minSources}
        />
      )}
    </div>
  );
}

function TaskReview({ task, inspect }: { task: ChoiceTask; inspect: Props["inspect"] }) {
  const t = useInterfaceText();
  const { locale } = useLocale(),
    col = reportIndex(locale);
  const reason = {
    pending: t("先核实是否发出", "Verify dispatch first", "先核實是否發送", "먼저 전송 확인", "先に送信を確認"),
    request: t("缺完整请求", "Missing completed request", "缺完整請求", "완료 요청 누락", "完了要求なし"),
    binding: t("配置或答卷待核", "Check target and answer", "設定或答卷待核", "설정 또는 답변 확인", "設定・回答を確認"),
    manual: t("缺有效人评", "Missing human review", "缺有效人評", "유효한 평가 누락", "有効な人手評価なし"),
    grade: t(
      "判分或运行证据待核",
      "Check grading or runtime evidence",
      "判分或執行證據待核",
      "채점 또는 실행 근거 확인",
      "採点・実行根拠を確認",
    ),
    reuse: t(
      "复用回答，耗时未计",
      "Reused, timing excluded",
      "沿用回答，不計耗時",
      "재사용, 시간 제외",
      "再利用、時間除外",
    ),
  };
  const timing = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  if (!task.aligned)
    return (
      <p role="alert">
        {t(
          "轮次重复或不齐，请核对原报告。",
          "Check missing or duplicate rounds in the original report.",
          "輪次重複或不齊，請核對原報告。",
          "원본 보고서의 누락 또는 중복 회차를 확인하세요.",
          "元のレポートで回の重複や欠落を確認してください。",
        )}
      </p>
    );
  return (
    <div data-choice-rounds="">
      <p>
        {t(
          "候选通过或获认可",
          "Candidate passed or accepted",
          "候選通過或獲認可",
          "후보 통과 또는 승인",
          "候補が合格または承認",
        )}{" "}
        {task.passed} / {task.points.length}
        {" · "}
        {t("可比耗时", "Comparable timings", "可比耗時", "비교 가능 시간", "比較可能な時間")} {task.timed} /{" "}
        {task.points.length}
      </p>
      {task.points.map((p) => (
        <div className={css.row} key={p.row.round}>
          <div>
            <strong>
              {t("第", "Round", "第", "회차", "回")} {p.row.round} · {outcomes[p.valid ? p.row.outcome : "unknown"][col]}
            </strong>
            <p>
              {p.speed === null
                ? "—"
                : p.speed === 0
                  ? t("用时相同", "Same duration", "耗時相同", "소요 시간 동일", "同じ時間")
                  : (p.speed > 0
                      ? t("候选快", "Candidate faster by", "候選快", "후보가 더 빠름", "候補が速い")
                      : t("候选慢", "Candidate slower by", "候選慢", "후보가 더 느림", "候補が遅い")) +
                    " " +
                    timing.format(Math.abs(p.speed)) +
                    " ms"}
            </p>
            {p.reason && <p>{reason[p.reason]}</p>}
          </div>
          <button
            type="button"
            className="analysis-action"
            data-review-round={p.row.round}
            onClick={() => inspect(p.row.pairId)}
          >
            {t("核对原答", "Inspect answers", "核對原答", "답변 확인", "回答を確認")} · {p.row.round}
          </button>
        </div>
      ))}
    </div>
  );
}

function OmissionView({
  props,
  task,
  required,
  result,
  save,
}: {
  props: Props;
  task: ChoiceTask;
  required: ReadonlySet<string>;
  result?: Omission;
  save: (r: Omission) => void;
}) {
  const t = useInterfaceText();
  const { locale } = useLocale(),
    col = reportIndex(locale);
  const [error, setError] = useState<number>();
  const block = omissionBlock(task, props.criteria, required);
  const reasons = {
    confirmation: t(
      "独立确认计划不可事后删题。",
      "No post-run exclusions in a confirmation plan.",
      "獨立確認計畫不可事後刪題。",
      "독립 검증 계획은 사후 제외할 수 없습니다.",
      "独立確認の計画から事後除外はできません。",
    ),
    locked: t(
      "必保任务和旧错保留，不作删题试算。",
      "Required tasks and old failures stay in the plan.",
      "必保任務與舊錯保留，不做刪題試算。",
      "필수 작업과 이전 오답은 제외하지 않습니다.",
      "必須タスクと過去の誤答は除外できません。",
    ),
    missing: t(
      "请先补齐独立作答证据。",
      "Independent answers are needed first.",
      "請先補齊獨立作答證據。",
      "먼저 독립 답변을 확인하세요.",
      "独立した回答を先に確認してください。",
    ),
    reference: t(
      "此题未纳入本次均分。",
      "This task is outside the scoring average.",
      "此題未納入本次均分。",
      "평균에 포함되지 않은 작업입니다.",
      "この設問は平均の対象外です。",
    ),
  };
  const status = {
    coverage: t(
      "覆盖不足，无法判断是否翻转",
      "Coverage is insufficient to establish a flip",
      "涵蓋不足，無法判斷是否翻轉",
      "범위 부족으로 판단 전환 불명",
      "網羅性が不足し逆転は未確認",
    ),
    unresolved: t(
      "原证据不齐，不据此改判",
      "Original evidence incomplete. No revised decision.",
      "原證據不齊，不據此改判",
      "기존 근거가 부족해 재판정하지 않음",
      "元の根拠が不足し判定を維持",
    ),
    flip: t(
      "去掉此题会改变结果",
      "Result changes without this task",
      "移除此題會改變結果",
      "이 문항 제외 시 결과 변경",
      "この設問を除くと結果が変化",
    ),
    stable: t(
      "去掉此题结果不变",
      "Result unchanged without this task",
      "移除此題結果不變",
      "이 문항을 제외해도 결과 동일",
      "この設問を除いても結果は同じ",
    ),
  };
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 4, signDisplay: "exceptZero" });
  const score = (value: number | null) => (value === null ? "—" : fmt.format(value));
  if (block) return <p>{reasons[block]}</p>;
  return (
    <div className={css.section}>
      <button
        className="analysis-action"
        type="button"
        data-choice-omit=""
        onClick={() => {
          try {
            const value = omitTask(props, props.input, task, required);
            if (!value) throw Error();
            setError(undefined);
            save(value);
          } catch {
            setError(task.ordinal);
          }
        }}
      >
        {t(
          "试算去掉此题全部轮次",
          "Recompute without this task and all its rounds",
          "試算移除此題全部輪次",
          "이 문항의 모든 회차를 제외하고 계산",
          "この設問の全回を除外して試算",
        )}
      </button>
      {error === task.ordinal && (
        <p role="alert">
          {t(
            "答卷未对齐，无法试算。",
            "Cannot recompute unaligned pairs.",
            "答卷未對齊，無法試算。",
            "답변 불일치로 계산할 수 없습니다.",
            "回答が不一致のため試算できません。",
          )}
        </p>
      )}
      {result && (
        <div className={css.note} role="status" data-choice-omitted={result.status}>
          <strong>{status[result.status]}</strong>
          {(result.status === "flip" || result.status === "stable") && (
            <p>
              {advice[props.scene.verdict][col]} → {advice[result.verdict][col]}
            </p>
          )}
          <p>
            {t("独立来源", "Independent sources", "獨立來源", "독립 출처", "独立出典")} · {props.scene.sources} →{" "}
            {result.sources}
          </p>
          <p>
            {t("加权改善值", "Weighted gain", "加權改善值", "가중 개선값", "加重改善値")} · {score(props.scene.score)} →{" "}
            {score(result.score)} · Δ {score(result.delta)}
          </p>
          {result.lostStratum && (
            <p>
              {t(
                "此题是该分层唯一可用任务。",
                "This was the last usable task in the stratum.",
                "此題是該分層唯一可用任務。",
                "해당 층의 유일한 사용 가능 작업입니다.",
                "この層で利用できる唯一の設問です。",
              )}
            </p>
          )}
          {result.lostSource && (
            <p>
              {t(
                "未达到最少来源数",
                "Below the source minimum",
                "未達最少來源數",
                "최소 출처 수 미달",
                "出典数が下限未満",
              )}{" "}
              · {props.criteria.minSources}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
