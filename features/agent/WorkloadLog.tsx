import { useState, useLayoutEffect, useRef } from "react";
import { route, type Category } from "./workload-types";
import type { Words } from "./workload-copy";
import { validTakeover, blankJob, available, gaps, visibleRows, type Entry } from "./workload-records";
import { canObserve } from "./workload-trial";
import { revise, type Book } from "./workload-book";
import { Before, Effort, Outcome, Evidence, Amount } from "./WorkloadFields";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";
import style from "./Workload.module.css";

type Props = {
  categories: Category[];
  book: Book;
  c: Words;
  locale: string;
  focusId?: string;
  onDraft: (id: string) => void;
  onSelect: (id?: string) => void;
  onCommit: (v: Book) => void;
};
function fresh(props: Props, prev?: Entry, trial = false) {
  const { book, categories, focusId } = props;
  const rows = visibleRows(book.history);
  if (focusId && !prev) {
    const row = rows.find((x) => x.id === focusId);
    if (row) return row;
  }
  const task = trial ? book.trial?.draft.task : prev?.task;
  const cat =
    categories.find((x) => x.id === task) ??
    categories.find((x) => x.planned !== x.original) ??
    categories[0];
  return available(blankJob(crypto.randomUUID(), cat.id, prev?.day ?? 1, trial), rows, cat);
}
export function WorkloadLog(props: Props) {
  const { book, categories, c, locale, onCommit, onSelect } = props,
    t = c.t;
  const rows = visibleRows(book.history);
  const [j, set] = useState(() => fresh(props));
  const [timeOK, time] = useState(true),
    [linkOK, link] = useState(true);
  const [review, preview] = useState<Book>();
  const [failed, fail] = useState(false);
  const [revision, bump] = useState(0);
  const focus = useRef(false),
    region = useRef<HTMLDivElement>(null),
    prompt = useRef<HTMLButtonElement>(null);
  const old = rows.find((x) => x.id === j.id);
  const cat = categories.find((x) => x.id === j.task)!;
  const fields = { c, j, patch, cat };
  function patch(q: Partial<Entry>) {
    set({ ...j, ...q });
    preview(undefined);
    fail(false);
  }
  function restart(next: Entry) {
    focus.current = true;
    set(next);
    preview(undefined);
    time(true);
    link(true);
    fail(false);
    bump((n) => n + 1);
  }
  useLayoutEffect(() => {
    if (review) prompt.current?.focus();
    else if (focus.current || props.focusId) {
      region.current?.querySelector<HTMLElement>("[data-use-field=result]")?.focus();
      focus.current = false;
    }
  }, [review, revision, props.focusId]);
  function submit() {
    try {
      const updated = revise(book, j, categories);
      if (old && !review) {
        preview(updated);
        return;
      }
      onCommit(updated);
      if (props.focusId) onSelect();
      restart(fresh({ ...props, book: updated }, j, !!j.trial && canObserve(updated.trial)));
    } catch {
      fail(true);
    }
  }
  function changeTask(id: string) {
    const next = categories.find((x) => x.id === id)!;
    const q = available(j, rows, next);
    if (j.extra) {
      q.extra = true;
      q.slot = undefined;
    }
    // Changing the model assignment invalidates model-relative claims and reference costs.
    if (cat.id !== next.id) q.proof = undefined;
    if (cat.planned !== next.planned || cat.original !== next.original) {
      q.result = "unknown";
      q.attempt = "unknown";
      q.reason = undefined;
      q.secondary = undefined;
      q.events = undefined;
      q.reference = undefined;
      q.timing = undefined;
      q.remaining = undefined;
    }
    if (q.attempt === "mixed") q.attempt = "unknown";
    restart({ ...q, parts: undefined });
    preview(undefined);
    fail(false);
  }
  const previous = book.history.filter((x) => x.row.id === j.id);
  const list = gaps(rows, categories, !!j.trial);
  return (
    <div ref={region} data-use-entry="" className={css.study}>
      <div className={ui.kv}>
        <strong>{old ? c.edit : c.open}</strong>
        <span>
          {j.trial ? c.period : c.main} · {rows.filter((x) => !!x.trial === !!j.trial).length}
        </span>
      </div>
      <div key={revision} className={css.study}>
        {canObserve(book.trial) && !old && (
          <label>
            <input
              type="checkbox"
              data-use-trial=""
              checked={!!j.trial}
              onChange={() => restart(fresh(props, undefined, !j.trial))}
            />
            {c.period}
          </label>
        )}
        {j.trial && (
          <small>
            {t(
              "沿用调整前的称呼。直接换回原模型请选另一模型和直接绕过。",
              "Use pre-trial labels. For an immediate return, select another model and bypassed.",
              "沿用調整前的稱呼。直接換回請選另一模型和直接略過。",
              "시험 전 명칭을 사용합니다. 바로 복귀한 경우 다른 모델과 건너뜀을 선택하세요.",
              "試行前の呼称です。すぐ戻した場合は別モデルと試さず変更を選択。",
            )}
          </small>
        )}
        <div className={css.columns}>
          <label>
            {c.steps[0]}
            <select data-use-task="" value={j.task} onChange={(e) => changeTask(e.target.value)}>
              {categories.map((x) => (
                <option value={x.id} key={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.day}
            <select
              data-use-day=""
              value={j.day}
              disabled={!!old}
              onChange={(e) => patch({ day: +e.target.value })}
            >
              {Array.from({ length: j.trial ? (book.trial?.study?.days ?? 7) : 7 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        </div>
        <div className={style.assignment}>
          <bdi>{cat.name}</bdi>
          <strong>
            {c.planned} · <bdi>{cat.planned}</bdi>
          </strong>
        </div>
        <div className={css.columns}>
          <label>
            <input
              type="checkbox"
              data-use-extra=""
              checked={j.extra}
              disabled={!cat.frequency[1]}
              onChange={(e) =>
                patch(
                  e.target.checked
                    ? { extra: true, slot: undefined }
                    : { extra: false, slot: available(j, rows, cat).slot },
                )
              }
            />
            {c.extra}
          </label>
          {!j.extra && (
            <Amount
              id="slot"
              label={c.slot + " / " + cat.frequency[1]}
              min={1}
              max={cat.frequency[1]}
              value={j.slot}
              integer
              change={(slot) => patch({ slot })}
            />
          )}
        </div>
        <Before
          c={c}
          j={j}
          patch={patch}
          locked={!!old || j.result !== "unknown" || j.attempt !== "unknown"}
        />
        <Outcome {...fields} />
        <Effort {...fields} locale={locale} onValid={time} />
        <Evidence {...fields} onValid={link} />
        {old && (
          <details className={css.box}>
            <summary>
              {t("修订历史", "Revision history", "修訂歷程", "수정 기록", "変更履歴")} · {previous.length}
            </summary>
            {previous.map(({ row: x }, i) => (
              <div key={i}>
                {i + 1} · {categories.find((a) => a.id === x.task)?.name} · {c.outcomes[x.result]} ·{" "}
                {c.route[route(x)]} · {c.costs.redo} {x.costs.redo ?? "—"} s
              </div>
            ))}
          </details>
        )}
      </div>
      {review && old && (
        <div className={ui.feature} data-use-preview="">
          <strong>
            {c.route[route(old)]} → {c.route[route(j)]}
          </strong>
          {gaps(visibleRows(review.history), categories, !!j.trial).map((x, i) => (
            <div key={x.category.id}>
              {x.category.name} · {t("缺口", "Missing", "缺口", "누락", "未記録")} {list[i].low}–
              {list[i].high} → {x.low}–{x.high}
            </div>
          ))}
          <small>
            {t(
              "保留旧记录，重新核对试用结论。",
              "Keep earlier versions and reassess trial results.",
              "保留舊紀錄，重核試用結果。",
              "이전 기록을 보존하고 시험 결과를 재검토합니다.",
              "以前の記録を残し試行結果を再確認します。",
            )}
          </small>
        </div>
      )}
      {failed && <p role="alert">{c.error}</p>}
      <div className={ui.actions}>
        <button
          ref={prompt}
          className="cc-primary"
          type="button"
          data-use-save=""
          disabled={!timeOK || !linkOK || !validTakeover(j)}
          onClick={submit}
        >
          {review ? c.confirm : old ? c.preview : c.save}
        </button>
        <button
          className="cc-link"
          type="button"
          data-use-reset=""
          onClick={() => {
            if (props.focusId) onSelect();
            restart(fresh(props, j));
          }}
        >
          {c.cancel}
        </button>
      </div>
      {rows.length > 0 && (
        <section className={css.box} data-use-rows="">
          <strong>
            {t("逐件核对", "Entries", "逐件核對", "건별 확인", "一件ずつ確認")} · {rows.length}
          </strong>
          {rows
            .slice()
            .reverse()
            .map((r, i) => (
              <div key={r.id} className={style.record}>
                <button
                  type="button"
                  className={style.item}
                  data-use-row={r.id}
                  onClick={() => {
                    if (props.focusId !== r.id) onSelect(r.id);
                    else restart(r);
                  }}
                >
                  <span>
                    #{rows.length - i} · {categories.find((x) => x.id === r.task)?.name} ·{" "}
                    {r.trial ? c.period : c.main} {r.day}
                    {r.extra ? " · " + c.extra : ""}
                  </span>
                  <b>
                    {route(r) === "unknown" && r.result !== "unknown" ? c.outcomes[r.result] + " · " : ""}
                    {c.route[route(r)]}
                  </b>
                </button>
                {!r.trial && (
                  <button
                    type="button"
                    className="cc-button"
                    data-review-open={r.id}
                    onClick={() => props.onDraft(r.id)}
                  >
                    {c.drafts} · {book.sheets?.find((s) => s.job === r.id)?.drafts.length ?? 0}
                  </button>
                )}
              </div>
            ))}
        </section>
      )}
    </div>
  );
}
