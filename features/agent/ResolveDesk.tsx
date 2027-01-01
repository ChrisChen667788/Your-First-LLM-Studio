"use client";
import { Fragment, useState, useLayoutEffect, useMemo, useRef } from "react";
import type { Mode, Pair, Report } from "./fair-compare";
import { diff, preview, routes } from "./resolve-plan";
import { work, type Signals, type Task, type Jump } from "./resolve-work";
import type { FactDigest } from "./resolve-contract";
import type { FairSides, FairContext } from "./fair-workflow";
import { guidance } from "./resolve-copy";
import css from "./LocateDesk.module.css";
import ui from "./ResolveDesk.module.css";

type Props = {
  locale: string;
  mode: Mode;
  pair: Pair;
  report: Report;
  context?: FairContext;
  signals?: Signals;
  fact?: FactDigest;
  own: FairSides<boolean>;
  suggested: boolean;
  files: number;
  grants: number;
  review: number;
  suspended: boolean;
  close: () => void;
};
type Visit = { before: string[]; page: string; target: string };
type Ticket = { token: string; step: Jump; stamp: string };
function field(root: HTMLElement, key: string) {
  const [name, value] = key.split("=");
  return root.querySelector<HTMLElement>(
    "[data-" + name + (value === undefined ? "" : '="' + value + '"') + "]",
  );
}
// Navigation never activates an authorization, file picker, model request or save.
function focusField(root: HTMLElement, target: string) {
  const el = field(root, target);
  if (!el || el.closest("[hidden]")) return false;
  for (let p = el.parentElement; p && p !== root; p = p.parentElement)
    if (p instanceof HTMLDetailsElement) p.open = true;
  const node = el instanceof HTMLDetailsElement ? el.querySelector("summary") : el;
  if (!node || node.matches(":disabled")) return false;
  if (!node.matches("button,input,textarea,select,a,summary")) node.tabIndex = -1;
  node.focus();
  node.scrollIntoView({ block: "center", behavior: "instant" });
  return document.activeElement === node;
}
export default function ResolveDesk(p: Props) {
  const l = useMemo(() => guidance(p.locale), [p.locale]),
    { w } = l;
  const root = useRef<HTMLElement>(null),
    title = useRef<HTMLHeadingElement>(null);
  const [local, restrict] = useState(false),
    [skip, omit] = useState<string[]>([]),
    [ticket, pick] = useState<Ticket>();
  const [visit, record] = useState<Visit>(),
    [counts, update] = useState({ jumps: 0, switches: 0, page: "input" });
  const [first] = useState({ files: p.files, grants: p.grants });
  const [missing, fail] = useState(false),
    [returning, resume] = useState(false);
  const ctx = p.context;
  const plan = useMemo(
    () => (ctx ? work(ctx, p.report, p.pair, p.signals, p.own, p.suggested, p.fact) : undefined),
    [ctx, p.report, p.pair, p.signals, p.own, p.suggested, p.fact],
  );
  const open = useMemo(() => plan?.tasks.filter((t) => !t.optional).map((t) => t.key) ?? [], [plan]);
  const state = JSON.stringify([
    ctx?.token,
    open,
    plan?.actions.map((a) => a.id),
    p.signals?.choice,
    local,
    skip,
  ]);
  const evaluated = useMemo(
    () => routes(open, plan?.actions ?? [], counts.page, { skip, local, bound: 1600 }),
    [plan, counts.page, local, skip, open],
  );
  const accepted = ticket && ticket.stamp === state && ticket.token === ctx?.token ? ticket.step : undefined;
  const details = accepted && plan ? preview(accepted, open, plan.actions) : undefined;
  const change = visit && diff(visit.before, open);
  const stop = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    title.current?.focus();
  }, [p.review]);
  useLayoutEffect(() => {
    if (!ctx || p.suspended) {
      stop.current();
      pick(undefined);
    }
  }, [ctx, p.suspended]);
  useLayoutEffect(() => {
    omit([]);
    pick(undefined);
  }, [ctx?.token]);
  useLayoutEffect(() => () => stop.current(), []);
  useLayoutEffect(() => {
    if (p.suspended || !returning || !ctx) return;
    resume(false);
    title.current?.focus();
  }, [returning, ctx, p.suspended]);
  const done = !!plan && !open.length;
  useLayoutEffect(() => {
    if (!done || p.suspended) return;
    const parent = root.current?.closest<HTMLElement>("[data-ex-desk]");
    if (parent) focusField(parent, "cp-verdict");
  }, [done, p.suspended]);
  function go(step: Jump) {
    const parent = root.current?.closest<HTMLElement>("[data-ex-desk]");
    if (!ctx || !parent || step !== accepted || p.suspended || !plan?.actions.some((a) => a.id === step.id))
      return;
    stop.current();
    pick(undefined);
    fail(false);
    const tab =
      step.page === "input" || step.page === "excerpt" ? undefined : field(parent, "fi-tab=" + step.page);
    const switching = !!tab && tab.getAttribute("aria-expanded") !== "true";
    if (switching) tab.click();
    record({ before: open, page: step.page, target: step.target });
    update((c) => ({ page: step.page, switches: c.switches + Number(switching), jumps: c.jumps + 1 }));
    if (step.target === "pt-open=fact") {
      const btn = field(parent, step.target);
      if (btn?.getAttribute("aria-expanded") !== "true") btn?.click();
    }
    if (step.target.startsWith("fi-bind=")) {
      field(parent, step.target)?.click();
      const key = step.source === "request" ? "fi-own" : "fi-file";
      requestAnimationFrame(() => focusField(parent, key));
      return;
    }
    let tries = 0,
      handle = 0;
    const run = () => {
      if (!root.current?.isConnected) return;
      if (focusField(parent, step.target)) return;
      if (step.side && step.target.startsWith("ep-input=")) field(parent, "ep-more=" + step.side)?.click();
      if (++tries >= 120) {
        fail(true);
        title.current?.focus();
        return;
      }
      handle = requestAnimationFrame(run);
    };
    handle = requestAnimationFrame(run);
    stop.current = () => cancelAnimationFrame(handle);
  }
  const show = (t: Task) =>
    [t.side ? w.c.f.base[t.side] : "", t.attempt ? "#" + t.attempt : "", l.kinds[t.kind] ?? w.c.unknown]
      .filter(Boolean)
      .join(" · ");
  const list = (keys: string[]) =>
    keys
      .map((k) => plan?.tasks.find((t) => t.key === k))
      .map((t) => (t ? show(t) : w.c.unknown))
      .join(" / ");
  // Different future authorizations can have the same immediate step.
  // Offer it once, then recalculate the remaining choices after the user's action.
  const alternatives = Array.from(
    new Map(
      evaluated.best
        .filter((b) => b.steps.length)
        .map((b) => [b.steps[0].id, { route: b, step: b.steps[0] as Jump }] as const),
    ).values(),
  );
  return (
    <section data-rs-desk="" ref={root} className={ui.root} hidden={p.suspended}>
      <div className={css.line}>
        <h4 tabIndex={-1} ref={title} data-rs-title="">
          {l.title} · {w.mode[p.mode]}
        </h4>
        <button className="cc-link" type="button" data-rs-close="" onClick={p.close}>
          {w.w.cancel}
        </button>
      </div>
      <div className={ui.bar}>
        {(["first", "equal", "delivery"] as const).map((id) => (
          <button
            className="cc-button"
            type="button"
            key={id}
            aria-pressed={p.mode === id}
            data-rs-mode={id}
            onClick={() => {
              if (p.mode !== id) {
                record(undefined);
                field(root.current!.closest<HTMLElement>("[data-fi-desk]")!, "fi-mode=" + id)?.click();
              }
            }}
          >
            {w.mode[id]}
          </button>
        ))}
      </div>
      {!plan || !ctx ? (
        <span role="status">…</span>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              data-rs-local=""
              checked={local}
              onChange={(e) => {
                restrict(e.target.checked);
                pick(undefined);
              }}
            />{" "}
            {l.scope}
          </label>
          {visit && change && (
            <div role="status" className={css.panel} data-rs-delta="">
              <strong>
                {l.covered} {change.resolved.length} · {l.added} {change.added.length}
              </strong>
              {change.added.length > 0 && <small>{list(change.added)}</small>}
              <small>{l.see}</small>
              <button type="button" className="cc-link" data-rs-return="" onClick={() => resume(true)}>
                {l.back}
              </button>
            </div>
          )}
          {missing && <span role="alert">{l.blocked}</span>}
          {plan.stop && (
            <strong role="alert" data-rs-stop="">
              {l.kinds.risk}
            </strong>
          )}
          {done ? (
            <strong data-rs-done="" role="status">
              {l.done}
            </strong>
          ) : (
            <>
              <strong>{l.first}</strong>
              {evaluated.bounded && <small>{l.bound}</small>}
              {!alternatives.length && (
                <span role="status" data-rs-blocked="">
                  {l.blocked}
                </span>
              )}
              {alternatives.map(({ route, step }, i) => (
                <Fragment key={step.id}>
                  <div className={ui.row}>
                    <div>
                      <b>
                        {step.side ? w.c.f.base[step.side] + " · " : ""}
                        {l.kinds[step.task]}
                      </b>
                      <small>
                        {l.source[step.source]} · {l.estimate} {open.length - route.remaining.length} /{" "}
                        {route.steps.length}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="cc-button"
                      data-rs-preview={i}
                      aria-label={[
                        accepted?.id === step.id ? l.collapse : l.preview,
                        step.side ? w.c.f.base[step.side] : null,
                        l.kinds[step.task],
                        l.source[step.source],
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      aria-expanded={accepted?.id === step.id}
                      onClick={() =>
                        pick(accepted?.id === step.id ? undefined : { token: ctx.token, step, stamp: state })
                      }
                    >
                      {accepted?.id === step.id ? l.collapse : l.preview}
                    </button>
                  </div>
                  {details && accepted && accepted.id === step.id && (
                    <div data-rs-detail="" className={css.highlight}>
                      <strong>
                        {l.impact} · {list(details.affected)}
                      </strong>
                      {accepted.extra.length > 0 && <small>{l.privacy}</small>}
                      {!!details.downstream.length && (
                        <small>
                          {l.indirect} · {list(details.downstream)}
                        </small>
                      )}
                      <small>
                        {l.remains} · {list(details.remains) || "—"}
                      </small>
                      <small>{l.conflict}</small>
                      {(accepted.warning || accepted.page === "effort") && <strong>{l.warn}</strong>}
                      <div className={css.line}>
                        <button
                          type="button"
                          className="cc-primary"
                          data-rs-go=""
                          onClick={() => go(accepted)}
                        >
                          {l.next}
                        </button>
                        {!plan.stop && (
                          <button
                            type="button"
                            className="cc-link"
                            data-rs-skip=""
                            onClick={() => {
                              omit([...skip, accepted.id]);
                              pick(undefined);
                              title.current?.focus();
                            }}
                          >
                            {l.skip}
                          </button>
                        )}
                        <button
                          type="button"
                          className="cc-link"
                          data-rs-cancel=""
                          onClick={() => {
                            pick(undefined);
                            title.current?.focus();
                          }}
                        >
                          {w.w.cancel}
                        </button>
                      </div>
                    </div>
                  )}
                </Fragment>
              ))}
              {!!skip.length && (
                <button
                  type="button"
                  className="cc-link"
                  data-rs-undo=""
                  onClick={() => omit(skip.slice(0, -1))}
                >
                  {l.undo}
                </button>
              )}
              <details className={css.panel} data-rs-gaps="">
                <summary>
                  {l.tasks} · {open.length}
                </summary>
                <ul>
                  {plan.tasks.map((t) => (
                    <li key={t.key} data-rs-gap={t.kind}>
                      {show(t)} {t.optional ? " · " + l.optional : ""}
                    </li>
                  ))}
                </ul>
              </details>
            </>
          )}
          <small data-rs-counts="" className={ui.count}>
            {l.counters} · {p.files - first.files} / {p.grants - first.grants} / {counts.switches} /{" "}
            {counts.jumps}
          </small>
        </>
      )}
    </section>
  );
}
