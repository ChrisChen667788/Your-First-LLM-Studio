"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Side } from "./finding-types";
import type { LocateSeed } from "./locate-bridge";
import {
  blankLane,
  type Lane,
  type Lanes,
  type Options,
  type Picked,
  type Verdict,
  type Inspection,
  type Reason,
  rebase,
  removeColumn,
  reviseWork,
  sides,
  turnOf,
  modelOf,
  delivery,
  deliveryToken,
  evaluate,
  complete,
} from "./excerpt-scope";
import { copyScope, pulseKey, revokeSelection } from "./excerpt-book";
import { excerptWords, type ExcerptWords } from "./excerpt-words";
import { defaultPrefs } from "./locate-memory";
import { fresh } from "./locate-review";
import LocateQueue, { LocateNext } from "./LocateQueue";
import { Mapping } from "./LocatePositions";
import ExcerptPicker from "./ExcerptPicker";
import ExcerptProgress from "./ExcerptProgress";
import { deferredPanel } from "./continuation-panel";
import css from "./LocateDesk.module.css";
const { Panel: Fair } = deferredPanel(() => import("./FairDesk"));
import styles from "./ExcerptDesk.module.css";
import type { FactDigest, FactRules } from "./resolve-contract";
const { Panel: Tools } = deferredPanel(() => import("./PairTools"));
const { Panel: Start } = deferredPanel(() => import("./StartPairDesk"));

