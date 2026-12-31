"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { sourceText } from "./portable-sources-text";
import { intakeText } from "./portable-intake-text";
import {
  describeFile,
  recommend,
  detectionBytes,
  fileCounts,
  type Description,
  type Route,
  type delta,
} from "./portable-sources";
import { limits, type MaterialFile, type PairRow } from "./portable-intake";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";
const action = "analysis-action";

function FileInfo({
  index,
  details,
  counts,
}: {
  index: number;
  details: Description;
  counts?: { ok: number; bad: number };
}) {
  const c = sourceText(useInterfaceText());
  const list = (lines: number[]) =>
    lines
      .slice(0, 8)
      .map((n) => "L" + n)
      .join(" · ") + (lines.length > 8 ? " …" : "");
  return (
    <>
      <div className={css.title}>
        <strong>
          {c.source} {index}
        </strong>
        <span>{c[details.kind]}</span>
      </div>
      {details.questions + details.answers > 0 && (
        <p>
          {c.ask} {details.questions} · {c.answer} {details.answers}
        </p>
      )}
      {counts && (
        <p>
          {c.ok} {counts.ok} · {c.bad} {counts.bad}
        </p>
      )}
      {details.other && <p className={css.note}>{counts ? c.isolated : c.foreign}</p>}
      {!!details.missing.length && (
        <p data-source-missing="">
          {c.missing} · {list(details.missing)}
        </p>
      )}
      {!!details.bad.length && (
        <p>
          {c.bad} · {list(details.bad)}
        </p>
      )}
    </>
  );
}

export function DetectMaterial({
  batch,
  onChoose,
}: {
  batch: string;
  onChoose: (route: Route, files: File[]) => void;
}) {
  const t = useInterfaceText(),
    c = sourceText(t),
    a = intakeText(t);
  const file = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    seq = useRef(0);
  const focus = useFocusAfterAction(notice);
  const [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [state, show] = useState<{ files: File[]; list: Description[] }>();
  useEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  async function read(files: File[]) {
    const job = ++seq.current;
    show(undefined);
    fail("");
    wait(true);
    try {
      if (files.length > limits.files) {
        fail(a.tooMany);
        return;
      }
      const list: Description[] = [];
      for (const f of files) {
        if (f.size > detectionBytes) {
          fail(a.limits);
          return;
        }
        const data = await f.arrayBuffer();
        if (job !== seq.current) return;
        const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
        // More than 128 lines is allowed in a single exported conversation or report.
        if (text.split(/\r\n?|\n/, limits.lines + 2).length > limits.lines + 1) {
          try {
            const value = JSON.parse(text);
            if (!value || Array.isArray(value) || typeof value !== "object") throw Error("rows");
          } catch {
            fail(a.limits);
            return;
          }
        }
        list.push(describeFile(text, batch));
      }
      show({ files, list });
    } catch {
      if (job === seq.current) fail(a.invalid);
    } finally {
      if (job === seq.current) {
        wait(false);
        focus();
      }
    }
  }
  const modes = state ? recommend(state.list) : [];
  return (
    <div data-source-detect="">
      <p>{c.start}</p>
      <input
        ref={file}
        hidden
        type="file"
        multiple
        data-detect-file=""
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (files.length) void read(files);
        }}
      />
      <button
        type="button"
        className={action + " " + css.drop}
        onClick={() => file.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length) void read(Array.from(e.dataTransfer.files));
        }}
      >
        {a.drop}
      </button>
      <div ref={notice} tabIndex={-1} role="status" data-detect-status="">
        {busy ? a.working : error || (state ? (modes.length ? c.options : c.broken) : "")}
      </div>
      {state && (
        <>
          <div className={css.matches}>
            {state.list.map((item, i) => (
              <div className={css.card} key={i}>
                <FileInfo index={i + 1} details={item} />
              </div>
            ))}
          </div>
          <div className={css.sources}>
            {modes.map((mode) => (
              <button
                type="button"
                key={mode}
                data-detect-choice={mode}
                className={action}
                onClick={() => onChoose(mode, state.files)}
              >
                <strong>{a[mode]}</strong>
                <span>{c.why[mode]}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {(busy || state || error) && (
        <button
          type="button"
          className={action}
          data-detect-reset=""
          onClick={() => {
            seq.current++;
            wait(false);
            fail("");
            show(undefined);
            focus();
          }}
        >
          {busy ? a.stop : a.reset}
        </button>
      )}
      <details className={css.panel}>
        <summary>{c.example}</summary>
        <p>{c.ask}</p>
        <pre dir="ltr">{'{"custom_id":"studio-example-only","prompt":"2 + 2?"}'}</pre>
        <p>{c.answer}</p>
        <pre dir="ltr">{'{"custom_id":"studio-example-only","status":"complete","output":"4"}'}</pre>
      </details>
    </div>
  );
}
export function Sources({
  batch,
  files,
  items,
  changes,
  busy,
  onEdit,
}: {
  batch: string;
  files: MaterialFile[];
  items: PairRow[];
  changes?: ReturnType<typeof delta>;
  busy: boolean;
  onEdit: (index: number, file?: File) => void;
}) {
  const c = sourceText(useInterfaceText());
  const input = useRef<HTMLInputElement>(null),
    target = useRef(0);
  const list = useMemo(
    () =>
      files.map((f) => {
        const details = describeFile(f.text, batch);
        return { index: f.index, details, counts: fileCounts(f, items, details) };
      }),
    [files, items, batch],
  );
  return (
    <div data-source-list="">
      <input
        type="file"
        hidden
        ref={input}
        data-source-replacement=""
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) onEdit(target.current, file);
        }}
      />
      <div className={css.sourceGrid}>
        {list.map((info) => (
          <div key={info.index} data-source-index={info.index} className={css.card}>
            <FileInfo {...info} />
            <div className={css.actions}>
              <button
                className={action}
                type="button"
                data-source-replace={info.index}
                disabled={busy}
                aria-label={c.replace + " " + c.source + " " + info.index}
                onClick={() => {
                  target.current = info.index;
                  input.current?.click();
                }}
              >
                {c.replace}
              </button>
              <button
                className={action}
                type="button"
                data-source-remove={info.index}
                disabled={busy}
                aria-label={c.remove + " " + c.source + " " + info.index}
                onClick={() => onEdit(info.index)}
              >
                {c.remove}
              </button>
            </div>
          </div>
        ))}
      </div>
      {changes && (
        <p className={css.note} role="status" data-source-delta="">
          {(["added", "lost", "conflict", "same"] as const).map((k) => c[k] + " " + changes[k]).join(" · ")}
        </p>
      )}
    </div>
  );
}
