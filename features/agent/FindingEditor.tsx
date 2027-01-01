"use client";
import { useLayoutEffect, useRef, useState, useMemo } from "react";
import type { Sheet, Region, Mark } from "./finding-types";
import { arrowRange, correspondence, qualifiers } from "./finding-editor-map";
import {
  addMark,
  addRegion,
  context,
  corrections,
  labelMark,
  markLimit,
  regionLimit,
  remove,
  replaceCopy,
} from "./finding-editor";
import { findingEditorWords, type Words } from "./finding-editor-copy";
import ui from "./FindingEditor.module.css";
type Props = {
  locale: string;
  raw: string;
  value: Sheet;
  onChange: (sheet: Sheet) => void;
  focus?: { id: string; tick: number };
  onBack?: () => void;
};
type Pass = Pick<Props, "raw" | "onChange" | "value"> & { c: Words };
const plain = {
  spellCheck: false,
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "off",
  dir: "auto",
} as const;
function Pick<T extends string>({
  name,
  id,
  label,
  options,
  value,
  onPick,
}: {
  name: string;
  id: string;
  label: string;
  options: Record<T, string>;
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <label>
      {label}
      <select {...{ ["data-fe-" + name]: id }} value={value} onChange={(e) => onPick(e.target.value as T)}>
        {(Object.keys(options) as T[]).map((v) => (
          <option value={v} key={v}>
            {options[v]}
          </option>
        ))}
      </select>
    </label>
  );
}
function lines(raw: string, start: number) {
  return raw.slice(0, start).split(/\r\n?|\n/u).length;
}
function moveCaret(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey || e.defaultPrevented) return;
  if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
  e.preventDefault();
  const el = e.currentTarget;
  const left = (e.key === "ArrowLeft") !== (getComputedStyle(el).direction === "rtl");
  const [start, end, dir] = arrowRange(
    el.value,
    el.selectionStart,
    el.selectionEnd,
    el.selectionDirection === "backward",
    left,
    e.shiftKey,
  );
  el.setSelectionRange(start, end, dir);
}
function range(area: HTMLTextAreaElement) {
  return { start: area.selectionStart, end: area.selectionEnd };
}
function Annotation({
  c,
  raw,
  value: s,
  onChange,
  region: r,
  item: m,
  go,
  drop,
  select,
}: Pass & { region: Region; item: Mark; go: () => void; drop: () => void; select: boolean }) {
  const box = useRef<HTMLDetailsElement>(null);
  useLayoutEffect(() => {
    if (!select || !box.current) return;
    box.current.open = true;
    box.current.querySelector<HTMLSelectElement>("[data-fe-layer]")?.focus();
  }, [select]);
  const selected = context(raw, r, m);
  if (!selected) return null;
  const { before, text, after } = selected;
  const { negative, conditional } = qualifiers(before + text + after);
  function change(p: Parameters<typeof labelMark>[2]) {
    onChange(labelMark(s, m.id, p));
  }
  return (
    <details className={ui.item} ref={box} data-fe-entry={m.id}>
      <summary>
        <bdi>{text.length > 60 ? Array.from(text).slice(0, 58).join("") + "…" : text}</bdi>
        {" · "}
        <small>
          {c.layers[m.layer]} / {c.uses[m.use]}
        </small>
      </summary>
      <div className={ui.inner}>
        <div className={ui.context} dir="auto" data-fe-context={m.id}>
          {before}
          <mark>{text}</mark>
          {after}
        </div>
        <small>{c.context}</small>
        {negative && <strong data-fe-negative={m.id}>{c.negative}</strong>}
        {conditional && <strong data-fe-conditional={m.id}>{c.conditional}</strong>}
        <div className={ui.fields}>
          <Pick
            name="layer"
            id={m.id}
            label={c.layer}
            options={c.layers}
            value={m.layer}
            onPick={(layer) => change({ layer })}
          />
          <Pick
            name="use"
            id={m.id}
            label={c.use}
            options={c.uses}
            value={m.use}
            onPick={(use) => change({ use })}
          />
          <Pick
            name="polarity"
            id={m.id}
            label={c.polarity}
            options={c.meanings}
            value={m.polarity}
            onPick={(polarity) => change({ polarity })}
          />
        </div>
        {m.layer === "model" && m.use === "correction" && m.polarity === "affirm" && (
          <label>
            {c.prior}
            <select
              data-fe-replaces={m.id}
              value={m.replaces ?? ""}
              onChange={(e) => change({ replaces: e.target.value || undefined })}
            >
              <option value="">{c.none}</option>
              {corrections(s, m).map((x) => (
                <option key={x.id} value={x.id}>
                  #{s.marks.indexOf(x) + 1} · {raw.slice(x.start, Math.min(x.end, x.start + 56))}
                </option>
              ))}
            </select>
            <small>{c.correction}</small>
          </label>
        )}
        <div className={ui.flex}>
          <button className="cc-button" type="button" data-fe-go={m.id} onClick={go}>
            {c.go}
          </button>
          <button className="cc-link" type="button" data-fe-delete={m.id} onClick={drop}>
            {c.unmark}
          </button>
        </div>
      </div>
    </details>
  );
}
function Passage({
  c,
  raw,
  value: s,
  onChange,
  region: r,
  drop,
  copy,
  focus,
  onBack,
}: Pass & Pick<Props, "focus" | "onBack"> & { region: Region; drop: () => void; copy?: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [error, warn] = useState("");
  const [newId, setId] = useState("");
  const marks = s.marks.filter((m) => m.region === r.id);
  const original = raw.slice(r.start, r.end);
  const map = useMemo(() => correspondence(original), [original]);
  const target = marks.find((m) => m.id === focus?.id);
  function reveal(m: Mark) {
    const el = area.current;
    const pos = map.highlight({ start: m.start - r.start, end: m.end - r.start });
    if (!el || !pos) return;
    el.focus();
    el.setSelectionRange(pos.start, pos.end);
  }
  const pos = target && map.highlight({ start: target.start - r.start, end: target.end - r.start });
  const tick = focus?.tick,
    start = pos?.start,
    end = pos?.end;
  useLayoutEffect(() => {
    if (start === undefined || end === undefined || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(start, end);
  }, [tick, start, end]);
  function mark() {
    const el = area.current;
    if (!el) return;
    const selected = map.selection(range(el));
    const offset = selected && { start: selected.start + r.start, end: selected.end + r.start };
    const existing = offset && marks.find((m) => m.start === offset.start && m.end === offset.end);
    if (existing) {
      warn("");
      setId(existing.id);
      const details = el.closest("article")?.querySelectorAll<HTMLDetailsElement>("[data-fe-entry]");
      const item = details && Array.from(details).find((d) => d.dataset.feEntry === existing.id);
      if (item) {
        item.open = true;
        item.querySelector<HTMLSelectElement>("[data-fe-layer]")?.focus();
      }
      return;
    }
    const id = crypto.randomUUID();
    const next = offset && addMark(raw, s, r.id, offset, id);
    if (!next) {
      warn(s.marks.length >= markLimit ? c.full : c.markError);
      el.focus();
      return;
    }
    warn("");
    setId(id);
    onChange(next);
  }
  return (
    <article className={ui.panel} data-fe-region={r.id}>
      <label>
        <span className={ui.flex}>
          <strong>{c.kinds[r.kind]}</strong>
          <small>
            {c.line} {lines(raw, r.start)} · #{s.regions.indexOf(r) + 1}
          </small>
        </span>
        <textarea
          rows={Math.min(6, Math.max(2, map.text.split("\n").length))}
          data-fe-area={r.id}
          {...plain}
          ref={area}
          readOnly
          onKeyDown={moveCaret}
          value={map.text}
        />
      </label>
      {copy !== undefined && (
        <div className={ui.context}>
          <small>{c.copied}</small>
          <div dir="auto" data-fe-copy-region={r.id}>
            {copy}
          </div>
        </div>
      )}
      {error && <small role="alert">{error}</small>}
      <div className={ui.flex}>
        {target && onBack && (
          <button type="button" data-fe-back="" className="cc-link" onClick={onBack}>
            {c.back}
          </button>
        )}
        <button type="button" className="cc-button" data-fe-mark={r.id} onClick={mark}>
          {c.mark}
        </button>
        <button type="button" className="cc-link" data-fe-drop={r.id} onClick={drop}>
          {c.drop}
        </button>
      </div>
      {marks.map((m) => (
        <Annotation
          key={m.id}
          item={m}
          raw={raw}
          region={r}
          value={s}
          onChange={onChange}
          c={c}
          select={newId === m.id}
          go={() => reveal(m)}
          drop={() => {
            setId("");
            onChange(remove(s, r.id, m.id));
            area.current?.focus();
          }}
        />
      ))}
    </article>
  );
}
export default function FindingEditor({ locale, raw, value: s, onChange, focus, onBack }: Props) {
  const c = findingEditorWords(locale);
  const [kind, choose] = useState<Region["kind"]>("body");
  const [draft, edit] = useState("");
  const [allow, consent] = useState(false);
  const [error, warn] = useState("");
  const selector = useRef<HTMLDetailsElement>(null);
  const source = useRef<HTMLTextAreaElement>(null);
  const pending = useRef("");
  const root = useRef<HTMLDivElement>(null);
  const map = useMemo(() => correspondence(raw, s.copy), [raw, s.copy]);
  const ok = useMemo(() => correspondence(raw, draft).aligned, [raw, draft]);
  useLayoutEffect(() => {
    if (!pending.current) return;
    const el = Array.from(root.current?.querySelectorAll<HTMLTextAreaElement>("[data-fe-area]") ?? []).find(
      (a) => a.dataset.feArea === pending.current,
    );
    el?.focus();
    pending.current = "";
  }, [s.regions]);
  function load(copy?: string) {
    if (s.regions.length && !allow) return;
    onChange(replaceCopy(s, copy));
    warn("");
    consent(false);
    edit("");
    source.current?.focus();
  }
  function pick() {
    const el = source.current;
    if (!el) return;
    const span = map.selection(range(el));
    const id = crypto.randomUUID();
    const next = span && addRegion(raw, s, span, kind, id);
    if (!next) {
      warn(s.regions.length >= regionLimit ? c.full : span ? c.selection : c.markError);
      el.focus();
      return;
    }
    warn("");
    consent(false);
    pending.current = id;
    if (selector.current) selector.current.open = false;
    onChange(next);
  }
  const ending = raw.trim() ? s.ending : "empty";
  return (
    <div ref={root} className={ui.root} data-fe-editor="">
      <Pick
        name="ending"
        id=""
        label={c.ending}
        options={c.endings}
        value={ending}
        onPick={(v) => onChange({ ...s, ending: raw.trim() ? v : "empty" })}
      />
      {ending !== "unknown" && ending !== "complete" && (
        <small role="status" data-fe-note={ending}>
          {c.notes[ending]}
        </small>
      )}
      {!!raw.trim() && (
        <details open={!s.regions.length} ref={selector} className={ui.item} data-fe-select="">
          <summary>
            {c.select} · {s.regions.length}
          </summary>
          <div className={ui.inner}>
            <small>{c.guide}</small>
            <details data-fe-compare="">
              <summary>{s.copy ? c.changeCopy : c.checkCopy}</summary>
              <div className={ui.inner}>
                <label>
                  {c.copied}
                  <textarea
                    {...plain}
                    data-fe-copy=""
                    value={draft}
                    maxLength={65536}
                    rows={3}
                    onChange={(e) => {
                      edit(e.target.value);
                      consent(false);
                    }}
                  />
                </label>
                {!!draft && (
                  <small role="status" data-fe-match={String(ok)}>
                    {ok ? c.aligned : c.mismatch}
                  </small>
                )}
                {!!s.regions.length && (
                  <label className={ui.check}>
                    <input
                      type="checkbox"
                      data-fe-reset=""
                      checked={allow}
                      onChange={(e) => consent(e.target.checked)}
                    />
                    {c.reset}
                  </label>
                )}
                <div className={ui.flex}>
                  <button
                    type="button"
                    className="cc-button"
                    data-fe-apply=""
                    disabled={!draft || !ok || draft === s.copy || (!!s.regions.length && !allow)}
                    onClick={() => load(draft)}
                  >
                    {c.compare}
                  </button>
                  {s.copy !== undefined && (
                    <button
                      type="button"
                      data-fe-original=""
                      className="cc-link"
                      disabled={!!s.regions.length && !allow}
                      onClick={() => load()}
                    >
                      {c.original}
                    </button>
                  )}
                </div>
              </div>
            </details>
            <label>
              {s.copy === undefined ? c.original : c.copied}
              <textarea
                {...plain}
                readOnly
                onKeyDown={moveCaret}
                data-fe-raw=""
                ref={source}
                rows={6}
                value={map.text}
              />
            </label>
            <Pick name="kind" id="" label={c.kind} value={kind} options={c.kinds} onPick={choose} />
            {error && <small role="alert">{error}</small>}
            <button className="cc-button" data-fe-add="" type="button" onClick={pick}>
              {c.add}
            </button>
          </div>
        </details>
      )}
      {s.regions.map((r) => {
        const position = s.copy === undefined ? undefined : map.highlight(r);
        return (
          <Passage
            key={r.id}
            c={c}
            raw={raw}
            region={r}
            value={s}
            onChange={onChange}
            focus={focus}
            onBack={onBack}
            copy={position && map.text.slice(position.start, position.end)}
            drop={() => {
              onChange(remove(s, r.id));
              consent(false);
              if (selector.current) selector.current.open = true;
              source.current?.focus();
            }}
          />
        );
      })}
    </div>
  );
}
