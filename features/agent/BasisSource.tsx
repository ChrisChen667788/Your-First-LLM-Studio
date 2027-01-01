"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { documentLimit } from "./adoption-match-parts";
import { sourceWords } from "./basis-source-copy";
import {
  locateSource,
  sourceGrid,
  sourceOptions,
  type Priority,
  type Selection,
  type SourceRow,
} from "./basis-source";
import type { Side, SourceEvidence, Target } from "./basis-types";
import css from "./Continuation.module.css";
import ui from "./BasisSource.module.css";

type Props = {
  locale: string;
  target: Target;
  segments: string[];
  confirmed: boolean;
  value: SourceEvidence | undefined;
  onChange: (v: SourceEvidence | undefined) => void;
  side: Side;
};
type Copy = ReturnType<typeof sourceWords>;
type SourceInput = { raw: string; pick: Selection; error?: boolean; busy?: boolean };
const blank = (): SourceInput => ({ raw: "", pick: {} });
function readRange(input: SourceInput, target: Target) {
  try {
    const grid = sourceGrid(input.raw);
    return grid ? { grid, ...sourceOptions(grid, target, input.pick) } : undefined;
  } catch {
    return;
  }
}
function Projection({ row, c }: { row: SourceRow; c: Copy }) {
  return (
    <div className={ui.card} data-bs-projection="">
      <small>
        {c.projection} · {c.row} {row.row + 1}
      </small>
      <dl>
        {[
          [row.key, row.object],
          [row.field, row.value],
          ...(row.unit ? [[row.unitName || c.unit, row.unit]] : []),
          ...row.conditions,
        ].map(([name, v], i) => (
          <div key={i}>
            <dt>
              <bdi>{name}</bdi>
            </dt>
            <dd>
              <bdi>{v}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function SelectSource({
  name,
  c,
  input,
  range,
  change,
  notice,
}: {
  name: string;
  c: Copy;
  input: SourceInput;
  range: ReturnType<typeof readRange>;
  change: (input: SourceInput) => void;
  notice?: boolean;
}) {
  const reader = useRef<FileReader>();
  useLayoutEffect(() => {
    const current = reader;
    return () => {
      const r = current.current;
      current.current = undefined;
      r?.abort();
    };
  }, []);
  function invalidate() {
    const old = reader.current;
    reader.current = undefined;
    old?.abort();
  }
  function load(file: File) {
    invalidate();
    if (!file.size || file.size > documentLimit) {
      change({ ...blank(), error: true });
      return;
    }
    const r = new FileReader();
    reader.current = r;
    const reject = () => {
      if (reader.current === r) {
        reader.current = undefined;
        change({ ...blank(), error: true });
      }
    };
    r.onerror = reject;
    r.onload = () => {
      if (reader.current !== r) return;
      try {
        const raw = new TextDecoder("utf-8", { fatal: true }).decode(r.result as ArrayBuffer);
        if (!raw.trim()) return reject();
        reader.current = undefined;
        change({ ...blank(), raw });
      } catch {
        reject();
      }
    };
    change({ ...blank(), busy: true });
    try {
      r.readAsArrayBuffer(file);
    } catch {
      reject();
    }
  }
  function choose(field: "key" | "column" | "unit", options: string[], title: string) {
    if (!range || !options.length) return null;
    return (
      <label>
        {title}
        <select
          data-bs-column={name + "-" + field}
          value={range[field] ?? ""}
          onChange={(e) =>
            change({ ...input, pick: { ...input.pick, [field]: e.target.value, row: undefined } })
          }
        >
          <option value="">—</option>
          {options.map((v) => (
            <option value={v} key={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <fieldset className={ui.select} aria-busy={input.busy}>
      <legend>{notice ? c.noticeSource : c.table}</legend>
      <label>
        {c.file}
        <input
          type="file"
          data-bs-file={name}
          accept=".csv,.txt,.md,.tsv,text/plain,text/csv"
          onChange={(e) => {
            const file = e.currentTarget.files?.item(0);
            e.currentTarget.value = "";
            if (file) load(file);
          }}
        />
      </label>
      <label>
        {c.paste}
        <textarea
          data-bs-text={name}
          dir="auto"
          rows={3}
          autoComplete="off"
          spellCheck={false}
          maxLength={documentLimit}
          value={input.raw}
          onChange={(e) => {
            invalidate();
            change({ ...blank(), raw: e.target.value });
          }}
        />
      </label>
      {(input.error || (input.raw.trim() && !range)) && <small role="alert">{c.invalid}</small>}
      {range && (
        <>
          <div className={ui.controls}>
            {choose("key", range.allowedKeys, c.key)}
            {choose("column", range.fields, c.column)}
            {choose("unit", range.units, c.unit)}
            {range.objects.length > 1 && (
              <label>
                {c.row}
                <select
                  data-bs-row={name}
                  value={input.pick.row ?? ""}
                  onChange={(e) =>
                    change({
                      ...input,
                      pick: {
                        ...input.pick,
                        row: e.target.value === "" ? undefined : Number(e.target.value),
                      },
                    })
                  }
                >
                  <option value="">—</option>
                  {range.objects.map((i) => (
                    <option value={i} key={i}>
                      #{i + 1} {range.column && range.grid.rows[i][range.grid.names.indexOf(range.column)]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {range.selected ? (
            <Projection row={range.selected} c={c} />
          ) : (
            <small role="status">{c.noRow}</small>
          )}
        </>
      )}
    </fieldset>
  );
}

export default function BasisSource({ locale, target, segments, confirmed, value, onChange, side }: Props) {
  const c = sourceWords(locale);
  const [table, edit] = useState(blank);
  const [notice, replace] = useState<SourceInput>();
  const [priority, prefer] = useState<Priority>();
  const [scope, verify] = useState(false);
  const [qualifier, note] = useState("");
  const [epoch, reset] = useState(0);
  const primary = useMemo(() => readRange(table, target), [table, target]);
  const second = useMemo(() => notice && readRange(notice, target), [notice, target]);
  const review = useMemo(() => {
    if (!primary?.selected || (notice && !second?.selected)) return;
    return locateSource({
      source: primary.selected,
      notice: second?.selected,
      priority,
      target,
      segments,
      confirmed,
      qualifier,
    });
  }, [primary, second, notice, priority, target, segments, confirmed, qualifier]);
  function invalidate() {
    verify(false);
    if (value) onChange(undefined);
  }
  function clear() {
    invalidate();
    reset((v) => v + 1);
    edit(blank());
    replace(undefined);
    prefer(undefined);
    note("");
  }
  const applied =
    value && value.authorized === review?.evidence.authorized && value.state === review.evidence.state;
  const toggle = useRef<HTMLElement | null>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (moved.current) {
      toggle.current?.focus();
      moved.current = false;
    }
  }, [applied]);
  if (applied && review && primary?.selected)
    return (
      <section className={ui.range + " " + css.study} data-bs={side}>
        <div className={ui.card} data-bs-output={side} data-state={value.state}>
          <strong role="status">{c.reason[review.reason]}</strong>
          <details>
            <summary>
              {c.source} ·{" "}
              <bdi>
                {value.value} {value.unit}
              </bdi>
            </summary>
            <b>{c.table}</b>
            <Projection row={primary.selected} c={c} />
            {second?.selected && (
              <>
                <b>{c.noticeSource}</b>
                <Projection row={second.selected} c={c} />
                <span>
                  {c.priority} · {priority === "notice" ? c.noticeSource : c.table}
                </span>
              </>
            )}
            {qualifier && <bdi>{qualifier}</bdi>}
            <div>
              {c.occurrences} · {review.hits.length}
            </div>
            {review.hits.map((h, i) => (
              <div key={i}>
                {c.segment} {h.segment + 1} · {c.row} {h.row + 1} ·{" "}
                <bdi>
                  {h.value} {h.unit}
                </bdi>
              </div>
            ))}
          </details>
          <div className={css.row}>
            <button
              type="button"
              ref={(element) => {
                toggle.current = element;
              }}
              data-bs-edit={side}
              className="cc-link"
              onClick={() => {
                moved.current = true;
                invalidate();
              }}
            >
              {c.edit}
            </button>
            <button
              type="button"
              className="cc-link"
              data-bs-clear={side}
              onClick={() => {
                moved.current = true;
                clear();
              }}
            >
              {c.reset}
            </button>
          </div>
        </div>
      </section>
    );
  return (
    <section className={ui.range + " " + css.study} data-bs={side}>
      <b
        tabIndex={-1}
        ref={(element) => {
          toggle.current = element;
        }}
      >
        {c.title}
      </b>
      <small>{c.hint}</small>
      <SelectSource
        key={epoch}
        name={side}
        c={c}
        input={table}
        range={primary}
        change={(v) => {
          invalidate();
          prefer(undefined);
          edit(v);
        }}
      />
      <label>
        <input
          type="checkbox"
          data-bs-notice={side}
          checked={!!notice}
          onChange={(e) => {
            invalidate();
            prefer(undefined);
            replace(e.target.checked ? blank() : undefined);
          }}
        />
        {c.notice}
      </label>
      {notice && (
        <>
          <SelectSource
            notice
            name={side + "-notice"}
            c={c}
            input={notice}
            range={second}
            change={(v) => {
              invalidate();
              prefer(undefined);
              replace(v);
            }}
          />
          <label>
            {c.priority}
            <select
              data-bs-priority={side}
              value={priority ?? ""}
              onChange={(e) => {
                invalidate();
                prefer((e.target.value as Priority) || undefined);
              }}
            >
              <option value="">{c.unknown}</option>
              <option value="table">{c.table}</option>
              <option value="notice">{c.noticeSource}</option>
            </select>
          </label>
        </>
      )}
      {review && (
        <>
          <label>
            {c.conditions}
            <input
              type="text"
              dir="auto"
              autoComplete="off"
              spellCheck={false}
              maxLength={256}
              value={qualifier}
              data-bs-qualifier={side}
              onChange={(e) => {
                invalidate();
                note(e.target.value);
              }}
            />
          </label>
          <div className={ui.card} data-bs-output={side} data-state={review.evidence.state}>
            <span>
              {c.source} ·{" "}
              <bdi>
                {review.evidence.value} {review.evidence.unit}
              </bdi>
            </span>
            <strong role="status">{c.reason[review.reason]}</strong>
            {review.hits.length > 0 && (
              <details>
                <summary>
                  {c.occurrences} · {review.hits.length}
                </summary>
                <ol className={ui.matches}>
                  {review.hits.map((h, i) => (
                    <li key={i}>
                      {c.segment} {h.segment + 1} · {c.row} {h.row + 1} ·{" "}
                      <bdi>
                        {h.value} {h.unit}
                      </bdi>{" "}
                      {h.value === target.previous ? c.earlier : h.value === target.expected ? c.later : ""}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
          <label>
            <input
              type="checkbox"
              data-bs-scope={side}
              checked={scope}
              onChange={(e) => {
                invalidate();
                verify(e.target.checked);
              }}
            />
            {c.scope}
          </label>
        </>
      )}
      <div className={css.row}>
        <button
          type="button"
          className="cc-button"
          data-bs-apply={side}
          disabled={!review || !scope || (!!notice && !priority) || !!applied}
          onClick={() => {
            if (review && scope) {
              moved.current = true;
              onChange(review.evidence);
            }
          }}
        >
          {applied ? "✓ " : ""}
          {c.apply}
        </button>
        <button type="button" className="cc-link" data-bs-clear={side} onClick={clear}>
          {c.reset}
        </button>
      </div>
    </section>
  );
}
