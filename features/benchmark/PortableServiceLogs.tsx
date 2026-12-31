"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { missingServiceEvents, readLms, type LmsView } from "./portable-service-lms";
import { readVllm, type ServiceRound, type VllmFormat, type VllmView } from "./portable-service-vllm";
import { serviceBytes, ServiceFault } from "./portable-service-parser";
import { serviceText } from "./portable-service-text";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Labels = ReturnType<typeof serviceText>;
type Mode = VllmFormat | "lms";
type Group = ServiceRound | "lms";
const rounds = ["unknown", "regular", "profile"] as const;
const pageSize = 12;
function Pages<T>({ rows, label, render }: { rows: T[]; label: string; render: (row: T) => ReactNode }) {
  const [page, setPage] = useState(0);
  const count = Math.ceil(rows.length / pageSize);
  return (
    <>
      {count > 1 && (
        <label>
          {label}
          <select value={page} onChange={(e) => setPage(Number(e.currentTarget.value))}>
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i}>
                {i + 1} / {count}
              </option>
            ))}
          </select>
        </label>
      )}
      {rows.slice(page * pageSize, (page + 1) * pageSize).map(render)}
    </>
  );
}

function ms(value: number | null) {
  return value === null ? "—" : Number(value.toPrecision(5)) + " ms";
}

function Benchmark({ view, c }: { view: VllmView; c: Labels }) {
  return (
    <section className={css.panel} data-service-run={view.round}>
      <strong>
        {c.rounds[view.round]} · {c.formats[view.format]}
      </strong>
      {view.excluded.length > 0 && (
        <p className={css.note}>
          {c.mismatch} · {view.excluded.join(", ")}
        </p>
      )}
      {view.samples.length > 0 ? <p>{c.basis}</p> : !view.excluded.length && <p>{c.summary}</p>}
      {view.metrics.map((metric) => (
        <div className={css.scopeLine} key={metric.key}>
          <strong>{c.metrics[metric.key]}</strong>
          {metric.reported !== null && (
            <span>
              {c.reported} · {ms(metric.reported)}
            </span>
          )}
          {view.detailed.includes(metric.key) && (
            <span>
              {c.observed} · {ms(metric.observed)} ({metric.n}/{view.samples.length})
            </span>
          )}
        </div>
      ))}
      {view.samples.length > 0 && (
        <details data-service-details="" className={css.card}>
          <summary>
            {c.details} · {view.samples.length}
          </summary>
          <Pages
            rows={view.samples}
            label={c.page}
            render={(row) => (
              <div key={row.index} className={css.scopeLine} data-service-index={row.index}>
                <strong>
                  #{row.index}
                  {row.failed && " · " + c.failed}
                  {row.startOffset !== null && (
                    <>
                      {" "}
                      · {c.start} {ms(row.startOffset)}
                    </>
                  )}
                </strong>
                {view.detailed.map((key) => (
                  <span key={key}>
                    {c.metrics[key]} · {ms(row[key])}
                  </span>
                ))}
              </div>
            )}
          />
        </details>
      )}
    </section>
  );
}

function Events({ view, c }: { view: LmsView; c: Labels }) {
  const [pending, filter] = useState(false);
  const shown = pending ? view.traces.filter((item) => item.missing.length) : view.traces;
  return (
    <section data-service-run="lms" className={css.panel}>
      <strong>
        LM Studio · {c.server} {view.server} · {c.model} {view.model} · {c.client} {view.client}
      </strong>
      {view.ignored > 0 && (
        <p>
          {c.ignored} · {view.ignored}
        </p>
      )}
      <p className={css.note}>{c.delivery}</p>
      {!!view.pending && (
        <div className={css.actions}>
          <button
            type="button"
            data-service-review=""
            className="analysis-action"
            aria-pressed={pending}
            onClick={() => filter(!pending)}
          >
            {c.review} · {view.pending}/{view.traces.length}
          </button>
          <button
            type="button"
            data-service-export=""
            className="analysis-action"
            onClick={() => saveLocal(missingServiceEvents(view), "missing-events.json")}
          >
            {c.export}
          </button>
        </div>
      )}
      <Pages
        key={String(pending)}
        rows={shown}
        label={c.page}
        render={(trace) => (
          <div key={trace.observations[0].line} className={css.scopeLine} data-service-trace="">
            <Pages
              rows={trace.observations}
              label={c.page + " · L" + trace.observations[0].line}
              render={(item) => (
                <span key={item.line}>
                  L{item.line} · {c.events[item.event]}
                </span>
              )}
            />
            {!!trace.missing.length && (
              <span className={css.note}>
                {c.need} · {trace.missing.map((gap) => c.gaps[gap]).join(" / ")}
              </span>
            )}
          </div>
        )}
      />
    </section>
  );
}

