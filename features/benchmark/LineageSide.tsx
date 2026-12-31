"use client";
import { useRef, useState, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { saveLocal } from "./PortableQueue";
import { LineageAudit } from "./LineageAudit";
import { LineageTrace } from "./LineageTrace";
import { LineageEffect } from "./LineageEffect";
import { lineageText } from "./lineage-text";
import { nextText } from "./lineage-next-text";
import { ReceiptError } from "./lineage-receipt";
import { localMap, pickFiles, restoreMap, roles, type Choice, type Role, type Preferences } from "./lineage-files";
import { historyState, observe, nextCheck, reviewLineage, type Report, type Observation } from "./lineage-review";
import type { Side } from "./recheck-review";
import css from "./Handover.module.css";
import style from "./Lineage.module.css";

type Mode = Role | "restore";
const stages = ["proposals", "approved", "dispatched", "committed", "active"] as const;
type Props = {
  side: Side;
  report: Report;
  preferences: Preferences;
  set: (v: Choice) => void;
  past: Observation[];
  remember: () => void;
};
export function LineageSide({ side, report: r, preferences, set, past, remember }: Props) {
  const t = useInterfaceText(),
    c = lineageText(t),
    n = nextText(t);
  const { choice: v, source } = r;
  const [pending, preview] = useState<Report>(),
    [previous, undo] = useState<Choice>(),
    [text, notice] = useState(""),
    [busy, reading] = useState(false);
  const file = useRef<HTMLInputElement>(null),
    mode = useRef<Mode>("receipt"),
    ticket = useRef(0),
    button = useRef<HTMLButtonElement>(null),
    origin = useRef<HTMLButtonElement | null>(null),
    status = useRef<HTMLDivElement>(null),
    gap = useRef<HTMLDivElement>(null),
    locate = useRef<HTMLButtonElement>(null);
  const focus = useFocusAfterAction(status),
    back = useFocusAfterAction(button);
  const step = nextCheck(r, preferences);
  const field = useRef<HTMLInputElement>(null);
  const keys = Object.keys(r.call.args).filter((k) =>
    /^(operation|order|ticket|key|reference|idempotency|transaction|request)([_-]?(id|key|number|no))?$/i.test(k),
  );
  const state = historyState(past, r);
  useEffect(() => {
    const picker = file.current,
      id = ticket;
    const cancel = () => origin.current?.focus();
    picker?.addEventListener("cancel", cancel);
    return () => {
      id.current++;
      picker?.removeEventListener("cancel", cancel);
    };
  }, []);
  function reset() {
    ticket.current++;
    preview(undefined);
    reading(false);
    notice("");
  }
  function change(value: Choice, restore = false) {
    reset();
    undo(restore ? undefined : v);
    set(value);
    notice(c.ok);
    if (restore) back();
    else focus();
  }
  function pick(which: Mode, from: HTMLButtonElement) {
    if (!file.current) return;
    reset();
    origin.current = from;
    mode.current = which;
    file.current.multiple = which === "restore";
    file.current.click();
  }
  function fail(e: unknown) {
    const f = e instanceof ReceiptError ? e : new ReceiptError("invalid");
    notice(
      (f.reason === "restore" ? c.badMap : c[f.reason]) +
        (f.line ? " · " + c.line + " " + f.line + (f.other ? " / " + f.other : "") : ""),
    );
    focus();
  }
  async function load(files: File[], which: Mode) {
    reset();
    reading(true);
    const id = ticket.current;
    try {
      const batch = await pickFiles(files, () => id === ticket.current);
      if (id !== ticket.current) return;
      if (which !== "restore" && batch.length !== 1) throw new ReceiptError("file");
      const next =
        which === "restore"
          ? await restoreMap(source, batch)
          : { ...v, files: { ...v.files, [which]: batch[0] }, missing: v.missing?.filter((k) => k !== which) };
      if (id !== ticket.current) return;
      const review = reviewLineage(source, next);
      if ((which === "restore" ? Object.keys(v.files).length : v.files[which]) || review.manual) {
        preview(review);
        focus();
      } else change(next);
    } catch (e) {
      if (id === ticket.current) fail(e);
    } finally {
      if (id === ticket.current) reading(false);
    }
  }
  async function save() {
    const id = ticket.current;
    try {
      const raw = await localMap(source, v);
      if (ticket.current === id) saveLocal(raw, "execution-files-" + side + ".json");
    } catch (e) {
      if (ticket.current === id) fail(e);
    }
  }
  return (
    <div data-lin-side={side} className={css.card}>
      <input
        hidden
        type="file"
        ref={file}
        onChange={(e) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (chosen.length) void load(chosen, mode.current);
        }}
      />
      <label>
        <strong>
          {side} · {c.call}
        </strong>
        <select
          data-lin-call={side}
          value={v.index}
          onChange={(e) => change({ index: Number(e.currentTarget.value), files: {} })}
        >
          {source.trace.calls.map((a, i) => (
            <option key={i} value={i}>
              {i + 1} · {a.name} · {c.message} {a.message}
            </option>
          ))}
        </select>
      </label>
      <div className={css.actions}>
        {roles.map((k) => (
          <button
            key={k}
            ref={k === "receipt" ? button : undefined}
            type="button"
            className="analysis-action"
            data-lin-pick={k}
            data-lin-receipt={k === "receipt" ? side : undefined}
            onClick={(e) => pick(k, e.currentTarget)}
          >
            {v.files[k] && c.replace + " · "}
            {c[k]}
          </button>
        ))}
      </div>
      <div className={css.notice} ref={status} tabIndex={-1} role="status" aria-busy={busy} data-lin-status={side}>
        {busy ? c.loading : text}
        {pending && (
          <div data-lin-preview="">
            {pending.manual && <p>{c.manual}</p>}
            <strong>{c.preview}</strong>
            <p>
              {stages.map((k) => c[k] + " " + (r.stats[k] ?? "—") + " → " + (pending.stats[k] ?? "—")).join(" · ")}
            </p>
            <div className={css.actions}>
              <button
                type="button"
                className="analysis-action"
                data-lin-apply=""
                onClick={() => change(pending.choice)}
              >
                {c.apply}
              </button>
              <button
                type="button"
                className="analysis-action"
                data-lin-cancel=""
                onClick={() => {
                  reset();
                  origin.current?.focus();
                }}
              >
                {c.cancel}
              </button>
            </div>
          </div>
        )}
      </div>
      {previous && (
        <button type="button" className="analysis-action" data-lin-undo="" onClick={() => change(previous, true)}>
          {c.undo}
        </button>
      )}
      {!!v.missing?.length && (
        <p data-lin-missing="">
          {c.missing} · {v.missing.map((k) => c[k]).join(" / ")}
        </p>
      )}
      {r.manual && <p className={css.risk}>{c.manual}</p>}
      <dl className={style.metrics}>
        {stages.map((k) => (
          <div key={k}>
            <dt>{c[k]}</dt>
            <dd data-lin-count={k} data-empty={r.stats[k] == null}>
              {r.stats[k] ?? c.unknown}
            </dd>
          </div>
        ))}
      </dl>
      <div className={css.head}>
        <span>{c.range}</span>
        <button
          className="analysis-action"
          type="button"
          ref={locate}
          data-lin-locate=""
          onClick={() => gap.current?.focus()}
        >
          {c.locate}
        </button>
      </div>
      <details data-lin-positions="">
        <summary>
          {c.positions} · {r.issued.length}
        </summary>
        {r.issued.map((a) => (
          <p key={a.position}>
            #{a.position} · {c.message} {a.message} · {c.line} {a.line}
          </p>
        ))}
      </details>
      {r.host && (
        <details className={css.path} data-lin-attempts="">
          <summary>
            {c.details} · {r.paths.length}
          </summary>
          {r.paths.map((a, i) => (
            <p key={i} data-lin-origin={a.kind}>
              {c.line} {a.parent != null ? a.parent + " → " : ""}
              {a.line} · {c[a.kind]}
            </p>
          ))}
          <p>
            {c.copies} · {r.host.copies}
            {r.host.positions.map(([from, to], i) => (
              <span key={i}>
                {" "}
                · {c.line} {from} → {to}
              </span>
            ))}
          </p>
          {!!r.excluded && (
            <p>
              {c.excluded} · {r.excluded}
            </p>
          )}
        </details>
      )}
      {(r.host || r.query) && (
        <form
          className={style.path}
          key={v.index + ":" + v.pointer}
          onSubmit={(e) => {
            e.preventDefault();
            const pointer = String(new FormData(e.currentTarget).get("pointer") ?? "");
            reset();
            try {
              if (!pointer) throw new ReceiptError("path");
              const next = { ...v, pointer };
              reviewLineage(source, next);
              change(next);
            } catch (err) {
              fail(err);
            }
          }}
        >
          <label>
            {c.pointer}
            <input
              name="pointer"
              autoComplete="off"
              dir="ltr"
              maxLength={512}
              ref={field}
              data-lin-pointer=""
              defaultValue={v.pointer ?? ""}
              placeholder="/operation"
            />
          </label>
          <button type="submit" className="analysis-action">
            {c.confirm}
          </button>
          {keys.length > 0 && !v.pointer && (
            <div className={style.suggestions}>
              {keys.slice(0, 6).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="analysis-action"
                  data-lin-option=""
                  onClick={() => {
                    if (field.current) {
                      field.current.value = "/" + k;
                      field.current.focus();
                    }
                  }}
                >
                  /{k}
                </button>
              ))}
            </div>
          )}
        </form>
      )}
      {r.effects && !r.manual && <LineageEffect report={r.effects} />}
      {r.host && r.bound && !r.manual && <LineageAudit report={r.audit} />}
      {r.trace && <LineageTrace report={r.trace} />}
      <div
        data-lin-gap={step}
        tabIndex={-1}
        className={css.gap}
        ref={gap}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            locate.current?.focus();
          }
        }}
      >
        <strong>{step === "manual" || step === "conflict" ? c[step] : n[step]}</strong>
        <button className="analysis-action" type="button" onClick={() => locate.current?.focus()}>
          {c.back}
        </button>
        {!r.host && (
          <button
            className="analysis-action"
            type="button"
            data-lin-raw=""
            onClick={(e) => {
              const desk = e.currentTarget
                .closest("[data-review-workspace]")
                ?.querySelector<HTMLDetailsElement>("[data-reconcile]");
              if (desk) {
                desk.open = true;
                desk.querySelector("summary")?.focus();
              }
            }}
          >
            {t(
              "用现有文件核对",
              "Check existing files",
              "用現有檔案核對",
              "기존 파일 확인",
              "手元のファイルで確認",
            )}
          </button>
        )}
      </div>
      {r.host?.meta.run && (
        <div className={css.path}>
          <p data-lin-history={state}>
            {n.history} · {n[state]}
          </p>
          <button
            type="button"
            className="analysis-action"
            data-lin-keep=""
            onClick={remember}
            disabled={state === "replay" || !observe(r)}
          >
            {n.save}
          </button>
        </div>
      )}
      <details className={css.extra} data-lin-files="">
        <summary>{c.restore}</summary>
        <p>{c.help}</p>
        <div className={css.actions}>
          <button
            type="button"
            className="analysis-action"
            data-lin-restore=""
            onClick={(e) => pick("restore", e.currentTarget)}
          >
            {c.restore}
          </button>
          <button
            type="button"
            className="analysis-action"
            data-lin-map=""
            disabled={!Object.keys(v.files).length}
            onClick={() => void save()}
          >
            {c.map}
          </button>
        </div>
      </details>
    </div>
  );
}
