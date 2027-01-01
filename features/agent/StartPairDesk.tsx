"use client";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { sides, type Picked } from "./excerpt-scope";
import { startWords } from "./start-pair-copy";
import {
  pair,
  problem,
  notices,
  keep,
  revise,
  changed,
  lines,
  maxText,
  prepare,
  type Draft,
  type Column,
  type Card,
} from "./start-pair";
import css from "./LocateDesk.module.css";
import ui from "./StartPairDesk.module.css";

type Props = { locale: string; sample: boolean; onUse: (a: Picked, b: Picked) => void; close: () => void };
type View = "edit" | "review" | "example";
const neither = { a: false, b: false };

export default function StartPairDesk(props: Props) {
  return <Wizard key={String(props.sample)} {...props} />;
}
function Wizard({ locale, sample, onUse, close }: Props) {
  const words = useMemo(() => startWords(locale), [locale]);
  const { w, c } = words;
  const id = useId(),
    root = useRef<HTMLElement>(null);
  const [cards, setCards] = useState<Record<Column, Card>>(() => {
    const v = pair();
    return { a: { current: v.a }, b: { current: v.b } };
  });
  const [view, open] = useState<View>("edit"),
    [exit, leaving] = useState(false);
  const [errors, warn] = useState(false),
    [invalidSelection, invalid] = useState<Column>();
  const [allowed, grant] = useState(neither),
    [failed, fail] = useState(false),
    [busy, pending] = useState(false);
  const [focus, move] = useState({ at: "heading" });
  const ticket = useRef(0),
    running = useRef(false),
    ime = useRef(false);
  const example = view === "example";
  const draft = useMemo(() => ({ a: cards.a.current, b: cards.b.current }), [cards]);
  const data = example ? words.example : draft;
  const review = view !== "edit";
  const trouble = useMemo(() => ({ a: problem(draft.a), b: problem(draft.b) }), [draft]);
  const permitted = !example || sample;
  const consent = allowed.a && allowed.b;
  const dirty = sides.some((side) => changed(cards[side].current) || cards[side].previous);
  useLayoutEffect(() => {
    root.current?.querySelector<HTMLElement>("[data-sp-" + focus.at + "]")?.focus();
  }, [focus]);
  useLayoutEffect(() => {
    const t = ticket;
    return () => {
      t.current++;
    };
  }, []);
  function back(at: string, screen: View = "edit") {
    ticket.current++;
    running.current = false;
    pending(false);
    grant(neither);
    warn(false);
    fail(false);
    invalid(undefined);
    open(screen);
    move({ at });
  }
  function leave() {
    if (exit) {
      leaving(false);
      move({ at: "close" });
      return;
    }
    if (dirty) {
      ticket.current++;
      running.current = false;
      pending(false);
      leaving(true);
      move({ at: "cancel" });
    } else {
      ticket.current++;
      close();
    }
  }
  function change(side: Column, action: Parameters<typeof revise>[1]) {
    invalid(undefined);
    setCards((old) => ({ ...old, [side]: revise(old[side], action) }));
  }
  function restrict(side: Column) {
    const input = root.current?.querySelector<HTMLTextAreaElement>("[data-sp-text=" + side + "]");
    if (!input) return;
    const cut = keep(data[side], input.selectionStart, input.selectionEnd);
    if (cut) change(side, { selection: cut });
    else invalid(side);
    move({ at: "text=" + side });
  }
  function preview() {
    if (ime.current) return;
    invalid(undefined);
    const bad = sides.find((k) => trouble[k]);
    if (bad) {
      warn(true);
      move({ at: (trouble[bad] === "model" ? "model=" : "text=") + bad });
      return;
    }
    back("heading", "review");
  }
  async function submit() {
    if (running.current || !permitted || !consent || exit || !review) return;
    const n = ++ticket.current;
    running.current = true;
    pending(true);
    fail(false);
    try {
      const next = await prepare(data, allowed, example, sample);
      if (n === ticket.current) onUse(...next);
    } catch {
      if (n === ticket.current) {
        pending(false);
        running.current = false;
        fail(true);
        grant(neither);
        move({ at: "error" });
      }
    }
  }
  return (
    <section
      ref={root}
      data-sp-desk=""
      className={css.root + " " + ui.shell}
      aria-labelledby={id}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !ime.current && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          if (review && !exit) back(example ? "example" : "review");
          else leave();
        }
        if (e.key === "Enter") {
          e.stopPropagation();
          if (e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) e.preventDefault();
        }
      }}
      onCompositionStart={() => {
        ime.current = true;
      }}
      onCompositionEnd={() => {
        ime.current = false;
      }}
    >
      {exit ? (
        <div className={css.highlight}>
          <h4 id={id}>{words.drop}</h4>
          <div className={css.line}>
            <button type="button" data-sp-cancel="" className="cc-button" onClick={leave}>
              {w.cancel}
            </button>
            <button
              type="button"
              data-sp-discard=""
              className="cc-link"
              onClick={() => {
                ticket.current++;
                close();
              }}
            >
              {words.discard}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className={css.line}>
            <h4 id={id} data-sp-heading="" tabIndex={-1}>
              {example ? words.demo : review ? words.preview : words.heading}
            </h4>
            <button type="button" data-sp-close="" className="cc-link" onClick={leave}>
              {words.exit}
            </button>
          </div>
          {sample && <strong>{c.f.demoNote}</strong>}
          <small>{!permitted ? words.exampleOnly : review ? words.caution : words.lead}</small>
          {!review && (
            <div className={css.line}>
              <button
                type="button"
                className="cc-link"
                data-sp-example=""
                onClick={() => back("heading", "example")}
              >
                {words.show}
              </button>
              <button
                type="button"
                className="cc-button"
                disabled={!dirty}
                data-sp-swap=""
                onClick={() => {
                  setCards({ a: { current: draft.b }, b: { current: draft.a } });
                  warn(false);
                  invalid(undefined);
                  move({ at: "text=a" });
                }}
              >
                {words.swap}
              </button>
            </div>
          )}
          <div className={ui.cards}>
            {sides.map((side) => {
              const d = data[side],
                err = trouble[side];
              const changeField = (edit: Partial<Draft>) => change(side, { edit });
              const label = c.f.base[side],
                errorID = id + side;
              const hasProblem = invalidSelection === side || ((errors || d.text.length > maxText) && !!err);
              return (
                <fieldset key={side} className={ui.card} data-sp-card={side}>
                  <legend>{label}</legend>
                  {review ? (
                    <div className={css.stack}>
                      <small>
                        {d.model.trim() || c.unknown} ·{" "}
                        {d.phase === "unknown" ? c.unknown : d.phase === "first" ? w.original : w.later} ·{" "}
                        {c.ed.kinds[d.kind]}
                      </small>
                      <pre
                        data-sp-passage={side}
                        dir="auto"
                        className={ui.passage}
                        tabIndex={0}
                        role="region"
                        aria-label={label + " · " + words.answer}
                      >
                        {d.text}
                      </pre>
                      {!example && (
                        <button
                          type="button"
                          data-sp-edit={side}
                          className="cc-link"
                          onClick={() => back("text=" + side)}
                        >
                          {words.edit} · {label}
                        </button>
                      )}
                      {permitted && (
                        <label className={ui.allow}>
                          <input
                            type="checkbox"
                            data-sp-allow={side}
                            checked={allowed[side]}
                            disabled={busy}
                            onChange={(e) => grant({ ...allowed, [side]: e.target.checked })}
                          />
                          {words.allow} · {label}
                        </label>
                      )}
                    </div>
                  ) : (
                    <div className={css.stack}>
                      <label>
                        {words.answer}
                        <textarea
                          data-sp-text={side}
                          aria-label={label + " · " + words.answer}
                          aria-invalid={hasProblem && err !== "model"}
                          aria-describedby={hasProblem && err !== "model" ? errorID : undefined}
                          value={d.text}
                          rows={5}
                          dir="auto"
                          autoComplete="off"
                          autoCapitalize="off"
                          autoCorrect="off"
                          spellCheck={false}
                          onChange={(e) => changeField({ text: e.target.value })}
                        />
                      </label>
                      <small className={ui.count} data-sp-count={side} title={words.length}>
                        {lines(d.text)} {words.unit} · {d.text.length} / 32,000
                      </small>
                      <div className={css.line}>
                        <button
                          type="button"
                          className="cc-link"
                          data-sp-keep={side}
                          disabled={!d.text}
                          onClick={() => restrict(side)}
                        >
                          {words.selection}
                        </button>
                        <button
                          type="button"
                          className="cc-link"
                          disabled={!changed(d)}
                          data-sp-clear={side}
                          onClick={() => {
                            change(side, "clear");
                            move({ at: "text=" + side });
                          }}
                        >
                          {words.clear}
                        </button>
                        {cards[side].previous && (
                          <button
                            type="button"
                            className="cc-button"
                            data-sp-undo={side}
                            onClick={() => {
                              change(side, "undo");
                              move({ at: "text=" + side });
                            }}
                          >
                            {words.undo}
                          </button>
                        )}
                      </div>
                      {hasProblem && (
                        <small id={errorID} role="alert" data-sp-issue={side}>
                          {invalidSelection === side ? words.select : err && words.issue[err]}
                        </small>
                      )}
                      <label>
                        {words.label}
                        <input
                          data-sp-model={side}
                          aria-invalid={hasProblem && err === "model"}
                          aria-describedby={hasProblem && err === "model" ? errorID : undefined}
                          value={d.model}
                          dir="auto"
                          autoComplete="off"
                          spellCheck={false}
                          autoCapitalize="off"
                          autoCorrect="off"
                          onChange={(e) => changeField({ model: e.target.value })}
                        />
                      </label>
                      <div className={css.columns}>
                        <label>
                          {w.phase}
                          <select
                            value={d.phase}
                            data-sp-phase={side}
                            onChange={(e) => changeField({ phase: e.target.value as Draft["phase"] })}
                          >
                            <option value="unknown">{c.unknown}</option>
                            <option value="first">{w.original}</option>
                            <option value="later">{w.later}</option>
                          </select>
                        </label>
                        <label>
                          {words.format}
                          <select
                            value={d.kind}
                            data-sp-kind={side}
                            onChange={(e) => changeField({ kind: e.target.value as Draft["kind"] })}
                          >
                            {(["body", "table", "json"] as const).map((k) => (
                              <option value={k} key={k}>
                                {c.ed.kinds[k]}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    </div>
                  )}
                </fieldset>
              );
            })}
          </div>
          {!review ? (
            <div className={css.line}>
              <button type="button" data-sp-review="" className="cc-primary" onClick={preview}>
                {words.preview}
              </button>
            </div>
          ) : (
            <>
              {permitted &&
                notices(data).map((k) => (
                  <small key={k} data-sp-note={k}>
                    {words.notice[k]}
                  </small>
                ))}
              {failed && (
                <p tabIndex={-1} role="alert" data-sp-error="">
                  {words.retry}
                </p>
              )}
              <div className={css.line}>
                <button
                  type="button"
                  className="cc-button"
                  data-sp-back=""
                  onClick={() => back(example ? "example" : "review")}
                >
                  {words.back}
                </button>
                {permitted && (
                  <button
                    type="button"
                    className="cc-primary"
                    data-sp-use=""
                    aria-busy={busy}
                    disabled={!consent || busy}
                    onClick={() => void submit()}
                  >
                    {words.use}
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
