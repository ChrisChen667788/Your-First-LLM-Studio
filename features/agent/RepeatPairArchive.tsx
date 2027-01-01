"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Bookmark, slot, saveRepeat, readRepeat } from "./repeat-pair";
import type { RepeatWords } from "./repeat-pair-copy";
import { Criteria } from "./RepeatPairCriteria";
import css from "./LocateDesk.module.css";
import style from "./RepeatPairDesk.module.css";

type Props = { anchor: string; book?: Bookmark; w: RepeatWords; onLoad: (ref: Bookmark) => void };
type Action = "load" | "save" | "erase";
type Status = "found" | "empty" | "mismatch" | "invalid" | "stale" | "saved" | "removed";

export default function RepeatPairArchive({ anchor, book, w, onLoad }: Props) {
  const [base, set] = useState<string | null>();
  const [status, note] = useState<Status>();
  const [action, ask] = useState<Action>();
  const [busy, wait] = useState(false);
  const epoch = useRef(0),
    inspectButton = useRef<HTMLButtonElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  useLayoutEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  const reset = (status?: Status) => {
    epoch.current++;
    ask(undefined);
    set(undefined);
    note(status);
    wait(false);
  };
  useEffect(() => {
    function receive(e: StorageEvent) {
      if (e.key === slot || e.key === null) {
        if (base !== undefined || busy) reset("stale");
      }
    }
    window.addEventListener("storage", receive);
    return () => window.removeEventListener("storage", receive);
  }, [base, busy]);
  useLayoutEffect(() => {
    if (action) cancel.current?.focus();
  }, [action]);
  function inspect() {
    reset();
    try {
      const raw = localStorage.getItem(slot);
      set(raw);
      if (raw === null) {
        note("empty");
        return;
      }
      try {
        note(readRepeat(raw).anchor === anchor ? "found" : "mismatch");
      } catch {
        note("invalid");
      }
    } catch {
      note("stale");
    }
  }
  function cancelAction() {
    epoch.current++;
    wait(false);
    ask(undefined);
    inspectButton.current?.focus();
  }
  async function apply() {
    if (busy || base === undefined || !action) return;
    const ticket = ++epoch.current;
    try {
      if (action === "load") {
        if (!base || localStorage.getItem(slot) !== base) throw Error("stale");
        const ref = readRepeat(base);
        if (ref.anchor !== anchor || book) throw Error("scope");
        onLoad(ref);
        reset();
        return;
      }
      if (action === "save" && (!book || book.anchor !== anchor)) throw Error("scope");
      wait(true);
      await saveRepeat(base, action === "save" ? book! : null, () => epoch.current === ticket);
      if (ticket !== epoch.current) return;
      reset(action === "save" ? "saved" : "removed");
    } catch {
      if (ticket !== epoch.current) return;
      reset("stale");
    }
    inspectButton.current?.focus();
  }
  return (
    <section className={css.panel}>
      <small>{w.local}</small>
      <div className={css.line}>
        <button
          type="button"
          className="cc-button"
          ref={inspectButton}
          data-rp-store=""
          disabled={busy}
          onClick={inspect}
        >
          {w.store}
        </button>
        {base !== undefined && !action && (
          <>
            {book && (
              <button type="button" className="cc-button" data-rp-save="" onClick={() => ask("save")}>
                {w.save}
              </button>
            )}
            {status === "found" && !book && (
              <button type="button" className="cc-button" data-rp-load="" onClick={() => ask("load")}>
                {w.load}
              </button>
            )}
            {base !== null && (
              <button type="button" className="cc-link" data-rp-erase="" onClick={() => ask("erase")}>
                {w.erase}
              </button>
            )}
          </>
        )}
      </div>
      {status && (
        <small data-rp-storage={status} role="status">
          {status === "found" && book
            ? w.pinned
            : status === "invalid" || status === "mismatch"
              ? w.state[status]
              : w[status]}
        </small>
      )}
      {action && (
        <div className={css.highlight}>
          <strong>{w[action]}</strong>
          {action === "save" && book && (
            <>
              {base !== null && <strong>{w.replaceNote}</strong>}
              <strong>
                {w.goals[book.goal]} · {w.requirements} {book.rules.length}
              </strong>
              <Criteria w={w} book={book} />
              <details data-rp-exact="">
                <summary>{w.raw}</summary>
                <pre tabIndex={0} className={style.preview} data-rp-preview="">
                  {JSON.stringify(book)}
                </pre>
              </details>
            </>
          )}
          <div className={css.line}>
            <button type="button" className="cc-button" ref={cancel} data-rp-cancel="" onClick={cancelAction}>
              {w.cancel}
            </button>
            <button
              type="button"
              className="cc-primary"
              data-rp-confirm=""
              disabled={busy}
              onClick={() => void apply()}
            >
              {w.confirm} · {w[action]}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
