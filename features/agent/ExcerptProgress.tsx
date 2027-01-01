"use client";
import { useState, useRef, useEffect, useLayoutEffect } from "react";
import {
  exclusiveSlot,
  readSlot,
  requirements,
  restoreSlot,
  slotKey,
  snapshot,
  updateSlot,
} from "./excerpt-book";
import type { Lanes, Options, Report } from "./excerpt-scope";
import type { ExcerptWords } from "./excerpt-words";
import css from "./LocateDesk.module.css";
import styles from "./ExcerptDesk.module.css";

export default function ExcerptProgress({
  w,
  lanes,
  options,
  report,
  restore,
  sample,
}: {
  w: ExcerptWords;
  lanes: Lanes;
  options: Options;
  report: Report;
  restore: (v: Lanes) => void;
  sample: boolean;
}) {
  const { c } = w;
  const [base, set] = useState<string | null>(),
    [message, say] = useState("");
  const [conflict, suspend] = useState(false),
    [busy, wait] = useState(false);
  const [remote, external] = useState<ReturnType<typeof readSlot>>();
  function warn(raw: string | null) {
    try {
      external(readSlot(raw));
    } catch {
      external(undefined);
    }
    suspend(true);
  }
  const [include, choose] = useState(false);
  const tick = useRef(0);
  const content = requirements(options, report, include);
  useLayoutEffect(() => {
    const counter = tick;
    return () => {
      counter.current++;
    };
  }, [lanes, options]);
  useEffect(() => {
    if (sample) return;
    try {
      set(localStorage.getItem(slotKey));
    } catch {
      say(c.bad);
    }
    function changed(e: StorageEvent) {
      if (e.key !== slotKey && e.key !== null) return;
      tick.current++;
      if (e.newValue === null) {
        set(null);
        suspend(false);
        say(c.cleared);
      } else {
        warn(e.newValue);
        say("");
      }
    }
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [sample, c.bad, c.cleared]);
  async function run(op: "save" | "restore" | "erase") {
    if (base === undefined || sample) return;
    const n = ++tick.current;
    wait(true);
    say("");
    try {
      const data = await snapshot(lanes, options, report);
      if (n !== tick.current) return;
      if (op === "restore") {
        const raw = localStorage.getItem(slotKey);
        const saved = readSlot(raw);
        const next = saved && restoreSlot(saved, data, lanes, report);
        if (!next) {
          say(w.mismatch);
          return;
        }
        set(raw);
        suspend(false);
        restore(next);
        say(c.accepted);
        return;
      }
      const value = op === "save" ? data : undefined;
      const ok = await exclusiveSlot(() => n === tick.current && updateSlot(localStorage, base, value));
      if (n !== tick.current) return;
      if (!ok) {
        warn(localStorage.getItem(slotKey));
        return;
      }
      set(value ? JSON.stringify(value) : null);
      suspend(false);
      say(value ? c.saved : c.cleared);
    } catch {
      say(c.bad);
    } finally {
      wait(false);
    }
  }
  return (
    <div className={css.stack}>
      {!sample && (
        <details data-ex-book="" className={css.panel} open={conflict || undefined}>
          <summary>{w.save}</summary>
          <div className={css.stack}>
            <small>
              {w.note}{" "}
              {c.f.t(
                "本机只留一份，保存会替换上次位置。",
                "Saving replaces the previous bookmark on this device.",
                "本機僅保留一份，儲存會替換上次位置。",
                "저장하면 이전 위치를 대체합니다.",
                "保存すると前回の位置を置き換えます。",
              )}
            </small>
            {conflict && (
              <div role="alert" data-ex-conflict="">
                {w.parallel}
                {remote && (
                  <div className={css.stack} data-ex-difference="">
                    <strong>
                      {w.relation} · {options.relation === "unknown" ? c.unknown : w[options.relation]} →{" "}
                      {remote.relation === "unknown" ? c.unknown : w[remote.relation]}
                    </strong>
                    {(["a", "b"] as const).map((k) => (
                      <small key={k}>
                        {c.f.base[k]} · {c.accepted}{" "}
                        {Object.values(lanes[k]?.work.spots ?? {}).filter((s) => s.method !== "skip").length}{" "}
                        → {remote[k]?.yes.length ?? 0}
                      </small>
                    ))}
                  </div>
                )}
                <button type="button" data-ex-dismiss="" className="cc-link" onClick={() => suspend(false)}>
                  {w.cancel}
                </button>
              </div>
            )}
            <div className={css.line}>
              <button
                type="button"
                className="cc-button"
                data-ex-save=""
                disabled={base === undefined || busy || conflict}
                onClick={() => void run("save")}
              >
                {c.save}
              </button>
              <button
                type="button"
                className="cc-link"
                data-ex-restore=""
                disabled={busy || base === undefined}
                onClick={() => void run("restore")}
              >
                {w.restore}
              </button>
              {base && (
                <button
                  type="button"
                  className="cc-link"
                  data-ex-erase=""
                  disabled={busy || conflict}
                  onClick={() => void run("erase")}
                >
                  {c.clear}
                </button>
              )}
            </div>
            {message && (
              <small data-ex-notice="" role="status">
                {message}
              </small>
            )}
          </div>
        </details>
      )}
      <details className={css.panel} data-ex-share="">
        <summary>{w.share}</summary>
        <div className={css.stack}>
          <label>
            <input
              type="checkbox"
              data-ex-include=""
              checked={include}
              onChange={(e) => choose(e.target.checked)}
            />{" "}
            {w.include}
          </label>
          <pre className={styles.text} data-ex-json="">
            {content}
          </pre>
          <a
            className="cc-link"
            data-ex-download=""
            download="studio-checks.json"
            href={"data:application/json;charset=utf-8," + encodeURIComponent(content)}
          >
            {w.share}
          </a>
        </div>
      </details>
    </div>
  );
}