type Props = { locale: string; initialIssue?: LocateSeed["issue"]; sample?: boolean; close: () => void };
const start = (issue: LocateSeed["issue"]): Options => ({
  paired: true,
  sameTask: false,
  relation: "unknown",
  issue,
  clues: {},
});
function Release({
  w,
  l,
  check,
  active,
  choose,
  change,
  drop,
  clearReason,
  patch,
}: {
  w: ExcerptWords;
  l: Lane;
  check: Inspection;
  active: boolean;
  choose: () => void;
  change: () => void;
  drop: () => void;
  clearReason: () => void;
  patch: (p: Partial<Lane>) => void;
}) {
  const { c } = w,
    side = check.page.target.side;
  const [expand, show] = useState(false);
  const p = l.selection,
    raw = delivery(p),
    t = turnOf(p),
    reason = p.pieces.reason;
  const long = raw.length > 520 || raw.split("\n", 10).length > 8;
  const candidates = check.targets.slice(0, 2);
  const toggle = useRef<HTMLButtonElement>(null);
  return (
    <article className={styles.card} data-ex-card={side} data-active={active}>
      <div className={css.line}>
        <h5>{c.f.base[side]}</h5>
        <span className={css.indicator}>
          {w.kinds[t.kind]} · #{t.task} / {t.attempt}
        </span>
      </div>
      <small>
        <bdi>{modelOf(p) || c.unknown}</bdi> ·{" "}
        {p.phase === "unknown" ? c.unknown : w[p.phase === "first" ? "original" : "later"]} ·{" "}
        {complete(p) ? w.complete : w.excerpt}
      </small>
      <small>
        {c.ed.kinds[p.kind]} · {check.result.items.length} · {c.result} {check.matches.length}{" "}
        {check.unconfirmed
          ? " · " + c.mapping + " · " + c.pending
          : check.missingCol
            ? " · " + c.missing
            : check.unresolved
              ? " · " + c.pending
              : ""}
      </small>
      {p.replacement && <strong>{w.copy}</strong>}
      {!long || expand ? (
        <pre className={styles.text} data-ex-delivery={side} dir="auto">
          {raw}
        </pre>
      ) : (
        candidates.map((i) => (
          <div key={i.id} className={css.quote} data-critical={!!i.conflicts.length} dir="auto">
            {i.text}
          </div>
        ))
      )}
      {long && (
        <button
          type="button"
          className="cc-link"
          data-ex-expand={side}
          aria-expanded={expand}
          ref={toggle}
          onClick={() => {
            show(!expand);
            toggle.current?.focus();
          }}
        >
          {expand ? w.less : w.source}
        </button>
      )}
      {candidates.length > 0 && (
        <small data-ex-disputes={side}>
          {[...new Set(candidates.flatMap((i) => i.conflicts))].map((k) => c[k]).join(" · ")}
        </small>
      )}
      {check.missingCol && (
        <strong data-ex-missing={side} className={styles.risk}>
          {w.needs.scope}
        </strong>
      )}
      {reason && (
        <div className={css.stack}>
          <div className={css.line}>
            <strong>
              {w.zone.reason} · {reason.start + 1}–{reason.end}
            </strong>
            <button type="button" className="cc-link" data-ex-reason-drop={side} onClick={clearReason}>
              {w.remove}
            </button>
          </div>
          <div dir="auto" className={css.quote}>
            {reason.text}
          </div>
        </div>
      )}
      <label>
        {w.zone.reason}
        <select
          data-ex-reason={side}
          value={l.reason}
          onChange={(e) => patch({ reason: e.target.value as Reason })}
        >
          <option value="unknown">{c.unknown}</option>
          {reason && <option value="current">{w.reason.current}</option>}
          {reason && <option value="outdated">{w.reason.outdated}</option>}
          {!reason && <option value="unneeded">{w.reason.unneeded}</option>}
        </select>
      </label>
      {l.reason === "outdated" && <strong className={styles.risk}>{w.needs.reason}</strong>}
      <div className={styles.commands}>
        <button type="button" className="cc-button" data-ex-review={side} onClick={choose}>
          {w.review}
        </button>
        <button type="button" className="cc-link" data-ex-edit={side} onClick={change}>
          {w.change}
        </button>
        <button type="button" className="cc-link" data-ex-revoke={side} onClick={drop}>
          {w.remove}
        </button>
      </div>
    </article>
  );
}
export default function ExcerptDesk({ locale, close, initialIssue = "status", sample = false }: Props) {
  const w = useMemo(() => excerptWords(locale), [locale]),
    { c } = w;
  const [opts, configure] = useState(() => start(initialIssue));
  const [lanes, set] = useState<Lanes>({});
  const [picker, edit] = useState<Side>();
  const [current, select] = useState<Side>();
  const [version, bump] = useState(0);
  const fairSelection = useMemo(() => (lanes.a && lanes.b ? { a: lanes.a, b: lanes.b } : undefined), [lanes]);
  const [paste, showPaste] = useState(false),
    [replacing, replace] = useState(false);
  const [reviewed, setReviewed] = useState<{ fact: FactDigest; rules?: FactRules }>();
  const fact = reviewed?.fact;
  function reportFact(value: FactDigest | undefined, rules?: FactRules) {
    setReviewed(value ? { fact: value, rules } : undefined);
  }
  const [anchor, setAnchor] = useState(0);
  const pasteTrigger = useRef<HTMLButtonElement>(null);
  const [checking, checkInputs] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [warning, say] = useState("");
  const [prefs, order] = useState(defaultPrefs);
  const [stamp, token] = useState<{ key: string; value: string }>();
  const [focus, setFocus] = useState({ at: "title" });
  const head = useRef<HTMLHeadingElement>(null),
    queue = useRef<HTMLHeadingElement>(null);
  const buttons = useRef<Partial<Record<Side, HTMLButtonElement | null>>>({});
  const report = useMemo(() => evaluate(lanes, opts, sample), [lanes, opts, sample]);
  const viewing = current && lanes[current],
    review = current && report.bySide[current];
  const selected = lanes.b?.selection ?? lanes.a?.selection;
  const sourceKey = selected && JSON.stringify([selected.source.hash, selected.index, selected.alias]);
  const available = [...new Set(sides.flatMap((s) => (lanes[s] ? [lanes[s]!.selection.source] : [])))].filter(
    (x, i, a) => a.findIndex((y) => x.hash === y.hash) === i,
  );
  function exitPaste() {
    const root = head.current?.closest("[data-ex-desk]");
    const pending = root?.querySelector<HTMLButtonElement>("[data-sp-cancel]");
    if (pending) return pending.focus();
    const leave = root?.querySelector<HTMLButtonElement>("[data-sp-close]");
    if (leave) return leave.click();
    showPaste(false);
    pasteTrigger.current?.focus();
  }
  const refocus = (at = "title") => setFocus({ at });
  useLayoutEffect(() => {
    if (focus.at === "queue" && queue.current) queue.current.focus();
    else if (focus.at === "replace") {
      const root = head.current?.closest("[data-ex-desk]");
      (
        root?.querySelector<HTMLButtonElement>("[data-rp-replace]") ??
        root?.querySelector<HTMLButtonElement>("[data-ex-edit=b]") ??
        head.current
      )?.focus();
    } else if (focus.at === "a" || focus.at === "b") {
      const anchor =
        buttons.current[focus.at] ??
        head.current
          ?.closest("[data-ex-desk]")
          ?.querySelector<HTMLButtonElement>("[data-ex-edit=" + focus.at + "]") ??
        head.current;
      anchor?.focus();
    } else head.current?.focus();
  }, [focus]);
  useEffect(() => {
    if (!selected || sample || !sourceKey) return;
    let live = true;
    void deliveryToken(selected)
      .then((value) => {
        if (live && value) token({ key: sourceKey, value });
      })
      .catch(() => {
        if (live) say(c.bad);
      });
    return () => {
      live = false;
    };
  }, [selected, sourceKey, sample, c.bad]);
  const extras =
    stamp && stamp.key === sourceKey && report.matched
      ? {
          token: stamp.value,
          matched: true,
          sameAttempt: report.copies,
          regions: sides.reduce(
            (n, k) => n + (lanes[k] ? 1 + Number(!!lanes[k]!.selection.pieces.reason) : 0),
            0,
          ),
          gaps: report.needs.length,
        }
      : undefined;
  const changed = () => {
    checkInputs(false);
    bump((n) => n + 1);
  };
  function forget(side: Side, notify = true) {
    const l = lanes[side];
    if (!l) return;
    reportFact(undefined);
    replace(false);
    setAnchor((n) => n + 1);
    if (notify && !sample)
      void Promise.resolve()
        .then(() => revokeSelection(l, side))
        .catch(() => say(c.bad));
    set((old) => {
      const copy = { ...old };
      delete copy[side];
      return copy;
    });
    configure((old) => ({
      ...old,
      clues: lanes[side === "a" ? "b" : "a"] ? old.clues : {},
      sameTask: false,
      relation: "unknown",
    }));
    token(undefined);
    changed();
    select(undefined);
    edit(undefined);
    say(c.cleared);
    refocus(side);
  }
  const latest = useRef({ lanes, forget });
  useLayoutEffect(() => {
    latest.current = { lanes, forget };
  });
  useEffect(() => {
    if (sample) return;
    function onChange(e: StorageEvent) {
      if (e.key !== pulseKey || !e.newValue) return;
      for (const k of sides) {
        const lane = latest.current.lanes[k];
        if (lane && copyScope(lane, k) === e.newValue) latest.current.forget(k, false);
      }
    }
    window.addEventListener("storage", onChange);
    return () => window.removeEventListener("storage", onChange);
  }, [sample]);
  function store(side: Side, next: Lane) {
    if (next.selection !== lanes[side]?.selection) {
      reportFact(undefined);
      if (side === "a") setAnchor((n) => n + 1);
    }
    set((prev) => ({ ...prev, [side]: next }));
    changed();
  }
  function commit(side: Side, p: Picked) {
    store(side, replacing ? blankLane(p) : rebase(lanes[side], p));
    replace(false);
    configure((old) => ({ ...old, sameTask: false, relation: "unknown" }));
    edit(undefined);
    select(side);
    say("");
    refocus();
  }
  function reset() {
    for (const side of sides) forget(side);
    configure(start(initialIssue));
    set({});
    order(defaultPrefs());
    select(undefined);
    edit(undefined);
    token(undefined);
    say(c.cleared);
    refocus();
  }
  function adjust(next: Partial<Options>) {
    configure({ ...opts, ...next });
    if (next.clues !== undefined || next.issue !== undefined) {
      reportFact(undefined);
      setAnchor((n) => n + 1);
      const clean: Lanes = {};
      for (const k of sides) {
        const lane = lanes[k];
        if (lane) clean[k] = { ...lane, work: fresh(), marks: {} };
      }
      set(clean);
    }
    changed();
  }
  function open(side: Side) {
    edit(side);
    say("");
  }
  const any = !!selected;
  const next = report.needs.slice().sort((a, b) => Number(b === "risk") - Number(a === "risk"));
  return (
    <section className={css.root} data-ex-desk="">
      <div className={styles.heading}>
        <h4 tabIndex={-1} data-ex-title="" ref={head}>
          {w.open}
        </h4>
        <button
          type="button"
          className="cc-link"
          data-ex-close=""
          onClick={() => {
            if (paste) exitPaste();
            else close();
          }}
        >
          {w.manual}
        </button>
      </div>
      {sample && <small role="status">{c.f.demoNote}</small>}
      {!any && (
        <>
          <button
            type="button"
            ref={pasteTrigger}
            className="cc-button"
            data-sp-open=""
            hidden={!!picker}
            aria-expanded={paste}
            onClick={() => {
              if (paste) exitPaste();
              else showPaste(true);
            }}
          >
            {c.f.t(
              "粘贴两份回答",
              "Paste two answers",
              "貼上兩份回答",
              "답변 두 개 붙여넣기",
              "回答を2件貼り付ける",
            )}
          </button>
          {paste && (
            <Start
              locale={locale}
              sample={sample}
              close={() => {
                showPaste(false);
                pasteTrigger.current?.focus();
              }}
              onUse={(a, b) => {
                showPaste(false);
                set({ a: blankLane(a), b: blankLane(b) });
                configure(start(opts.issue));
                select(undefined);
                changed();
                refocus();
              }}
            />
          )}
        </>
      )}
      {picker && (
        <ExcerptPicker
          key={picker}
          side={picker}
          w={w}
          source={lanes[picker === "a" ? "b" : "a"]?.selection.source}
          previous={replacing ? undefined : lanes[picker]?.selection}
          apply={(p) => commit(picker, p)}
          cancel={() => {
            edit(undefined);
            replace(false);
            refocus(replacing ? "replace" : picker);
          }}
        />
      )}
      <div hidden={!!picker || paste}>
        <div className={css.stack}>
          <div className={css.line}>
            <small>{w.lead}</small>
            <span className={css.indicator}>{w.noRun}</span>
          </div>
          <div className={css.line}>
            <label>
              <input
                type="checkbox"
                data-ex-pair=""
                checked={opts.paired}
                disabled={!!lanes.b}
                onChange={(e) => adjust({ paired: e.target.checked })}
              />{" "}
              {opts.paired ? w.pair : w.single}
            </label>
            <small>
              {w.available} · {available.length}{" "}
              {available
                .map(
                  (x) =>
                    Array.from(new Set(x.turns.map((t) => w.kinds[t.kind]))).join(" / ") +
                    " × " +
                    x.turns.length,
                )
                .join(" · ")}
            </small>
            {any && (
              <button type="button" className="cc-link" data-ex-clear="" onClick={reset}>
                {w.reset}
              </button>
            )}
          </div>
          <div className={styles.cards}>
            {sides
              .filter((s) => s === "a" || opts.paired)
              .map((k) => {
                const lane = lanes[k],
                  check = report.bySide[k];
                if (!lane || !check)
                  return (
                    <div key={k} className={styles.card}>
                      <strong>{c.f.base[k]}</strong>
                      <button
                        type="button"
                        data-ex-add={k}
                        className="cc-button"
                        ref={(el) => {
                          buttons.current[k] = el;
                        }}
                        onClick={() => open(k)}
                      >
                        {w.file} · {c.f.base[k]}
                      </button>
                    </div>
                  );
                return (
                  <Release
                    key={k + lane.selection.source.hash + lane.selection.index}
                    w={w}
                    check={check}
                    l={lane}
                    active={current === k}
                    choose={() => {
                      select(k);
                      refocus("queue");
                    }}
                    change={() => open(k)}
                    drop={() => forget(k)}
                    clearReason={() => {
                      store(
                        k,
                        rebase(lane, {
                          ...lane.selection,
                          pieces: { ...lane.selection.pieces, reason: undefined },
                        }),
                      );
                      refocus();
                    }}
                    patch={(patch) => store(k, { ...lane, ...patch })}
                  />
                );
              })}
          </div>
          {warning && <small role="status">{warning}</small>}
          {any && (
            <>
              <section className={css.highlight}>
                <strong>{w.conditions}</strong>
                <div className={css.columns}>
                  <label>
                    {c.issue}
                    <select
                      data-ex-issue=""
                      value={opts.issue}
                      onChange={(e) => adjust({ issue: e.target.value as Options["issue"] })}
                    >
                      {(["status", "quantity", "scope", "other"] as const).map((k) => (
                        <option key={k} value={k}>
                          {c[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {(["key", "group", "qualifier", "phrase"] as const).map((k) => (
                    <label key={k}>
                      {c[k]}
                      <input
                        data-ex-clue={k}
                        value={opts.clues[k] ?? ""}
                        maxLength={120}
                        spellCheck={false}
                        autoComplete="off"
                        onChange={(e) => adjust({ clues: { ...opts.clues, [k]: e.target.value } })}
                      />
                    </label>
                  ))}
                </div>
                {lanes.a && lanes.b && (
                  <label>
                    {w.relation}
                    <select
                      data-ex-relation=""
                      value={opts.relation}
                      onChange={(e) =>
                        adjust({ relation: e.target.value as Options["relation"], sameTask: false })
                      }
                    >
                      <option value="unknown">{c.unknown}</option>
                      <option value="copies">{w.copies}</option>
                      <option value="distinct" disabled={report.same}>
                        {w.distinct}
                      </option>
                    </select>
                  </label>
                )}
                <label>
                  <input
                    type="checkbox"
                    data-ex-verify=""
                    checked={opts.sameTask}
                    onChange={(e) => adjust({ sameTask: e.target.checked })}
                  />{" "}
                  {w.verified}
                </label>
              </section>
              <div className={css.line}>
                <strong data-ex-count="">
                  {w.deliveries} · {report.deliveries}
                </strong>
                <small>
                  {report.entire ? w.complete : w.excerpt} · {c.calls} {report.missing.length}
                </small>
              </div>
              {fairSelection && (
                <Tools
                  key={anchor}
                  locale={locale}
                  sample={sample}
                  selection={fairSelection}
                  result={fact}
                  report={reportFact}
                  replace={() => {
                    replace(true);
                    open("b");
                  }}
                />
              )}
              {lanes.a && lanes.b && (
                <section className={css.panel}>
                  <button
                    type="button"
                    data-fi-open=""
                    aria-expanded={checking}
                    ref={trigger}
                    className="cc-button"
                    onClick={() => checkInputs((v) => !v)}
                  >
                    {c.f.t(
                      "核对当时输入与尝试次数",
                      "Compare original inputs and attempts",
                      "核對當時輸入與嘗試次數",
                      "당시 입력과 시도 횟수 비교",
                      "生成時の入力と試行回数を比較",
                    )}
                  </button>
                  {checking && fairSelection && (
                    <Fair
                      key={version}
                      locale={locale}
                      selection={fairSelection}
                      fact={fact}
                      rules={reviewed?.rules}
                      options={opts}
                      sample={sample}
                      close={() => {
                        checkInputs(false);
                        trigger.current?.focus();
                      }}
                    />
                  )}
                </section>
              )}
              {current && viewing && review && (
                <div
                  className={css.stack}
                  key={
                    current +
                    JSON.stringify(opts.clues) +
                    viewing.selection.source.hash +
                    (viewing.selection.source.originalIndex === undefined ? "full" : "redacted") +
                    viewing.selection.index
                  }
                >
                  <h4 data-ex-queue={current} ref={queue} tabIndex={-1}>
                    {c.f.base[current]} · {c.result}
                  </h4>
                  {review.result.columns.length > 0 && (
                    <Mapping
                      p={review.page}
                      cols={review.result.columns}
                      c={c}
                      change={(p, revoke) => {
                        if (revoke) {
                          const partial = removeColumn(viewing, p.text);
                          if (!partial) {
                            say(w.invalid);
                            refocus();
                            return;
                          }
                          if (!sample)
                            void Promise.resolve()
                              .then(() => revokeSelection(viewing, current))
                              .catch(() => say(c.bad));
                          store(current, partial);
                          configure({ ...opts, sameTask: false, relation: "unknown" });
                          refocus();
                          return;
                        }
                        store(current, { ...viewing, mapping: p.mapping, work: fresh(), marks: {} });
                      }}
                    />
                  )}
                  <LocateQueue
                    embedded
                    sample={sample}
                    locale={locale}
                    c={c}
                    pages={[review.page]}
                    result={review.result}
                    which={review.page.target}
                    issue={opts.issue}
                    missing={report.missing.length}
                    changed={report.seed.changedSource}
                    prefs={prefs}
                    clues={opts.clues}
                    w={viewing.work}
                    times={viewing.costs}
                    update={(n) => store(current, reviseWork(viewing, n))}
                    record={(v) => store(current, { ...viewing, costs: v })}
                    order={(sort) => order({ ...prefs, sort })}
                    release={() => forget(current)}
                    rating={(item, n) => {
                      const spot = viewing.work.spots[item.id];
                      if (!spot || spot.method === "skip") return null;
                      return (
                        <div className={css.panel} key={item.id}>
                          <bdi dir="auto">{review.page.text.slice(spot.start, spot.end)}</bdi>
                          <label>
                            {c.f.t("本行判定", "Row verdict", "本列判定", "행 판정", "行の判定")} #{n + 1}
                            <select
                              data-ex-mark={n}
                              value={viewing.marks[item.id] ?? ""}
                              onChange={(e) => {
                                const marks = { ...viewing.marks };
                                if (e.target.value) marks[item.id] = e.target.value as Verdict;
                                else delete marks[item.id];
                                store(current, { ...viewing, marks });
                              }}
                            >
                              <option value="">{c.unknown}</option>
                              {(Object.keys(w.mark) as Verdict[]).map((v) => (
                                <option value={v} key={v} disabled={v === "fixed" && item.extra}>
                                  {w.mark[v]}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      );
                    }}
                  />
                </div>
              )}
              <div className={css.highlight} data-ex-plan="">
                <strong>{w.next}</strong>
                {sides.map(
                  (s) =>
                    lanes[s] && (
                      <small key={s}>
                        {c.f.base[s]} ·{" "}
                        {(["forbidden", "newRisk", "wrong", "fixed", "irrelevant"] as const)
                          .map(
                            (k) =>
                              w.mark[k] + " " + Object.values(lanes[s]!.marks).filter((v) => v === k).length,
                          )
                          .join(" · ")}
                      </small>
                    ),
                )}
                <ul className={styles.needs}>
                  {next.map((key) => (
                    <li key={key} data-ex-need={key}>
                      {w.needs[key]}
                    </li>
                  ))}
                </ul>
                <small>
                  {c.accepted} {report.seed.accepted} · {c.pending} {report.needs.length} · {c.calls}{" "}
                  {report.seed.missingAnswers} · {w.noRun}
                </small>
              </div>
              <ExcerptProgress
                w={w}
                lanes={lanes}
                report={report}
                options={opts}
                sample={sample}
                restore={(v) => {
                  reportFact(undefined);
                  setAnchor((n) => n + 1);
                  set(v);
                  configure({ ...opts, sameTask: false });
                  changed();
                  refocus("queue");
                }}
              />
              <LocateNext key={version} locale={locale} c={c} seed={report.seed} supplement={extras} />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
