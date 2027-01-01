"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { deferredPanel } from "./continuation-panel";
import type { Note } from "./basis-record";
import type { Snapshot } from "./batch-review";
import { rememberBatch, checkTarget, type BatchCarry, type Progress } from "./batch-record";
import { amount, iso } from "./movement-copy";
import { blankNotice, readNotices } from "./movement-notice";
import MovementReview from "./MovementReview";
import type { JudgeSummary, Paper } from "./statement-types";
import { findingSources, type FindingRecord } from "./finding-record";
import { locate, markStatement } from "./statement-record";
import {
  demoDates,
  emptyPaper,
  period,
  references,
  statementExample,
  removeFragment,
  excerpt,
  type Branch,
  type Dates,
} from "./statement-paper";
import { resolve } from "./statement-resolve";
import { statementWords } from "./statement-copy";
import { priorities, StatementQuestion } from "./StatementQuestions";
import StatementEditor from "./StatementEditor";
import css from "./StatementDesk.module.css";
import ui from "./BatchDesk.module.css";
const { Panel: Judge } = deferredPanel(() => import("./StatementJudge"));
type Props = {
  locale: string;
  sample: boolean;
  scope: Snapshot;
  branch: number[];
  note: Note;
  binding: string;
  pending: string[];
  group?: string;
  busy: boolean;
  save: (p: Progress, carry?: BatchCarry) => boolean;
};
export default function StatementDesk({
  locale,
  sample,
  scope,
  branch,
  note,
  binding,
  pending,
  group,
  busy,
  save,
}: Props) {
  const c = statementWords(locale),
    { t } = c;
  const [p, write] = useState(emptyPaper);
  const [version, revise] = useState(0);
  const [generation, resetEditor] = useState(0);
  const [dates, range] = useState<Dates>({ start: "", end: "", zone: "+00:00" });
  const [manual, setManual] = useState("");
  const [authorized, authorize] = useState(false);
  const [replace, allow] = useState(false);
  const [demo, pick] = useState<Branch>("pending");
  const [carry, retain] = useState(false);
  const [focus, point] = useState<{ id: string; tick: number }>();
  const [message, say] = useState("");
  const [reading, lock] = useState(false);
  const [summary, setSummary] = useState<JudgeSummary>();
  const [jump, setJump] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  const output = useRef<HTMLElement>(null);
  const epoch = useRef(0);
  const previous = note.batch?.statement;
  const { manifest, rules, required } = scope;
  const frame = useMemo(() => period(dates), [dates]);
  const manualSet = useMemo(
    () =>
      manual.trim() && authorized
        ? readNotices({ ...blankNotice(), ...dates, view: "closing", complete: true, text: manual }, locale)
            .set
        : undefined,
    [dates, manual, authorized, locale],
  );
  const invalid =
    !!manual.trim() &&
    (!manualSet ||
      !manualSet.complete ||
      !!manualSet.orderAmbiguous ||
      !!manualSet.events.some((e) => e.pending));
  const result = useMemo(
    () =>
      frame && !invalid && p.claims.length
        ? resolve({ ...p, period: frame }, manifest, rules, manualSet)
        : undefined,
    [p, manifest, rules, manualSet, frame, invalid],
  );
  const list = result ? priorities(result) : [];
  const unmarked = p.fragments.filter((f) => f.early && !p.claims.some((x) => x.fragment === f.id));
  const uncovered = unmarked.length > 0 || !p.fragments.some((f) => f.early);
  const resolved = !!result?.report.final.complete && !uncovered;
  const initial = useMemo(() => {
    if (!frame || invalid || !p.claims.length) return [];
    const fragments = p.fragments.filter((f) => f.early);
    const original = {
      ...p,
      period: frame,
      fragments,
      claims: p.claims.filter((c) => fragments.some((f) => f.id === c.fragment)),
      replies: [],
    };
    return references(original, resolve(original, manifest, rules));
  }, [frame, p, manifest, rules, invalid]);
  useLayoutEffect(() => {
    const live = epoch;
    head.current?.focus();
    return () => {
      live.current++;
    };
  }, []);
  useLayoutEffect(() => {
    if (jump) (output.current ?? head.current)?.focus();
  }, [jump, version]);
  function invalidate(show = false) {
    epoch.current++;
    lock(false);
    revise((v) => v + 1);
    setSummary(undefined);
    say("");
    setJump(show);
    allow(false);
    point(undefined);
  }
  function update(value: Paper, show = false) {
    invalidate(show);
    write(value);
  }
  function go(id: string) {
    setJump(false);
    point((old) => ({ id, tick: (old?.tick ?? 0) + 1 }));
  }
  function swap() {
    if (p.fragments.length && !replace) return;
    range(demoDates);
    setManual("");
    authorize(false);
    resetEditor((x) => x + 1);
    update(statementExample(demo), true);
  }
  function forget(id: string) {
    update(removeFragment(p, id));
    resetEditor((x) => x + 1);
    setManual("");
    authorize(false);
    retain(false);
    const prior = note.batch;
    if (prior?.statement && !save({ ...prior, statement: undefined })) {
      say(c.error);
    } else say(c.erased);
    head.current?.focus();
  }
  async function sourcePosition() {
    if (!frame) throw Error("position");
    const batch = await rememberBatch(binding, note, manifest, rules, required, pending, group);
    const anchor = JSON.stringify([batch.source, batch.rules, branch]);
    const location = await locate(anchor, { ...p, period: frame }, manualSet);
    return { batch, location };
  }
  async function store(restore = false, finding?: FindingRecord | null, distinguish = false) {
    if (finding === null) {
      // Revoke only the answer position. The original source review is separate.
      epoch.current++;
      lock(false);
      return (
        !previous?.finding ||
        !note.batch ||
        save({ ...note.batch, statement: { ...previous, finding: undefined } })
      );
    }
    if (!result || !frame || reading || busy) return;
    const ticket = ++epoch.current;
    lock(true);
    say("");
    try {
      const { batch, location } = await sourcePosition();
      if (ticket !== epoch.current) return;
      if (restore) {
        const item = previous?.focus !== undefined ? p.claims[previous.focus] : undefined;
        if (!previous || previous.material !== location.material || !item) {
          say(c.stale);
          return;
        }
        go(item.id);
        say(c.savedHint);
        return;
      }
      const id = focus?.id ?? list[0]?.claims[0] ?? p.claims[0].id;
      const index = p.claims.findIndex((k) => k.id === id);
      const progress = markStatement(location, index < 0 ? undefined : index, summary);
      progress.finding = finding ?? (previous?.context === progress.context ? previous.finding : undefined);
      const movement =
        note.batch?.source === batch.source && note.batch.rules === batch.rules
          ? note.batch.movement
          : undefined;
      const next =
        !sample && (carry || distinguish)
          ? {
              ...checkTarget(rules, required),
              statement: {
                clarify: true,
                source: p.policy.source,
                ...(distinguish ? { distinguish: true } : {}),
              },
            }
          : undefined;
      const saved = save({ ...batch, movement, statement: progress }, next);
      say(saved ? (sample ? c.base.sample : c.saved) : c.error);
      return saved;
    } catch {
      if (ticket === epoch.current) say(c.error);
    } finally {
      if (ticket === epoch.current) lock(false);
    }
  }
  const report = result?.report;
  return (
    <section
      data-st-desk=""
      className={css.root}
      onKeyDownCapture={(e) => {
        if (e.key === "Enter" && (e.nativeEvent.isComposing || e.keyCode === 229)) e.stopPropagation();
      }}
    >
      <div className={css.head}>
        <h3 ref={head} tabIndex={-1}>
          {c.heading}
        </h3>
        <p>{c.guide}</p>
        {message && (
          <small role="status" data-st-message="">
            {message}
          </small>
        )}
      </div>
      {sample && (
        <fieldset className={css.wrap}>
          <legend>{c.demo}</legend>
          <label>
            {c.demo}
            <select
              data-st-mode=""
              value={demo}
              onChange={(e) => {
                pick(e.target.value as Branch);
                allow(false);
              }}
            >
              {Object.entries(c.choices).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!!p.fragments.length && (
            <label>
              <input
                type="checkbox"
                data-st-replace=""
                checked={replace}
                onChange={(e) => allow(e.target.checked)}
              />
              {c.reset}
            </label>
          )}
          <button
            type="button"
            className="cc-button"
            disabled={!!p.fragments.length && !replace}
            data-st-demo=""
            onClick={swap}
          >
            {c.open}
          </button>
        </fieldset>
      )}
      <fieldset className={css.wrap}>
        <legend>{c.range}</legend>
        <div className={css.grid}>
          {(["start", "end", "zone"] as const).map((k) => (
            <label key={k}>
              {k === "start" ? c.startDate : k === "end" ? c.endDate : c.zone}
              <input
                {...{ ["data-st-" + k]: "" }}
                autoComplete="off"
                spellCheck={false}
                maxLength={36}
                value={dates[k]}
                placeholder={demoDates[k]}
                onChange={(e) => {
                  invalidate();
                  authorize(false);
                  range({ ...dates, [k]: e.target.value });
                }}
              />
            </label>
          ))}
        </div>
        <small role="status">
          {!frame ? c.timeHint : iso(frame.start) + " → " + iso(frame.end) + " · UTC"}
        </small>
      </fieldset>
      {report && (
        <button type="button" className="cc-link" data-st-skip="" onClick={() => output.current?.focus()}>
          {c.result} · {c.pendingCount} {list.length}
        </button>
      )}
      <StatementEditor
        key={generation}
        locale={locale}
        value={p}
        onChange={(value) => update(value)}
        onDrop={forget}
        focus={focus}
        findings={result?.findings}
      />
      <details className={css.wrap} data-st-manual-box="">
        <summary>{c.manual}</summary>
        <label>
          {c.manualHint}
          <textarea
            rows={4}
            maxLength={256000}
            autoComplete="off"
            spellCheck={false}
            data-st-manual=""
            value={manual}
            onChange={(e) => {
              setManual(e.target.value);
              authorize(false);
              invalidate();
            }}
          />
        </label>
        {!!manual.trim() && (
          <label>
            <input
              type="checkbox"
              data-st-approved=""
              checked={authorized}
              onChange={(e) => {
                authorize(e.target.checked);
                invalidate();
              }}
            />
            {c.approved}
          </label>
        )}
      </details>
      {invalid && <p role="alert">{c.badManual}</p>}
      {result && report && (
        <>
          <section
            className={css.hero}
            ref={output}
            tabIndex={-1}
            data-st-report=""
            data-open={String(!resolved)}
          >
            <h4 role="status">{resolved ? c.result : uncovered ? c.scopeNote : c.waiting}</h4>
            {uncovered && (
              <small data-st-missing="">
                {unmarked.length ? c.unmarked + " · " + unmarked.map((f) => f.id).join(" / ") : c.noInitial}
              </small>
            )}
            <div className={css.grid}>
              <div className={css.metric}>
                <small>{c.accepted}</small>
                <strong data-st-count="">{report.set.events.length}</strong>
              </div>
              <div className={css.metric}>
                <small>{c.pendingCount}</small>
                <strong data-st-pending="">{list.length}</strong>
              </div>
              <div className={css.metric}>
                <small>{c.closing}</small>
                <strong data-st-final="">
                  {resolved ? amount(report.ledger.closing.received, report.ledger.closing.unit) : c.pending}
                </strong>
              </div>
            </div>
            {!resolved && !!report.set.events.length && (
              <small data-st-last="">
                {c.last} · {amount(report.ledger.closing.received, report.ledger.closing.unit)}
              </small>
            )}
          </section>
          <div data-st-questions="" className={css.stack}>
            {list.map((q, i) => (
              <StatementQuestion
                key={version + q.id}
                q={q}
                p={p}
                r={result}
                c={c}
                index={i}
                go={go}
                commit={(next) => update(next, true)}
              />
            ))}
            {p.replies.map((r) => (
              <div key={r.claim} className={css.issue}>
                <strong>{c.effects[r.effect]}</strong>
                <bdi>
                  {excerpt(p, r.claim)} → {excerpt(p, r.target) || c.none}
                </bdi>
                {r.text && <bdi>{r.text}</bdi>}
                <button
                  data-st-undo={r.claim}
                  type="button"
                  className="cc-button"
                  onClick={() =>
                    update({ ...p, replies: p.replies.filter((x) => x.claim !== r.claim) }, true)
                  }
                >
                  {c.reconsider}
                </button>
              </div>
            ))}
          </div>
          <details className={css.wrap} data-st-trace="">
            <summary>
              {c.trace} · {result.findings.length}
            </summary>
            <div className={css.rail}>
              {result.findings.map((row) => {
                const claim = p.claims.find((x) => x.id === row.id)!;
                const id = result.links.find((x) => x.claim === row.id)?.notice;
                const event = id ? report.set.events.find((e) => e.id === id) : undefined;
                return (
                  <div className={ui.item} key={row.id} data-st-finding={row.id} data-kind={row.kind}>
                    <div className={css.split}>
                      <strong>{c.kindsText[row.kind]}</strong>
                      <bdi>
                        {claim.fragment} · {claim.key}
                      </bdi>
                    </div>
                    <bdi>{excerpt(p, row.id)}</bdi>
                    <small>
                      {c.op[claim.kind === "keep" ? "confirm" : claim.kind]} ·{" "}
                      {amount(claim.qty || undefined, claim.unit)}
                    </small>
                    {claim.selected && <bdi>{claim.selected}</bdi>}
                    {event && (
                      <small>
                        {event.id} · {c.op[event.op]} · {event.key} · {amount(event.qty, event.unit)} ·{" "}
                        {iso(event.at)}
                      </small>
                    )}
                    <button type="button" className="cc-link" onClick={() => go(row.id)}>
                      {c.go}
                    </button>
                  </div>
                );
              })}
            </div>
          </details>
          {resolved && report.set.events.length > 0 && (
            <details data-st-review="" className={css.wrap}>
              <summary>
                {c.show} · {report.set.events.map((x) => x.id).join(" / ")}
              </summary>
              <MovementReview
                key={version}
                locale={locale}
                report={report}
                trial={true}
                onPosition={() => {}}
              />
            </details>
          )}
          {!!initial.length && !uncovered && (
            <Judge
              key={version}
              locale={locale}
              items={initial}
              link={{
                work: JSON.stringify([binding, note.id, note.target, branch]),
                sample,
                old: previous?.finding,
                context: async () => (await sourcePosition()).location.context,
                sources: findingSources(p, result),
                persist: async (record, retain) => !!(await store(false, record, retain)),
              }}
              onSummary={(s) => {
                setSummary(s);
                say("");
              }}
            />
          )}
          <div className={css.wrap}>
            <small>{c.savedHint}</small>
            {!sample && (
              <label>
                <input
                  type="checkbox"
                  data-st-carry=""
                  checked={carry}
                  onChange={(e) => {
                    retain(e.target.checked);
                    say("");
                  }}
                />
                {c.carry}
              </label>
            )}
            {previous && (
              <button
                type="button"
                className="cc-button"
                data-st-resume=""
                disabled={busy || reading}
                onClick={() => void store(true)}
              >
                {c.returnTo}
              </button>
            )}
            <button
              type="button"
              className="cc-primary"
              data-st-save=""
              disabled={busy || reading}
              onClick={() => void store()}
            >
              {c.save}
            </button>
            {message && (
              <small role="status" data-st-saved="">
                {message}
              </small>
            )}
          </div>
        </>
      )}
    </section>
  );
}
