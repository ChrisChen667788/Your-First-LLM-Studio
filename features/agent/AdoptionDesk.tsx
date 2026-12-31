import { useState, useLayoutEffect, useRef } from "react";
import { AdoptionSources } from "./AdoptionSources";
import { AdoptionMatch } from "./AdoptionMatch";
import { AdoptionConfirm } from "./AdoptionConfirm";
import { AdoptionQueue } from "./AdoptionQueue";
import { impact } from "./adoption-impact";
import { AdoptionImpact } from "./AdoptionImpact";
import { adoptionCopy, lesson } from "./adoption-copy";
import { separate, target, lookup, bookmark, matches, type Target, type Review } from "./adoption-review";
import { visibleRows, available, blankJob } from "./workload-records";
import type { Source, Credit, Check } from "./adoption-types";
import type { Category } from "./workload-types";
import type { Book } from "./workload-book";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";
type Props = {
  book: Book;
  categories: Category[];
  persisted?: Book;
  locale: string;
  sample: boolean;
  onCommit: (next: Book) => boolean;
  onWrite: (next: Book, del: boolean, disk?: Book) => Promise<boolean>;
  onEdit: (id: string) => void;
  checklist: Check[];
  onChecklist: (v: Check[]) => void;
};
export default function AdoptionDesk(props: Props) {
  const { book, categories, locale, sample, onWrite, persisted } = props;
  const c = adoptionCopy(locale),
    t = c.t;
  const rows = visibleRows(book.history).filter((r) => !r.trial);
  const [session] = useState(() => crypto.randomUUID());
  function free(cat: Category, day = 1): Target {
    const row = available(blankJob("", cat.id, day), rows, cat);
    return { task: row.task, slot: row.slot, day };
  }
  const [pick, choose] = useState<Target>(() =>
    free(categories.find((x) => x.planned !== x.original) ?? categories[0]),
  );
  const cat = categories.find((x) => x.id === pick.task)!;
  const [step, set] = useState(0);
  const [sources, load] = useState<Source[]>([]);
  const [text, edit] = useState("");
  const [credits, apply] = useState<Credit[]>([]);
  const [decision, decide] = useState<Review["decision"]>({ relation: "delivery" });
  const [trail, select] = useState<Review["trail"]>([]);
  const [revision, reset] = useState(0);
  const [document, remount] = useState(0);
  const [busy, wait] = useState(false);
  const [error, warn] = useState(false);
  const [resuming, resume] = useState(false);
  const [verified, verify] = useState(false);
  const [second, continueLesson] = useState(false);
  const [added, keep] = useState(false);
  const [pref, prefer] = useState(book.preference);

  const root = useRef<HTMLElement>(null);
  const ticket = useRef(0);
  const v = { session, target: pick, sources, text, credits, trail, decision };
  const move = (n: number) => {
    warn(false);
    set(n);
  };
  useLayoutEffect(() => {
    root.current?.focus();
  }, [step, revision]);
  useLayoutEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  const complete = book.history.filter((x) => x.row.proof?.session === session && x.assisted);
  function invalidate() {
    verify(false);
    warn(false);
    ticket.current++;
    wait(false);
    decide({ relation: "delivery" });
    select([]);
  }
  function updateCredits(v: Credit[]) {
    invalidate();
    apply(v);
  }
  function updateText(v: string) {
    edit(v);
    updateCredits([]);
  }
  function restart(target: Target, retain = false) {
    if (!retain) {
      load([]);
      edit("");
      continueLesson(false);
    }
    choose(target);
    keep(false);

    resume(false);
    updateCredits([]);
    remount((n) => n + 1);
    reset((n) => n + 1);
    move(0);
  }
  function start() {
    try {
      lookup(book, pick, categories);
      move(1);
    } catch {
      warn(true);
    }
  }
  function demo(short: boolean) {
    const ex = lesson(locale);
    restart(free(cat, short ? 2 : 1));
    load(ex.sources);
    edit(short ? ex.intro : ex.text);
    continueLesson(!short);
    move(2);
  }
  async function saveDraft(check: boolean) {
    const id = ++ticket.current;
    warn(false);
    wait(true);
    try {
      lookup(book, pick, categories);
      if (check && book.pending) {
        const ok = await matches(book.pending, pick, text, sources, credits);
        if (id === ticket.current) {
          verify(ok);
          warn(!ok);
        }
      } else {
        const pending = await bookmark(pick, text, sources, credits);
        if (id === ticket.current) {
          if (!(await onWrite({ ...book, pending, preference: pref }, false)) || id !== ticket.current) return;
          resume(true);
          verify(true);
        }
      }
    } catch {
      if (id === ticket.current) warn(true);
    } finally {
      if (id === ticket.current) wait(false);
    }
  }
  const badge = text.trim()
    ? c.final
    : sources.length
      ? c.draft
      : t("未选材料", "No material selected", "尚未選擇材料", "자료 미선택", "資料未選択");
  const active = rows.filter((x) => x.task === cat.id);
  const current = pick.id && active.find((r) => r.id === pick.id);
  const quota = cat.frequency[1];
  const used = new Set(active.map((x) => x.slot));
  const full = free(cat).slot === undefined;

  const status = (
    <div className={ui.overview}>
      <strong>
        <bdi>{cat.name}</bdi> · {pick.slot ? c.slot + " " + pick.slot : c.extra}
      </strong>
      <span>
        {c.from} · <bdi>{cat.original}</bdi> → {c.planned} · <bdi>{cat.planned}</bdi>
      </span>
      <small>
        {c.dayLabel(pick.day)} · {badge}
        {sources.length > 0 && " · " + sources.length}
      </small>
    </div>
  );
  return (
    <section className={ui.shell} data-ad-desk="" ref={root} tabIndex={-1}>
      <h3>{c.titleText}</h3>
      {step > 0 && status}
      <nav className={ui.bar} aria-label={c.titleText}>
        {c.steps.map((x, i) => (
          <button
            key={x}
            type="button"
            className="cc-button"
            aria-current={i === step ? "step" : undefined}
            data-ad-step={i}
            disabled={(step === 0 && i !== 0) || busy}
            onClick={() => (i === 0 ? restart(pick, true) : move(i))}
          >
            {i + 1} · {x}
          </button>
        ))}
      </nav>
      {step === 0 && (
        <>
          {added && (
            <div role="status" className={ui.recap} data-ad-added="">
              <strong>
                {c.parent} · {complete.length}
              </strong>
              <p>
                {t(
                  "已登记。可继续使用同批材料，每件需另选来源并确认。",
                  "Recorded. Reuse these materials by confirming each job separately.",
                  "已登記。同批材料可另選來源逐件確認。",
                  "기록했습니다. 같은 자료도 건별로 확인하세요.",
                  "記録しました。同じ資料でも一件ずつ確認します。",
                )}
              </p>
              {second && (
                <button className="cc-button" type="button" data-ad-second="" onClick={() => demo(true)}>
                  {t(
                    "再核对一条短讯",
                    "Review the short note",
                    "再核對一則短訊",
                    "짧은 메시지 확인",
                    "短い通知も確認",
                  )}
                </button>
              )}
            </div>
          )}
          {book.pending && (
            <div className={ui.recap} data-ad-pending="">
              <b>
                {c.pendingText} · {categories.find((x) => x.id === book.pending?.task)?.name} ·{" "}
                {c.dayLabel(book.pending.day)}
              </b>
              <small>
                {t(
                  "请按原顺序重选回复、成稿及片段。",
                  "Reselect the same replies, final and parts in order.",
                  "請依原順序重選回覆、成稿與片段。",
                  "원래 순서로 답변, 최종본, 구간을 다시 선택하세요.",
                  "同じ順に回答、完成稿、範囲を選び直してください。",
                )}{" "}
                {book.pending.positions.map((x) => "#" + (x + 1)).join(" ")}
              </small>
              <button
                type="button"
                className="cc-button"
                data-ad-resume=""
                onClick={() => {
                  const p = book.pending!;
                  const a = { task: p.task, id: p.id, slot: p.slot, day: p.day };
                  try {
                    lookup(book, a, categories);
                    restart(a);
                    resume(true);
                    move(1);
                  } catch {
                    warn(true);
                  }
                }}
              >
                {c.next}
              </button>
            </div>
          )}
          <div className={css.box} data-ad-target="">
            <label>
              {c.work}
              <select
                data-ad-cat=""
                value={cat.id}
                onChange={(e) => restart(free(categories.find((x) => x.id === e.target.value)!))}
              >
                {categories.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c.parent}
              <select
                data-ad-job=""
                value={current ? current.id : ""}
                onChange={(e) => {
                  const r = active.find((x) => x.id === e.target.value);
                  restart(r ? target(r) : free(cat), true);
                }}
              >
                <option value="">{c.newJob}</option>
                {active.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    #{i + 1} · {c.dayLabel(r.day)} · {c.outcomes[r.result]} ·{" "}
                    {r.extra ? c.extra : c.slot + " " + r.slot}
                  </option>
                ))}
              </select>
            </label>
            {!current && (
              <>
                <div className={css.columns}>
                  <label>
                    {c.day}
                    <select
                      data-ad-day=""
                      value={pick.day}
                      onChange={(e) => choose({ ...pick, day: +e.target.value })}
                    >
                      {[1, 2, 3, 4, 5, 6, 7].map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                  {pick.slot !== undefined && (
                    <label>
                      {c.slot}
                      {quota <= 256 ? (
                        <select
                          data-ad-slot=""
                          value={pick.slot}
                          onChange={(e) => choose({ ...pick, slot: +e.target.value })}
                        >
                          {Array.from({ length: quota }, (_, n) => n + 1)
                            .filter((n) => !used.has(n))
                            .map((n) => (
                              <option key={n} value={n}>
                                #{n}
                              </option>
                            ))}
                        </select>
                      ) : (
                        <input
                          type="number"
                          data-ad-slot=""
                          min={1}
                          max={quota}
                          value={pick.slot || ""}
                          onChange={(e) => {
                            choose({ ...pick, slot: +e.target.value });
                            warn(false);
                          }}
                        />
                      )}
                    </label>
                  )}
                </div>
                {full ? (
                  <small>
                    {t(
                      "这类工作已没有空位。新交付将单列，也可选择上方记录补记。",
                      "No open slots. Log separately or choose an existing delivery above.",
                      "此類已無空位。新交付另列，亦可選擇上方紀錄補記。",
                      "빈자리가 없습니다. 별도 기록하거나 기존 작업을 선택하세요.",
                      "空きがありません。別件として記録するか既存の納品を選択してください。",
                    )}
                  </small>
                ) : (
                  <label>
                    <input
                      type="checkbox"
                      data-ad-extra=""
                      checked={pick.slot === undefined}
                      onChange={(e) =>
                        choose(e.target.checked ? { ...pick, slot: undefined } : free(cat, pick.day))
                      }
                    />
                    {c.extra}
                  </label>
                )}
              </>
            )}
            {current && (
              <button type="button" className="cc-link" data-ad-manual="" onClick={() => props.onEdit(current.id)}>
                {c.pages[0]} · {c.edit}
              </button>
            )}
            {status}
            <button type="button" className="cc-primary" data-ad-start="" onClick={start}>
              {c.select}
            </button>
            {sample && (
              <button className="cc-button" type="button" data-ad-demo="" onClick={() => demo(false)}>
                {t(
                  "演练周报和短讯",
                  "Try a report and a short note",
                  "演練週報與短訊",
                  "주간 보고서와 메시지 연습",
                  "週報と短い通知を試す",
                )}
              </button>
            )}
          </div>
          <AdoptionQueue
            c={c}
            book={book}
            persisted={persisted}
            categories={categories}
            onDrop={(next, disk) => {
              restart(free(cat));
              onWrite(next, true, disk);
            }}
          />
          <AdoptionImpact
            {...props}
            onEdit={(id) => {
              const r = rows.find((x) => x.id === id);
              const hint = impact(book, categories).rows.find((x) => x.row.id === id);
              if (r && (!hint?.hint || hint.conflict || hint.open)) {
                restart(target(r));
                root.current?.focus();
              } else props.onEdit(id);
            }}
          />
        </>
      )}
      {second && step > 0 && (
        <p className={ui.recap}>
          {t(
            "周报前言来自 B，第 2 条是副本。表格用 A，备注由人工补充。忽略未结束的第 4 条。",
            "Use B for the opening, A for the table and human credit for the note. Skip copy 2 and partial 4.",
            "週報前言來自 B，表格用 A，備註由人工補充。略過副本 2 與殘缺回覆 4。",
            "도입은 B, 표는 A, 메모는 사람이 작성했습니다. 복사본 2와 미완성 4를 제외하세요.",
            "前文は B、表は A、注記は人手です。複製 2 と未完了 4 は除きます。",
          )}
        </p>
      )}
      {step > 0 && (
        <>
          <div hidden={step !== 1}>
            <AdoptionSources
              key={revision}
              locale={locale}
              preference={pref}
              onPreference={prefer}
              sources={sources}
              onChange={(v) => {
                load(v);
                remount((n) => n + 1);
                updateCredits([]);
              }}
            />
          </div>
          <div hidden={step !== 2}>
            <AdoptionMatch
              key={document}
              locale={locale}
              planned={cat.planned}
              original={cat.original}
              text={text}
              sources={sources}
              credits={credits}
              onChange={updateCredits}
              onText={updateText}
            />
          </div>
          {step === 3 ? (
            <AdoptionConfirm
              book={book}
              categories={categories}
              c={c}
              item={v}
              verified={!resuming || verified}
              onChange={(d, v) => {
                decide(d);
                select(v);
              }}
              onDone={(next) => {
                if (props.onCommit({ ...next, preference: pref, pending: resuming ? undefined : book.pending })) {
                  const r = visibleRows(next.history),
                    slot = available(blankJob(crypto.randomUUID(), cat.id), r, cat).slot;
                  restart({ task: cat.id, day: pick.day, slot }, true);
                  if (decision.split) {
                    edit(separate(v).next);
                    continueLesson(false);
                    choose({ task: cat.id, day: pick.day });
                  }
                  keep(decision.relation !== "copy");
                }
              }}
            />
          ) : (
            <button type="button" data-ad-next="" className="cc-primary" onClick={() => move(step + 1)}>
              {c.next} · {c.steps[step + 1]}
            </button>
          )}
          {!sample && (
            <div className={css.box}>
              <small>
                {t(
                  "保存本页记录和一份待核标记。仅存范围、格式与本机校验值。",
                  "Save this journal and one pending marker with range, format and local checksum.",
                  "儲存本頁紀錄與一份待核標記，僅留範圍、格式和校驗值。",
                  "기록과 대기 표시 하나를 저장합니다. 범위, 형식과 확인값만 보관합니다.",
                  "記録と保留マーク一件を保存。範囲、形式、照合値のみ保持します。",
                )}
              </small>
              <button
                type="button"
                className="cc-button"
                disabled={busy || (!text.trim() && !sources.length)}
                data-ad-bookmark=""
                onClick={() => void saveDraft(resuming)}
              >
                {resuming ? c.compareAgain : c.pendingText} {resuming && verified ? "✓" : ""}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{resuming ? c.changedFile : c.rejected}</p>}
      <small>{c.content}</small>
      {(sources.length > 0 || text.length > 0) && (
        <button className="cc-link" type="button" data-ad-clear="" onClick={() => restart(free(cat))}>
          {c.resetText}
        </button>
      )}
    </section>
  );
}
