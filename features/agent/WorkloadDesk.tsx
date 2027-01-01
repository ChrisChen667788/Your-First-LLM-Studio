"use client";
import { useRef, useEffect, useState, useLayoutEffect, useMemo } from "react";
import type { JournalProps } from "./WorkloadLauncher";
import type { ActiveCheck } from "./basis-record";
import { workCopy } from "./workload-copy";
import { categoriesFor, exercise, visibleRows } from "./workload-records";
import {
  assignmentKey,
  emptyBook,
  unpack,
  bookKey,
  commitBook,
  savedAfterEdit,
  type Book,
} from "./workload-book";
import { inherit, carry } from "./workload-trial";
import { WorkloadLog } from "./WorkloadLog";
import { WorkloadAccounts } from "./WorkloadAccounts";
import { WorkloadTrial } from "./WorkloadTrial";
import { WorkloadPrivacy } from "./WorkloadPrivacy";
import { WorkloadGaps } from "./WorkloadTime";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";
import style from "./Workload.module.css";

import { deferredPanel } from "./continuation-panel";
const { Panel: RevisionDesk } = deferredPanel(() => import("./RevisionDesk"));
const { Panel: AdoptionDesk } = deferredPanel(() => import("./AdoptionDesk"));
export default function WorkloadDesk({
  sample,
  week,
  candidate,
  receipt,
  locale,
  exception,
  onCarry,
  checklist,
  onChecklist,
}: JournalProps) {
  const c = workCopy(locale),
    t = c.t;
  const categories = useMemo(
    () =>
      sample || !receipt
        ? [
            {
              id: "routine",
              name: c.routine,
              original: "A",
              planned: "B",
              frequency: [12, 12] as [number, number],
              fixed: false,
              critical: false,
              parts: 1,
            },
          ]
        : categoriesFor(week, candidate, receipt),
    [sample, week, candidate, receipt, c.routine],
  );
  const [book, update] = useState<Book>();
  const [checks, setChecks] = useState<ReadonlyMap<string, ActiveCheck>>(new Map());
  const [before, remember] = useState<Book>();
  const [page, go] = useState(sample ? 1 : 0);
  const [raw, stored] = useState<string | null>(null);
  const [notice, say] = useState("");
  const [paused, pause] = useState(false),
    [error, warn] = useState(false),
    [busy, wait] = useState(false);
  const [item, select] = useState<string>();
  const [epoch, reset] = useState(0);
  const region = useRef<HTMLDivElement>(null);
  const [invalid, block] = useState(false);
  useEffect(() => {
    let live = true;
    async function load() {
      if (sample || !receipt) {
        update({ ...emptyBook("0".repeat(64)), history: exercise() });
        return;
      }
      const id = await assignmentKey(receipt);
      if (!live) return;
      const data = localStorage.getItem(bookKey(receipt.binding));
      stored(data);
      const current = data !== null ? unpack(data, id, categories) : emptyBook(id);
      if (!data && exception && categories.some((x) => x.id === exception.task))
        current.trial = inherit(exception);
      update(current);
    }
    void load().catch(() => {
      if (live) block(true);
    });
    return () => {
      live = false;
    };
  }, [receipt, sample, categories, exception]);
  useEffect(() => {
    if (page !== 4 && page !== 5) return;
    const box = region.current?.closest("dialog");
    function close() {
      go(sample ? 1 : 0);
    }
    box?.addEventListener("close", close);
    return () => box?.removeEventListener("close", close);
  }, [page, sample]);
  const ready = !!book;
  useLayoutEffect(() => {
    if (!item || page === 5) region.current?.focus();
  }, [page, epoch, item, ready]);
  function move(k: number, row?: string) {
    say("");
    select(row);
    go(k);
  }
  function commit(next: Book, keep = true) {
    if (!book || busy || paused) return false;
    try {
      const parsed = unpack(JSON.stringify(next), book.binding, categories);
      remember(keep ? book : undefined);
      update(parsed);
      onChecklist([]);
      warn(false);
      onCarry(undefined);
      say(
        t("本页已更新", "Updated on this page", "本頁已更新", "이 화면에 반영됨", "この画面で更新しました"),
      );
      return true;
    } catch {
      warn(true);
      return false;
    }
  }
  async function write(next: Book, erasing: boolean, disk?: Book) {
    if (!book || busy) return false;
    wait(true);
    try {
      if (!erasing) unpack(JSON.stringify(next), book.binding, categories);
      // A range erase may delete saved data, but may never persist unsaved edits.
      if (!sample && receipt && (!erasing || raw !== null)) {
        const data = savedAfterEdit(next, erasing, disk);
        await commitBook(receipt, raw, data);
        stored(data);
        if (!erasing) update(next);
      }
      if (erasing) {
        setChecks(
          (root) =>
            new Map([...root].filter(([id]) => next.sheets?.some((s) => s.basis?.some((n) => n.id === id)))),
        );
        remember(undefined);
        update(next);
        onChecklist([]);
        select(undefined);
        reset((n) => n + 1);
        onCarry(undefined);
      }
      warn(false);
      say(
        erasing
          ? t(
              "已清除所选记录",
              "Selection cleared",
              "已清除所選紀錄",
              "선택한 기록 삭제됨",
              "選択した記録を削除しました",
            )
          : t("已保存到本机", "Saved on device", "已存於本機", "기기에 저장됨", "端末に保存しました"),
      );
      return true;
    } catch {
      warn(true);
      return false;
    } finally {
      wait(false);
    }
  }
  const back = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (page === 0 && back.current) {
      const id = back.current;
      back.current = undefined;
      region.current?.querySelector<HTMLButtonElement>('[data-review-open="' + id + '"]')?.focus();
    }
  }, [page]);
  const [eraseBad, confirmBad] = useState(false);
  if (invalid)
    return (
      <section className={css.study}>
        <p role="alert">{c.conflict}</p>
        {raw !== null && receipt && !sample && (
          <>
            <label>
              <input type="checkbox" checked={eraseBad} onChange={(e) => confirmBad(e.target.checked)} />
              {t(
                "本分工的存档不可读。删除该存档会清除其中全部任务和试用记录，无法撤销。",
                "This journal is unreadable. Permanently remove all its entries and trials.",
                "本分工存檔無法讀取。永久清除其中全部工作與試用紀錄。",
                "기록을 읽을 수 없습니다. 이 분담의 작업과 시험 기록을 영구 삭제합니다.",
                "読み込めない分担記録の作業と試行をすべて削除します。取り消せません。",
              )}
            </label>
            <button
              type="button"
              disabled={!eraseBad || busy}
              className="cc-button"
              onClick={async () => {
                wait(true);
                try {
                  const key = await assignmentKey(receipt);
                  await commitBook(receipt, raw, null);
                  stored(null);
                  update(emptyBook(key));
                  block(false);
                  onCarry(undefined);
                } catch {
                  confirmBad(false);
                } finally {
                  wait(false);
                }
              }}
            >
              {t(
                "清除损坏存档",
                "Remove damaged journal",
                "清除損壞存檔",
                "손상된 기록 삭제",
                "破損した記録を削除",
              )}
            </button>
          </>
        )}
      </section>
    );
  if (!book) return <p role="status">{c.title}…</p>;
  const rows = visibleRows(book.history),
    original = rows.filter((x) => !x.trial);
  const saved = raw !== null && JSON.stringify(book) === raw;
  return (
    <section className={css.study} data-use-shell="" aria-busy={busy}>
      <div className={style.meta}>
        <strong>{sample ? c.sample : c.actual}</strong>
        {paused && <span>{c.paused}</span>}
        {!sample && (
          <small data-use-persisted={saved}>
            {saved
              ? t("已保存", "Saved", "已儲存", "저장됨", "保存済み")
              : t(
                  "仅本页，退出前请按需保存",
                  "Page only. Save before leaving if needed.",
                  "僅本頁，離開前請按需儲存",
                  "현재 화면에서만 유지됩니다. 필요하면 저장하세요.",
                  "この画面のみ。必要な場合は終了前に保存してください。",
                )}
          </small>
        )}
        {before && (
          <button
            type="button"
            data-use-undo=""
            className="cc-link"
            disabled={paused || busy}
            onClick={() => {
              commit(before, false);
              select(undefined);
              reset((n) => n + 1);
            }}
          >
            {c.undo}
          </button>
        )}
      </div>
      <div className={ui.nav} role="group" aria-label={c.title}>
        {c.pages.map((v, i) => (
          <button
            type="button"
            disabled={busy}
            data-use-page={i}
            aria-current={page === i || (i === 0 && page === 5) ? "step" : undefined}
            key={i}
            onClick={() => move(i)}
          >
            {v}
          </button>
        ))}
      </div>
      {notice && (
        <small role="status" data-use-notice="">
          {notice}
        </small>
      )}
      {error && <p role="alert">{c.conflict}</p>}
      <div className={css.study} key={epoch} tabIndex={-1} ref={region} data-use-stage={page}>
        {paused && (page === 0 || page === 2 || page === 4 || page === 5) ? (
          <p>{c.paused}</p>
        ) : page === 5 && item ? (
          <RevisionDesk
            locale={locale}
            jobId={item!}
            verified={checks}
            onVerify={(id, proof) => setChecks((prior) => new Map(prior).set(id, proof))}
            categories={categories}
            book={book}
            sample={sample}
            busy={busy}
            receipt={receipt}
            raw={raw}
            onCommit={commit}
            onWrite={write}
            onBack={() => {
              back.current = item;
              move(0);
            }}
            onChecklist={onChecklist}
            checklist={checklist}
          />
        ) : page === 4 ? (
          <fieldset disabled={busy} className={css.study}>
            <AdoptionDesk
              book={book}
              categories={categories}
              locale={locale}
              sample={sample}
              persisted={raw === null ? undefined : unpack(raw, book.binding, categories)}
              onCommit={commit}
              onEdit={(id) => move(0, id)}
              checklist={checklist}
              onChecklist={onChecklist}
              onWrite={write}
            />
          </fieldset>
        ) : page === 0 ? (
          <WorkloadLog
            key={item ?? "new"}
            categories={categories}
            book={book}
            c={c}
            locale={locale}
            focusId={item}
            onSelect={select}
            onDraft={(id) => move(5, id)}
            onCommit={commit}
          />
        ) : page === 1 ? (
          <>
            <WorkloadAccounts
              locale={locale}
              jobs={original}
              categories={categories}
              sample={sample}
              onLocate={(id) => move(0, id)}
            />
            <WorkloadGaps locale={locale} jobs={original} categories={categories} />
          </>
        ) : page === 2 ? (
          <WorkloadTrial
            locale={locale}
            jobs={rows}
            categories={categories}
            sample={sample}
            value={book.trial}
            onChange={(trial) => commit({ ...book, trial })}
            onCarry={() => {
              const rule = !sample && book.trial ? carry(book.trial, rows) : undefined;
              if (rule) {
                onCarry(rule);
                say(
                  t(
                    "已选中限制。返回复访页可用于第三模型。",
                    "Conditions selected. Return to follow-up for the third model.",
                    "已選限制，回到複查頁可用於第三模型。",
                    "조건을 선택했습니다. 복습 화면에서 세 번째 모델에 적용하세요.",
                    "条件を選択しました。振り返りから次のモデルに引き継げます。",
                  ),
                );
              }
            }}
          />
        ) : (
          <fieldset className={css.study} disabled={busy}>
            <WorkloadPrivacy
              key={book.history.length + "-" + paused}
              c={c}
              categories={categories}
              sample={sample}
              book={book}
              paused={paused}
              persisted={raw === null ? undefined : unpack(raw, book.binding, categories)}
              onPause={() => {
                pause(!paused);
                say("");
              }}
              onWrite={(v, del, disk) => void write(v, del, disk)}
              onImport={commit}
            />
          </fieldset>
        )}
      </div>
    </section>
  );
}