// Local projection only. Each category has one independent slot; no shared
// denominator, persistent draft or link to a scored answer is created here.
export function PortableServiceLogs() {
  const c = serviceText(useInterfaceText());
  const [format, choose] = useState<Mode>("vllm"),
    [round, select] = useState<ServiceRound>("unknown");
  const [reports, update] = useState<Partial<Record<ServiceRound, { view: VllmView; id: number }>>>({});
  const [lms, show] = useState<{ view: LmsView; id: number }>();
  const [status, report] = useState<"reading" | "cleared" | Group | ServiceFault>();
  const picker = useRef<HTMLInputElement>(null);
  const notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  const version = useRef(0);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  function cancel() {
    version.current++;
    report(undefined);
  }
  async function read(file: File) {
    const id = ++version.current;
    report("reading");
    try {
      if (file.size > serviceBytes) throw new ServiceFault("length");
      const bytes = await file.arrayBuffer();
      if (id !== version.current) return;
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (format === "lms") {
        show({ view: readLms(raw), id });
        report("lms");
      } else {
        const view = readVllm(raw, format, round);
        update((current) => ({ ...current, [view.round]: { view, id } }));
        report(view.round);
      }
    } catch (error) {
      if (id !== version.current) return;
      report(error instanceof ServiceFault ? error : new ServiceFault("file"));
    }
    focus();
  }
  return (
    <details
      data-service-logs=""
      className={css.panel}
      onToggle={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) cancel();
      }}
    >
      <summary>{c.title} · vLLM / LM Studio</summary>
      <p>{c.local}</p>
      <div className={css.sourceGrid}>
        <label>
          {c.format}
          <select
            data-service-format=""
            value={format}
            onChange={(e) => {
              cancel();
              choose(e.currentTarget.value as Mode);
            }}
          >
            {Object.entries(c.formats).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {format !== "lms" && (
          <label>
            {c.round}
            <select
              data-service-round=""
              value={round}
              onChange={(e) => {
                cancel();
                select(e.currentTarget.value as ServiceRound);
              }}
            >
              {rounds.map((key) => (
                <option key={key} value={key}>
                  {c.rounds[key]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className={css.note}>{format === "lms" ? c.lhelp : c.vhelp}</p>
      {format === "lms" && <code>lms log stream --source server --json</code>}
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-service-open=""
          onClick={() => picker.current?.click()}
        >
          {c.select}
        </button>
        <input
          hidden
          type="file"
          ref={picker}
          data-service-file=""
          accept=".json,.jsonl,.ndjson,.log"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file) void read(file);
          }}
        />
        {(status || lms || Object.keys(reports).length > 0) && (
          <button
            type="button"
            className="analysis-action"
            data-service-clear=""
            onClick={() => {
              version.current++;
              show(undefined);
              update({});
              report("cleared");
              focus();
            }}
          >
            {c.clear}
          </button>
        )}
      </div>
      <div role="status" tabIndex={-1} data-service-status="" ref={notice} aria-busy={status === "reading"}>
        {status instanceof ServiceFault ? (
          <>
            {status.line && "L" + status.line + " · "}
            {c.errors[status.issue]}
          </>
        ) : status === "cleared" || status === "reading" ? (
          c[status]
        ) : (
          status && (
            <>
              {c.loaded} · {status === "lms" ? "LM Studio" : c.rounds[status]}
            </>
          )
        )}
      </div>
      {format === "lms"
        ? lms && <Events key={lms.id} view={lms.view} c={c} />
        : rounds.map((key) => {
            const slot = reports[key];
            return slot && <Benchmark key={slot.id} view={slot.view} c={c} />;
          })}
    </details>
  );
}
