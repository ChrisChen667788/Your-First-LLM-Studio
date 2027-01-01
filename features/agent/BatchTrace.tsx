"use client";
import { useMemo, useState, type ReactNode } from "react";
import type { BatchRow, BatchRules, Manifest } from "./batch-types";
import type { Audit } from "./batch-ledger-types";
import { traceBatch, stages, receipts, endings, pagesOf, type TraceForm } from "./batch-trace";
import { traceWords } from "./batch-trace-copy";
import ui from "./BatchTrace.module.css";
type Props = {
  locale: string;
  manifest: Manifest;
  rules: BatchRules;
  rows: BatchRow[];
  audit?: Audit;
  value: TraceForm;
} & (
  | { readOnly: true; onChange?: (v: TraceForm) => void }
  | { readOnly?: false; onChange: (v: TraceForm) => void }
);
type Words = ReturnType<typeof traceWords>;
const plain = { autoComplete: "off", spellCheck: false, dir: "auto", maxLength: 32768 } as const;
function Slice<T>({ rows, children, c }: { rows: T[]; children: (x: T) => ReactNode; c: Words }) {
  const [index, pick] = useState(0);
  const count = Math.ceil(rows.length / 16);
  const page = Math.min(index, Math.max(0, count - 1));
  return (
    <>
      {rows.slice(page * 16, (page + 1) * 16).map(children)}
      {count > 1 && (
        <div className={ui.pager}>
          <button type="button" className="cc-link" disabled={!page} onClick={() => pick(page - 1)}>
            {c.previous}
          </button>
          <span role="status">
            {page + 1} / {count}
          </span>
          <button
            type="button"
            className="cc-link"
            disabled={page === count - 1}
            onClick={() => pick(page + 1)}
          >
            {c.next}
          </button>
        </div>
      )}
    </>
  );
}
const label = (row: BatchRow) => [row.id, row.group, row.key, row.order].filter(Boolean).join(" · ");
export default function BatchTrace({
  locale,
  manifest,
  rules,
  rows,
  audit,
  value,
  onChange,
  readOnly,
}: Props) {
  const c = useMemo(() => traceWords(locale), [locale]);
  const report = useMemo(
    () => traceBatch(manifest, rows, rules, value, audit),
    [manifest, rows, rules, value, audit],
  );
  const [choice, select] = useState("");
  const answers = rows.filter((x) => ["detail", "total", "subtotal"].includes(x.kind));
  const current =
    answers.find((x) => x.id === choice) ?? answers.find((x) => x.kind === "subtotal") ?? answers[0];
  const details = manifest.rows.filter((x) => x.kind === "detail");
  const pages = new Set(details.flatMap((row) => [...pagesOf(row)]));
  const source = new Map(
    manifest.rows.map((r) => [r.id, [label(r), r.value, r.unit].filter(Boolean).join(" · ")]),
  );
  const answer = new Map(rows.map((r) => [r.id, label(r)]));
  const labels = (ids: string[]) => ids.map((id) => source.get(id) ?? id).join(" / ");
  const invalid =
    report.invalidReceipt ||
    report.invalidVerdict ||
    stages.some((k) => report.stage[k].invalid || report.stage[k].conflicts.length > 0);
  function patch(x: Partial<TraceForm>) {
    if (!readOnly) onChange?.({ ...value, ...x });
  }
  const showReceipt = value.receipt === "rejected" || value.receipt === "partial";
  const unsupported = value.receipt === "preview" || value.receipt === "other";
  return (
    <section className={ui.body} data-bt-trace="">
      {readOnly ? (
        <div className={ui.status}>
          {c.endings[value.finish]} · {c.stage.actual} {report.received.length} / {details.length}
        </div>
      ) : (
        <>
          <label>
            {c.end}
            <select
              value={value.finish}
              data-bt-finish=""
              onChange={(e) => patch({ finish: e.target.value as TraceForm["finish"] })}
            >
              {endings.map((key) => (
                <option key={key} value={key}>
                  {c.endings[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.linked}
              data-bt-linked=""
              onChange={(e) => patch({ linked: e.target.checked, all: false })}
            />
            {c.linked}
          </label>
          <label>
            <input
              type="checkbox"
              data-bt-all=""
              disabled={!value.linked || !details.length || value.receipt !== "none"}
              checked={value.all}
              onChange={(e) => patch({ all: e.target.checked, actual: "" })}
            />
            {c.all}
          </label>
        </>
      )}
      {!report.complete && <small>{c.partial}</small>}
      <details data-bt-stages="">
        <summary>
          {c.trace} · {c.stage.actual} {report.received.length} / {details.length}
        </summary>
        <div className={ui.group}>
          {!readOnly && (
            <>
              <small>{c.hint}</small>
              <label>
                {c.receipt}
                <select
                  data-bt-receipt=""
                  value={value.receipt}
                  disabled={!value.linked}
                  onChange={(e) =>
                    patch({ receipt: e.target.value as TraceForm["receipt"], refused: "", all: false })
                  }
                >
                  {receipts.map((k) => (
                    <option key={k} value={k}>
                      {c.receipts[k]}
                    </option>
                  ))}
                </select>
              </label>
              {showReceipt && (
                <label>
                  {value.receipt === "rejected" ? c.pages : c.omitted}
                  <input
                    type="text"
                    {...plain}
                    data-bt-refused=""
                    value={value.refused}
                    placeholder={value.receipt === "rejected" ? "p2" : "p2r1"}
                    disabled={!value.linked}
                    onChange={(e) => patch({ refused: e.target.value })}
                  />
                </label>
              )}
              {stages.map((k) => (
                <label key={k}>
                  {c.stage[k]}
                  <input
                    type="text"
                    {...plain}
                    data-bt-stage={k}
                    disabled={
                      (k !== "transcribed" && !value.linked) || (k === "actual" && (value.all || unsupported))
                    }
                    placeholder="p1r1 p1r2 -p2r1"
                    value={value[k]}
                    onChange={(e) => patch({ [k]: e.target.value })}
                  />
                </label>
              ))}
            </>
          )}
          {readOnly && <b>{c.receipts[value.receipt]}</b>}
          {invalid && <small role="alert">{c.invalid}</small>}
          {Array.from(pages, (page) => {
            const members = details.filter((x) => pagesOf(x).has(page));
            const ids = new Set(members.map((x) => x.id));
            return (
              <div key={page} className={ui.panel} data-bt-page={page}>
                <strong>
                  {page} · {c.stage.source} {members.length}
                </strong>
                {stages.map((k) => (
                  <div key={k} className={ui.breakdown}>
                    <span>{c.stage[k]}</span>
                    <b>
                      {report.stage[k].present.filter((id) => ids.has(id)).length} / {ids.size}
                    </b>
                  </div>
                ))}
                <details>
                  <summary>{c.locators}</summary>
                  <Slice rows={members} c={c}>
                    {(r) => (
                      <div key={r.id}>
                        <bdi>{label(r)}</bdi>
                      </div>
                    )}
                  </Slice>
                </details>
              </div>
            );
          })}
          {!!report.gaps.length && (
            <details>
              <summary>
                {c.affected} · {report.gaps.length}
              </summary>
              <Slice rows={report.gaps} c={c}>
                {(gap) => (
                  <div className={ui.panel} key={gap.id + gap.to} data-bt-gap={gap.id}>
                    <bdi>{source.get(gap.id)}</bdi>
                    <span>
                      {c.stage[gap.from]} → {c.stage[gap.to]}
                    </span>
                    {gap.missing.length > 1 && (
                      <small>
                        {c.missing} · {gap.missing.map((k) => c.stage[k]).join(" / ")}
                      </small>
                    )}
                  </div>
                )}
              </Slice>
            </details>
          )}
        </div>
      </details>
      <details data-bt-judgments="">
        <summary>
          {c.judged} · {report.judged.length} / {details.length}
        </summary>
        <div className={ui.group}>
          {readOnly ? (
            <span>
              {c.score} · <bdi>{value.score || "—"}</bdi>
            </span>
          ) : (
            <>
              <label>
                {c.judgments}
                <input
                  type="text"
                  {...plain}
                  data-bt-verdicts=""
                  value={value.verdicts}
                  disabled={!value.linked}
                  onChange={(e) => patch({ verdicts: e.target.value })}
                  placeholder="p1r1=1 p1r2=0"
                />
              </label>
              <label>
                {c.score}
                <input
                  type="text"
                  {...plain}
                  maxLength={64}
                  data-bt-score=""
                  value={value.score}
                  onChange={(e) => patch({ score: e.target.value })}
                />
              </label>
            </>
          )}
          {!!report.conflicts.length && (
            <small>
              {c.stage.conflict} · <bdi>{labels(report.conflicts)}</bdi>
            </small>
          )}
          {report.invalidVerdict && <small role="alert">{c.invalid}</small>}
          <div>
            {c.missing} ·{" "}
            <bdi>{labels(details.filter((r) => !report.judged.includes(r.id)).map((r) => r.id)) || "—"}</bdi>
          </div>
        </div>
      </details>
      <details data-bt-references="">
        <summary>
          {c.refs} · <span data-bt-citation={report.citation}>{c.status[report.citation]}</span>
        </summary>
        <div className={ui.group}>
          {!rules.citations && <small>{c.advisory}</small>}
          {!readOnly && current && (
            <>
              <small>{c.refsHint}</small>
              <label>
                {c.select}
                <select value={current.id} data-bt-claim="" onChange={(e) => select(e.target.value)}>
                  {answers.map((r) => (
                    <option value={r.id} key={r.id}>
                      {label(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {c.locators}
                <input
                  type="text"
                  {...plain}
                  data-bt-refs=""
                  value={
                    Object.hasOwn(value.refs, current.id) ? value.refs[current.id] : current.refs.join(" ")
                  }
                  placeholder="p1r1 p1r2"
                  onChange={(e) => patch({ refs: { ...value.refs, [current.id]: e.target.value } })}
                />
              </label>
              <button
                type="button"
                className="cc-link"
                disabled={!Object.hasOwn(value.refs, current.id)}
                onClick={() => {
                  const refs = { ...value.refs };
                  delete refs[current.id];
                  patch({ refs });
                }}
              >
                {c.reset}
              </button>
            </>
          )}
          <Slice rows={report.references} c={c}>
            {(r) => (
              <div key={r.id} className={ui.panel} data-bt-reference={r.id} data-status={r.status}>
                <div className={ui.breakdown}>
                  <bdi>{answer.get(r.id)}</bdi>
                  <strong>{c.status[r.status]}</strong>
                </div>
                <div>
                  {c.support} {r.supported.length} / {r.expected.length}
                </div>
                {!!r.supported.length && (
                  <small>
                    <bdi>{labels(r.supported)}</bdi>
                  </small>
                )}
                {!!r.missing.length && (
                  <span>
                    {c.missing} · <bdi>{labels(r.missing)}</bdi>
                  </span>
                )}
                {!!r.misplaced.length && (
                  <span>
                    {c.mismatch} · <bdi>{labels(r.misplaced)}</bdi>
                  </span>
                )}
                {!!r.summaries.length && (
                  <small>
                    {c.totals} · <bdi>{labels(r.summaries)}</bdi>
                  </small>
                )}
                {r.cycle && <strong>{c.loop}</strong>}
                {r.unresolved && <small>{c.unknown}</small>}
              </div>
            )}
          </Slice>
        </div>
      </details>
    </section>
  );
}
