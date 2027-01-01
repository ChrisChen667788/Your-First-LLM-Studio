"use client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { matches, type Book, type Group } from "./choice-pair";
import { readChoice, readRules, saveChoice, localKeys, type Scope } from "./choice-pair-store";
import type { ChoiceWords } from "./choice-pair-copy";
import css from "./LocateDesk.module.css";

type Props = {
  book: Book;
  group: Group | undefined;
  scope: Scope;
  words: ChoiceWords;
  load: (b: Book) => void;
};
type Command = "save" | "load" | "erase";
export default function ChoicePairArchive({ book, group, scope, words: w, load }: Props) {
  const [base, set] = useState<string | null>(null);
  const [intent, setIntent] = useState<{ op: Command; book: Book; key: string }>();
  const key = JSON.stringify(group);
  const action = intent?.book === book && intent.key === key ? intent.op : undefined;
  function ask(op?: Command) {
    setIntent(op ? { op, book, key } : undefined);
  }
  const [status, notice] = useState<"saved" | "empty" | "stale" | "bad" | "other">();
  const [busy, wait] = useState(false);
  const [count, size] = useState<number>();
  const [confirmed, saved] = useState<Book>();
  const epoch = useRef(0);
  const head = useRef<HTMLButtonElement>(null);
  const slot = localKeys[scope];
  const available = !!base && status !== "stale";
  useLayoutEffect(() => {
    const stamp = epoch;
    return () => {
      stamp.current++;
    };
  }, [book, group?.a, group?.b]);
  useEffect(() => {
    function sync(e: StorageEvent) {
      if (e.key === slot || e.key === null) {
        epoch.current++;
        setIntent(undefined);
        notice("stale");
        size(undefined);
        set(null);
      }
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [slot]);
  function inspect() {
    ask(undefined);
    notice(undefined);
    size(undefined);
    try {
      const raw = localStorage.getItem(slot);
      set(raw);
      if (raw === null) {
        notice("empty");
        return;
      }
      if (scope === "book") {
        const prior = readChoice(raw);
        size(prior.jobs.length);
        if (!matches(group, prior.group)) notice("other");
      } else {
        readRules(raw);
        size(1);
      }
    } catch {
      notice("bad");
    }
  }
  async function apply(op: Command) {
    if (busy || book.sample || status === "stale") return;
    const id = ++epoch.current;
    ask(undefined);
    wait(true);
    head.current?.focus();
    try {
      if (op === "load") {
        if (!base || localStorage.getItem(slot) !== base) {
          notice("stale");
          return;
        }
        const next = scope === "book" ? readChoice(base) : { ...book, rules: readRules(base) };
        if (scope === "book" && !matches(group, next.group)) {
          notice("other");
          return;
        }
        load(next);
        notice(undefined);
        return;
      }
      const r = await saveChoice(scope, base, op === "save" ? book : null, () => epoch.current === id);
      if (id !== epoch.current || r.conflict) {
        notice("stale");
        return;
      }
      set(r.raw);
      saved(r.raw ? book : undefined);
      notice(r.raw ? "saved" : "empty");
      size(r.raw ? (scope === "book" ? book.jobs.length : 1) : undefined);
    } catch {
      notice("bad");
    } finally {
      wait(false);
    }
  }
  const label =
    status === "saved" && book !== confirmed
      ? undefined
      : status === "other"
        ? w.status.other
        : status
          ? w[status]
          : undefined;
  return (
    <div className={css.panel} data-cp-slot={scope}>
      <strong>
        {w.scope[scope]}
        {count !== undefined && scope === "book" ? " · " + count : ""}
      </strong>
      <div className={css.line}>
        <button
          type="button"
          className="cc-link"
          ref={head}
          data-cp-inspect={scope}
          onClick={inspect}
          disabled={busy}
        >
          {w.inspect}
        </button>
        <button
          type="button"
          className="cc-button"
          data-cp-save={scope}
          disabled={
            busy ||
            status === "stale" ||
            (scope === "book" && (!book.jobs.length || !matches(book.group, group)))
          }
          onClick={() => (available ? ask("save") : void apply("save"))}
        >
          {w.save}
        </button>
        {available && (
          <>
            <button
              type="button"
              className="cc-button"
              data-cp-load={scope}
              disabled={busy || status === "other" || status === "bad"}
              onClick={() => ask("load")}
            >
              {w.load}
            </button>
            <button
              type="button"
              className="cc-link"
              data-cp-erase={scope}
              disabled={busy}
              onClick={() => ask("erase")}
            >
              {w.erase}
            </button>
          </>
        )}
      </div>
      {label && (
        <small role="status" data-cp-notice={scope}>
          {label}
        </small>
      )}
      {action && (
        <div className={css.highlight}>
          <strong>{action === "save" ? w.replaceLocal : action === "load" ? w.replacePage : w.erase}</strong>
          <div className={css.line}>
            <button
              type="button"
              className="cc-link"
              data-cp-cancel={scope}
              onClick={() => {
                ask(undefined);
                head.current?.focus();
              }}
            >
              {w.cancel}
            </button>
            <button
              type="button"
              className="cc-button"
              data-cp-apply={scope}
              onClick={() => void apply(action)}
            >
              {w.apply}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
