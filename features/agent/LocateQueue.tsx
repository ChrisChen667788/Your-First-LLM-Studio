"use client";
import { useRef, useMemo, useState, useLayoutEffect } from "react";
import { deferredPanel } from "./continuation-panel";
import type { Props } from "./LocateDesk";
import type { LocateClues, LocateItem, LocateResult } from "./locate-engine";
import type { Preferences } from "./locate-memory";
import type { Labels } from "./locate-copy";
import { LocateMemory } from "./LocateMemory";
import { Evidence, Reasons, Selection, type Cursor } from "./LocatePositions";
import {
  selected,
  putSpot,
  invalidateSource,
  batchPreview,
  applyBatch,
  undoBatch,
  planReview,
  costs,
  prepareEntry,
  roundOf,
  type Work,
  type Part,
  type Target,
  type Costs,
  type Spot,
} from "./locate-review";
import type { ExcerptSupplement } from "./return-check-ledger";
import type { TrialDigest, LocateSeed } from "./locate-bridge";
import css from "./LocateDesk.module.css";

const { Panel: Trial } = deferredPanel(() => import("./TrialPairDesk"));
const { Panel: Return } = deferredPanel(() => import("./ReturnCheckDesk"));

export type QueueProps = (
  (Props & { embedded?: false }) | { embedded: true; sample: boolean; locale: string }
) & {
  c: Labels;
  pages: Part[];
  result: LocateResult;
  which: Target;
  issue: LocateSeed["issue"];
  missing: number;
  changed: boolean;
  prefs: Preferences;
  clues: LocateClues;
  order: (sort: Preferences["sort"]) => void;
  w: Work;
  times: Costs;
  update: (w: Work) => void;
  record: (cost: Costs) => void;
  release: () => void;
  rating?: (item: LocateItem, index: number) => import("react").ReactNode;
};

export function LocateNext({
  locale,
  c,
  seed,
  supplement,
}: {
  locale: string;
  c: Labels;
  seed: LocateSeed;
  supplement?: ExcerptSupplement;
}) {
  const [expanded, show] = useState<"trial" | "return">();
  const [mounted, mount] = useState({ trial: false, return: false });
  const [out, report] = useState<TrialDigest>();
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (expanded) title.current?.focus();
  }, [expanded]);
  return (
    <div className={css.stack}>
      <div className={css.line}>
        <button
          type="button"
          aria-expanded={expanded === "trial"}
          data-lc-trial=""
          className="cc-primary"
          onClick={() => {
            mount({ ...mounted, trial: true });
            show(expanded === "trial" ? undefined : "trial");
          }}
        >
          {c.trial}
        </button>
        <button
          type="button"
          aria-expanded={expanded === "return"}
          data-lc-return=""
          className="cc-button"
          onClick={() => {
            mount({ ...mounted, return: true });
            show(expanded === "return" ? undefined : "return");
          }}
        >
          {c.returning}
        </button>
      </div>
      {expanded && (
        <h4 ref={title} tabIndex={-1}>
          {expanded === "trial" ? c.trial : c.returning}
        </h4>
      )}
      <div hidden={expanded !== "trial"}>
        {mounted.trial && <Trial locale={locale} seed={seed} onResult={report} />}
      </div>
      <div hidden={expanded !== "return"}>
        {mounted.return && (
          <Return locale={locale} sample={seed.sample} result={out} supplement={supplement} />
        )}
      </div>
    </div>
  );
}

