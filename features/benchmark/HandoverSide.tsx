"use client";
import { useRef, useState, useEffect } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { saveLocal } from "./PortableQueue";
import type { Loaded, Side } from "./recheck-review";
import { RequestError, type RequestProblem } from "./handover-request-types";
import { makeManifest, readTurnFiles, reconnect, type TurnFile, type Checklist } from "./handover-files";
import { inspectTurn, type Turn, type TurnSelection } from "./handover-check";
import { handoverText } from "./handover-text";
import { turnLabels } from "./handover-labels";
import { HandoverResults } from "./HandoverResults";
import css from "./Handover.module.css";

type Mode = "next" | "answer" | "server" | "parent" | "restore";
type Pending = { pick: TurnSelection; review: Turn };
type Props = {
  side: Side;
  source: Loaded;
  rules: string;
  value: TurnSelection;
  report?: Turn;
  set: (selection: TurnSelection) => void;
  checklist: Checklist;
};
export function HandoverSide({ side, source, rules, value, report, set, checklist }: Props) {
  const t = useInterfaceText(),
    c = handoverText(t),
    l = turnLabels(t);
  const [previous, undo] = useState<TurnSelection>();
  const [pending, preview] = useState<Pending>();
  const [choice, choose] = useState<TurnFile>();
  const [notice, show] = useState("");
  const [loading, busy] = useState(false);
  const button = useRef<HTMLButtonElement>(null),
    file = useRef<HTMLInputElement>(null),
    status = useRef<HTMLDivElement>(null);
  const mode = useRef<Mode>("next"),
    ticket = useRef(0);
  const focus = useFocusAfterAction(status),
    back = useFocusAfterAction(button);
  useEffect(() => {
    const picker = file.current,
      generation = ticket;
    const cancelled = () => {
      if (mode.current === "next") button.current?.focus();
    };
    picker?.addEventListener("cancel", cancelled);
    return () => {
      generation.current++;
      picker?.removeEventListener("cancel", cancelled);
    };
  }, []);
  function reset() {
    ticket.current++;
    busy(false);
    preview(undefined);
    choose(undefined);
    show("");
  }
  function change(v: TurnSelection, restore = false) {
    reset();
    undo(restore ? undefined : value);
    set(v);
    show(c.ready);
    if (restore) back();
    else focus();
  }
  function pick(which: Mode) {
    const f = file.current;
    if (!f) return;
    mode.current = which;
    f.multiple = which === "parent" || which === "restore";
    f.click();
  }
  function cancel() {
    reset();
    button.current?.focus();
  }
  function error(e: unknown) {
    const reason: Exclude<RequestProblem, "choose"> | "request" =
      e instanceof RequestError && e.reason !== "choose"
        ? e.reason
        : e instanceof Error && e.message === "request"
          ? "request"
          : "invalid";
    show(c.problem[reason]);
    focus();
  }
  async function load(which: Mode, files: File[], selected?: TurnFile) {
    reset();
    const id = ticket.current;
    busy(true);
    let nextFile: TurnFile | undefined;
    try {
      if (!selected && (files.length > 36 || files.some((f) => f.size > 131072))) throw new RequestError("limit");
      const batch = selected ? [selected] : await readTurnFiles(files, () => id === ticket.current);
      if (id !== ticket.current || !batch.length) return;
      const [first] = batch;
      let next: TurnSelection;
      if (which === "next") {
        nextFile = first;
        next = {
          call: value.call,
          role: selected ? "request" : "auto",
          materials: { request: first, parents: [] },
        };
      } else if (which === "restore") {
        const restored = await reconnect(batch, source.digest, rules);
        if (id !== ticket.current) return;
        next = { ...restored.bookmark, materials: restored.materials, missing: restored.missing };
      } else {
        if (!value.materials || batch.length > 32) throw new RequestError("limit");
        const materials = { ...value.materials };
        if (which === "parent") materials.parents = batch;
        else materials[which] = first;
        next = {
          ...value,
          materials,
          branch: which === "parent" ? undefined : value.branch,
          missing: value.missing?.filter((k) => k !== which && !(which === "parent" && k === "branch")),
        };
      }
      const review = inspectTurn(source, next, rules);
      if (!review) throw Error();
      const replace =
        report &&
        (which === "next" ||
          which === "restore" ||
          (which === "parent" ? report.files.parents.length > 0 : report.files[which]));
      if (replace) {
        preview({ pick: next, review });
        focus();
      } else change(next);
    } catch (e) {
      if (id !== ticket.current) return;
      if (nextFile && !selected && e instanceof RequestError && e.reason === "choose") {
        choose(nextFile);
        show(c.choose);
        focus();
      } else error(e);
    } finally {
      if (id === ticket.current) busy(false);
    }
  }
  async function download() {
    if (!report) return;
    reset();
    const id = ticket.current;
    try {
      const raw = await makeManifest(source.digest, report.files, value, rules);
      if (id === ticket.current) {
        saveLocal(raw, "turn-" + side + ".json");
        show(c.saved);
        focus();
      }
    } catch (e) {
      if (id === ticket.current) error(e);
    }
  }
  function mark(row: Turn) {
    return [
      c.message + " " + row.next.messages,
      l.status[row.match.status],
      l.link[row.match.link],
      l.chain[row.chain.state],
      row.history.length,
    ].join(" · ");
  }
  const action = "analysis-action";
  return (
    <section className={css.card} data-turn-side={side}>
      <input
        hidden
        type="file"
        ref={file}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void load(mode.current, files);
        }}
      />
      <label>
        <strong>
          {side} · {c.call}
        </strong>
        <select
          data-turn-call={side}
          value={value.call}
          onChange={(e) => {
            const call = Number(e.currentTarget.value);
            reset();
            set({ ...value, call, manual: false, mapping: undefined });
          }}
        >
          {source.trace.calls.map((v, i) => (
            <option key={i} value={i}>
              {i + 1} · {v.name} · {c.message} {v.message} → {v.resultMessage ?? v.resultLine ?? "—"}
            </option>
          ))}
        </select>
      </label>
      <div className={css.actions}>
        <button type="button" className={action} data-turn-open={side} ref={button} onClick={() => pick("next")}>
          {report ? c.replacement : c.select}
        </button>
        <button type="button" className={action} data-turn-restore={side} onClick={() => pick("restore")}>
          {c.restore}
        </button>
      </div>
      {!report && <p>{c.restoreHint}</p>}
      <div
        ref={status}
        className={css.notice}
        role="status"
        tabIndex={-1}
        data-turn-status={side}
        aria-busy={loading}
      >
        {loading ? c.loading : notice}
        {pending && report && (
          <>
            <p>
              {mark(report)} → {mark(pending.review)}
            </p>
            {pending.review.files.request.digest !== report.files.request.digest && <p>{c.preview}</p>}
          </>
        )}
      </div>
      <div className={css.actions}>
        {choice && (
          <>
            <button
              className={action}
              data-turn-confirm={side}
              type="button"
              onClick={() => void load("next", [], choice)}
            >
              {c.asRequest}
            </button>
            <button className={action} type="button" onClick={cancel}>
              {c.asHost}
            </button>
          </>
        )}
        {pending && (
          <button type="button" data-turn-apply={side} className={action} onClick={() => change(pending.pick)}>
            {c.apply}
          </button>
        )}
        {(pending || choice || loading) && (
          <button type="button" data-turn-cancel={side} className={action} onClick={cancel}>
            {c.cancel}
          </button>
        )}
        {previous && (
          <button type="button" className={action} data-turn-undo={side} onClick={() => change(previous, true)}>
            {c.undo}
          </button>
        )}
      </div>
      {!!value.missing?.length && (
        <p data-turn-missing={side}>
          {c.partial} {value.missing.map((k) => c[k]).join(" · ")}
        </p>
      )}
      {report && (
        <>
          <HandoverResults
            key={report.files.request.digest + "-" + value.call}
            report={report}
            checklist={checklist}
            set={(v) => {
              reset();
              set(v);
            }}
            side={side}
          />
          <details className={css.extra} data-turn-extra={side}>
            <summary>{c.extra}</summary>
            <p>{c.parentNote}</p>
            <div className={css.actions}>
              {(["parent", "server", "answer"] as const).map((k) => (
                <button type="button" className={action} key={k} data-turn-add={k} onClick={() => pick(k)}>
                  {c[k]}
                </button>
              ))}
            </div>
            <p>{c.mapNote}</p>
            <button type="button" className={action} data-turn-map={side} onClick={() => void download()}>
              {c.map}
            </button>
          </details>
        </>
      )}
    </section>
  );
}
