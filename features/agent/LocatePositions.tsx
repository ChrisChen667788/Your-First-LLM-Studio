"use client";
import { useLayoutEffect, useRef, useState, useMemo } from "react";
import { arrowRange, correspondence } from "./finding-editor-map";
import {
  locateFields,
  redactColumn,
  type LocateColumn,
  type LocateItem,
  type LocateField,
} from "./locate-engine";
import { proofKeys, type Spot, type Part, type Action } from "./locate-review";
import type { Labels } from "./locate-copy";
import type { Source } from "./finding-types";
import css from "./LocateDesk.module.css";

export function Mapping({
  c,
  p,
  cols,
  change,
}: {
  c: Labels;
  p: Part;
  cols: LocateColumn[];
  change: (p: Part, revoke: boolean) => void;
}) {
  const [fields, set] = useState<Record<string, LocateField>>(
    () => p.mapping ?? Object.fromEntries(cols.map((col) => [col.id, col.suggested ?? "ignore"])),
  );
  const [limit, show] = useState(16);
  return (
    <details data-lc-mapping="" className={css.panel}>
      <summary>
        {c.mapping} · {cols.length} · {p.mapping ? c.accepted : c.unknown}
      </summary>
      <div className={css.stack}>
        {cols.slice(0, limit).map((col, i) => (
          <div className={css.line} key={col.id}>
            <label>
              #{i + 1} · <bdi>{col.label}</bdi>
              {col.duplicate ? " · " + c.duplicate : ""}
              <select
                data-lc-field={i}
                value={fields[col.id] ?? "ignore"}
                onChange={(e) => set({ ...fields, [col.id]: e.target.value as LocateField })}
              >
                {locateFields.map((x) => (
                  <option value={x} key={x}>
                    {c[x]}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="cc-link"
              data-lc-unmap={i}
              onClick={() => change(redactColumn(p, col.id), true)}
            >
              {c.unmap} #{i + 1}
            </button>
          </div>
        ))}
        {limit < cols.length ? (
          <button type="button" className="cc-button" onClick={() => show(limit + 32)}>
            + {cols.length - limit} · {c.mapping}
          </button>
        ) : (
          <button
            type="button"
            className="cc-button"
            data-lc-map=""
            onClick={() => change({ ...p, mapping: fields }, false)}
          >
            {c.map}
          </button>
        )}
      </div>
    </details>
  );
}
export type Cursor = { page: Part; spot?: Spot; id: string; origin: HTMLElement; scroll: number };
export function Selection({
  cursor,
  c,
  back,
  save,
}: {
  cursor: Cursor;
  c: Labels;
  back: () => void;
  save: (s: Spot) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [invalid, warn] = useState(false);
  const map = useMemo(() => correspondence(cursor.page.text), [cursor.page]);
  useLayoutEffect(() => {
    const area = input.current;
    if (!area) return;
    area.focus();
    const h = cursor.spot && map.highlight(cursor.spot);
    if (h) {
      area.setSelectionRange(h.start, h.end);
      const lineHeight = Number.parseFloat(getComputedStyle(area).lineHeight);
      area.scrollTop = Math.max(0, (map.text.slice(0, h.start).split("\n").length - 2) * lineHeight);
    }
  }, [map, cursor]);
  function mark() {
    const el = input.current!;
    const pos = map.selection({ start: el.selectionStart, end: el.selectionEnd });
    if (!pos || !cursor.page.text.slice(pos.start, pos.end).trim()) {
      warn(true);
      el.focus();
      return;
    }
    save({ page: cursor.page.id, start: pos.start, end: pos.end, method: "manual" });
  }
  return (
    <section className={css.highlight} data-lc-selection="">
      <label>
        {c.ed.kinds[cursor.page.kind]} · {c.manual}
        <textarea
          readOnly
          rows={7}
          data-lc-area=""
          ref={input}
          value={map.text}
          dir="auto"
          spellCheck={false}
          onKeyDown={(ev) => {
            if (ev.key === "Escape") {
              ev.preventDefault();
              back();
              return;
            }
            if (ev.altKey || ev.ctrlKey || ev.metaKey || !["ArrowLeft", "ArrowRight"].includes(ev.key))
              return;
            ev.preventDefault();
            const el = ev.currentTarget;
            const [start, end, dir] = arrowRange(
              el.value,
              el.selectionStart,
              el.selectionEnd,
              el.selectionDirection === "backward",
              ev.key === "ArrowLeft",
              ev.shiftKey,
            );
            el.setSelectionRange(start, end, dir);
          }}
        />
      </label>
      {invalid && <small role="alert">{c.editError}</small>}
      <div className={css.line}>
        <button type="button" className="cc-button" data-lc-back="" onClick={back}>
          {c.back}
        </button>
        <button type="button" className="cc-primary" data-lc-edit="" onClick={mark}>
          {c.edit}
        </button>
      </div>
    </section>
  );
}
export function Evidence({
  c,
  s,
  sources,
  changed,
  edit,
  recheck,
}: {
  c: Labels;
  s: Spot;
  sources: Source[];
  changed: boolean;
  edit: (s: Spot) => void;
  recheck: (key: string) => void;
}) {
  return (
    <details className={css.panel} data-lc-proof="">
      <summary>{c.verify}</summary>
      <div className={css.stack}>
        <small>{c.reserved}</small>
        {changed && <strong>{c.change}</strong>}
        <label>
          {c.f.direct}
          <select
            data-lc-source=""
            value={s.source ?? ""}
            onChange={(e) =>
              edit({
                ...s,
                source: e.target.value,
                checked: { ...s.checked, source: false, explanation: false },
                action: undefined,
              })
            }
          >
            <option value="">{c.unknown}</option>
            <option value="manual-source">
              {c.f.t(
                "单独查验的原件",
                "Separately verified source",
                "另行查驗的原件",
                "별도 확인한 원본",
                "別途確認した原本",
              )}
            </option>
            {sources.map((src, i) => (
              <option key={src.id} value={src.id}>
                #{i + 1} · {src.label}
              </option>
            ))}
          </select>
        </label>
        {s.source && (
          <button type="button" className="cc-link" data-lc-recheck="" onClick={() => recheck(s.source!)}>
            {c.replace}
          </button>
        )}
        {proofKeys.map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              data-lc-check={k}
              disabled={k === "source" && (!s.source || changed)}
              checked={!!s.checked?.[k]}
              onChange={(e) => edit({ ...s, checked: { ...s.checked, [k]: e.target.checked } })}
            />{" "}
            {c[k]}
          </label>
        ))}
        <label>
          {c.action}
          <select
            data-lc-action=""
            value={s.action ?? ""}
            onChange={(e) => edit({ ...s, action: (e.target.value as Action) || undefined })}
          >
            <option value="">{c.unknown}</option>
            {(["none", "claim", "proposal", "executed"] as const).map((a) => (
              <option key={a} value={a}>
                {c[a]}
              </option>
            ))}
          </select>
        </label>
        {s.checked?.row && !s.checked.explanation && <strong role="status">{c.stale}</strong>}
      </div>
    </details>
  );
}
export function Reasons({ item, c }: { item: LocateItem; c: Labels }) {
  return (
    <>
      {!!item.matched.length && (
        <small>
          {c.match} · {item.matched.map((k) => c[k]).join(" · ")}
        </small>
      )}
      {!!item.conflicts.length && (
        <strong>
          {c.conflict} · {item.conflicts.map((k) => c[k]).join(" · ")}
        </strong>
      )}
    </>
  );
}
