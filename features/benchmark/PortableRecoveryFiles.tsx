"use client";
import { useEffect, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { saveLocal } from "./PortableQueue";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { MaterialFile } from "./portable-intake";
import {
  contextFields,
  compareRecoveryContext,
  manifestLimit,
  recoveryManifest,
  matchRecoveryFiles,
  readRecoveryManifest,
  recoveryInspection,
  type RecoveryContext,
  type RecoveryInput,
  type RecoveryState,
} from "./portable-recovery-files";
import { recoveryFilesText } from "./portable-recovery-files-text";
import css from "./PortableReview.module.css";

const action = "analysis-action";
type Props = RecoveryInput & { files?: MaterialFile[] };
type Snapshot = { state?: RecoveryState; review?: Awaited<ReturnType<typeof recoveryInspection>> };
export function PortableRecoveryFiles({ files, ...input }: Props) {
  const c = recoveryFilesText(useInterfaceText());
  const [context, setContext] = useState<RecoveryContext>({});
  const [preview, setPreview] = useState<{ files: MaterialFile[]; raw: string }>();
  const [current, setCurrent] = useState<Snapshot>({});
  const [prior, setPrior] = useState<{ snapshot: Snapshot; target: HTMLButtonElement | null }>();
  const [comparison, setComparison] = useState<Awaited<ReturnType<typeof compareRecoveryContext>>>();
  const [status, setStatus] = useState<"invalid" | "busy" | "failed" | "done">();
  const menu = useRef<HTMLButtonElement>(null),
    add = useRef<HTMLButtonElement>(null);
  const ticket = useRef<HTMLInputElement>(null),
    candidates = useRef<HTMLInputElement>(null);
  const generation = useRef(0),
    focusTarget = useRef<HTMLElement | null>(null);
  const focus = useFocusAfterAction(focusTarget);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  const { state, review } = current;
  const busy = status === "busy";
  async function run<T>(read: (still: () => boolean) => Promise<T>, apply: (data: T) => void) {
    const key = ++generation.current;
    const still = () => key === generation.current;
    setStatus("busy");
    try {
      const data = await read(still);
      if (still()) {
        apply(data);
        setStatus(undefined);
      }
    } catch {
      if (still()) setStatus("invalid");
    }
  }
  function restore(next: RecoveryState, target: HTMLButtonElement | null) {
    setPrior({ snapshot: current, target });
    setCurrent({ state: next });
    setComparison(undefined);
  }
  function reset(undo = false) {
    generation.current++;
    const back = undo && prior;
    setCurrent(back ? back.snapshot : {});
    setPrior(undefined);
    setComparison(undefined);
    setStatus(undefined);
    if (!back) {
      setContext({});
      setPreview(undefined);
    }
    focusTarget.current = back && back.target ? back.target : menu.current;
    focus();
  }
  return (
    <details className={css.panel} data-recovery-files="">
      <summary>{c.title}</summary>
      <p>{c.info}</p>
      <details>
        <summary>{c.context}</summary>
        <p className={css.note}>{c.warning}</p>
        <div className={css.sourceGrid}>
          {contextFields.map((field) => (
            <label key={field}>
              {c.field[field]}
              <input
                type="text"
                maxLength={128}
                autoComplete="off"
                spellCheck={false}
                style={{
                  width: "100%",
                  minWidth: 0,
                  minHeight: 44,
                  border: "1px solid var(--control)",
                  background: "var(--paper)",
                  color: "var(--ink)",
                  borderRadius: "var(--radius-small)",
                  padding: "6px 8px",
                  font: "inherit",
                }}
                data-recovery-context={field}
                value={context[field] ?? ""}
                onChange={(e) => {
                  generation.current++;
                  setContext({ ...context, [field]: e.target.value });
                  setComparison(undefined);
                  setPreview(undefined);
                  setStatus(undefined);
                }}
              />
            </label>
          ))}
        </div>
      </details>
      <div className={css.actions}>
        {files?.length ? (
          <button
            type="button"
            className={action}
            data-recovery-preview=""
            aria-expanded={preview?.files === files}
            onClick={() =>
              preview?.files === files
                ? setPreview(undefined)
                : void run(
                    () => recoveryManifest(input, files, context),
                    (raw) => setPreview({ files, raw }),
                  )
            }
          >
            {c.preview}
          </button>
        ) : null}
        <input
          hidden
          ref={ticket}
          data-recovery-ticket=""
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (file)
              void run(
                async () => {
                  if (file.size > manifestLimit) throw Error("size");
                  return readRecoveryManifest(
                    input,
                    new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
                  );
                },
                (result) => restore(result, menu.current),
              );
          }}
        />
        <button
          type="button"
          className={action}
          ref={menu}
          data-recovery-open=""
          onClick={() => ticket.current?.click()}
        >
          {c.open}
        </button>
      </div>
      {preview && preview.files === files && (
        <div className={css.card}>
          <p>{c.warning}</p>
          <pre dir="ltr" data-recovery-content="">
            {preview.raw}
          </pre>
          <button
            type="button"
            className={action}
            disabled={busy}
            data-recovery-save=""
            onClick={() => {
              try {
                saveLocal(preview.raw, "recovery-files.json");
                setStatus("done");
              } catch {
                setStatus("failed");
              }
            }}
          >
            {c.save}
          </button>
        </div>
      )}
      {status && <p role={status === "invalid" || status === "failed" ? "alert" : "status"}>{c[status]}</p>}
      <div aria-live="polite" aria-busy={busy}>
        {state && (
          <div className={css.card}>
            <strong>
              {input.side} · {state.files.filter(Boolean).length} / {state.files.length}
            </strong>
            {state.manifest.parts.map((part, i) => (
              <p key={i} data-recovery-part={state.files[i] ? "ready" : "missing"}>
                #{i + 1} · {c.purpose[part.purpose]} · {state.files[i] ? c.ready : c.missing} ·{" "}
                <code>{part.hash.slice(0, 12)}</code>
              </p>
            ))}
            {!!state.skipped && (
              <p>
                {c.skipped} · {state.skipped}
              </p>
            )}
            <input
              hidden
              multiple
              ref={candidates}
              type="file"
              data-recovery-candidates=""
              onChange={(e) => {
                const files = Array.from(e.currentTarget.files ?? []);
                e.currentTarget.value = "";
                if (files.length)
                  void run(
                    (still) => matchRecoveryFiles(state, files, still),
                    (result) => {
                      if (result) restore(result, add.current);
                    },
                  );
              }}
            />
            <div className={css.actions}>
              <button
                type="button"
                className={action}
                data-recovery-add=""
                ref={add}
                onClick={() => candidates.current?.click()}
              >
                {c.select}
              </button>
              <button
                type="button"
                className={action}
                data-recovery-compare=""
                onClick={() => void run(() => compareRecoveryContext(state.manifest, context), setComparison)}
              >
                {c.compare}
              </button>
              <button
                type="button"
                className={action}
                data-recovery-inspect=""
                disabled={!state.files.some(Boolean)}
                onClick={() =>
                  void run(
                    (still) => recoveryInspection(input, state, still),
                    (review) => setCurrent({ state, review }),
                  )
                }
              >
                {c.inspect}
              </button>
            </div>
            {comparison && (
              <>
                <p>{c.warning}</p>
                {comparison.map(({ field, state }) => (
                  <div key={field} data-recovery-result={state}>
                    {c.field[field]} · {c[state]}
                  </div>
                ))}
              </>
            )}
            {review && (
              <p data-recovery-reviewed="">
                {c.paired} · {review.paired} · {c.uncertain} · {review.inspect} · {c.missing} · {review.missing}
              </p>
            )}
          </div>
        )}
      </div>
      <div className={css.actions}>
        {prior && (
          <button type="button" className={action} data-recovery-undo="" onClick={() => reset(true)}>
            {c.undo}
          </button>
        )}
        {(state || preview || busy || status || Object.keys(context).length > 0) && (
          <button type="button" className={action} data-recovery-clear="" onClick={() => reset()}>
            {c.clear}
          </button>
        )}
      </div>
    </details>
  );
}
