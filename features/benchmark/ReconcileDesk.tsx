"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { ReconcileResult, Redacted, branded, position } from "./ReconcileResult";
import { reconcileText } from "./reconcile-text";
import { address, locate, reconcile } from "./reconcile-review";
import { readLocal, decodeMaterial, type Intake } from "./reconcile-read";
import {
  mapTable,
  suggestMapping,
  safePreference,
  TableError,
  type TableKind,
  type TablePreference,
} from "./reconcile-table";
import { ReconcileTable } from "./ReconcileTable";
import { walkthrough } from "./reconcile-example";
import css from "./Handover.module.css";
type Item = Intake & { id: number; digest?: string };
type Stats = { choices: number; seconds: number; hosts: number; queries: number };
const storage = (k: TableKind) => "studio.reconcile.mapping.v1." + k;
function preference(k: TableKind) {
  try {
    const p = safePreference(JSON.parse(localStorage.getItem(storage(k)) ?? "null"));
    return p?.kind === k ? p : undefined;
  } catch {
    return;
  }
}
export function ReconcileDesk() {
  const [open, show] = useState(false);
  const c = reconcileText(useInterfaceText());
  return (
    <details
      className={css.root}
      data-reconcile=""
      onToggle={(e) => {
        if (e.target === e.currentTarget) show(e.currentTarget.open);
      }}
    >
      <summary>{c.title}</summary>
      {open && <Batch />}
    </details>
  );
}

