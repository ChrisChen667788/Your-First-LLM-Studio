"use client";
import { useState, useMemo, useRef, useLayoutEffect } from "react";
import type { Entry, Mark, Policy, Branch } from "./finding-types";
import type { LocateSeed } from "./locate-bridge";
import { locate, type LocateRole, type LocateClues } from "./locate-engine";
import { locateWords } from "./locate-copy";
import {
  cluesFrom,
  sameTarget,
  requiredCalls,
  roundOf,
  fresh,
  noCosts,
  type Part,
  type Target,
  type Work,
  type Costs,
} from "./locate-review";
import { areas, dimensions, defaultPrefs, type Preferences } from "./locate-memory";
import { PreferencesPanel, revokeSide, useRevoke } from "./LocateMemory";
import { Mapping } from "./LocatePositions";
import LocateQueue from "./LocateQueue";
import { deferredPanel } from "./continuation-panel";
import css from "./LocateDesk.module.css";
const { Panel: Files } = deferredPanel(() => import("./ExcerptDesk"));
export type Props = {
  locale: string;
  from: Entry;
  mark: Mark;
  sample: boolean;
  policy: Policy;
  versions: Pick<Entry, "side" | "round" | "revision">[];
  context: () => Promise<string>;
  close: () => void;
  transfer?: (entry: Omit<Entry, "work">) => void;
};
const address = (t: Target) => t.side + "-" + t.branch;
const plain = { spellCheck: false, autoComplete: "off" } as const;
const blank = { w: fresh(), times: noCosts(), same: false };
type State = typeof blank;
export default function LocateDesk(props: Props) {
  const { locale, from, mark, sample, close } = props;
  const c = useMemo(() => locateWords(locale), [locale]),
    { f } = c;
  const [files, open] = useState(false);
  const [confirmed, confirm] = useState(false);
  const [prefs, setPrefs] = useState<Preferences>(() => ({
    ...defaultPrefs(),
    area: from.sheet.regions.find((r) => r.id === mark.region)?.kind ?? "body",
  }));
  const [issue, choose] = useState<LocateSeed["issue"]>(
    mark.status ? "status" : mark.value ? "quantity" : "scope",
  );
  const [search, setSearch] = useState<Record<string, LocateClues>>({});
  const initialClues = useMemo(() => cluesFrom(mark), [mark]);
  const [last, undo] = useState<LocateClues>();
  const [target, pick] = useState<Target>({ side: "b", branch: from.branch });
  const [records, store] = useState<Record<string, State>>({});
  const [both, pair] = useState(false);
  const [parts, retain] = useState<Part[]>([]);
  const [draft, fill] = useState("");
  const [allowed, allow] = useState(false);
  const [role, select] = useState<LocateRole>("unknown");
  const [cut, truncate] = useState(false);
  const [message, say] = useState("");
  const [revision, reset] = useState(0);
  const [focus, move] = useState<"queue" | "title">("title");
  const head = useRef<HTMLHeadingElement>(null);
  const queue = useRef<HTMLHeadingElement>(null);
  const active = address(target);
  const state = records[active] ?? blank;
  const clues = search[active] ?? initialClues;
  const pages = useMemo(() => parts.filter((p) => sameTarget(p.target, target)), [parts, target]);
  const result = useMemo(() => locate(pages, clues), [pages, clues]);
  const missing = requiredCalls(parts, target, both, roundOf(target.branch) === "follow");
  const room =
    pages.length < 24 && pages.reduce((sum, p) => sum + p.text.length + 1, 0) + draft.length <= 32000;
  useLayoutEffect(() => {
    (focus === "queue" ? queue : head).current?.focus();
  }, [revision, focus]);
  function refocus(pos: "queue" | "title") {
    move(pos);
    reset((n) => n + 1);
  }
  function clearDraft() {
    fill("");
    allow(false);
    truncate(false);
    select("unknown");
    say("");
  }
  function change(next: Target) {
    pick(next);
    clearDraft();
    undo(undefined);
  }
  function updateState(p: Partial<State>) {
    store({ ...records, [active]: { ...state, ...p } });
  }
  function forgetClues(side: Target["side"]) {
    setSearch((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith(side + "-"))));
    if (side === target.side) undo(undefined);
  }
  useRevoke(from.work, sample, (side) => {
    retain((old) => old.filter((p) => p.target.side !== side));
    store((old) => Object.fromEntries(Object.entries(old).filter(([k]) => !k.startsWith(side + "-"))));
    forgetClues(side);
    if (side === target.side) {
      clearDraft();
      refocus("title");
      say(c.cleared);
    }
  });
  function changePage(next: Part[], revoke: boolean, side = false) {
    retain(next.filter((p) => p.text.trim()));
    const r = { ...records };
    for (const k of Object.keys(r))
      if (k === active || (side && k.startsWith(target.side + "-"))) delete r[k];
    store(r);
    clearDraft();
    undo(undefined);
    if (revoke) {
      if (side) forgetClues(target.side);
      else
        setSearch((old) => {
          const next = { ...old };
          delete next[active];
          return next;
        });
      if (!sample) void revokeSide(from.work, target.side).catch(() => say(c.bad));
    }
    refocus(revoke ? "title" : "queue");
  }
  function add(text: string, example = false) {
    const id = "s" + (Math.max(0, ...pages.map((p) => Number(p.id.slice(1)))) + 1);
    const page: Part = {
      id,
      kind: example ? "table" : prefs.area,
      role: example ? "final" : role,
      truncated: example ? false : cut,
      text,
      target,
    };
    if (example) {
      page.mapping = Object.fromEntries(
        locate([page], {}).columns.map((x) => [x.id, x.suggested ?? "ignore"]),
      );
    }
    changePage([...parts, page], false);
  }
  function modify(next: LocateClues) {
    setSearch({ ...search, [active]: next });
    store((old) => {
      const r = { ...old };
      delete r[active];
      return r;
    });
    say("");
  }
  function edit(k: keyof LocateClues, v: string) {
    const next = { ...clues };
    if (!v) delete next[k];
    else next[k] = v;
    modify(next);
    undo(undefined);
  }
  function usePrefs(p: Preferences) {
    clearDraft();
    undo(undefined);
    setPrefs(p);
    modify(Object.fromEntries(p.check.map((k) => [k, clues[k]])));
    confirm(false);
  }
  return (
    <>
      {files && (
        <Files
          locale={locale}
          initialIssue={issue}
          sample={sample}
          close={() => {
            open(false);
            refocus("title");
          }}
        />
      )}
      <div hidden={files}>
        <section className={css.root} data-lc-desk="">
          <div className={css.line}>
            <h4 data-lc-title="" tabIndex={-1} ref={head}>
              {c.title}
            </h4>
            <button type="button" className="cc-button" data-ex-open="" onClick={() => open(true)}>
              {c.openAnswers}
            </button>
            <button type="button" data-lc-close="" className="cc-link" onClick={close}>
              {f.close}
            </button>
          </div>
          <div className={css.highlight}>
            <div className={css.line}>
              <strong>
                {f.base[from.side]} · {from.round === "first" ? f.first : f.later} · #{from.revision}
              </strong>
              <span className={css.indicator}>{c.local}</span>
            </div>
            <small>{sample ? f.demoNote : c.lead}</small>
            <div className={css.columns}>
              <label>
                {c.issue}
                <select
                  data-lc-issue=""
                  value={issue}
                  onChange={(e) => {
                    choose(e.target.value as typeof issue);
                    store({});
                  }}
                >
                  {(["status", "quantity", "scope", "other"] as const).map((k) => (
                    <option key={k} value={k}>
                      {c[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {c.side}
                <select
                  data-lc-side=""
                  value={target.side}
                  onChange={(e) => change({ ...target, side: e.target.value as Target["side"] })}
                >
                  <option value="a">{f.base.a}</option>
                  <option value="b">{f.base.b}</option>
                </select>
              </label>
              <label>
                {f.branch}
                <select
                  data-lc-branch=""
                  value={target.branch}
                  onChange={(e) => change({ ...target, branch: e.target.value as Branch })}
                >
                  {Object.entries(f.branches).map(([b, label]) => (
                    <option key={b} value={b}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              <input
                data-lc-confirm=""
                type="checkbox"
                checked={confirmed}
                onChange={(e) => {
                  confirm(e.target.checked);
                  if (!e.target.checked) {
                    clearDraft();
                    undo(undefined);
                    store({});
                    retain([]);
                    setSearch({});
                    if (!sample)
                      for (const side of ["a", "b"] as const)
                        void revokeSide(from.work, side).catch(() => say(c.bad));
                  }
                }}
              />{" "}
              {c.confirm}
            </label>
          </div>
          {parts.length === 0 && (
            <PreferencesPanel key={prefs.area + prefs.sort} prefs={prefs} c={c} apply={usePrefs} />
          )}
          {confirmed && (
            <>
              <details className={css.panel} data-lc-clues="">
                <summary>
                  {c.clue} ·{" "}
                  {dimensions
                    .filter((k) => clues[k])
                    .map((k) => c[k])
                    .join(" / ") || c.unknown}
                </summary>
                <div className={css.stack}>
                  <small>{c.identity}</small>
                  <div className={css.columns}>
                    {dimensions.map((k) => (
                      <label key={k}>
                        {c[k]}
                        <input
                          {...plain}
                          maxLength={140}
                          data-lc-clue={k}
                          value={clues[k] ?? ""}
                          onChange={(e) => edit(k, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  <div className={css.line}>
                    {dimensions
                      .filter((k) => clues[k])
                      .map((k) => (
                        <button
                          type="button"
                          key={k}
                          data-lc-remove={k}
                          className="cc-link"
                          onClick={() => {
                            edit(k, "");
                            undo(clues);
                          }}
                        >
                          − {c[k]}
                        </button>
                      ))}
                    {last && (
                      <button
                        type="button"
                        className="cc-link"
                        data-lc-undo-clue=""
                        onClick={() => {
                          modify(last);
                          undo(undefined);
                        }}
                      >
                        {c.undo}
                      </button>
                    )}
                  </div>
                </div>
              </details>
              <details
                className={css.panel}
                key={"input" + active + revision}
                open={!pages.length}
                data-lc-input=""
              >
                <summary>
                  {c.section} · {f.base[target.side]} · {f.branches[target.branch]} · {pages.length}
                </summary>
                <div className={css.stack}>
                  <div className={css.columns}>
                    <label>
                      {c.section}
                      <select
                        data-lc-kind=""
                        value={prefs.area}
                        onChange={(e) => {
                          setPrefs({ ...prefs, area: e.target.value as Preferences["area"] });
                          allow(false);
                        }}
                      >
                        {areas.map((k) => (
                          <option key={k} value={k}>
                            {c.ed.kinds[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {c.role}
                      <select
                        data-lc-role=""
                        value={role}
                        onChange={(e) => {
                          select(e.target.value as LocateRole);
                          allow(false);
                        }}
                      >
                        {(["unknown", "final", "draft", "example"] as const).map((k) => (
                          <option key={k} value={k}>
                            {c[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label>
                    {c.paste}
                    <textarea
                      {...plain}
                      data-lc-text=""
                      dir="auto"
                      rows={4}
                      value={draft}
                      onChange={(e) => {
                        fill(e.target.value);
                        allow(false);
                      }}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      data-lc-truncated=""
                      checked={cut}
                      onChange={(e) => truncate(e.target.checked)}
                    />{" "}
                    {c.truncated}
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      data-lc-consent=""
                      checked={allowed}
                      onChange={(e) => allow(e.target.checked)}
                    />{" "}
                    {c.allow}
                  </label>
                  {!room && <span role="alert">{c.limit}</span>}
                  <div className={css.line}>
                    <button
                      data-lc-add=""
                      type="button"
                      className="cc-primary"
                      disabled={!room || !draft.trim() || !allowed}
                      onClick={() => add(draft)}
                    >
                      {c.add}
                    </button>
                    {sample && !pages.length && !draft && (
                      <button
                        type="button"
                        data-lc-demo=""
                        className="cc-button"
                        onClick={() => add("Status,Qty,ID,Unit,Group\n待核,10,0012,kg,甲仓", true)}
                      >
                        {c.sample}
                      </button>
                    )}
                  </div>
                </div>
              </details>
              {pages.map((page, i) => {
                const cols = result.columns.filter((col) => col.page === page.id);
                return (
                  <div key={active + page.id + "-" + revision} className={css.stack}>
                    <div className={css.line}>
                      <strong>
                        {c.page} {i + 1} · {c.ed.kinds[page.kind]} · {c[page.role ?? "unknown"]}
                      </strong>
                      <button
                        type="button"
                        data-lc-drop={i}
                        className="cc-link"
                        onClick={() =>
                          changePage(
                            parts.filter((p) => p !== page),
                            true,
                          )
                        }
                      >
                        {c.drop} #{i + 1}
                      </button>
                    </div>
                    {!!cols.length && (
                      <Mapping
                        c={c}
                        p={page}
                        cols={cols}
                        change={(next, revoke) =>
                          changePage(
                            parts.map((x) => (x === page ? next : x)),
                            revoke,
                          )
                        }
                      />
                    )}
                  </div>
                );
              })}
              <h4 data-lc-queue="" tabIndex={-1} ref={queue}>
                {c.result} · {result.items.length}
              </h4>
              {!pages.length && <small>{c.empty}</small>}
              <div className={css.line}>
                <label>
                  <input
                    type="checkbox"
                    data-lc-pair=""
                    checked={both}
                    onChange={(e) => pair(e.target.checked)}
                  />{" "}
                  {c.pair}
                </label>
                <span data-lc-calls="">
                  {c.calls} · {missing.length}
                </span>
              </div>
              {missing.map((s) => (
                <small key={s.side + s.round}>
                  {f.base[s.side]} · {s.round === "first" ? f.first : f.later}
                </small>
              ))}
              {pages.length > 0 && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      data-lc-same=""
                      checked={target.branch === from.branch && state.same}
                      disabled={target.branch !== from.branch}
                      onChange={(e) => {
                        const spots = Object.fromEntries(
                          Object.entries(state.w.spots).map(([k, s]) => [
                            k,
                            { ...s, source: undefined, checked: undefined, action: undefined },
                          ]),
                        );
                        updateState({ same: e.target.checked, w: { spots } });
                      }}
                    />{" "}
                    {c.same}
                  </label>
                  {(target.branch !== from.branch || !state.same) && <small>{c.change}</small>}
                  <LocateQueue
                    {...props}
                    key={JSON.stringify([active, revision, issue, clues, both, state.same])}
                    c={c}
                    pages={pages}
                    result={result}
                    which={target}
                    issue={issue}
                    missing={missing.length}
                    changed={target.branch !== from.branch || !state.same}
                    prefs={prefs}
                    clues={clues}
                    order={(sort) => setPrefs({ ...prefs, sort })}
                    w={state.w}
                    times={state.times}
                    update={(w: Work) => updateState({ w })}
                    record={(times: Costs) => updateState({ times })}
                    release={() =>
                      changePage(
                        parts.filter((p) => p.target.side !== target.side),
                        true,
                        true,
                      )
                    }
                  />
                </>
              )}
            </>
          )}
          {parts.some((p) => p.target.side === target.side) && (
            <button
              type="button"
              className="cc-link"
              data-lc-revoke=""
              onClick={() =>
                changePage(
                  parts.filter((p) => p.target.side !== target.side),
                  true,
                  true,
                )
              }
            >
              {c.revoke}
            </button>
          )}
          {message && <small role="alert">{message}</small>}
        </section>
      </div>
    </>
  );
}
