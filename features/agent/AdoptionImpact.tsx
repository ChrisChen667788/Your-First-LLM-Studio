import { useMemo, useState } from "react";
import { fmt } from "./crossover-copy";
import {
  impact,
  impactBands,
  metrics,
  compareEffort,
  stages,
  conditions,
  addCheck,
  type Effort,
} from "./adoption-impact";
import { impactWords } from "./adoption-impact-copy";
import type { Check, Proof } from "./adoption-types";
import type { Book } from "./workload-book";
import type { Category } from "./workload-types";
import css from "./Continuation.module.css";
import ui from "./Crossover.module.css";

type Props = {
  locale: string;
  book: Book;
  categories: Category[];
  sample: boolean;
  onEdit: (id: string) => void;
  onChecklist: (v: Check[]) => void;
  checklist: Check[];
};
type Words = ReturnType<typeof impactWords>;
type Detail = ReturnType<typeof impact>["rows"][number];
type Label = (r: Detail) => string;

function line(key: string, value: string | number) {
  return (
    <div className={ui.kv} key={key}>
      <span>{key}</span>
      <b>{value}</b>
    </div>
  );
}

function SelectJob({
  rows,
  label,
  selected,
  change,
  c,
  hook,
}: {
  rows: Detail[];
  label: Label;
  selected: string;
  change: (v: string) => void;
  c: Words;
  hook: "job" | "effort";
}) {
  return (
    <label>
      {c.choose}
      <select
        data-adopt-job={hook === "job" ? "" : undefined}
        data-adopt-effort={hook === "effort" ? "" : undefined}
        value={selected}
        onChange={(e) => change(e.target.value)}
      >
        <option value="">—</option>
        {rows.map((r, i) => (
          <option value={r.row.id} key={r.row.id}>
            {i + 1} · {label(r)}
          </option>
        ))}
      </select>
    </label>
  );
}

function EffortPair({ p, c, locale }: { p: Proof; c: Words; locale: string }) {
  const [manual, change] = useState<Effort>({});
  const [confirm, mark] = useState(false);
  const pair = compareEffort(p, manual, confirm);
  return (
    <>
      <strong>{c.assisted}</strong>
      {metrics.map((k) => line(c.metric[k], fmt(p[k], locale)))}
      <strong>{c.hand}</strong>
      <div className={css.columns}>
        {metrics.map((k) => (
          <label key={k}>
            {c.metric[k]}
            <input
              type="number"
              data-adopt-metric={k}
              min={0}
              max={k === "active" ? 604800 : 100000}
              step={k === "active" ? "any" : 1}
              value={manual[k] ?? ""}
              onChange={(e) => {
                change({ ...manual, [k]: e.target.value === "" ? undefined : e.target.valueAsNumber });
                mark(false);
              }}
            />
          </label>
        ))}
      </div>
      <label>
        <input
          type="checkbox"
          data-adopt-confirm-effort=""
          checked={confirm}
          onChange={(e) => mark(e.target.checked)}
        />
        {c.confirmPair}
      </label>
      <div role="status" data-adopt-difference="">
        {pair.weaker ? (
          c.weaker
        ) : !pair.full ? (
          c.unknown
        ) : (
          <>
            <strong>{c.less}</strong>
            {metrics.map((k) => line(c.metric[k], fmt(pair[k], locale)))}
          </>
        )}
      </div>
    </>
  );
}
function EffortPanel({ linked, label, c, locale }: { linked: Detail[]; label: Label; c: Words; locale: string }) {
  const [id, select] = useState("");
  const current = linked.find((x) => x.row.id === id)?.row.proof;
  return (
    <details data-adopt-baseline="" className={css.box}>
      <summary>{c.effort}</summary>
      <small>{c.effortNote}</small>
      {!linked.length ? (
        <p>{c.unknown}</p>
      ) : (
        <SelectJob rows={linked} label={label} selected={current ? id : ""} change={select} c={c} hook="effort" />
      )}
      {current && <EffortPair key={current.event} p={current} c={c} locale={locale} />}
    </details>
  );
}

