"use client";

import { useMemo, useState, useRef, type ReactNode } from "react";
import { documentParts, type Region } from "./adoption-match-parts";
import { diffOptionsSchema, type Delta, type DiffOptions } from "./revision-diff";
import { isFormula, revisionTable } from "./revision-diff-table";
import { diffCopy } from "./revision-diff-copy";
import css from "./Continuation.module.css";
import ui from "./RevisionDiff.module.css";

type Props = {
  locale: string;
  items: Delta[];
  remaining: Delta[];
  before: string;
  after: string;
  options?: DiffOptions;
  onOptions: (x: DiffOptions) => void;
  renderReview: (delta: Delta) => ReactNode;
};
type Copy = ReturnType<typeof diffCopy>;
type Controls = Pick<Props, "onOptions"> & { c: Copy; options: DiffOptions; prev: Region[]; next: Region[] };
type Side = "from" | "to";
const sides = ["from", "to"] as const;
function Ranges({ c, options, onOptions, prev, next }: Controls) {
  const groups = options.groups ?? [];
  const [selection, select] = useState({ from: [] as number[], to: [] as number[] });
  const available = (parts: Region[], side: Side) =>
    parts.flatMap((p, i) =>
      (p.kind === "list" || p.kind === "paragraph") && !groups.some((g) => g[side].includes(i))
        ? [{ i, p }]
        : [],
    );
  const choices = { from: available(prev, "from"), to: available(next, "to") };
  const canLink = choices.from.length > 0 && choices.to.length > 0;
  if (!canLink && !groups.length) return null;
  function toggle(side: Side, i: number) {
    const ids = selection[side];
    select({
      ...selection,
      [side]: ids.includes(i) ? ids.filter((n) => n !== i) : [...ids, i].sort((x, y) => x - y),
    });
  }
  const display = (a: number[]) => a.map((n) => n + 1).join(", ");
  return (
    <details className={ui.tools}>
      <summary>{c.combine}</summary>
      <div className={ui.stack}>
        <small>{c.resetHint}</small>
        {groups.map((g, i) => (
          <div key={i} className={css.row}>
            <span>
              {display(g.from)} → {display(g.to)}
            </span>
            <button
              type="button"
              className="cc-link"
              onClick={() => onOptions({ ...options, groups: groups.filter((v) => v !== g) })}
            >
              {c.unlink}
            </button>
          </div>
        ))}
        {canLink && (
          <>
            <div className={ui.columns}>
              {sides.map((side) => (
                <fieldset key={side} className={ui.picker}>
                  <legend>{side === "from" ? c.before : c.after}</legend>
                  {choices[side].map(({ i, p }) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        checked={selection[side].includes(i)}
                        onChange={() => toggle(side, i)}
                        disabled={selection[side].length >= 64 && !selection[side].includes(i)}
                      />
                      <bdi>
                        {i + 1} · {p.text}
                      </bdi>
                    </label>
                  ))}
                </fieldset>
              ))}
            </div>
            <button
              type="button"
              className="cc-button"
              disabled={!selection.from.length || !selection.to.length}
              onClick={() => {
                onOptions({ ...options, groups: [...groups, selection] });
                select({ from: [], to: [] });
              }}
            >
              {c.link}
            </button>
          </>
        )}
      </div>
    </details>
  );
}

