"use client";
import { useRef, useState, useEffect, useMemo, type ReactNode } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { serviceBytes, ServiceFault } from "./portable-service-parser";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { readPhaseLog, phaseFilter, type PhaseLog } from "./observation-load-lm";
import { readLoadBatch, sameSeed, groupBatch, type BatchRole, type LoadBatch } from "./observation-load-vllm";
import { observationText } from "./observation-load-text";
import css from "./PortableReview.module.css";

const action = "analysis-action";
type Labels = ReturnType<typeof observationText>;
type Mode = "lms" | "vllm";
type Slot = "lm" | "a" | "b";
const ms = (n: number | null | undefined) => (n == null ? "—" : Number(n.toPrecision(6)) + " ms");
const example = {
  lms: [
    { type: "message.delta", instanceId: "m", requestId: "A", clock: "ui", atMs: 10, visible: true },
    { type: "prompt_processing.start", instanceId: "m", requestId: "B", clock: "ui", atMs: 20 },
    { type: "prompt_processing.end", instanceId: "m", requestId: "B", clock: "ui", atMs: 60 },
    { type: "message.delta", instanceId: "m", requestId: "A", clock: "ui", atMs: 90, visible: true },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n"),
  vllm: JSON.stringify(
    {
      ttfts: [0.2, null, 0.4],
      errors: ["", "timeout", ""],
      request_roles: ["warmup", "regular", "regular"],
      cached_tokens: [0, null, 2],
      command: "vllm bench serve --num-warmups 1 --seed 42",
      warmup_isolation: "unknown",
    },
    null,
    2,
  ),
};

function Pager<T>({ rows, label, render }: { rows: T[]; label: string; render: (v: T) => ReactNode }) {
  const [page, choose] = useState(0);
  const total = Math.ceil(rows.length / 10);
  return (
    <>
      {total > 1 && (
        <label>
          {label}
          <select value={page} onChange={(e) => choose(Number(e.currentTarget.value))}>
            {Array.from({ length: total }, (_, n) => (
              <option value={n} key={n}>
                {n + 1} / {total}
              </option>
            ))}
          </select>
        </label>
      )}
      {rows.slice(page * 10, page * 10 + 10).map(render)}
    </>
  );
}
function Phases({ view, c }: { view: PhaseLog; c: Labels }) {
  const [exclude, toggle] = useState(false);
  const { traces, excluded } = phaseFilter(view, exclude);
  const total = view.traces.filter((r) => r.gaps.some((g) => g.match === "overlap")).length;
  return (
    <>
      <p role="status" data-load-summary="">
        {c.requests} {traces.length}/{view.traces.length} · {c.unbound} {view.unmatched} · {c.excluded} {excluded}
      </p>
      {!!total && (
        <button
          type="button"
          className={action}
          data-load-exclude=""
          aria-pressed={exclude}
          onClick={() => toggle(!exclude)}
        >
          {exclude ? c.undo : c.omit} · {total}
        </button>
      )}
      <Pager
        key={String(exclude)}
        rows={traces}
        label={c.page}
        render={(trace) => (
          <div className={css.card} key={trace.index} data-load-trace={trace.index}>
            <strong>
              #{trace.index} · L{trace.first}
            </strong>{" "}
            · {c.frames} {trace.frames}
            <Pager
              rows={trace.prompts}
              label={c.prompt + " · " + c.page}
              render={(p) => (
                <p key={p.start}>
                  {c.prompt} · L{p.start} → L{p.end} · {ms(p.elapsed)}
                </p>
              )}
            />
            <Pager
              rows={trace.gaps}
              label={c.pause + " · " + c.page}
              render={(g) => (
                <div className={css.scopeLine} key={g.from} data-load-gap={g.match}>
                  <span>
                    {c.pause} · L{g.from} → L{g.to} · {ms(g.elapsed)}
                    {!g.elapsed && " · " + c.simultaneous}
                  </span>
                  <span>
                    {c.serverGap} · {ms(g.server)}
                  </span>
                  <span>
                    {c.gap[g.match]}
                    {g.other != null && (
                      <>
                        {" "}
                        · #{g.other} · L{g.start} → L{g.end} ·{" "}
                        {g.low === g.high ? ms(g.high) : g.low + "–" + ms(g.high)}
                      </>
                    )}
                  </span>
                </div>
              )}
            />
          </div>
        )}
      />
    </>
  );
}
function Batch({ batch, slot, c }: { batch: LoadBatch; slot: Slot; c: Labels }) {
  const [role, change] = useState<BatchRole>("unknown");
  const stats = useMemo(() => groupBatch(batch, role), [batch, role]);
  const roles = Object.keys(c.roles) as BatchRole[];
  return (
    <section className={css.panel} data-load-group={slot}>
      <strong>
        {slot.toUpperCase()} · {c.formats[batch.format]}
      </strong>
      <div className={css.waitFacts}>
        {Object.entries(batch.options).map(
          ([k, v]) =>
            k !== "profile" && (
              <span key={k}>
                <code>{k}</code> {String(v)}
              </span>
            ),
        )}
      </div>
      <p>
        {c.warmup} · {c.isolation[batch.warmup]}
      </p>
      {!!batch.excluded.length && (
        <p className={css.note}>
          {c.mismatch} · {batch.excluded.join(", ")}
        </p>
      )}
      {batch.samples.some((s) => s.role === "unknown") && (
        <label>
          {c.classify} · {slot.toUpperCase()}
          <select data-load-role={slot} value={role} onChange={(e) => change(e.currentTarget.value as BatchRole)}>
            {roles.map((r) => (
              <option key={r} value={r}>
                {c.roles[r]}
              </option>
            ))}
          </select>
        </label>
      )}
      <div aria-live="polite">
        <p>{roles.map((r) => c.roles[r] + " " + stats.groups[r]).join(" · ")}</p>
        {!!stats.groups.regular && (
          <>
            <p>{c.order}</p>
            <div className={css.sourceGrid}>
              {(["first", "rest"] as const).map((k) => {
                const s = stats[k];
                return (
                  <div className={css.tile} key={k} data-load-stat={k}>
                    {c[k]} · TTFT
                    <strong>{ms(s.mean)}</strong>
                    <span>
                      {c.denominator} {s.observed}/{s.total}
                    </span>
                    <span>
                      {c.failed} {s.failed} · {c.missing} {s.missing}
                    </span>
                    <span>
                      {c.cache} {s.hits}/{s.known}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
function Picker({
  label,
  slot,
  read,
}: {
  label: string;
  slot: Slot;
  read: (slot: Slot, file: File) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={action} data-load-open={slot} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        type="file"
        data-load-file={slot}
        ref={input}
        hidden
        accept={slot === "lm" ? ".jsonl,.ndjson,.log,.txt" : ".json"}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void read(slot, file);
        }}
      />
    </>
  );
}

export function ObservationLoad() {
  const c = observationText(useInterfaceText());
  const [mode, choose] = useState<Mode>("lms");
  const [lm, show] = useState<{ view: PhaseLog; id: number }>();
  const [batches, update] = useState<Partial<Record<Slot, { batch: LoadBatch; id: number }>>>({});
  const [status, report] = useState<"reading" | "cleared" | Slot | ServiceFault>();
  const version = useRef(0);
  const active = useRef<Partial<Record<Slot, number>>>({});
  const notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      active.current = {};
    },
    [],
  );
  function cancel() {
    active.current = {};
    report(undefined);
  }
  async function read(slot: Slot, file: File) {
    const id = ++version.current;
    active.current[slot] = id;
    report("reading");
    try {
      if (file.size > serviceBytes) throw new ServiceFault("length");
      const bytes = await file.arrayBuffer();
      if (id !== active.current[slot]) return;
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (slot === "lm") show({ id, view: readPhaseLog(raw) });
      else {
        const batch = readLoadBatch(raw);
        update((old) => ({ ...old, [slot]: { batch, id } }));
      }
      if (id === version.current) report(slot);
    } catch (e) {
      if (id === version.current && active.current[slot] === id)
        report(e instanceof ServiceFault ? e : new ServiceFault("file"));
    } finally {
      if (id === version.current && active.current[slot] === id) focus();
    }
  }
  return (
    <details
      className={css.panel}
      data-observe-load=""
      onToggle={(e) => {
        if (e.target === e.currentTarget && !e.currentTarget.open) cancel();
      }}
    >
      <summary>{c.title} · LM Studio / vLLM</summary>
      <p>{c.local}</p>
      <label>
        {c.format}
        <select
          data-load-mode=""
          value={mode}
          onChange={(e) => {
            cancel();
            choose(e.currentTarget.value as Mode);
          }}
        >
          <option value="lms">LM Studio · JSONL · ms</option>
          <option value="vllm">vLLM · JSON · s / fls.vllm.v1 · ms</option>
        </select>
      </label>
      <p className={css.note}>{mode === "lms" ? c.lm : c.v}</p>
      <details className={css.card}>
        <summary>{c.example}</summary>
        <pre dir="ltr">{example[mode]}</pre>
      </details>
      <div className={css.actions}>
        {mode === "lms" ? (
          <Picker slot="lm" label={c.select} read={read} />
        ) : (
          <>
            {(["a", "b"] as const).map((slot) => (
              <Picker key={slot} slot={slot} label={c.select + " · " + slot.toUpperCase()} read={read} />
            ))}
          </>
        )}
        {(lm || batches.a || batches.b || status) && (
          <button
            type="button"
            className={action}
            data-load-clear=""
            onClick={() => {
              cancel();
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
      <div ref={notice} data-load-status="" role="status" aria-busy={status === "reading"} tabIndex={-1}>
        {status instanceof ServiceFault ? (
          <>
            {status.line && "L" + status.line + " · "}
            {c.errors[status.issue]}
          </>
        ) : status === "reading" || status === "cleared" ? (
          c[status]
        ) : (
          status && (
            <>
              {c.loaded} · {status === "lm" ? "LM Studio" : status.toUpperCase()}
            </>
          )
        )}
      </div>
      {mode === "lms" ? (
        lm && <Phases view={lm.view} c={c} key={lm.id} />
      ) : (
        <>
          {sameSeed(batches.a?.batch, batches.b?.batch) && (
            <p className={css.note} data-load-seed="">
              {c.sameSeed}
            </p>
          )}
          {(["a", "b"] as const).map((slot) => {
            const entry = batches[slot];
            return entry && <Batch batch={entry.batch} c={c} key={entry.id} slot={slot} />;
          })}
        </>
      )}
    </details>
  );
}
