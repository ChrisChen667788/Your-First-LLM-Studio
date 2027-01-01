"use client";
import { useLayoutEffect, useRef, useState } from "react";
import type { MediaEvidence, Side } from "./basis-types";
import {
  blankAttachment,
  compareMedia,
  complete,
  localRaster,
  modes,
  slotLimit,
  transforms,
  type Attachment,
} from "./basis-media";
import { mediaWords } from "./basis-media-copy";
import css from "./Continuation.module.css";
import ui from "./BasisMedia.module.css";

type Props = {
  locale: string;
  left: string[];
  right: string[];
  value: MediaEvidence | undefined;
  onChange: (v: MediaEvidence | undefined) => void;
};
type Words = ReturnType<typeof mediaWords>;
type Slots = Record<Side, Attachment[]>;

function AttachmentPanel({
  code,
  c,
  x,
  set,
  title,
}: {
  code: string;
  c: Words;
  x: Attachment;
  set: (v: Attachment) => void;
  title: string;
}) {
  const ticket = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const [state, report] = useState<"empty" | "busy" | "ready" | "invalid">("empty");
  const [size, dimensions] = useState("");
  useLayoutEffect(() => {
    const token = ticket;
    const canvas = picture.current;
    return () => {
      token.current++;
      if (canvas) canvas.width = 0;
    };
  }, []);
  function clear() {
    ticket.current++;
    if (picture.current) picture.current.width = 0;
    report("empty");
    dimensions("");
    set(blankAttachment());
  }
  async function select(f: File) {
    clear();
    const n = ticket.current;
    report("busy");
    try {
      const { hash, blob, width, height } = await localRaster(f);
      if (n !== ticket.current) return;
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = picture.current;
        if (!canvas || n !== ticket.current) return;
        const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw Error("canvas");
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        dimensions(width + " × " + height);
        report("ready");
        set({ ...blankAttachment(), hash });
      } finally {
        bitmap.close();
      }
    } catch {
      if (n === ticket.current) report("invalid");
    }
  }
  function update(patch: Partial<Attachment>) {
    set({ ...x, ...patch, approved: false });
  }
  const formReady = state === "ready" && x.hash;
  return (
    <fieldset className={ui.item}>
      <legend>{title}</legend>
      <label>
        {c.image}
        <input
          ref={file}
          data-bm-file={code}
          type="file"
          accept="image/png,image/jpeg"
          onChange={(e) => {
            const chosen = e.target.files?.item(0);
            e.target.value = "";
            if (chosen) void select(chosen);
          }}
        />
      </label>
      {state === "busy" && <small role="status">{c.progress}</small>}
      {state === "invalid" && <small role="alert">{c.bad}</small>}
      <canvas
        hidden={!formReady}
        ref={picture}
        role="img"
        aria-label={title + " · " + c.image + " " + size}
      />
      {state !== "empty" && (
        <div className={css.row}>
          <small>{size}</small>
          <button
            type="button"
            data-bm-clear={code}
            className="cc-link"
            onClick={() => {
              clear();
              file.current?.focus();
            }}
          >
            {c.clear}
          </button>
        </div>
      )}
      {formReady && (
        <>
          <label>
            {c.format}
            <select
              data-bm-mode={code}
              value={x.mode}
              onChange={(e) => update({ mode: e.target.value as Attachment["mode"], text: "", actual: "" })}
            >
              <option value="">{c.state.unknown}</option>
              {modes.map((k) => (
                <option key={k} value={k}>
                  {c.modes[k]}
                </option>
              ))}
            </select>
          </label>
          {(x.mode === "ocr" || x.mode === "manual") && (
            <>
              <label>
                {c.transcript}
                <textarea
                  data-bm-text={code}
                  value={x.text}
                  dir="auto"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={4096}
                  rows={2}
                  onChange={(e) => update({ text: e.target.value })}
                />
              </label>
              <label>
                {c.actual}
                <textarea
                  data-bm-input={code}
                  value={x.actual}
                  dir="auto"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={4096}
                  rows={2}
                  onChange={(e) => update({ actual: e.target.value })}
                />
              </label>
            </>
          )}
          <label>
            {c.transform}
            <select
              data-bm-transform={code}
              value={x.transform}
              onChange={(e) =>
                update({ transform: e.target.value as Attachment["transform"], details: "", field: "" })
              }
            >
              <option value="">{c.state.unknown}</option>
              {transforms.map((k) => (
                <option key={k} value={k}>
                  {c.transforms[k]}
                </option>
              ))}
            </select>
          </label>
          {!!x.transform && x.transform !== "original" && (
            <label>
              {c.detail}
              <input
                data-bm-details={code}
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={128}
                dir="auto"
                value={x.details}
                onChange={(e) => update({ details: e.target.value })}
              />
            </label>
          )}
          <label>
            {c.scope}
            <select
              data-bm-field={code}
              value={x.field}
              onChange={(e) => update({ field: e.target.value as Attachment["field"] })}
            >
              <option value="">{c.state.unknown}</option>
              <option value="inside">{c.inside}</option>
              <option value="outside">{c.outside}</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              data-bm-confirm={code}
              checked={x.approved}
              disabled={!complete(x)}
              onChange={(e) => set({ ...x, approved: e.target.checked })}
            />
            {c.confirm}
          </label>
        </>
      )}
    </fieldset>
  );
}

