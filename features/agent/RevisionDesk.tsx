"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ActiveCheck } from "./basis-record";
import type { Receipt } from "./crossover-return";
import type { Book } from "./workload-book";
import type { Category } from "./workload-types";
import type { Check } from "./adoption-types";
import { visibleRows } from "./workload-records";
import { revisionWords } from "./revision-copy";
import { affected, amend, lineage, replaceSheet, sheetFor, type Draft, type Sheet } from "./revision-ledger";
import { comparison, coverage, checked, type Originals } from "./revision-review";
import type { CostEvent } from "./revision-cost";
import { RevisionInput } from "./RevisionInput";
import { RevisionChecks, canInherit } from "./RevisionChecks";
import { RevisionReport } from "./RevisionReport";
import { RevisionStorage } from "./RevisionStorage";
import RevisionOrigin from "./RevisionOrigin";
import RevisionCost from "./RevisionCost";
import { SharedPassage } from "./SharedPassage";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";
import style from "./RevisionDesk.module.css";

export type ReviewDeskProps = {
  locale: string;
  jobId: string;
  verified: ReadonlyMap<string, ActiveCheck>;
  onVerify: (id: string, proof: ActiveCheck) => void;
  categories: Category[];
  book: Book;
  sample: boolean;
  busy: boolean;
  receipt?: Receipt;
  raw: string | null;
  onCommit: (book: Book, keep?: boolean) => boolean;
  onWrite: (book: Book, del: boolean, disk?: Book) => Promise<boolean>;
  onBack: () => void;
  onChecklist: (checks: Check[]) => void;
  checklist: Check[];
};
export default function RevisionDesk(props: ReviewDeskProps) {
  const { locale, book, categories, jobId, sample, onCommit, onBack } = props;
  const c = useMemo(() => revisionWords(locale), [locale]),
    { t } = c;
  const rows = useMemo(() => visibleRows(book.history), [book.history]);
  const jobs = rows.filter((j) => !j.trial),
    job = jobs.find((j) => j.id === jobId)!;
  const sheet = sheetFor(book.sheets, job),
    drafts = sheet.drafts;
  const cat = categories.find((k) => k.id === job.task)!;
  const [originals, retain] = useState<Originals>(new Map());
  const [input, choose] = useState<string>();
  const [events, record] = useState<CostEvent[]>([]);
  const [tracking, track] = useState(false);
  const [bad, error] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const focusAdd = useRef(false);
  const path = lineage(sheet),
    d = path.at(-1);
  const missing = path.find((x) => !originals.has(x.id));
  const number = (id?: string) => drafts.findIndex((r) => r.id === id) + 1;
  const ready = d && !missing;
  const selected = useMemo(
    () => (ready && d ? comparison(sheet, d, originals) : undefined),
    [d, ready, sheet, originals],
  );
  const cov = useMemo(() => coverage(book.sheets ?? [], originals), [book.sheets, originals]);
  const costs = Object.fromEntries((book.sheets ?? []).flatMap((s) => (s.cost ? [[s.job, s.cost]] : [])));
  useLayoutEffect(() => {
    if (input) return;
    if (focusAdd.current) {
      add.current?.focus();
      focusAdd.current = false;
    } else heading.current?.focus();
  }, [input, d?.id]);
  function event(type: CostEvent["type"]) {
    if (tracking) record((list) => list.concat({ at: Date.now(), type }));
  }
  function update(next: Sheet) {
    const ok = onCommit({ ...book, sheets: replaceSheet(book.sheets, next) }, false);
    error(!ok);
    return ok;
  }
  const affectedIds = d ? affected(sheet, d.id) : new Set();
  let prev: Draft | undefined;
  for (const r of path) {
    const detail = comparison(sheet, r, originals);
    if (r.order !== "known" || !detail || !checked(r, detail)) break;
    prev = r;
  }
  const prior = d && ready ? canInherit(sheet, d, originals) : false;
  return (
    <div className={ui.shell + " " + style.desk} data-rv-desk="">
      <div className={ui.line}>
        <button type="button" className="cc-link" data-rv-back="" onClick={onBack}>
          {c.back} · {c.pages[0]}
        </button>
        <small>
          #{rows.indexOf(job) + 1} · {cat.name} · {c.dayLabel(job.day)}
        </small>
      </div>
      <div className={ui.recap}>
        <h3 ref={heading} tabIndex={-1}>
          {c.drafts}
        </h3>
        <div className={ui.line}>
          <strong>
            {c.outcomes[job.result]} · {c.versions} {drafts.length}/40
          </strong>
          <span>
            {t("最近核实", "Last verified", "最近核實", "최근 확인", "確認済みの最新版")}{" "}
            {prev ? "#" + number(prev.id) : "—"}
          </span>
        </div>
        {job.proof && (
          <small>
            {c.why} · {job.proof.parts} ·{" "}
            {t(
              "手记保留，原件须重选",
              "Notes kept. Reselect originals.",
              "手記保留，請重選原件。",
              "기록 유지, 원본 다시 선택",
              "記録は保持。原本を再選択",
            )}
          </small>
        )}
        <small>{c.privacy}</small>
      </div>
      {bad && <p role="alert">{c.invalid}</p>}
      {drafts.length > 0 && (
        <div className={style.trail} role="group" aria-label={c.versions}>
          {drafts.map((r, i) => (
            <button
              type="button"
              key={r.id}
              aria-pressed={d === r}
              data-rv-node={i + 1}
              data-in-path={path.includes(r)}
              disabled={!!input || props.busy}
              onClick={() => {
                if (r !== d) {
                  update({ ...sheet, head: r.id });
                  event("select");
                }
              }}
            >
              <b>
                {r.parent ? "#" + number(r.parent) + " → " : ""}#{i + 1} · {c.kinds[r.kind]}
              </b>
              <small>
                {originals.has(r.id) ? c.today : c.reselect} · {r.sent ? c.delivery : c.order[r.order]}
              </small>
            </button>
          ))}
        </div>
      )}
      {input ? (
        <RevisionInput
          key={input}
          exampleLocale={sample ? locale : undefined}
          c={c}
          sheet={sheet}
          binding={book.binding}
          originals={originals}
          event={event}
          source={drafts.find((r) => r.id === input)}
          onCancel={() => {
            focusAdd.current = true;
            choose(undefined);
          }}
          onAccept={(r, body) => {
            if (input === "new" && !update({ ...sheet, head: r.id, drafts: [...drafts, r] })) return;
            retain((prev) => new Map(prev).set(r.id, body));
            choose(undefined);
          }}
        />
      ) : (
        <div className={css.study}>
          {missing && <p role="status">{c.inaccessible}</p>}
          <div className={css.row}>
            <button
              type="button"
              className="cc-primary"
              ref={add}
              data-rv-add=""
              disabled={props.busy || (!missing && drafts.length >= 40)}
              onClick={() => choose(missing?.id ?? "new")}
            >
              {missing ? c.reselect + " · #" + number(missing.id) : c.add}
            </button>
            {d && (
              <span>
                #{number(d.id)} · {d.parent ? c.branch + " #" + number(d.parent) : c.kinds[d.kind]}
              </span>
            )}
          </div>
          {d && (
            <details className={css.box} key={d.id} data-rv-edit="">
              <summary>
                {c.timing} · {c.order[d.order]} · {d.sent ? c.delivery : c.kinds[d.kind]}
              </summary>
              <div className={css.columns}>
                <label>
                  {c.timing}
                  <select
                    value={d.order}
                    onChange={(e) => update(amend(sheet, { ...d, order: e.target.value as Draft["order"] }))}
                  >
                    {Object.entries(c.order).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {c.versions}
                  <select
                    value={d.kind}
                    onChange={(e) =>
                      update(
                        amend(sheet, {
                          ...d,
                          kind: e.target.value as Draft["kind"],
                          sent: e.target.value === "sent",
                        }),
                      )
                    }
                  >
                    {Object.entries(c.kinds).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                {d.kind === "correction" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={d.sent}
                      onChange={(e) => update(amend(sheet, { ...d, sent: e.target.checked }))}
                    />
                    {c.delivery}
                  </label>
                )}
              </div>
            </details>
          )}
          {d && selected && (
            <>
              {path.slice(0, -1).some((r) => r.digest === d.digest) && <small>{c.copyOnly}</small>}
              <RevisionOrigin
                key={"RevisionOrigin-" + d.id}
                locale={locale}
                job={job}
                category={cat}
                sample={sample}
                dependents={drafts.flatMap((r, i) => (affectedIds.has(r.id) ? [i + 1] : []))}
                value={d.origin}
                onChange={(origin) => update(amend(sheet, { ...d, origin }))}
              />
              <RevisionChecks
                key={"RevisionChecks-" + d.id}
                sheet={sheet}
                draft={d}
                items={selected}
                originals={originals}
                c={c}
                update={update}
                event={event}
                locale={locale}
              />
              <RevisionReport
                key={"RevisionReport-" + d.id + JSON.stringify([d.options, d.order, d.origin, d.marks])}
                {...props}
                job={job}
                c={c}
                sheet={sheet}
                items={selected}
                prior={prior}
                originals={originals}
              />
              <SharedPassage
                key={"SharedPassage-" + d.id}
                {...props}
                c={c}
                sheet={sheet}
                jobs={jobs}
                originals={originals}
              />
            </>
          )}
        </div>
      )}
      <RevisionCost
        draftId={d?.id}
        locale={locale}
        jobs={jobs}
        job={job}
        categories={categories}
        sample={sample}
        coverage={cov}
        costs={costs}
        value={sheet.cost}
        onChange={(cost) => update({ ...sheet, cost })}
        events={events}
        onTracking={track}
        scopeKey={JSON.stringify([
          sheet.head,
          path.map((x) => (originals.has(x.id) ? x.digest : null)),
          d?.options,
        ])}
        deltas={selected?.slice(0, 64).map((x) => ({ ...x, safe: x.safe && prior && x.before === x.after }))}
      />
      {!input && <RevisionStorage {...props} sheet={sheet} c={c} />}
    </div>
  );
}