export default function LocateQueue(p: QueueProps) {
  const {
    locale,
    c,
    pages,
    result,
    which,
    issue,
    missing,
    changed,
    prefs,
    clues,
    order,
    w,
    times,
    update,
    record,
    release,
    sample,
  } = p;
  const [limit, show] = useState(p.embedded && result.items.length > 4 ? 2 : 15);
  const [hide, fold] = useState(false);
  const [cursor, inspect] = useState<Cursor>();
  const [restore, jump] = useState<string>();
  const [generation, bump] = useState(0);
  const [model, name] = useState("");
  const [revision, version] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const origin = useRef<Cursor | undefined>(undefined);
  const indexes = useMemo(() => new Map(result.items.map((x, n) => [x.id, n])), [result]);
  const rows = useMemo(() => {
    const all = result.items.filter((i) => !hide || !i.formatOnly);
    if (prefs.sort === "original")
      all.sort(
        (x, y) =>
          pages.findIndex((p) => p.id === x.page) - pages.findIndex((p) => p.id === y.page) ||
          x.start - y.start,
      );
    return all;
  }, [result, hide, prefs.sort, pages]);
  const available = batchPreview(result.items, w, result.truncated);
  const eligible = new Set(available.map((i) => i.id));
  const plan = useMemo(
    () => planReview(result, w, { issue, sample, changedSource: changed, missingAnswers: missing }),
    [result, w, issue, sample, changed, missing],
  );
  const effort = costs(times);
  const existing =
    !p.embedded &&
    p.versions.some(
      (v) => v.side === which.side && v.round === roundOf(which.branch) && v.revision === Number(revision),
    );
  const transfer =
    p.embedded || existing || result.truncated || !/^[1-9]\d{0,6}$/.test(revision)
      ? undefined
      : prepareEntry(pages, w.spots, which, model, Number(revision));
  const sources = p.embedded
    ? []
    : p.from.sources.filter((s) => s.available.includes(p.from.branch) && s.verified);
  const manual = Object.entries(w.spots).filter(([id]) => !indexes.has(id));
  function edit(next: Work) {
    update(next);
    bump((n) => n + 1);
  }
  function back() {
    inspect(undefined);
  }
  useLayoutEffect(() => {
    if (!cursor && origin.current) {
      const { origin: trigger, scroll } = origin.current;
      trigger.focus({ preventScroll: true });
      window.scrollTo({ top: scroll, behavior: "instant" });
      origin.current = undefined;
    }
  }, [cursor]);
  useLayoutEffect(() => {
    if (!restore) return;
    const index = indexes.get(restore);
    if (index !== undefined)
      root.current?.querySelector<HTMLButtonElement>('[data-lc-jump="' + index + '"]')?.focus();
    jump(undefined);
  }, [restore, indexes]);
  function view(page: Part, button: HTMLButtonElement, spot?: Spot, id?: string) {
    while (!id && w.spots["m-" + (serial.current + 1)]) serial.current++;
    const next = { page, origin: button, scroll: window.scrollY, spot, id: id ?? "m-" + ++serial.current };
    origin.current = next;
    inspect(next);
  }
  function place(s: Spot) {
    if (!cursor) return;
    const id = cursor.id;
    const item = result.items.find((i) => i.page === s.page && s.start >= i.start && s.end <= i.end);
    const target = indexes.has(id) ? id : (item?.id ?? id);
    edit(putSpot(w, target, s));
    back();
  }
  function focus(id?: string) {
    if (!id) return;
    fold(false);
    show(result.items.length);
    jump(id);
  }
  function itemCard(i: LocateItem) {
    const index = indexes.get(i.id)!;
    const spot = w.spots[i.id];
    const page = pages.find((x) => x.id === i.page)!;
    const at = spot ?? selected(i);
    return (
      <article key={i.id} className={css.stack} data-lc-item={index}>
        <div className={css.line}>
          <strong>
            #{index + 1} · {c[i.role]} {i.extra ? " · " + c.new : ""}
          </strong>
          <span className={css.indicator}>
            {spot?.method === "skip" ? c.skip : spot ? c.accepted : c.pending}
          </span>
        </div>
        <small>
          {c.page} {pages.indexOf(page) + 1} · <bdi>{[i.heading, i.path].filter(Boolean).join(" / ")}</bdi>
        </small>
        <div className={css.quote} data-critical={i.conflicts.length > 0} dir="auto">
          {page.text.slice(at.start, at.end)}
        </div>
        <Reasons item={i} c={c} />
        {!!i.cells.length && (
          <details>
            <summary>
              {c.mapping} · {i.cells.length}
            </summary>
            <div className={css.stack}>
              {i.cells.map((cell, n) => (
                <button
                  key={n}
                  type="button"
                  data-lc-cell={n}
                  className={"cc-link " + css.subtle}
                  onClick={(e) =>
                    view(page, e.currentTarget, { ...at, start: cell.start, end: cell.end }, i.id)
                  }
                >
                  <bdi>
                    {cell.path} · {cell.text || "∅"}
                  </bdi>
                </button>
              ))}
            </div>
          </details>
        )}
        <div className={css.line}>
          <button
            type="button"
            data-lc-jump={index}
            className="cc-link"
            onClick={(e) => view(page, e.currentTarget, at, i.id)}
          >
            {c.f.jump} #{index + 1}
          </button>
          {!spot ? (
            <>
              <button
                type="button"
                className="cc-button"
                data-lc-skip={index}
                onClick={() => edit(putSpot(w, i.id, selected(i, "skip")))}
              >
                {c.skip}
              </button>
              <button
                type="button"
                className="cc-button"
                data-lc-accept={index}
                onClick={() => edit(putSpot(w, i.id, selected(i)))}
              >
                {c.accept} #{index + 1}
              </button>
            </>
          ) : (
            <button
              type="button"
              data-lc-reset={index}
              className="cc-link"
              onClick={() => edit(putSpot(w, i.id))}
            >
              {c.undo}
            </button>
          )}
        </div>
        {spot && spot.method !== "skip" && p.rating?.(i, index)}
        {spot && spot.method !== "skip" && (
          <Evidence
            c={c}
            s={spot}
            sources={sources}
            changed={changed}
            edit={(s) => edit(putSpot(w, i.id, s))}
            recheck={(k) => edit(invalidateSource(w, k))}
          />
        )}
      </article>
    );
  }
  return (
    <div className={css.stack} ref={root} data-lc-review="">
      {cursor && <Selection c={c} cursor={cursor} back={back} save={place} />}
      <div hidden={!!cursor}>
        <div className={css.stack}>
          <section className={css.highlight} data-lc-summary="">
            <div className={css.line} role="status">
              {(
                [
                  ["accepted", plan.located],
                  ["pending", plan.remaining],
                  ["skipped", plan.skipped],
                  ["new", plan.extra],
                ] as const
              ).map(([k, n]) => (
                <span key={k}>
                  <span className={css.count} data-lc-count={k}>
                    {n}
                  </span>
                  {c[k]}
                </span>
              ))}
            </div>
            <small>{c.proof}</small>
            {result.truncated && (
              <strong role="alert">
                {c.truncated} · {c.full}
              </strong>
            )}
            {result.ambiguous && <strong>{c.multiple}</strong>}
            {!result.items.some((i) => !i.extra) && <strong>{c.notFound}</strong>}
            <div className={css.line}>
              <label>
                <input
                  type="checkbox"
                  checked={hide}
                  data-lc-fold=""
                  onChange={(e) => fold(e.target.checked)}
                />{" "}
                {c.fold} · {result.items.filter((i) => i.formatOnly).length}
              </label>
              <button
                type="button"
                data-lc-order=""
                className="cc-link"
                onClick={() => order(prefs.sort === "risk" ? "original" : "risk")}
              >
                {prefs.sort === "risk" ? c.original : c.risk}
              </button>
            </div>
          </section>
          {pages.map((page, n) => (
            <button
              type="button"
              key={page.id}
              className="cc-link"
              data-lc-manual={n}
              onClick={(e) => view(page, e.currentTarget)}
            >
              {c.manual} · {c.page} {n + 1}
            </button>
          ))}
          {!!result.items.length && (
            <details className={css.panel} data-lc-batch="">
              <summary>
                {c.batch} · {available.length} / {result.items.length}
              </summary>
              <div className={css.stack}>
                <small>{c.reserved}</small>
                {result.items.slice(0, 100).map((i, n) => (
                  <span key={i.id}>
                    #{n + 1} ·{" "}
                    {eligible.has(i.id)
                      ? c.accept
                      : w.spots[i.id]
                        ? w.spots[i.id].method === "skip"
                          ? c.skipped
                          : c.accepted
                        : [...i.conflicts.map((k) => c[k]), c.verify].join(" · ")}
                  </span>
                ))}
                {result.items.length > 100 && <small>{c.partial}</small>}
                <button
                  type="button"
                  className="cc-button"
                  data-lc-apply=""
                  disabled={!available.length || !!w.undo || result.items.length > 100}
                  onClick={() => edit(applyBatch(w, result.items, result.truncated))}
                >
                  {c.apply} · {available.length}
                </button>
                <button
                  type="button"
                  data-lc-none=""
                  className="cc-link"
                  onClick={() =>
                    edit({
                      ...w,
                      spots: {
                        ...Object.fromEntries(result.items.map((i) => [i.id, selected(i, "skip")])),
                        ...w.spots,
                      },
                    })
                  }
                >
                  {c.allSkip}
                </button>
              </div>
            </details>
          )}
          {w.undo && (
            <div className={css.line}>
              {w.conflict && <span role="alert">{c.conflicted}</span>}
              <button
                type="button"
                data-lc-undo=""
                className="cc-button"
                onClick={() => edit(undoBatch(w, !!w.conflict))}
              >
                {c.undo} · {c.apply}
              </button>
            </div>
          )}
          <div className={css.list}>
            {rows.slice(0, limit).map(itemCard)}
            {rows.length > limit && (
              <button type="button" className="cc-button" onClick={() => show(limit + 15)}>
                + {rows.length - limit} · {c.result}
              </button>
            )}
            {manual.map(([id, s]) => (
              <article key={id} className={css.stack}>
                <bdi>{pages.find((q) => q.id === s.page)?.text.slice(s.start, s.end)}</bdi>
                <button type="button" className="cc-link" onClick={() => edit(putSpot(w, id))}>
                  {c.undo} · {c.manual}
                </button>
                <Evidence
                  c={c}
                  s={s}
                  sources={sources}
                  changed={changed}
                  edit={(v) => edit(putSpot(w, id, v))}
                  recheck={(k) => edit(invalidateSource(w, k))}
                />
              </article>
            ))}
          </div>
          <section className={css.highlight}>
            <strong>
              {c.total} · {plan.aligned} / {plan.located}
            </strong>
            <small>
              {c.stale} {plan.stale} · {c.action} {plan.actions} · {c.manual} {plan.manual} · {c.verify}{" "}
              {plan.pending}
            </small>
            {plan.remaining > 0 && (
              <button
                type="button"
                data-lc-next=""
                className="cc-link"
                onClick={() => focus(result.items.find((i) => !w.spots[i.id])?.id)}
              >
                {c.pending} · {c.f.jump}
              </button>
            )}
            <small>
              {c.manual} → {c.mapping} → {c.f.direct} → {c.verify}
            </small>
          </section>
          <details className={css.panel} data-lc-effort="">
            <summary>{c.cost}</summary>
            <small>{c.accuracy}</small>
            <div className={css.columns}>
              {(["setup", "review", "whole", "missed", "misplaced", "reread"] as const).map((k) => (
                <label key={k}>
                  {c[k]}
                  <input
                    data-lc-effort-field={k}
                    inputMode={["missed", "misplaced", "reread"].includes(k) ? "numeric" : "decimal"}
                    maxLength={11}
                    value={times[k] ?? ""}
                    autoComplete="off"
                    onChange={(e) => record({ ...times, [k]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <label>
              <input
                type="checkbox"
                checked={times.forbidden}
                data-lc-missed=""
                onChange={(e) => record({ ...times, forbidden: e.target.checked })}
              />{" "}
              {c.forbidden}
            </label>
            <div role="status" data-lc-delta="">
              {effort.full ||
              plan.actions ||
              plan.seed.pending ||
              plan.skipped ||
              plan.pending ||
              plan.seed.unmatched ||
              missing
                ? c.full
                : c.delta + " · " + (effort.delta ?? "—")}
            </div>
          </details>
          {!p.embedded && !sample && (
            <>
              <LocateMemory
                c={c}
                from={p.from}
                mark={p.mark}
                context={p.context}
                which={which}
                pages={pages}
                items={result.items}
                w={w}
                clues={clues}
                measure={times}
                release={release}
                restore={(work, next) => {
                  edit(work);
                  focus(next);
                }}
              />
              {!!plan.located && p.transfer && (
                <details className={css.panel} data-lc-transfer="">
                  <summary>{c.transfer}</summary>
                  <small>{c.copy}</small>
                  <div className={css.columns}>
                    <label>
                      {c.f.model}
                      <input
                        value={model}
                        maxLength={140}
                        autoComplete="off"
                        onChange={(e) => name(e.target.value)}
                      />
                    </label>
                    <label>
                      {c.version}
                      <input
                        value={revision}
                        maxLength={7}
                        inputMode="numeric"
                        autoComplete="off"
                        onChange={(e) => version(e.target.value)}
                      />
                    </label>
                  </div>
                  {existing && <small role="alert">{c.duplicate}</small>}
                  <button
                    type="button"
                    disabled={!transfer}
                    className="cc-button"
                    data-lc-use=""
                    onClick={() => transfer && p.transfer?.(transfer)}
                  >
                    {c.transfer}
                  </button>
                </details>
              )}
            </>
          )}
          {!p.embedded && !!plan.located && (
            <LocateNext
              key={[generation, effort.unsafe, missing].join("-")}
              locale={locale}
              c={c}
              seed={{ ...plan.seed, pending: plan.seed.pending + Number(effort.unsafe) }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
