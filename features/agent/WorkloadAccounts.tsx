import { useState, useMemo } from "react";
import { accounts } from "./workload-accounts";
import type { Category, Job } from "./workload-types";
import { accountWords } from "./workload-accounts-copy";
import { fmt } from "./crossover-copy";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

type Props = {
  locale: string;
  jobs: Job[];
  categories: Category[];
  onLocate: (id: string) => void;
  sample: boolean;
};
type Row = ReturnType<typeof accounts>["rows"][number];

export function WorkloadAccounts({ locale, jobs, categories, onLocate, sample }: Props) {
  const report = useMemo(() => accounts(jobs, categories), [jobs, categories]);
  const c = accountWords(locale);
  const [page, setPage] = useState(0);
  const pages = Math.ceil(report.rows.length / 12);
  const index = Math.min(page, Math.max(pages - 1, 0));
  const seconds = (n?: number | [number, number]) => fmt(n, locale, true);
  const n = (v: number | [number, number]) => fmt(v, locale);
  const task = (id: string) => categories.find((c) => c.id === id)?.name;
  const next = report.next;
  const focus = next && report.rows.find((x) => x.job.id === next.id);
  const target =
    next &&
    (next.field === "route"
      ? c.result
      : next.field === "reference"
        ? c.reference
        : next.field === "remaining"
          ? c.remaining
          : c.costs[next.field]);
  function label(row: Row) {
    return (
      <>
        <bdi>{task(row.job.task)}</bdi> · {c.day} {row.job.day} · <bdi>{row.job.id}</bdi>
      </>
    );
  }
  function line(key: string, value: string) {
    return (
      <div className={ui.kv}>
        <span>{key}</span>
        <b>{value}</b>
      </div>
    );
  }
  function distribution(items: typeof report.difficulty | typeof report.deliverables) {
    return items.map((row) => (
      <div key={row.id} className={ui.split}>
        <b>
          {typeof row.id === "number" ? row.id : c[row.id]} · {row.n}
        </b>
        <p>
          {c.attempts.tried} {row.tried} · {c.route.direct} {row.direct} · {c.route.bypass} {row.skipped}
        </p>
      </div>
    ));
  }
  function paired(total: { known: number; n: number; net?: number }) {
    return total.n ? total.known + " / " + total.n + " · " + seconds(total.net) : "0";
  }
  return (
    <section className={css.study} data-ledger-accounts="">
      <header className={ui.feature}>
        <small>
          {sample ? c.sample : c.main} · {c.matched} {report.known} / {report.recorded}
        </small>
        <h3>{report.reversal ? <span data-ledger-reversal="">{c.flip}</span> : c.pages[1]}</h3>
        {report.invalid && <p role="alert">{c.error}</p>}
        <div className={ui.kv}>
          <span>{c.direct}</span>
          <b data-ledger-direct={report.directNet ?? "unknown"}>{seconds(report.directNet)}</b>
        </div>
        <div className={ui.kv}>
          <span>{c.all}</span>
          <b data-ledger-net={report.knownNet ?? "unknown"}>{seconds(report.knownNet)}</b>
        </div>
        {report.byPath
          .filter((x) => x.id !== "direct" && x.known)
          .map((row) => (
            <div key={row.id} className={ui.kv}>
              <span>
                {c.route[row.id]} · {row.known}
              </span>
              <span>{seconds(row.net)}</span>
            </div>
          ))}
        <small>{c.signs}</small>
        <div className={ui.split}>
          <div className={ui.kv}>
            <strong>{c.whole}</strong>
            <strong className={ui.metric} data-ledger-whole={report.net ?? "unknown"}>
              {seconds(report.net)}
            </strong>
          </div>
          {report.net === undefined && <p>{c.pending}</p>}
          {report.net === undefined && report.bounds && line(c.range, seconds(report.bounds))}
          {line(c.scopeCount, n(report.recorded) + " / " + n(report.planned))}
          {line(c.gap, n(report.gaps))}
          {line(c.spent, seconds(report.spent))}
          {line(c.extra, n(report.extra) + " · ≥ " + seconds(report.extraSpent))}
        </div>
      </header>
      {next && focus && (
        <div data-ledger-next={next.field} className={css.box}>
          <strong>
            {c.next} · {target}
          </strong>
          {next.threshold !== undefined && (
            <small>
              {c.threshold} · {seconds(next.threshold)}
            </small>
          )}
          <button type="button" className="cc-button" onClick={() => onLocate(next.id)}>
            {c.edit} · {label(focus)}
          </button>
        </div>
      )}
      <section className={css.box}>
        <strong>{c.byType}</strong>
        <small>{c.subtotal}</small>
        {report.byPath.map((x) => (
          <div key={x.id} data-ledger-path={x.id}>
            {line(c.route[x.id], paired(x))}
          </div>
        ))}
        {line(c.open + " · " + c.spent, seconds(report.openSpent))}
        {report.byTask.map((x) => (
          <section key={x.category.id} className={ui.split}>
            <strong>
              <bdi>{x.category.name}</bdi> · <bdi>{x.category.planned}</bdi>
            </strong>
            {line(c.matched, paired(x))}
            {line(c.gap, n(x.gap))}
          </section>
        ))}
      </section>
      <details className={css.box}>
        <summary>{c.sources}</summary>
        {line(c.paired, n(report.references.paired))}
        {line(c.source.estimate, n(report.references.estimate))}
        {report.references.estimatedCount > 0 &&
          line(
            c.source.estimate + " · " + report.references.estimatedCount,
            seconds(report.references.estimatedNet),
          )}
        {line(c.source.missing, n(report.references.unknown))}
        <small>{c.separate}</small>
      </details>
      {!!report.rows.length && (
        <>
          <details className={css.box}>
            <summary>{c.composition}</summary>
            <strong>{c.difficulty}</strong>
            {distribution(report.difficulty)}
            <strong>{c.parts}</strong>
            {distribution(report.deliverables)}
            <strong>
              {c.skipped} · {report.skipped.reduce((n, x) => n + x.yes + x.no + x.unknown, 0)}
            </strong>
            {report.skipped.map((x) => (
              <div className={ui.split} key={x.id}>
                <strong>{c.reasons[x.id]}</strong>
                <p>
                  {c.eligible} {x.yes} · {c.ineligible} {x.no} · {c.unknown} {x.unknown}
                </p>
              </div>
            ))}
            <small>{c.exempt}</small>
          </details>
          <details className={css.box}>
            <summary>{c.sensitivity}</summary>
            <small>{c.subtotal}</small>
            {report.byRecurrence.map((x) => (
              <div key={x.id}>{line(c[x.id], paired(x))}</div>
            ))}
            {line(c.normal, paired(report.withoutExceptions))}
            {line(c.incidents, n(report.outages.length))}
            {report.outages.map((x) => (
              <div key={x.id} className={ui.split}>
                <strong>
                  <bdi>{x.id}</bdi> · {c.effect} {x.n}
                </strong>
                {line(c.matched, paired(x))}
                {line(c.omit, seconds(x.remaining))}
              </div>
            ))}
          </details>
          <details className={css.box} data-ledger-details="">
            <summary>
              {c.details} · {report.recorded}
            </summary>
            {pages > 1 && (
              <div className={css.row}>
                <button className="cc-button" type="button" onClick={() => setPage(index - 1)} disabled={!index}>
                  {c.backPage}
                </button>
                <span role="status">
                  {index + 1} / {pages}
                </span>
                <button
                  className="cc-button"
                  type="button"
                  onClick={() => setPage(index + 1)}
                  disabled={index + 1 >= pages}
                >
                  {c.nextPage}
                </button>
              </div>
            )}
            {report.rows.slice(index * 12, index * 12 + 12).map((row) => (
              <details className={css.box} data-ledger-job={row.job.id} key={row.job.id}>
                <summary>
                  {label(row)} · {c.route[row.path]} · {seconds(row.net)}
                </summary>
                {row.parts.map((x) => (
                  <div key={x.key}>
                    {line(
                      c.costs[x.key] + " · " + (x.timed ? c.timing : c.manual),
                      seconds(x.seconds ?? x.interval),
                    )}
                  </div>
                ))}
                {row.timing && (
                  <>
                    {line(c.away, seconds(row.timing.excluded))}
                    {line(c.overlap, seconds(row.timing.overlap))}
                  </>
                )}
                {row.job.redoWeek === 1 && <small>{c.later}</small>}
                {line(c.spent, seconds(row.spent))}
                {row.job.remaining !== undefined && line(c.remaining, seconds(row.job.remaining))}
                {line(
                  c.reference +
                    " · " +
                    (row.source === "paired"
                      ? c.paired
                      : row.source === "estimate"
                        ? c.source.estimate
                        : c.unknown),
                  seconds(row.job.reference?.seconds),
                )}
                {row.estimate !== undefined && line(c.source.estimate, seconds(row.estimate))}
                <button
                  type="button"
                  className="cc-button"
                  data-ledger-locate={row.job.id}
                  onClick={() => onLocate(row.job.id)}
                >
                  {c.edit}
                </button>
              </details>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
