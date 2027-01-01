"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { scopeWords } from "./batch-scope-copy";
import {
  assemble,
  maxBatchPages,
  newPage,
  ref,
  type Kind,
  type PageDraft,
  type Prepared,
} from "./batch-scope";
import { documentLimit } from "./adoption-match-parts";
import type { Manifest } from "./batch-types";
import ui from "./BatchScope.module.css";

type Copy = ReturnType<typeof scopeWords>;
type Draft = PageDraft & { reading?: boolean; error?: boolean };
type Change = (next: Partial<Draft>) => void;
function Fields({ c, d, p, edit }: { c: Copy; d: Draft; p: Prepared; edit: Change }) {
  const [slice, choose] = useState(0);
  const start = Math.min(slice, Math.max(0, Math.floor((p.rows.length - 1) / 16) * 16));
  const entries = p.rows.slice(start, start + 16);
  const blocked = new Set(p.excluded.map((r) => r.id));
  const omissions = new Set(d.omit);
  return (
    <>
      {p.rows.length > 16 && (
        <div className={ui.bar}>
          <button type="button" className="cc-link" disabled={!start} onClick={() => choose(start - 16)}>
            {c.before}
          </button>
          <span role="status">
            {start + 1}–{start + entries.length} / {p.rows.length}
          </span>
          <button
            type="button"
            className="cc-link"
            disabled={start + 16 >= p.rows.length}
            onClick={() => choose(start + 16)}
          >
            {c.after}
          </button>
        </div>
      )}
      <ul className={ui.records}>
        {entries.map((row) => {
          const max = p.fills.get(row.id);
          return (
            <li key={row.id} data-bscope-row={row.id}>
              <div className={ui.bar}>
                <strong>
                  <bdi>{row.id}</bdi>
                </strong>
                {blocked.has(row.id) && <small>{c.skip}</small>}
                <bdi>
                  {[row.key, row.group, row.order, row.value, row.unit].filter(Boolean).join(" · ") || "—"}
                </bdi>
              </div>
              <div className={ui.grid}>
                <select
                  aria-label={c.type + " · " + row.id}
                  data-bscope-kind={row.id}
                  value={row.kind}
                  onChange={(e) =>
                    edit({ kinds: { ...d.kinds, [row.id]: e.target.value as Kind }, fill: {} })
                  }
                >
                  {Object.entries(c.kinds).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                {["detail", "subtotal", "total"].includes(row.kind) && (
                  <label>
                    <input
                      type="checkbox"
                      data-bscope-exclude={row.id}
                      aria-label={c.skip + " · " + row.id}
                      checked={omissions.has(row.id)}
                      onChange={(e) => {
                        const next = new Set(omissions);
                        if (e.target.checked) next.add(row.id);
                        else next.delete(row.id);
                        edit({ omit: [...next], fill: {} });
                      }}
                    />
                    {c.skip}
                  </label>
                )}
              </div>
              {!!max && (
                <label>
                  {c.carry}
                  <select
                    data-bscope-fill={row.id}
                    value={d.fill?.[row.id] ?? 0}
                    onChange={(e) => edit({ fill: { ...d.fill, [row.id]: Number(e.target.value) } })}
                  >
                    {Array.from({ length: max + 1 }, (_, i) => (
                      <option key={i} value={i}>
                        {i}
                        {i ? " · " + row.group : ""}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Sheet({
  c,
  d,
  n,
  p,
  edit,
}: {
  c: Copy;
  d: Draft;
  n: number;
  p: Prepared | undefined;
  edit: Change;
}) {
  const id = ref(n);
  const reader = useRef<FileReader>();
  useLayoutEffect(() => {
    const active = reader;
    return () => {
      const prev = active.current;
      active.current = undefined;
      prev?.abort();
    };
  }, []);
  function replace(text: string, reading = false, error = false) {
    edit({ text, reading, error, copy: "", kinds: {}, omit: [], fill: {}, first: "", last: "" });
  }
  function cancel() {
    const prev = reader.current;
    reader.current = undefined;
    prev?.abort();
  }
  function load(file: File) {
    cancel();
    if (!file.size || file.size > documentLimit) {
      replace("", false, true);
      return;
    }
    const current = new FileReader();
    reader.current = current;
    replace("", true);
    const fail = () => {
      if (reader.current !== current) return;
      reader.current = undefined;
      replace("", false, true);
    };
    current.onerror = fail;
    current.onload = () => {
      if (reader.current !== current) return;
      try {
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(current.result as ArrayBuffer);
        if (!raw.trim()) return fail();
        reader.current = undefined;
        replace(raw);
      } catch {
        fail();
      }
    };
    try {
      current.readAsArrayBuffer(file);
    } catch {
      fail();
    }
  }
  return (
    <fieldset className={ui.panel} aria-busy={!!d.reading}>
      <legend>
        {c.source} · <bdi>{id}</bdi>
      </legend>
      <div className={ui.grid}>
        <label>
          {c.label}
          <input
            type="text"
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            data-bscope-label={id}
            dir="auto"
            value={d.label}
            onChange={(e) => edit({ label: e.target.value, fill: {} })}
          />
        </label>
        <label>
          {c.number}
          <input
            type="text"
            autoComplete="off"
            inputMode="numeric"
            data-bscope-page={id}
            maxLength={5}
            value={d.number}
            onChange={(e) => edit({ number: e.target.value, fill: {} })}
          />
        </label>
      </div>
      <label className={ui.file}>
        {c.upload}
        <input
          type="file"
          data-bscope-file={id}
          accept=".csv,.tsv,.txt,.md,text/plain,text/csv,text/tab-separated-values,text/markdown"
          onChange={(e) => {
            const file = e.target.files?.item(0);
            e.target.value = "";
            if (file) load(file);
          }}
        />
      </label>
      <label>
        {c.source} · {id}
        <textarea
          rows={3}
          autoComplete="off"
          spellCheck={false}
          dir="auto"
          data-bscope-text={id}
          placeholder="ID,Group,Qty,Unit"
          value={d.text}
          onChange={(e) => {
            cancel();
            replace(e.target.value);
          }}
        />
      </label>
      {d.text.trim() && (
        <details>
          <summary>
            {c.range}{" "}
            {(d.first || d.last) && (
              <bdi>
                {" "}
                · {d.first || "1"}–{d.last || "…"}
              </bdi>
            )}
          </summary>
          <div className={ui.grid}>
            {(["first", "last"] as const).map((k) => (
              <label key={k}>
                {c[k]}
                <input
                  type="text"
                  autoComplete="off"
                  inputMode="numeric"
                  {...{ ["data-bscope-" + k]: id }}
                  maxLength={5}
                  value={d[k] ?? ""}
                  onChange={(e) => edit({ [k]: e.target.value, fill: {} })}
                />
              </label>
            ))}
          </div>
        </details>
      )}
      {(d.first ||
        d.last ||
        !!d.omit?.length ||
        Object.keys(d.kinds ?? {}).length > 0 ||
        Object.keys(d.fill ?? {}).length > 0) && (
        <button
          type="button"
          className="cc-link"
          data-bscope-reset={id}
          onClick={(e) => {
            e.currentTarget.closest("fieldset")?.querySelector("textarea")?.focus();
            edit({ first: "", last: "", omit: [], kinds: {}, fill: {} });
          }}
        >
          {c.reset}
        </button>
      )}
      {(d.error || (!p && !!d.text.trim())) && <small role="alert">{c.error}</small>}
      {p?.mismatch ? (
        <small role="alert">{c.sequence}</small>
      ) : p?.gap ? (
        <small role="status">
          {c.absent} · {p.gapRange}　{c.gap}
        </small>
      ) : null}
      {p && (
        <>
          <Fields c={c} p={p} d={d} edit={edit} />
          <details data-bscope-transcript={id}>
            <summary>
              {c.copy}
              {p.invalidCopy && " · " + c.error}
            </summary>
            <label>
              {c.copied}
              <textarea
                rows={3}
                autoComplete="off"
                spellCheck={false}
                dir="auto"
                data-bscope-copy={id}
                value={d.copy ?? ""}
                onChange={(e) => edit({ copy: e.target.value })}
              />
            </label>
            {p.invalidCopy && <small role="alert">{c.error}</small>}
            {p.copy && (
              <div role="status" className={ui.metrics} data-bscope-compare={id}>
                <span>
                  {c.kinds.detail} · {p.copy.covered.length} / {p.copy.covered.length + p.copy.missing.length}
                </span>
                <span>
                  {c.rollups} · {p.copy.totals.length} / {p.copy.totals.length + p.copy.missedTotals.length}
                </span>
                {!!(p.copy.missing.length + p.copy.missedTotals.length) && (
                  <small>
                    {c.missing} · {[...p.copy.missing, ...p.copy.missedTotals].join(", ")}
                  </small>
                )}
                {p.copy.extra > 0 && (
                  <small>
                    {c.extra} · {p.copy.extra}
                  </small>
                )}
              </div>
            )}
          </details>
        </>
      )}
    </fieldset>
  );
}

export default function BatchScope({
  locale,
  onApply,
}: {
  locale: string;
  onApply: (manifest: Manifest) => void;
}) {
  const c = scopeWords(locale);
  const [docs, update] = useState<Draft[]>([newPage(1)]);
  const [join, setJoin] = useState<number[]>([]);
  const [complete, confirm] = useState(false);
  const [ok, accept] = useState(false);
  const [zero, verify] = useState(false);
  const parent = useRef<HTMLDivElement>(null);
  const jump = useRef(false);
  useLayoutEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    parent.current
      ?.querySelector<HTMLTextAreaElement>('[data-bscope-text="' + ref(docs.length - 1) + '"]')
      ?.focus();
  }, [docs.length]);
  function invalidate() {
    confirm(false);
    accept(false);
    verify(false);
  }
  function edit(index: number, next: Partial<Draft>) {
    invalidate();
    setJoin((ids) => ids.filter((id) => id !== index && id + 1 !== index));
    update((old) => old.map((d, i) => (i === index ? { ...d, ...next } : d)));
  }
  const state = useMemo(() => assemble(docs, join, complete), [docs, join, complete]);
  const { manifest, count, invalid } = state;
  const ready = !invalid && docs.every((d) => !d.reading && !d.error);
  const shortcuts = docs.length > 1 && (
    <div className={ui.bar} role="group" aria-label={c.navigate}>
      <span>{c.navigate}</span>
      {docs.map((d, i) => (
        <button
          type="button"
          key={i}
          className="cc-link"
          data-bscope-jump={ref(i)}
          onClick={() =>
            parent.current?.querySelector<HTMLTextAreaElement>('[data-bscope-text="' + ref(i) + '"]')?.focus()
          }
          aria-label={[c.navigate, ref(i), d.label, d.number].join(" · ")}
        >
          {ref(i)}
          {!state.pages[i] || state.pages[i]?.mismatch || state.pages[i]?.gap || state.pages[i]?.invalidCopy
            ? " !"
            : ""}
        </button>
      ))}
    </div>
  );
  const closable = ready && !state.unresolved && !state.pages.some((p) => p?.gap);
  return (
    <div className={ui.root} ref={parent} data-bscope="">
      <strong>{c.heading}</strong>
      <small>{c.hint}</small>
      <details>
        <summary>{c.example}</summary>
        <small>{c.format}</small>
        <pre dir="ltr">
          {"ID,Group,Qty,Unit,Order,Kind\n0012,A,12,kg,1,detail\n0013,A,8,kg,2,detail\n,A,20,kg,,subtotal"}
        </pre>
      </details>
      {docs.map((d, i) => (
        <Sheet key={i} c={c} d={d} n={i} p={state.pages[i]} edit={(v) => edit(i, v)} />
      ))}
      <div className={ui.bar}>
        <button
          type="button"
          data-bscope-add=""
          className="cc-button"
          disabled={docs.length >= maxBatchPages}
          onClick={() => {
            invalidate();
            jump.current = true;
            const d = docs[docs.length - 1];
            update([...docs, newPage((Number(d.number) || 0) + 1, d.label)]);
          }}
        >
          {c.add}
        </button>
        {docs.length > 1 && (
          <button
            type="button"
            className="cc-link"
            data-bscope-remove=""
            onClick={() => {
              invalidate();
              jump.current = true;
              setJoin(join.filter((i) => i < docs.length - 2));
              update(docs.slice(0, -1));
            }}
          >
            {c.remove}
          </button>
        )}
      </div>
      {shortcuts}
      {state.possible.map(
        (pair, i) =>
          pair && (
            <label key={i}>
              <input
                type="checkbox"
                data-bscope-join={i}
                checked={join.includes(i)}
                onChange={(e) => {
                  invalidate();
                  setJoin(e.target.checked ? [...join, i] : join.filter((n) => n !== i));
                }}
              />
              {c.merge} · {pair.left.id} + {pair.right.id}
            </label>
          ),
      )}
      {state.conflict && <small role="alert">{c.collision}</small>}
      {state.tooLarge && <small role="alert">{c.over}</small>}
      {state.unresolved && <small role="status">{c.incomplete}</small>}
      <div className={ui.metrics} role="status" data-bscope-count="">
        <span>
          {c.included} · {ready ? count : "—"}
        </span>
        <span>
          {c.out} · {ready ? manifest.excluded.filter((r) => r.kind === "detail").length : "—"}
        </span>
        <span>
          {c.rollups} · {ready ? manifest.rows.length - count : "—"}
        </span>
      </div>
      {ready && !count && (
        <label>
          <input
            type="checkbox"
            data-bscope-zero=""
            checked={zero}
            onChange={(e) => {
              verify(e.target.checked);
              accept(false);
            }}
          />
          {c.zero}
        </label>
      )}
      <label>
        <input
          type="checkbox"
          data-bscope-complete=""
          disabled={!closable}
          checked={complete && closable}
          onChange={(e) => {
            confirm(e.target.checked);
            accept(false);
          }}
        />
        {c.full}
      </label>
      {ready && !manifest.complete && <small>{c.partial}</small>}
      <label>
        <input
          type="checkbox"
          data-bscope-consent=""
          checked={ok}
          disabled={!ready || (!count && !zero)}
          onChange={(e) => accept(e.target.checked)}
        />
        {c.consent}
      </label>
      <button
        type="button"
        data-bscope-apply=""
        className="cc-primary"
        disabled={!ready || !ok || (!count && !zero)}
        onClick={() => onApply(manifest)}
      >
        {c.apply}
      </button>
    </div>
  );
}
