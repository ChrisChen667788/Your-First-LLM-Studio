"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { Note } from "./basis-record";
import { checkTarget, details, rememberBatch, type BatchCarry, type Progress } from "./batch-record";
import type { Snapshot } from "./batch-review";
import { movementWords, iso, signed } from "./movement-copy";
import { movementReport } from "./movement-report";
import { bookmark, resumeAt } from "./movement-progress";
import type { ChangeSet, MovementReport } from "./movement-types";
import { deferredPanel } from "./continuation-panel";
import MovementNotice from "./MovementNotice";
import MovementReview from "./MovementReview";
import ui from "./BatchDesk.module.css";
import css from "./MovementDesk.module.css";

const { Panel: Statements } = deferredPanel(() => import("./StatementDesk"));
type Props = {
  locale: string;
  binding: string;
  sample: boolean;
  scope: Snapshot;
  branch: number[];
  note: Note;
  pending: string[];
  group?: string;
  busy: boolean;
  save: (p: Progress, carry?: BatchCarry) => boolean;
  close: () => void;
};
type Run = {
  report: MovementReport;
  conversion: boolean;
  restored?: { index?: number };
  cursor?: number;
  source: Progress;
  serial: number;
  trial: boolean;
};
export default function MovementDesk({
  locale,
  binding,
  sample,
  scope,
  branch,
  note,
  group,
  pending,
  busy,
  save,
  close,
}: Props) {
  const c = movementWords(locale),
    { t } = c;
  const [stage, move] = useState<"permission" | "notice" | "review" | "statements">("permission");
  const [accepted, accept] = useState(false);
  const [kg, convert] = useState(false);
  const [waiting, wait] = useState(false);
  const [error, fail] = useState(false);
  const [saved, mark] = useState(false);
  const [checks, setChecks] = useState({ withdraw: false, crossPeriod: false });
  const [runs, update] = useState<Run[]>([]);
  const [focus, point] = useState<number>();
  const [jump, select] = useState<string>();
  const [erase, confirm] = useState(false);
  const [cleared, notify] = useState(false);
  const seq = useRef(0);
  const title = useRef<HTMLHeadingElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const run = runs.at(-1);
  const { manifest: m, rules, required } = scope;
  const old = note.batch?.movement;
  useLayoutEffect(() => {
    const ticket = seq;
    return () => {
      ticket.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (stage === "review") {
      const buttons = Array.from(panel.current?.querySelectorAll<HTMLElement>("[data-mv-step]") ?? []);
      const found = jump !== undefined ? buttons.find((x) => x.dataset.mvStep === jump) : undefined;
      (found ?? panel.current?.querySelector<HTMLElement>("[data-mv-result]"))?.focus();
    } else title.current?.focus();
  }, [stage, run?.serial, jump]);
  function display(next: Run[], step?: string) {
    update(next);
    move("review");
    select(step);
    point(next.at(-1)?.cursor);
    mark(false);
    fail(false);
    confirm(false);
  }
  async function apply(set: ChangeSet, step?: string) {
    const id = ++seq.current;
    wait(true);
    fail(false);
    try {
      const conversion = set.kind !== "changes" && kg;
      const report = movementReport(m, rules, set, conversion);
      const source = await rememberBatch(binding, note, m, rules, required, pending, group);
      const last = report.ledger.steps.filter((s) => s.status === "pending").at(-1);
      const pos = last ? set.events.indexOf(last.event) : -1;
      const memory = await bookmark(
        source.source,
        JSON.stringify([source.rules, branch]),
        set,
        conversion,
        pos >= 0 ? pos : undefined,
      );
      if (id !== seq.current) return;
      const restored = step === undefined ? resumeAt(old, memory) : undefined;
      const cursor = restored?.index ?? memory.focus;
      const entry = {
        report,
        conversion,
        source: { ...source, movement: memory },
        restored,
        cursor,
        serial: id,
        trial: step !== undefined,
      };
      display(
        [...runs.slice(-5), entry],
        step ?? (restored && cursor !== undefined ? set.events[cursor]?.id : undefined),
      );
    } catch {
      if (id === seq.current) fail(true);
    } finally {
      if (id === seq.current) wait(false);
    }
  }
  function revise(index: number, parent: string) {
    if (!run || waiting) return;
    const { set, ledger } = run.report;
    const selected = ledger.steps[index].event;
    const events = set.events.map((e) =>
      e !== selected ? e : { ...e, prev: parent, ...(e.op === "withdraw" ? { target: parent } : {}) },
    );
    void apply({ ...set, events }, selected.id);
  }
  function store() {
    if (!run?.source.movement || run.trial) return;
    const movement = { ...run.source.movement, focus };
    const carry =
      !sample && (checks.withdraw || checks.crossPeriod)
        ? { ...checkTarget(rules, required), changes: { ...checks, deduct: run.report.set.period.deduct } }
        : undefined;
    const ok = save(
      {
        ...run.source,
        movement,
        statement:
          note.batch?.source === run.source.source && note.batch.rules === run.source.rules
            ? note.batch.statement
            : undefined,
      },
      carry,
    );
    mark(ok);
    fail(!ok);
  }
  async function clear() {
    const id = ++seq.current;
    wait(true);
    fail(false);
    try {
      const source = await rememberBatch(binding, note, m, rules, required, pending, group);
      if (id !== seq.current) return;
      if ((old || note.batch?.statement) && !save(source)) {
        fail(true);
        return;
      }
      update([]);
      point(undefined);
      select(undefined);
      convert(false);
      accept(false);
      mark(false);
      setChecks({ withdraw: false, crossPeriod: false });
      confirm(false);
      notify(true);
      move("permission");
    } catch {
      if (id === seq.current) fail(true);
    } finally {
      if (id === seq.current) wait(false);
    }
  }
  const trialLabel = t(
    "关联试算，确认原件后再判分或保存",
    "Link preview. Verify sources before scoring or saving.",
    "關聯試算，核實原件後再評分或儲存",
    "연결 미리보기입니다. 채점·저장 전 원본을 확인하세요.",
    "関連付けの試算です。採点・保存前に原本を確認してください。",
  );
  return (
    <section className={css.root} data-mv-desk="" aria-busy={waiting}>
      <div className={ui.row}>
        <h3 ref={title} tabIndex={-1}>
          {c.title}
        </h3>
        <button type="button" data-mv-close="" className="cc-link" onClick={close}>
          {c.base.cancel}
        </button>
      </div>
      <small>
        {c.base.branch} · {branch.map((n) => "#" + n).join(" → ")}　{c.start} · {details(m).length} ·{" "}
        {c.mode[rules.mode]}
      </small>
      {stage === "statements" ? (
        <Statements
          locale={locale}
          sample={sample}
          scope={scope}
          branch={branch}
          busy={busy}
          note={note}
          binding={binding}
          pending={pending}
          group={group}
          save={save}
        />
      ) : stage === "permission" ? (
        <>
          <p>
            {t(
              "先核实期初清单。后续变更只在这里试算，退出不改原判或工时。",
              "Verify the opening list first. This review leaves the original decision and time untouched.",
              "先核實期初清單。只在此試算，退出不改原判或工時。",
              "기초 목록부터 확인하세요. 기존 판정과 작업 시간은 유지됩니다.",
              "まず期首一覧を確認してください。元の判定と作業時間は変わりません。",
            )}
          </p>
          {(old || note.batch?.statement) && !cleared && (
            <small data-mv-bookmark="">
              {t(
                "已暂存位置。请重选相同资料并核对时间和判定口径。",
                "Progress found. Reselect the same materials, period and rules.",
                "已暫存位置。請重選相同資料、時間與規則。",
                "저장 위치가 있습니다. 동일한 자료와 기간, 규칙을 다시 선택하세요.",
                "記録あり。同じ資料、期間、規則を再選択してください。",
              )}
            </small>
          )}
          {cleared && (
            <p role="status" data-mv-cleared="">
              {t(
                "已清除本页变更资料和回看记录。请保存整周以更新本机进度。",
                "Changes and previews cleared. Save the week to update the local bookmark.",
                "已清除變更及回看記錄。請儲存整週進度。",
                "변경 및 미리보기를 삭제했습니다. 주간 진행을 저장하세요.",
                "変更とプレビューを消去しました。週の記録を保存してください。",
              )}
            </p>
          )}
          <label className={ui.check}>
            <input
              type="checkbox"
              data-mv-authorize=""
              checked={accepted}
              onChange={(e) => accept(e.target.checked)}
            />
            {t(
              "已核实这批期初明细均已签收，允许在本次复核中使用",
              "These opening items were received. I authorize this review.",
              "已核實期初明細均已簽收，允許本次複核使用",
              "기초 내역의 수령을 확인하고 이번 검토에 사용합니다",
              "期首の各明細は受領済みで、今回の照合で使用できます",
            )}
          </label>
          <button
            type="button"
            className="cc-primary"
            data-st-open=""
            disabled={!accepted}
            onClick={() => {
              notify(false);
              move("statements");
            }}
          >
            {t("从原话核对", "Review original wording", "從原話核對", "원문으로 검토", "原文から確認")}
          </button>
          <button
            className="cc-button"
            type="button"
            disabled={!accepted}
            data-mv-begin=""
            onClick={() => {
              move("notice");
              notify(false);
            }}
          >
            {t("选择后续材料", "Choose later records", "選擇後續資料", "후속 자료 선택", "後続資料を選択")}
          </button>
        </>
      ) : (
        <div style={stage === "notice" ? undefined : { display: "none" }}>
          <fieldset disabled={waiting || busy} className={ui.plain}>
            <label className={ui.check}>
              <input
                type="checkbox"
                data-mv-convert=""
                checked={kg}
                onChange={(e) => convert(e.target.checked)}
              />
              {t(
                "两份快照已确认可按 1 kg = 1,000 g 换算",
                "I verified that 1 kg = 1,000 g applies to these snapshots",
                "兩份快照已確認按 1 kg = 1,000 g 換算",
                "두 원본 간 1 kg = 1,000 g 환산 확인",
                "両版で 1 kg = 1,000 g の換算を確認済み",
              )}
            </label>
            <MovementNotice locale={locale} base={m} sample={sample} onApply={(set) => void apply(set)} />
            {run && (
              <button className="cc-link" data-mv-cancel-edit="" type="button" onClick={() => move("review")}>
                {t(
                  "放弃本次编辑，返回对照",
                  "Back without applying",
                  "放棄本次編輯並返回",
                  "적용하지 않고 돌아가기",
                  "適用せずに戻る",
                )}
              </button>
            )}
          </fieldset>
        </div>
      )}
      {stage === "review" && run && (
        <div ref={panel} className={ui.stack}>
          {run.restored ? (
            <small data-mv-restored="" role="status">
              {t(
                "已重连原件，判定需重新核对",
                "Sources reconnected. Verify results again.",
                "已重連原件，請重核結果",
                "원본 재연결됨. 판정 재확인 필요",
                "原本を再接続。再確認が必要です",
              )}
              {run.restored.index !== undefined && " · #" + (run.restored.index + 1)}
            </small>
          ) : (
            old && (
              <small data-mv-different="">
                {t(
                  "依据已改变，单独核对。",
                  "Different sources or rules. Start fresh.",
                  "依據已變，分開複核。",
                  "근거 변경, 별도 검토",
                  "前提が変更されたため別に照合します。",
                )}
              </small>
            )
          )}
          {runs.length > 1 && (
            <details data-mv-history="" className={ui.card}>
              <summary>
                {t("先前对照", "Earlier comparisons", "先前對照", "이전 비교", "過去の比較")} ·{" "}
                {runs.length - 1} · {t("最近 5 次", "Last 5", "最近 5 次", "최근 5건", "直近5件")}
              </summary>
              {runs.slice(0, -1).map(({ report: r, serial, trial }) => (
                <div key={serial} className={ui.item}>
                  {trial && <small>{trialLabel}</small>}
                  {iso(r.set.period.start)} – {iso(r.set.period.end)} · {c.view[r.set.period.view]} ·{" "}
                  {c.op[r.set.period.deduct]} · {c.net}{" "}
                  {r.final.complete ? signed(r.ledger.net, r.ledger.closing.unit) : c.pending}
                </div>
              ))}
            </details>
          )}
          {run.trial && (
            <p role="status" data-mv-trial="">
              {trialLabel}
            </p>
          )}
          <MovementReview
            trial={run.trial}
            key={run.serial}
            locale={locale}
            report={run.report}
            onPosition={(e) => {
              const i = run.report.set.events.indexOf(e);
              point(i >= 0 ? i : undefined);
              mark(false);
            }}
            correct={revise}
          />
          <div className={ui.row}>
            <button
              type="button"
              data-mv-edit=""
              className="cc-button"
              disabled={waiting}
              onClick={() => {
                move("notice");
                select(undefined);
                convert(run.conversion);
              }}
            >
              {t(
                "更改资料或期间",
                "Edit sources or period",
                "更改資料或期間",
                "자료·기간 변경",
                "資料・期間を変更",
              )}
            </button>
            {runs.length > 1 && (
              <button
                type="button"
                data-mv-undo=""
                className="cc-link"
                disabled={waiting}
                onClick={() => display(runs.slice(0, -1), jump)}
              >
                {c.undo}
              </button>
            )}
          </div>
          {!sample && (
            <fieldset className={ui.card}>
              <legend>
                {t(
                  "下一候选仅保留检查要求",
                  "Carry forward checks only",
                  "下個候選只保留檢查要求",
                  "다음 후보에는 검토 조건만 유지",
                  "次の候補に確認条件のみ引継ぎ",
                )}
              </legend>
              {(["withdraw", "crossPeriod"] as const).map((k) => (
                <label className={ui.check} key={k}>
                  <input
                    data-mv-carry={k}
                    type="checkbox"
                    checked={checks[k]}
                    onChange={(e) => {
                      setChecks({ ...checks, [k]: e.target.checked });
                      mark(false);
                    }}
                  />
                  {k === "withdraw"
                    ? t("冲销和撤回", "Reversals and withdrawals", "沖銷和撤回", "취소 및 철회", "取消と撤回")
                    : t(
                        "跨期签收与退回时点",
                        "Cutoffs, receipts and returns",
                        "跨期簽收與退回時點",
                        "기간 간 수령 및 반송",
                        "期をまたぐ受領と返品",
                      )}
                </label>
              ))}
            </fieldset>
          )}
          <div className={ui.row}>
            <button
              type="button"
              className="cc-button"
              data-mv-save=""
              onClick={store}
              disabled={busy || waiting || run.trial}
            >
              {t("暂存核对位置", "Bookmark review", "暫存核對位置", "검토 위치 저장", "照合位置を記録")}
            </button>
            <small role="status" data-mv-saved={String(saved)}>
              {saved
                ? sample
                  ? c.base.sample
                  : t(
                      "请再保存整周进度",
                      "Save the week to keep progress",
                      "請再儲存整週進度",
                      "주간 기록도 저장하세요",
                      "週の記録を保存してください",
                    )
                : t(
                    "仅存核验摘要和位置，不存答卷或单据",
                    "Checks and positions only. No records or replies.",
                    "只存核驗摘要與位置，不存答卷或單據",
                    "확인 정보와 위치만 저장",
                    "照合情報と位置だけを記録",
                  )}
            </small>
          </div>
        </div>
      )}
      {(stage !== "permission" || old) && (
        <details className={ui.card} data-mv-revoke="">
          <summary>
            {t(
              "撤回变更资料授权",
              "Withdraw access to change records",
              "撤回變更資料授權",
              "변경 자료 권한 철회",
              "変更資料の許可を撤回",
            )}
          </summary>
          <label className={ui.check}>
            <input
              type="checkbox"
              data-mv-erase=""
              checked={erase}
              onChange={(e) => confirm(e.target.checked)}
            />
            {t(
              "清除变更原文、历史试算和暂存位置。保留期初清单。",
              "Clear notices, prior previews and bookmark. Keep the opening list.",
              "清除變更原文、試算與位置，保留期初清單。",
              "변경 원문·미리보기·저장 위치 삭제. 기초 목록 유지",
              "変更原文・試算・位置を消去。期首は保持",
            )}
          </label>
          <button
            type="button"
            data-mv-drop=""
            className="cc-button"
            disabled={!erase || waiting || busy}
            onClick={() => void clear()}
          >
            {t("确认撤回", "Confirm withdrawal", "確認撤回", "철회 확인", "撤回を確定")}
          </button>
        </details>
      )}
      {error && <small role="alert">{c.error}</small>}
    </section>
  );
}