function TableMap({ c, options, onOptions, prev, next, from, to }: Controls & { from: number; to: number }) {
  const a = useMemo(() => revisionTable(prev[from].text), [prev, from]);
  const b = useMemo(() => revisionTable(next[to].text), [next, to]);
  const tables = options.tables ?? [],
    applied = tables.find((m) => m.from === from),
    rest = tables.filter((m) => m.from !== from);
  const [key, setKey] = useState(applied?.key ?? -1);
  const [columns, setColumns] = useState(
    () => applied?.columns ?? a?.names.map((n) => b?.names.indexOf(n) ?? -1) ?? [],
  );
  if (!a || !b) return <small>{c.limit}</small>;
  const mapping = { from, to, key, columns };
  const valid = diffOptionsSchema.safeParse({ tables: [mapping] }).success;
  const unchanged = applied?.key === key && applied.columns.every((n, i) => columns[i] === n);
  return (
    <details className={ui.tools} open={!applied}>
      <summary>
        {c.tables} · {c.part} {from + 1} → {to + 1}
      </summary>
      <div className={ui.stack}>
        <small>{c.verify}</small>
        <label className={ui.stack}>
          {c.key}
          <select value={key} data-revision-key="" onChange={(e) => setKey(Number(e.currentTarget.value))}>
            <option value={-1}>{c.select}</option>
            {a.names.map((n, i) => (
              <option key={i} value={i}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {a.names.map((n, i) => (
          <label className={ui.stack} key={i}>
            <span>
              {c.before} · <bdi>{n}</bdi> → {c.after}
            </span>
            <select
              value={columns[i]}
              data-revision-column={i}
              onChange={(e) =>
                setColumns(columns.map((v, k) => (i === k ? Number(e.currentTarget.value) : v)))
              }
            >
              <option value={-1}>{c.none}</option>
              {b.names.map((name, k) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
            <small>
              {c.example} · <bdi>{a.rows[0][i] || c.empty}</bdi> /{" "}
              <bdi>{columns[i] === -1 ? "—" : b.rows[0][columns[i]] || c.empty}</bdi>
            </small>
          </label>
        ))}
        <small>{key >= 0 && !valid ? c.badMap : c.resetHint}</small>
        <div className={css.row}>
          <button
            type="button"
            className="cc-button"
            disabled={!valid || unchanged}
            data-revision-map=""
            onClick={() => onOptions({ ...options, tables: [...rest, mapping] })}
          >
            {c.map}
          </button>
          {applied && (
            <button type="button" className="cc-link" onClick={() => onOptions({ ...options, tables: rest })}>
              {c.clear}
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
function Context({ c, d, prev, next }: { c: Copy; d: Delta; prev: Region[]; next: Region[] }) {
  const [show, toggle] = useState(false);
  return (
    <details className={ui.tools} onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>{c.context}</summary>
      {show &&
        sides.map((side) => {
          const old = side === "from",
            parts = old ? prev : next;
          const selected = old ? d.beforeParts : d.afterParts;
          if (!selected.length) return null;
          const include = new Set<number>();
          for (const i of selected) {
            for (const n of [i - 1, i, i + 1]) if (parts[n]) include.add(n);
            let depth = 7;
            for (let k = i - 1; k >= 0 && depth > 1; k--)
              if (parts[k].kind === "heading") {
                const h = parts[k].text.trim().match(/^#+/)![0].length;
                if (h < depth) {
                  include.add(k);
                  depth = h;
                }
              }
          }
          return (
            <div key={side}>
              <strong>{old ? c.before : c.after}</strong>
              <div className={ui.context} tabIndex={0}>
                {[...include]
                  .sort((a, b) => a - b)
                  .map((i) => (
                    <div key={i} data-selected={selected.includes(i)}>
                      <small>
                        {c.part} {i + 1}
                      </small>
                      <pre dir="auto">{parts[i].text}</pre>
                    </div>
                  ))}
              </div>
            </div>
          );
        })}
    </details>
  );
}
function UnitNote({ c }: { c: Copy }) {
  const [relation, edit] = useState(""),
    [confirmed, check] = useState(false);
  return (
    <div className={ui.stack}>
      <label>
        {c.ratio}
        <input
          type="text"
          maxLength={256}
          autoComplete="off"
          spellCheck={false}
          dir="auto"
          value={relation}
          onChange={(e) => {
            edit(e.target.value);
            check(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          autoComplete="off"
          disabled={!relation.trim()}
          checked={confirmed}
          onChange={(e) => check(e.target.checked)}
        />
        {c.unitCheck}
      </label>
      <small>{c.unitHint}</small>
    </div>
  );
}

function Values({ d, c }: { d: Delta; c: Copy }) {
  return (
    <>
      {d.object !== undefined && <bdi>{d.object}</bdi>}
      <div className={ui.columns}>
        {sides.map((side) => {
          const old = side === "from",
            value = old ? d.before : d.after;
          if (value === undefined) return null;
          const parts = old ? d.beforeParts : d.afterParts,
            row = old ? d.beforeRow : d.afterRow,
            column = old ? d.beforeColumn : d.afterColumn;
          const pos = [old ? c.before : c.after, c.part + " " + parts.map((i) => i + 1).join(", ")];
          if (row !== undefined) pos.push(c.row + " " + (row + 1));
          if (column !== undefined) pos.push(c.col + " " + (column + 1));
          const name = old ? d.oldName : d.name;
          return (
            <div key={side}>
              <small>
                {pos.join(" · ")} {name && <bdi>{name}</bdi>}
              </small>
              <pre dir="auto" tabIndex={0}>
                {value || c.empty}
              </pre>
            </div>
          );
        })}
      </div>
      {d.kind === "uncertain" && <small>{d.id.startsWith("r") ? c.unsure : c.scope}</small>}
      {d.unit && (
        <div className={ui.stack}>
          <strong>{c.unit}</strong>
          {d.unitValues?.map(([a, b], i) => (
            <span key={i}>
              <bdi>{a || "—"}</bdi> → <bdi>{b || "—"}</bdi>
            </span>
          ))}
          <UnitNote c={c} />
        </div>
      )}
      {(isFormula(d.before) || isFormula(d.after)) && (
        <details className={ui.tools}>
          <summary>{c.formula}</summary>
          <div className={ui.stack}>
            <small>{c.temporary}</small>
            {sides.map((side) => {
              const old = side === "from",
                value = old ? d.before : d.after;
              if (!isFormula(value)) return null;
              return (
                <fieldset className={ui.picker} key={side}>
                  <legend>{old ? c.before : c.after}</legend>
                  <pre dir="auto" tabIndex={0}>
                    {value}
                  </pre>
                  {[c.display, c.copied].map((label) => (
                    <label className={ui.stack} key={label}>
                      {label}
                      <input dir="auto" type="text" autoComplete="off" maxLength={2048} spellCheck={false} />
                    </label>
                  ))}
                </fieldset>
              );
            })}
          </div>
        </details>
      )}
    </>
  );
}

export default function RevisionDiff({
  locale,
  items: deltas,
  remaining,
  before,
  after,
  options,
  onOptions,
  renderReview,
}: Props) {
  const c = diffCopy(locale);
  const prev = useMemo(() => documentParts(before), [before]),
    next = useMemo(() => documentParts(after), [after]);
  const [only, setOnly] = useState(false),
    [page, turn] = useState(0);

  const canFilter = remaining.length < deltas.length;
  const list = only && canFilter ? remaining : deltas;
  const limit = 32;
  const pages = Math.ceil(list.length / limit);
  const pos = Math.min(page, Math.max(0, pages - 1));
  const status = useRef<HTMLDivElement>(null);
  const controls = {
    c,
    prev,
    next,
    options: options ?? {},
    onOptions: (value: DiffOptions) => {
      setOnly(false);
      turn(0);
      onOptions(value);
      status.current?.focus();
    },
  };
  const maps = new Map<number, { from: number; to: number }>();
  for (const d of deltas) if (d.table) maps.set(d.table.from, d.table);
  return (
    <section className={ui.diff} aria-label={c.title}>
      <div className={css.row} role="status" ref={status} tabIndex={-1}>
        {Object.entries(c.kinds).map(([k, name]) => {
          const count = deltas.filter((d) => d.kind === k).length;
          return count ? (
            <span key={k}>
              {name} <b>{count}</b>
            </span>
          ) : null;
        })}
      </div>
      {Array.from(maps.values(), (table) => (
        <TableMap
          key={
            table.from +
            "." +
            table.to +
            "." +
            JSON.stringify(options?.tables?.find((m) => m.from === table.from))
          }
          {...controls}
          {...table}
        />
      ))}
      {deltas.some(
        (d) => d.table && d.id.startsWith("p") && options?.tables?.some((t) => t.from === d.table?.from),
      ) && <small>{c.limit}</small>}
      <Ranges {...controls} />
      {canFilter && (
        <label>
          <input
            type="checkbox"
            data-rv-filter=""
            checked={only}
            onChange={(e) => {
              setOnly(e.target.checked);
              turn(0);
            }}
          />
          {c.only} · {remaining.length}
        </label>
      )}
      {pages > 1 && (
        <div className={css.row}>
          <button
            type="button"
            className="cc-button"
            data-rv-prev=""
            disabled={!pos}
            onClick={() => turn(pos - 1)}
          >
            {c.prevPage}
          </button>
          <span role="status">
            {pos + 1} / {pages}
          </span>
          <button
            type="button"
            className="cc-button"
            data-rv-next=""
            disabled={pos + 1 >= pages}
            onClick={() => turn(pos + 1)}
          >
            {c.nextPage}
          </button>
        </div>
      )}
      {list.slice(pos * limit, (pos + 1) * limit).map((d) => (
        <div key={d.id} className={ui.item} data-revision-delta={d.id} data-kind={d.kind} data-safe={d.safe}>
          <div className={css.row}>
            <strong>{c.kinds[d.kind]}</strong>
            {d.moved && <small>{c.moved}</small>}
          </div>
          <Values d={d} c={c} />
          <Context d={d} c={c} prev={prev} next={next} />
          {renderReview(d)}
        </div>
      ))}
    </section>
  );
}
