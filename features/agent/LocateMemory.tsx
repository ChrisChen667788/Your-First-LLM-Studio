"use client";
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import {
  aggregate,
  bookKey,
  checkpoint,
  dimensions,
  readBook,
  resume,
  recordsKey,
  revokeKey,
  revokedSide,
  purgeSide,
  preferenceKey,
  parsePrefs,
  saveBook,
  exclusive,
  type Preferences,
  type Snapshot,
} from "./locate-memory";
import type { Entry, Mark, Side } from "./finding-types";
import type { LocateClues, LocateItem } from "./locate-engine";
import type { Work, Costs, Part, Target } from "./locate-review";
import type { Labels } from "./locate-copy";
import css from "./LocateDesk.module.css";

export function PreferencesPanel({
  prefs,
  apply,
  c,
}: {
  prefs: Preferences;
  apply: (p: Preferences) => void;
  c: Labels;
}) {
  const [draft, set] = useState(prefs);
  const [preview, view] = useState<Preferences>();
  const [message, say] = useState("");
  const request = useRef(0);
  function local(op: "save" | "load" | "clear") {
    request.current++;
    view(undefined);
    try {
      if (op === "save") {
        localStorage.setItem(preferenceKey, JSON.stringify(draft));
        say(c.saved);
      }
      if (op === "clear") {
        localStorage.removeItem(preferenceKey);
        say(c.cleared);
      }
      if (op === "load") {
        const p = parsePrefs(localStorage.getItem(preferenceKey) ?? "");
        view(p);
        say(p ? "" : c.bad);
      }
    } catch {
      say(c.bad);
    }
  }
  function download() {
    const a = document.createElement("a");
    a.download = "studio-review-settings.json";
    a.href = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: "application/json" }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const label = (p: Preferences) => [c.ed.kinds[p.area], c[p.sort], ...p.check.map((k) => c[k])].join(" · ");
  return (
    <details className={css.panel} data-lc-prefs="">
      <summary>{c.prefs}</summary>
      <div className={css.stack}>
        <small>{c.identity}</small>
        <div className={css.columns}>
          {dimensions.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                data-lc-pref={k}
                checked={draft.check.includes(k)}
                onChange={(e) =>
                  set({
                    ...draft,
                    check: e.target.checked ? [...draft.check, k] : draft.check.filter((x) => x !== k),
                  })
                }
              />{" "}
              {c[k]}
            </label>
          ))}
        </div>
        <small>{label(draft)}</small>
        <div className={css.line}>
          <button type="button" className="cc-button" data-lc-save-prefs="" onClick={() => local("save")}>
            {c.save}
          </button>
          <button type="button" className="cc-button" data-lc-load-prefs="" onClick={() => local("load")}>
            {c.load}
          </button>
          <button type="button" className="cc-link" onClick={() => local("clear")}>
            {c.clear}
          </button>
          <button type="button" className="cc-link" data-lc-export="" onClick={download}>
            {c.download}
          </button>
        </div>
        <label>
          {c.load}
          <input
            type="file"
            accept=".json"
            data-lc-import=""
            onChange={async (e) => {
              const id = ++request.current;
              const file = e.target.files?.[0];
              e.target.value = "";
              view(undefined);
              say("");
              if (!file) return;
              try {
                const p = file.size <= 512 ? parsePrefs(await file.text()) : undefined;
                if (request.current !== id) return;
                if (!p) say(c.bad);
                else view(p);
              } catch {
                if (request.current === id) say(c.bad);
              }
            }}
          />
        </label>
        {preview && (
          <div className={css.highlight} data-lc-preview="">
            <span>
              {label(prefs)} → {label(preview)}
            </span>
            <small>
              {c.empty} · {c.lead}
            </small>
            <button
              type="button"
              className="cc-button"
              data-lc-use-prefs=""
              onClick={() => {
                apply(preview);
                set(preview);
                view(undefined);
              }}
            >
              {c.import}
            </button>
          </div>
        )}
        {message && <small role="status">{message}</small>}
      </div>
    </details>
  );
}

