"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { ReviewDeskProps } from "./RevisionDesk";
import { lineage, replaceSheet, type Sheet } from "./revision-ledger";
import { comparison, type Originals } from "./revision-review";
import { visibleRows, type Entry } from "./workload-records";
import type { Check } from "./adoption-types";
import { unpack } from "./workload-book";
import type { Progress, BatchCarry } from "./batch-record";
import { fmt } from "./crossover-copy";
import { basisWords } from "./basis-copy";
import { optionsFor, identified, initialTarget, type Focus } from "./basis-verdict";
import type { AnswerPair, Target } from "./basis-types";
import {
  affectedNotes,
  basisWeek,
  updateNote,
  withdrawAttachment,
  inFocus,
  forBranch,
  type Note,
  type ActiveCheck,
} from "./basis-record";
import { deferredPanel } from "./continuation-panel";
import css from "./Continuation.module.css";
import ui from "./BasisDesk.module.css";
const { Panel: Batch } = deferredPanel(() => import("./BatchDesk"));
const { Panel: Inquiry } = deferredPanel(() => import("./BasisInquiry"));
type Props = ReviewDeskProps & { sheet: Sheet; originals: Originals; job: Entry };
const positions = ["object", "field", "previous", "expected", "unit"] as const;
export function BasisDesk({
  sheet,
  job,
  locale,
  book,
  verified,
  onVerify,
  originals,
  sample,
  onCommit,
  busy,
  onBack,
  onWrite,
  raw,
  categories,
  onChecklist,
  checklist,
}: Props) {
  const c = basisWords(locale),
    { t } = c;
  const [focus, select] = useState<Focus>();
  const [editing, lock] = useState(false);
  const [target, setTarget] = useState<Target>();
  const [pair, reuse] = useState<AnswerPair>();
  const [batch, openBatch] = useState<{ id: string; answers?: AnswerPair }>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const [forget, preview] = useState<string>();
  const [bad, warn] = useState(false);
  const first = useRef<HTMLButtonElement>(null),
    title = useRef<HTMLHeadingElement>(null);
  const restore = useRef(false);
  useLayoutEffect(() => {
    if (!batch && trigger.current) {
      trigger.current.focus();
      trigger.current = null;
      return;
    }
    if (focus && !editing) title.current?.focus();
    else if (!focus && restore.current) {
      first.current?.focus();
      restore.current = false;
    }
  }, [focus, editing, batch]);
  const path = lineage(sheet);
  const anchors = path
    .slice()
    .reverse()
    .flatMap((d) =>
      d.marks
        .filter((m) => m.issue && m.cause === "fact")
        .map((m) => ({ draft: d.id, slot: m.index, issue: m.issue!, field: m.index })),
    );
  if (!anchors.length) return null;
  const selected = path.find((x) => x.id === focus?.draft);
  const items = selected ? comparison(sheet, selected, originals) : undefined;
  const slot = focus && items?.[focus.slot];
  const draftNumber = (id: string) => sheet.drafts.findIndex((v) => v.id === id) + 1;
  const applied = forBranch(sheet);
  const previous = applied.find((n) => focus && inFocus(n, focus));
  const another =
    focus &&
    items &&
    optionsFor(items, focus.slot).find(
      (i) =>
        i !== focus.field &&
        items[i].name &&
        items[i].after !== target?.object &&
        identified(initialTarget(items, i)) &&
        !applied.some((n) => inFocus(n, { ...focus, field: i })),
    );
  const stats = basisWeek(book.sheets ?? [], visibleRows(book.history), verified);
  function change(x: Focus) {
    const d = path.find((d) => d.id === x.draft);
    const rows = d && comparison(sheet, d, originals);
    if (!rows?.[x.field] || !optionsFor(rows, x.slot).includes(x.field)) {
      warn(true);
      return;
    }
    warn(false);
    lock(false);
    preview(undefined);
    if (x.draft !== focus?.draft || x.slot !== focus?.slot) reuse(undefined);
    select(x);
    setTarget(initialTarget(rows, x.field));
  }
  function close() {
    restore.current = true;
    reuse(undefined);
    select(undefined);
    setTarget(undefined);
    lock(false);
    preview(undefined);
    warn(false);
  }
  function save(
    n?: Note,
    proof?: ActiveCheck,
    material?: Check["material"],
    more?: AnswerPair,
    group?: AnswerPair,
  ) {
    if (
      !focus ||
      !onCommit({ ...book, sheets: replaceSheet(book.sheets, updateNote(sheet, focus, n)) }, false)
    )
      return false;
    if (n && proof) onVerify(n.id, proof);
    const other = checklist.filter((x) => x.task !== job.task || !x.material);
    if (n && proof && material)
      onChecklist([
        ...other,
        { task: job.task, condition: n.review === "answer" ? "value" : "scope", material, stage: "any" },
      ]);
    else onChecklist(other);
    if (n && group) {
      close();
      openBatch({ id: n.id, answers: group });
    } else if (more && another !== undefined) {
      change({ ...focus, field: another });
      reuse(more);
    } else close();
    return true;
  }
  const disk = forget && raw !== null ? unpack(raw, book.binding, categories) : undefined;
  const refs = forget
    ? Array.from(
        new Map(
          [disk, book].flatMap((b) =>
            b
              ? affectedNotes(b.sheets ?? [], forget).map((x) => [x.note.id, { ...x, owner: b }] as const)
              : [],
          ),
        ).values(),
      )
    : [];
  async function remove() {
    if (!forget || !refs.length) return;
    try {
      const strip = (b: typeof book) => ({ ...b, sheets: withdrawAttachment(b.sheets ?? [], forget) });
      if (await onWrite(strip(book), true, disk ? strip(disk) : undefined)) {
        onChecklist(
          checklist.filter(
            (x) =>
              !x.material ||
              !refs.some((r) => r.owner.sheets?.some((s) => s.job === r.job && s.task === x.task)),
          ),
        );
        onBack();
      } else warn(true);
    } catch {
      warn(true);
    }
  }
  const note = batch && applied.find((n) => n.id === batch.id);
  const anchor = note && path.find((d) => d.id === note.draft);
  const anchorRow = anchor && note && comparison(sheet, anchor, originals)?.[note.field];
  function progress(note: Note, value?: Progress, carry?: BatchCarry) {
    const next = {
      ...sheet,
      basis: sheet.basis?.map((n) => (n.id === note.id ? { ...n, batch: value } : n)),
    };
    if (!onCommit({ ...book, sheets: replaceSheet(book.sheets, next) }, false)) return false;
    const keep = checklist.filter((x) => x.task !== job.task || !x.batch);
    onChecklist(
      carry && !sample
        ? [...keep, { task: job.task, material: "table", condition: "scope", stage: "final", batch: carry }]
        : keep,
    );
    return true;
  }
  return (
    <section className={ui.root} data-basis-desk="">
      {note && anchorRow && (
        <Batch
          key={note.id}
          locale={locale}
          binding={book.binding}
          sample={sample}
          note={note}
          answers={batch?.answers}
          forgetReplies={() => openBatch({ id: note.id })}
          origin={{
            job: job.slot ?? 0,
            draft: draftNumber(note.draft),
            branch: path.map((x) => draftNumber(x.id)),
            object: anchorRow.object ?? "",
            field: anchorRow.name ?? "",
          }}
          save={(p, c) => progress(note, p, c)}
          busy={busy}
          back={() => {
            openBatch(undefined);
            if (!trigger.current) restore.current = true;
          }}
        />
      )}
      {!focus && !note && (
        <button
          type="button"
          ref={first}
          className="cc-primary"
          data-basis-open=""
          disabled={busy}
          onClick={() => change(anchors[0])}
        >
          {c.open}
        </button>
      )}
      {!focus &&
        applied.map((note, i) => (
          <div
            key={note.id}
            className={ui.card}
            data-basis-note=""
            style={batch ? { display: "none" } : undefined}
          >
            <div className={ui.head}>
              <b>
                #{draftNumber(note.draft)} · {c.field} {note.field + 1}
              </b>
              <button type="button" className="cc-link" data-basis-resume={i} onClick={() => change(note)}>
                {c.open}
              </button>
            </div>
            {note.review !== "unknown" && note.a.input && note.b.input && (
              <button
                type="button"
                className="cc-button"
                disabled={busy}
                data-batch-open={i}
                onClick={(e) => {
                  trigger.current = e.currentTarget;
                  openBatch({ id: note.id });
                }}
              >
                {note.batch
                  ? t(
                      "继续核对整批交付",
                      "Resume batch review",
                      "繼續核對整批交付",
                      "일괄 검토 계속",
                      "一括照合を再開",
                    )
                  : t(
                      "核对整批交付",
                      "Check the whole delivery",
                      "核對整批交付",
                      "전체 납품 검토",
                      "納品全体を照合",
                    )}
              </button>
            )}
            {verified.has(note.id) ? (
              <>
                <strong>{c[note.finding]}</strong>
                <small>
                  {c.review} ·{" "}
                  {
                    {
                      unknown: c.unknown,
                      changed: c.source,
                      missing: c.lost,
                      other: c.other,
                      answer: c.issue,
                    }[note.review]
                  }{" "}
                  · {c.retake} {verified.get(note.id)?.requests}
                </small>
                {verified.get(note.id)?.labor && (
                  <small>
                    {t("人工", "Human", "人工", "직접 작업", "人の作業")} ·{" "}
                    {fmt(verified.get(note.id)!.labor!.active, locale, true)} ·{" "}
                    {t("仅等待", "Wait only", "僅等待", "대기만", "待機のみ")} ·{" "}
                    {fmt(verified.get(note.id)!.labor!.wait, locale, true)}
                  </small>
                )}
              </>
            ) : (
              <small>{c.saved}</small>
            )}
          </div>
        ))}
      {focus && target && slot && items && (
        <>
          <div className={ui.head}>
            <h4 tabIndex={-1} ref={title} data-basis-focus="">
              {c.headline}
            </h4>
            <button type="button" className="cc-link" data-basis-cancel="" onClick={close}>
              {c.base.cancel}
            </button>
          </div>
          <small>
            #{job.slot ?? c.base.extra} · {path.map((n) => "#" + draftNumber(n.id)).join(" → ")} · {c.field}{" "}
            {focus.field + 1}
          </small>
          {!editing ? (
            <div className={ui.card} data-basis-picker="">
              <small>{c.intro}</small>
              {pair && (
                <div className={ui.work}>
                  <strong role="status" data-basis-kept="">
                    {t(
                      "已确认上一项，仅沿用这次的两份答卷。请重新核对本字段的资料和生效时间。",
                      "Previous check saved on this page. Only the two replies carry over. Verify this field’s sources and dates.",
                      "已確認上一項，僅沿用這次的兩份答卷。請重新核對本欄資料和生效時間。",
                      "이전 항목을 확인했습니다. 두 답안만 재사용합니다. 이 항목의 자료와 적용 시점을 확인하세요.",
                      "前の項目を確認しました。両回答だけを再利用します。この項目の資料と適用時点を確認してください。",
                    )}
                  </strong>
                  <button type="button" className="cc-link" onClick={() => reuse(undefined)}>
                    {t("重新选答卷", "Choose other replies", "重選答卷", "답안 다시 선택", "回答を選び直す")}
                  </button>
                </div>
              )}
              <label>
                {c.base.issue}
                <select
                  data-basis-anchor=""
                  value={anchors.findIndex((x) => x.slot === focus.slot && x.draft === focus.draft)}
                  onChange={(e) => change(anchors[Number(e.target.value)])}
                >
                  {anchors.map((x, i) => (
                    <option key={x.draft + x.slot} value={i}>
                      #{draftNumber(x.draft)} · {c.field} {x.slot + 1}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {c.focus}
                <select
                  data-basis-field=""
                  value={focus.field}
                  onChange={(e) => change({ ...focus, field: Number(e.target.value) })}
                >
                  {optionsFor(items, focus.slot).map((i) => (
                    <option value={i} key={i}>
                      {i + 1} · {items[i].object} {items[i].name ?? items[i].oldName ?? c.field}
                    </option>
                  ))}
                </select>
              </label>
              <div className={ui.pair}>
                {positions.map((k) => (
                  <label key={k}>
                    {c[k]}
                    <input
                      type="text"
                      maxLength={256}
                      dir="auto"
                      autoComplete="off"
                      spellCheck={false}
                      data-basis-target={k}
                      value={target[k]}
                      readOnly={
                        !!items[focus.field].table &&
                        !!initialTarget(items, focus.field)[k] &&
                        k !== "unit" &&
                        (k === "object" || k === "field" || items[focus.field].kind === "changed")
                      }
                      onChange={(e) => setTarget({ ...target, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              {!items[focus.field].table && (
                <details>
                  <summary>{c.base.preview}</summary>
                  <pre dir="auto">{items[focus.field].before}</pre>
                  <pre dir="auto">{items[focus.field].after}</pre>
                </details>
              )}
              <button
                type="button"
                className="cc-primary"
                data-basis-lock=""
                disabled={!identified(target) || busy}
                onClick={() => lock(true)}
              >
                {c.lock}
              </button>
              {previous && (
                <>
                  <button
                    type="button"
                    className="cc-link"
                    data-basis-remove=""
                    onClick={() => {
                      if (!save()) warn(true);
                    }}
                  >
                    {c.revoke}
                  </button>
                  <details data-basis-withdraw="">
                    <summary>{c.forget}</summary>
                    <div className={css.row}>
                      {[
                        previous.a.source,
                        previous.b.source,
                        previous.a.input,
                        previous.b.input,
                        previous.media,
                        ...(previous.mediaFiles ?? []),
                      ].map(
                        (digest, i) =>
                          digest && (
                            <button
                              key={i}
                              className="cc-button"
                              data-basis-forget={i}
                              type="button"
                              onClick={() => preview(digest)}
                            >
                              {i < 4
                                ? (i % 2 ? "B · " : "A · ") + (i < 2 ? c.base.supply.table : c.base.drafts)
                                : c.media + " " + (i - 4 || "")}
                            </button>
                          ),
                      )}
                    </div>
                    {forget && (
                      <div className={ui.work} data-basis-impact="">
                        <b>{c.affected}</b>
                        {refs.map((x) => (
                          <span key={x.note.id}>
                            #{visibleRows(x.owner.history).findIndex((j) => j.id === x.job) + 1} ·{" "}
                            {c.base.drafts} #
                            {x.owner.sheets
                              ?.find((s) => s.job === x.job)!
                              .drafts.findIndex((d) => d.id === x.note.draft)! + 1}{" "}
                            · {c.field} {x.note.field + 1}
                          </span>
                        ))}
                        <div className={css.row}>
                          <button
                            type="button"
                            className="cc-button"
                            data-basis-purge=""
                            disabled={busy}
                            onClick={() => void remove()}
                          >
                            {c.forget}
                          </button>
                          <button type="button" className="cc-link" onClick={() => preview(undefined)}>
                            {c.base.cancel}
                          </button>
                        </div>
                      </div>
                    )}
                  </details>
                </>
              )}
            </div>
          ) : (
            <Inquiry
              locale={locale}
              busy={busy}
              sample={sample}
              focus={focus}
              target={target}
              binding={book.binding}
              previous={previous}
              pair={pair}
              next={another !== undefined}
              confirm={save}
              back={() => {
                reuse(undefined);
                lock(false);
              }}
            />
          )}
        </>
      )}
      {bad && <p role="alert">{c.fail}</p>}
      {stats.total > 0 && (
        <section className={ui.work} data-basis-week="">
          <h4>{c.week}</h4>
          <dl className={ui.values}>
            <div>
              <dt>{c.admitted}</dt>
              <dd data-basis-admitted="">
                {stats.matched} / {stats.total}
              </dd>
            </div>
            <div>
              <dt>{c.excluded}</dt>
              <dd>
                {stats.excluded} / {stats.unverified}
              </dd>
            </div>
            <div>
              <dt>{c.risk}</dt>
              <dd>
                {stats.risks} / {stats.duplicates}
              </dd>
            </div>
            <div>
              <dt>{c.net}</dt>
              <dd>
                {stats.paired} / {stats.net ?? "—"}
              </dd>
            </div>
          </dl>
          <small>
            {t(
              "按整件工作计时。条件不齐的工作保留在手记中。",
              "Time is per job. Unmatched jobs remain in the journal.",
              "按整件工作計時。條件不齊的工作仍保留。",
              "작업 단위로 시간을 계산합니다. 미확인 기록도 유지합니다.",
              "作業単位で集計し、条件が揃わない作業も記録に残します。",
            )}
          </small>
        </section>
      )}
    </section>
  );
}