const sides = ["a", "b"] as const;
function ComparePanel({ left, right, locale, value, onChange }: Props) {
  const c = mediaWords(locale);
  const slotsFor = (v: string[]) => Array.from({ length: Math.min(v.length, slotLimit) }, blankAttachment);
  const [slots, show] = useState<Slots>(() => ({ a: slotsFor(left), b: slotsFor(right) }));
  const latest = useRef(slots);
  const emit = useRef(onChange);
  useLayoutEffect(() => {
    emit.current = onChange;
  }, [onChange]);
  const { rows, evidence, overflow } = compareMedia(slots.a, slots.b, left, right);
  function change(side: Side, index: number, x?: Attachment) {
    // Two image decodes can complete in the same frame.
    const list = latest.current[side].slice();
    if (x) list[index] = x;
    else list.pop();
    const next = { ...latest.current, [side]: list };
    latest.current = next;
    show(next);
    const outcome = compareMedia(next.a, next.b, left, right);
    emit.current(outcome.rows.length ? outcome.evidence : undefined);
  }
  const status = value ?? evidence;
  return (
    <details data-basis-media="" className={css.box + " " + ui.panel}>
      <summary>
        {c.title}
        {rows.length ? " · " + c.state[status.state] : ""}
      </summary>
      <small>{c.intro}</small>
      {overflow ? (
        <small role="alert">{c.overflow}</small>
      ) : (
        <>
          <div className={css.columns}>
            {sides.map((side) => (
              <div key={side} className={css.row}>
                <button
                  type="button"
                  data-bm-add={side}
                  className="cc-button"
                  disabled={slots[side].length === slotLimit}
                  onClick={() => change(side, slots[side].length, blankAttachment())}
                >
                  {c[side]} · {c.add}
                </button>
                {slots[side].length > (side === "a" ? left : right).length && (
                  <button
                    type="button"
                    data-bm-remove={side}
                    className="cc-link"
                    onClick={() => change(side, slots[side].length - 1)}
                  >
                    {c[side]} · {c.remove}
                  </button>
                )}
              </div>
            ))}
          </div>
          {rows.map(({ position, state, moved, alias }, i) => (
            <section key={position} className={css.study}>
              <strong>
                #{position} · {c.state[state]}
              </strong>
              {moved && <small>{c.moved}</small>}
              {alias && <small>{c.conflict}</small>}
              <div className={css.columns}>
                {sides.map((side) =>
                  slots[side][i] ? (
                    <AttachmentPanel
                      key={side}
                      c={c}
                      code={side + "-" + position}
                      title={c[side] + " · #" + position}
                      x={slots[side][i]}
                      set={(v) => change(side, i, v)}
                    />
                  ) : (
                    <small key={side}>
                      {c[side]} · {c.state.unknown}
                    </small>
                  ),
                )}
              </div>
            </section>
          ))}
        </>
      )}
      {rows.length > 0 && (
        <div role="status" data-bm-result={status.state}>
          <b>{c.state[status.state]}</b>
          {status.state === "unknown" && <small>{c.unsupported}</small>}
          {!!status.affected.length && (
            <small>
              {c.check} · {status.affected.map((x) => "#" + x).join(", ")}
            </small>
          )}
        </div>
      )}
    </details>
  );
}

export default function BasisMedia(props: Props) {
  return <ComparePanel key={JSON.stringify([props.left, props.right])} {...props} />;
}