function Retest({
  issues,
  label,
  c,
  checklist,
  onChecklist,
  categories,
}: { issues: Detail[]; label: Label; c: Words } & Pick<Props, "checklist" | "onChecklist" | "categories">) {
  const [id, select] = useState("");
  const [stage, when] = useState<Check["stage"] | "">("");
  const [condition, why] = useState<Check["condition"] | "">("");
  const [undo, remember] = useState<{ before: Check[]; after: Check[] }>();
  const current = issues.find((x) => x.row.id === id);
  const pending = addCheck(checklist, current?.row, condition, stage);
  const canUndo = undo && JSON.stringify(undo.after) === JSON.stringify(checklist);
  const describe = (k: Check) => (
    <>
      <bdi>{categories.find((x) => x.id === k.task)?.name}</bdi> · {c.stage[k.stage]} · {c.condition[k.condition]}
    </>
  );
  return (
    <details className={css.box} data-adopt-handoff="">
      <summary>
        {c.checks} · {checklist.length}
      </summary>
      <small>{c.resupply}</small>
      {!issues.length ? (
        <small>{c.empty}</small>
      ) : (
        <>
          <SelectJob
            rows={issues}
            label={label}
            c={c}
            selected={current ? id : ""}
            hook="job"
            change={(v) => {
              select(v);
              when("");
              why("");
            }}
          />
          <div className={css.columns}>
            <label>
              {c.phase}
              <select
                disabled={!current}
                data-adopt-stage=""
                value={stage}
                onChange={(e) => when(e.target.value as typeof stage)}
              >
                <option value="">—</option>
                {stages.map((k) => (
                  <option key={k} value={k}>
                    {c.stage[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {c.issue}
              <select
                disabled={!current}
                data-adopt-condition=""
                value={condition}
                onChange={(e) => why(e.target.value as typeof condition)}
              >
                <option value="">—</option>
                {conditions.map((k) => (
                  <option key={k} value={k}>
                    {c.condition[k]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>{c.previewScope}</small>
          {current && condition && stage && (
            <p role="status">{pending ? describe(pending[pending.length - 1]) : c.duplicate}</p>
          )}
          <button
            type="button"
            className="cc-button"
            data-adopt-add=""
            disabled={!pending}
            onClick={() => {
              if (pending) {
                remember({ before: checklist, after: pending });
                onChecklist(pending);
              }
            }}
          >
            {c.add}
          </button>
        </>
      )}
      <div aria-live="polite">
        {checklist.map((v, i) => (
          <div key={i}>{describe(v)}</div>
        ))}
      </div>
      {canUndo && (
        <button
          type="button"
          className="cc-button"
          data-adopt-revert=""
          onClick={() => {
            onChecklist(undo.before);
            remember(undefined);
          }}
        >
          {c.undo}
        </button>
      )}
    </details>
  );
}

function describeChange(c: Words, x: Detail) {
  const { row: j, old, cost } = x,
    p = j.proof;
  const tags = [
    x.changed && c.altered,
    x.stale ? c.relocated : x.conflict && c.dispute,
    p?.corrected && c.correction,
    p?.changed && c.editScope,
    (j.human === "rewrite" || j.human === "restart") && c.rewrite,
    j.redoWeek === 1 && c.later,
  ].filter(Boolean);
  return (
    <>
      {p && (
        <small>
          {c.verdict} · {p.passed} / {p.failed} / {p.attempts - p.passed - p.failed}
        </small>
      )}
      <span>
        {old ? c.route[old.path] + " → " : ""}
        {c.route[cost.path]} · {c.outcomes[j.result]}
      </span>
      {tags.length > 0 && <small>{tags.join(" · ")}</small>}
    </>
  );
}

function exportBands(content: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  a.download = "adoption-coverage.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function AdoptionImpact({ locale, book, categories, sample, onEdit, onChecklist, checklist }: Props) {
  const report = useMemo(() => impact(book, categories), [book, categories]);
  const { week, targets, byTask, issues, linked } = report;
  const c = impactWords(locale);
  const n = (v: number | [number, number]) => fmt(v, locale);
  const s = (v?: number) => fmt(v, locale, true);
  const label: Label = ({ row: r }) =>
    [
      categories.find((x) => x.id === r.task)?.name,
      c.day + " " + n(r.day),
      r.extra ? c.extra : c.slot + " " + r.slot,
    ].join(" · ");
  const [page, setPage] = useState(0);
  const count = Math.ceil(report.rows.length / 8);
  const i = Math.min(page, Math.max(count - 1, 0));
  const next = targets[0];
  const summary = JSON.stringify(impactBands(report, sample), null, 2);
  function sources(group: typeof report.counts, gap: [number, number]) {
    return (
      <>
        {line(c.kinds.matched, group.matched)}
        {line(c.kinds.unlinked, group.unlinked)}
        {line(c.kinds.draft, group.draft)}
        {line(c.kinds.manual, group.manual)}
        {line(c.gap, n(gap))}
      </>
    );
  }
  const field = next?.hint?.field;
  const need =
    field &&
    (field === "remaining"
      ? c.remaining
      : field === "route"
        ? c.result
        : field === "reference"
          ? c.reference
          : c.costs[field]);
  return (
    <section className={css.study} data-adopt-impact="">
      <div className={ui.feature}>
        <small>
          {sample ? c.sample : c.main} · {c.scopeCount} {n(week.recorded)} / {n(week.planned)}
        </small>
        <h3>{c.heading}</h3>
        {sources(report.counts, week.gaps)}
        <small>{c.why}</small>
      </div>
      {next && (
        <section className={css.box} data-adopt-hints="">
          <strong>
            {c.priority} · <bdi>{label(next)}</bdi>
          </strong>
          {describeChange(c, next)}
          {next.swing ? (
            <small>{c.swing}</small>
          ) : next.hint?.threshold !== undefined ? (
            line(c.threshold, s(next.hint.threshold))
          ) : (
            line(c.changes, c.unknown)
          )}
          <button type="button" className="cc-button" data-adopt-locate="" onClick={() => onEdit(next.row.id)}>
            {c.edit}
            {need ? " · " + need : ""}
          </button>
        </section>
      )}
      <details className={css.box}>
        <summary>{c.coverage}</summary>
        {byTask.map((x) => (
          <article key={x.category.id} className={ui.split}>
            <strong>
              <bdi>{x.category.name}</bdi> · {c.planned} {n(x.category.frequency)}
            </strong>
            {sources(x, x.gap)}
          </article>
        ))}
      </details>
      <details className={css.box} data-adopt-change="">
        <summary>
          {c.compare} · {report.pairs} / {week.recorded}
        </summary>
        <small>{c.separateGrades}</small>
        {line(c.beforeNet, s(report.earlier))}
        {line(c.afterNet, s(report.later))}
        {report.reversed && <strong>{c.flipPair}</strong>}
        {count > 1 && (
          <div className={css.row}>
            <button type="button" className="cc-button" disabled={!i} onClick={() => setPage(i - 1)}>
              {c.backPage}
            </button>
            <span role="status">
              {i + 1} / {count}
            </span>
            <button type="button" className="cc-button" disabled={i + 1 >= count} onClick={() => setPage(i + 1)}>
              {c.nextPage}
            </button>
          </div>
        )}
        {report.rows.slice(i * 8, i * 8 + 8).map((x) => (
          <article key={x.row.id} className={css.study}>
            <strong className={ui.split}>
              <bdi>{label(x)}</bdi> · {c.kinds[x.kind]}
            </strong>
            {describeChange(c, x)}
            {line(c.changes, s(x.delta))}
            <button type="button" className="cc-button" onClick={() => onEdit(x.row.id)}>
              {c.edit}
            </button>
          </article>
        ))}
      </details>
      <Retest
        issues={issues}
        label={label}
        c={c}
        checklist={checklist}
        onChecklist={onChecklist}
        categories={categories}
      />
      <EffortPanel linked={linked} label={label} c={c} locale={locale} />
      <details className={css.box} data-adopt-share="">
        <summary>{c.share}</summary>
        <small>{c.privacy}</small>
        <pre data-adopt-bands="" dir="ltr" tabIndex={0}>
          {summary}
        </pre>
        <button type="button" data-adopt-export="" className="cc-button" onClick={() => exportBands(summary)}>
          {c.download}
        </button>
      </details>
    </section>
  );
}