type Props = {
  c: Labels;
  from: Entry;
  mark: Mark;
  context: () => Promise<string>;
  which: Target;
  pages: Part[];
  clues: LocateClues;
  items: LocateItem[];
  w: Work;
  measure: Costs;
  restore: (w: Work, next?: string) => void;
  release: () => void;
};
function channel() {
  try {
    return new BroadcastChannel(revokeKey);
  } catch {
    return undefined;
  }
}
// Revocation is independent of bookmark existence. The sending desk already
// dropped its own material; only other browsing contexts handle this pulse.
export async function revokeSide(work: string, side: Side) {
  const key = await bookKey(work, side);
  return exclusive(() => {
    try {
      purgeSide(localStorage, key);
    } finally {
      try {
        localStorage.setItem(revokeKey, key);
        localStorage.removeItem(revokeKey);
      } catch {
        const signal = channel();
        if (!signal) throw Error("unavailable");
        signal.postMessage(key);
        signal.close();
      }
    }
  });
}
export function useRevoke(work: string, sample: boolean, callback: (side: Side) => void) {
  const handler = useRef(callback);
  useLayoutEffect(() => {
    handler.current = callback;
  }, [callback]);
  useEffect(() => {
    if (sample) return;
    let live = true;
    const id = bookKey(work).catch(() => undefined);
    function notify(signal: unknown) {
      void id.then((key) => {
        const side = key && revokedSide(key, signal);
        if (live && side) handler.current(side);
      });
    }
    function storage(e: StorageEvent) {
      if (e.key === revokeKey && e.newValue) notify(e.newValue);
    }
    const messages = channel();
    if (messages) messages.onmessage = (e) => notify(e.data);
    window.addEventListener("storage", storage);
    return () => {
      live = false;
      window.removeEventListener("storage", storage);
      messages?.close();
    };
  }, [work, sample]);
}
export function LocateMemory({
  from,
  mark,
  context,
  which,
  pages,
  clues,
  items,
  w,
  c,
  measure,
  restore,
}: Props) {
  const [base, set] = useState<Snapshot>();
  const [key, identify] = useState("");
  const [notice, say] = useState("");
  const [other, prompt] = useState<Snapshot>();
  const [include, count] = useState(false);
  const [pending, wait] = useState(false);
  const [stats, show] = useState<ReturnType<typeof aggregate> | null>();
  const clock = useRef(0);
  useEffect(() => {
    let live = true;
    bookKey(from.work, which.side)
      .then((k) => {
        if (live) {
          set(readBook(localStorage.getItem(recordsKey))[k]);
          identify(k);
        }
      })
      .catch(() => {
        if (live) say(c.bad);
      });
    return () => {
      live = false;
    };
  }, [from.work, which.side, c.bad]);
  useEffect(() => {
    if (!key) return;
    function storage(e: StorageEvent) {
      if (e.key === revokeKey && e.newValue === key) {
        // Cancel even a first save still hashing its pages before the parent unmounts this queue.
        clock.current++;
        return;
      }
      if (e.key !== recordsKey && e.key !== null) return;
      try {
        const incoming = readBook(e.newValue)[key];
        show(undefined);
        if (!incoming && (base || other)) {
          clock.current++;
          set(undefined);
          prompt(undefined);
          say(c.cleared);
          return;
        }
        if (JSON.stringify(incoming) !== JSON.stringify(base)) prompt(incoming);
      } catch {
        say(c.bad);
      }
    }
    window.addEventListener("storage", storage);
    return () => window.removeEventListener("storage", storage);
  }, [key, base, other, c.bad, c.cleared]);
  useEffect(() => {
    const ticket = clock;
    return () => {
      ticket.current++;
    };
  }, [pages, clues, w, items, measure, which]);
  async function action(op: "save" | "resume" | "erase") {
    const serial = ++clock.current;
    wait(true);
    say("");
    try {
      if (op === "erase") {
        const ok = await exclusive(
          () => serial === clock.current && saveBook(localStorage, key, base, undefined),
        );
        if (serial !== clock.current) return;
        if (!ok) {
          prompt(readBook(localStorage.getItem(recordsKey))[key]);
          say(c.parallel);
          return;
        }
        set(undefined);
        prompt(undefined);
        show(undefined);
        say(c.cleared);
        return;
      }
      const next = await checkpoint(
        from,
        mark,
        await context(),
        which,
        pages,
        clues,
        items,
        w,
        include ? measure : undefined,
      );
      if (serial !== clock.current) return;
      const existing = readBook(localStorage.getItem(recordsKey))[key];
      if (op === "resume") {
        const r = existing && resume(existing, next, items);
        if (!r) {
          say(c.mismatch);
          return;
        }
        set(existing);
        prompt(undefined);
        restore(r.work, r.next);
        say(c.saved);
      } else {
        const ok = await exclusive(() => serial === clock.current && saveBook(localStorage, key, base, next));
        if (serial !== clock.current) return;
        if (ok) {
          set(next);
          say(c.saved);
          show(undefined);
        } else {
          prompt(readBook(localStorage.getItem(recordsKey))[key]);
          say(c.parallel);
        }
      }
    } catch {
      say(c.bad);
    } finally {
      wait(false);
    }
  }
  const scope = (roles: Snapshot["roles"]) => roles.map((r) => c[r]).join(" / ");
  return (
    <details data-lc-memory="" className={css.panel}>
      <summary>{c.resume}</summary>
      <div className={css.stack}>
        <small>{c.note}</small>
        <label>
          <input type="checkbox" checked={include} onChange={(e) => count(e.target.checked)} /> {c.measure}
        </label>
        <div className={css.line}>
          <button
            type="button"
            disabled={!key || pending || !items.length}
            data-lc-save=""
            className="cc-button"
            onClick={() => void action("save")}
          >
            {c.save}
          </button>
          {base && (
            <button
              type="button"
              data-lc-restore=""
              disabled={pending || !items.length}
              className="cc-button"
              onClick={() => void action("resume")}
            >
              {c.restore}
            </button>
          )}
          {(base || other) && (
            <button type="button" className="cc-link" disabled={pending} onClick={() => void action("erase")}>
              {c.clear}
            </button>
          )}
        </div>
        {other && (
          <div role="alert" data-lc-conflict="" className={css.highlight}>
            {c.parallel} · {scope(pages.map((p) => p.role ?? "unknown"))} ↔ {scope(other.roles)}
            <button type="button" data-lc-dismiss="" className="cc-link" onClick={() => prompt(undefined)}>
              {c.dismiss}
            </button>
          </div>
        )}
        {notice && (
          <small role="status" data-lc-notice="">
            {notice}
          </small>
        )}
        <button
          type="button"
          className="cc-link"
          data-lc-share=""
          onClick={() => {
            try {
              show(aggregate(readBook(localStorage.getItem(recordsKey))) ?? null);
            } catch {
              say(c.bad);
            }
          }}
        >
          {c.share}
        </button>
        {stats !== undefined && (
          <small data-lc-bands="">
            {stats
              ? [c.clearBand, stats.clear, c.errorBand, stats.errors, c.unknown, stats.unknown].join(" · ")
              : c.sparse}
          </small>
        )}
      </div>
    </details>
  );
}