function Batch() {
  const c = reconcileText(useInterfaceText()),
    labels = { ...c, ...branded };
  const [folded, fold] = useState<Set<number>>(new Set());
  const [files, set] = useState<Item[]>([]),
    [choice, choose] = useState("");
  const [demo, guide] = useState(0),
    [revision, bump] = useState(0);
  const [prefs, update] = useState(() => ({ host: preference("host"), query: preference("query") }));
  const [last, keep] = useState<Stats>(),
    [now, record] = useState<Stats>();
  const session = useRef({ start: 0, n: 0 }),
    seq = useRef(0);
  const [state, notice] = useState(""),
    [busy, loading] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const status = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(status);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const rows = useMemo(() => locate(files), [files]);
  const key = rows.some((r) => address(r) === choice) ? choice : rows.length ? address(rows[0]) : "";
  const result = useMemo(() => reconcile(rows, key), [rows, key]);
  const sample = files[0]?.example;
  const unbound =
    !!result &&
    files.some(
      (f) =>
        (result.gap === "needHost" && (f.kind ?? f.data?.kind) === "host") ||
        (result.gap === "needQuery" && (f.kind ?? f.data?.kind) === "query"),
    );
  const delta = (n: number) => (n > 0 ? "+" : "") + String(Math.round(n * 10) / 10);
  function changed() {
    session.current.n++;
    record(undefined);
    bump((n) => n + 1);
  }
  function reset(next = false) {
    pending.current?.abort();
    loading(false);
    set([]);
    fold(new Set());
    guide(0);
    choose("");
    keep(next ? now : undefined);
    record(undefined);
    session.current = { start: 0, n: 0 };
    notice(c.done);
    focus();
  }
  function patch(id: number, x: Partial<Intake>) {
    changed();
    set((old) => old.map((f) => (f.id === id ? { ...f, ...x } : f)));
  }
  function example() {
    try {
      const f = decodeMaterial(walkthrough[demo]);
      const data = f.table && f.kind ? mapTable(f.table, suggestMapping(f.table, f.kind)).material : f.data;
      if (!data?.rows.length) throw Error();
      set([...files, { data, id: demo + 1 }]);
      guide(demo + 1);
      notice(c.example);
      focus();
    } catch {
      notice(c.error);
    }
  }
  async function open(selected: File[]) {
    if (!selected.length) return;
    const task = new AbortController();
    pending.current?.abort();
    pending.current = task;
    const start = performance.now();
    loading(true);
    notice(c.pending);
    let at = 0;
    try {
      if (selected.length + files.length > 12) throw Error();
      const next = [...files];
      let dupe = false;
      for (const file of selected) {
        at++;
        const raw = await readLocal(file, task.signal);
        const digest = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))),
        ).join(".");
        if (task.signal.aborted) return;
        if (next.some((f) => f.digest === digest)) {
          dupe = true;
          continue;
        }
        const entry = decodeMaterial(raw);
        if (entry.example && selected.length + files.length !== 1) throw Error();
        next.push({ ...entry, id: ++seq.current, digest });
      }
      if (next.reduce((n, f) => n + (f.data?.rows.length ?? f.table?.rows.length ?? 0), 0) > 4096) throw Error();
      if (!session.current.start) session.current.start = start;
      changed();
      set(next);
      notice(dupe ? c.dupe : c.done);
    } catch (e) {
      if (!task.signal.aborted)
        notice(c.error + " #" + at + (e instanceof TableError ? " · " + c.line + " " + e.line : ""));
    } finally {
      if (!task.signal.aborted) {
        loading(false);
        focus();
      }
    }
  }
  function save(p: TablePreference) {
    try {
      const v = safePreference(p);
      if (!v) throw Error();
      localStorage.setItem(storage(v.kind), JSON.stringify(v));
      update({ ...prefs, [v.kind]: v });
      notice(c.stored);
    } catch {
      notice(c.blocked);
    }
  }
  function stats(title: string, s: Stats) {
    return (
      <p>
        <strong>{title}</strong> · {c.choices} {s.choices} · {c.duration} {s.seconds} s · {c.resend} {c.unknown}
        <br />
        {c.host} {s.hosts || c.unknown} · {c.query} {s.queries || c.unknown}
      </p>
    );
  }
  return (
    <>
      <p>{c.intro}</p>
      <details className={css.extra}>
        <summary>{c.help}</summary>
        <p>{c.limits}</p>
        <p>JSON · JSONL · CSV · SSE · OTLP · Ollama · LM Studio · vLLM · Promptfoo</p>
      </details>
      <input
        type="file"
        hidden
        multiple
        ref={input}
        accept=".txt,.json,.jsonl,.ndjson,.log,.csv,.sse"
        onChange={(e) => {
          const chosen = Array.from(e.target.files ?? []);
          e.target.value = "";
          void open(chosen);
        }}
      />
      <div className={css.actions}>
        {!demo && !sample && (
          <button
            type="button"
            data-rc-open=""
            className="analysis-action"
            disabled={busy || files.length >= 12}
            onClick={() => input.current?.click()}
          >
            {c.open}
          </button>
        )}
        {!busy && (!files.length || (demo > 0 && demo < 3)) && (
          <button className="analysis-action" type="button" data-rc-demo="" onClick={example}>
            {[c.demo, c.addHost, c.addQuery][demo]}
          </button>
        )}
        {(busy || !!files.length || last) && (
          <button type="button" className="analysis-action" data-rc-clear="" onClick={() => reset()}>
            {c.clear}
          </button>
        )}
        {(prefs.host || prefs.query) && (
          <button
            type="button"
            className="analysis-action"
            data-rc-forget=""
            onClick={() => {
              try {
                for (const k of ["host", "query"] as const) localStorage.removeItem(storage(k));
                update({ host: undefined, query: undefined });
                notice(c.done);
              } catch {
                notice(c.blocked);
              }
            }}
          >
            {c.forget}
          </button>
        )}
      </div>
      <div className={css.notice} tabIndex={-1} data-rc-status="" ref={status} role="status">
        {demo ? c.example : state}
      </div>
      {sample ? (
        <Redacted sample={sample} />
      ) : (
        <>
          <div inert={busy}>
            {files.map((f, i) => (
              <div className={css.card} key={f.id}>
                <div className={css.head}>
                  <strong>
                    #{f.id} ·{" "}
                    {f.data?.rows[0]?.fileProof && f.data.kind === "query"
                      ? c.inventory
                      : labels[(f.kind ?? f.data?.kind)!]}{" "}
                    {f.data?.partial && " · " + c.partial}
                  </strong>
                  {(!demo || i === files.length - 1) && (
                    <button
                      type="button"
                      className="analysis-action"
                      data-rc-remove={f.id}
                      onClick={() => {
                        set(files.filter((v) => v !== f));
                        changed();
                        if (files.length === 1) {
                          session.current = { start: 0, n: 0 };
                          choose("");
                        }
                        if (demo) guide(demo - 1);
                        notice(c.done);
                        focus();
                      }}
                    >
                      {c.remove} #{f.id}
                    </button>
                  )}
                </div>
                {f.table && f.kind && (
                  <>
                    {f.data && (
                      <button
                        className="analysis-action"
                        type="button"
                        aria-expanded={!folded.has(f.id)}
                        data-rc-toggle={f.id}
                        onClick={() => {
                          const next = new Set(folded);
                          if (next.has(f.id)) next.delete(f.id);
                          else next.add(f.id);
                          fold(next);
                        }}
                      >
                        {c.rows} · {f.data.rows.length} {folded.has(f.id) ? "＋" : "−"}
                      </button>
                    )}
                    <div hidden={!!f.data && folded.has(f.id)}>
                      <label>
                        {c.kind}
                        <select
                          data-rc-kind={f.id}
                          value={f.kind}
                          onChange={(e) => patch(f.id, { kind: e.target.value as TableKind, data: undefined })}
                        >
                          <option value="host">{c.host}</option>
                          <option value="query">{c.query}</option>
                        </select>
                      </label>
                      <ReconcileTable
                        key={f.kind}
                        table={f.table}
                        kind={f.kind}
                        preference={prefs[f.kind]}
                        onEdit={() => patch(f.id, { data: undefined })}
                        onApply={(data) => {
                          patch(f.id, { data });
                          fold(new Set([...folded, f.id]));
                          notice(c.done);
                          focus();
                        }}
                        onSave={save}
                      />
                    </div>
                  </>
                )}
              </div>
            ))}
            {rows.length > 0 && (
              <label>
                {c.pick}
                <select
                  data-rc-choice=""
                  value={key}
                  onChange={(e) => {
                    changed();
                    choose(e.target.value);
                  }}
                >
                  {rows.map((r) => (
                    <option value={address(r)} key={address(r)}>
                      {position(c, r)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {result && (
              <ReconcileResult key={key + ":" + revision + ":" + demo} report={result} unbound={unbound} />
            )}
            {last && stats(c.previous, last)}
            {now && stats(c.now, now)}
            {last && now && (
              <div className={css.comparison} data-rc-delta="">
                <strong>{c.delta}</strong> · {c.choices} {delta(now.choices - last.choices)} ·{" "}
                {delta(now.seconds - last.seconds)} s
                {(!last.hosts || !now.hosts || !last.queries || !now.queries) && <p>{c.partialScope}</p>}
              </div>
            )}
            {result && !demo && (
              <div className={css.actions}>
                {!now ? (
                  <button
                    className="analysis-action"
                    type="button"
                    data-rc-finish=""
                    onClick={() =>
                      record({
                        choices: session.current.n,
                        seconds: Math.round((performance.now() - session.current.start) / 100) / 10,
                        hosts: result.hosts,
                        queries: result.queries,
                      })
                    }
                  >
                    {c.finish}
                  </button>
                ) : (
                  <button className="analysis-action" type="button" data-rc-next="" onClick={() => reset(true)}>
                    {c.repeat}
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
