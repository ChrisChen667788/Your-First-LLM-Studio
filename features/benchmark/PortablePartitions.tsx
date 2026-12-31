"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { displayLocalPath } from "./personal-json-document";
import { saveLocal } from "./PortableQueue";
import {
  partitionCopy,
  PartitionError,
  planPartitions,
  readPartitionFiles,
  type Partition,
  type RequestGroup,
} from "./portable-partitions";
import { compareConstraints, ConstraintError, type RequestExample } from "./portable-partitions-constraints";
import { partitionText } from "./portable-partitions-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Copy = ReturnType<typeof partitionText>;
const action = "analysis-action";
function Fault({ error, c }: { error: PartitionError; c: Copy }) {
  const pos = error.location;
  return (
    <div data-partitions-error={error.code} role="alert">
      {c.error[error.code]}
      {pos && (
        <p>
          #{pos.file} · L{pos.line} · {c.offset} [{pos.start}, {pos.end})
        </p>
      )}
    </div>
  );
}
function SavePart({ part, number, c }: { part: Partition; number: number; c: Copy }) {
  const [selected, pick] = useState(() => new Set(part.groups.map((group) => group.id)));
  const [confirmed, consent] = useState(false),
    [status, tell] = useState<"done" | "failed">();
  const preview = partitionCopy(part, selected);
  function save() {
    if (!confirmed || !preview.text) return;
    try {
      saveLocal(preview.text, "requests-" + number + ".jsonl");
      tell("done");
    } catch {
      tell("failed");
    }
    consent(false);
  }
  return (
    <>
      <div className={css.matches}>
        {part.groups.map((g) => (
          <label key={g.id} className={css.confirm}>
            <input
              type="checkbox"
              data-partitions-group=""
              checked={selected.has(g.id)}
              onChange={(e) => {
                const next = new Set(selected);
                if (e.target.checked) next.add(g.id);
                else next.delete(g.id);
                pick(next);
                consent(false);
                tell(undefined);
              }}
            />
            <bdi>{g.id}</bdi> · {c.lines} {g.rows.length}{" "}
            {g.copies > 0 && (
              <>
                · {c.copy} {g.copies}
              </>
            )}
          </label>
        ))}
      </div>
      <p className={css.note}>{c.privacy}</p>
      <div data-partitions-fields="">
        {c.group} {selected.size} · {c.lines} {preview.rows}
        <pre dir="auto">{preview.fields.map(displayLocalPath).join(" · ")}</pre>
      </div>
      {preview.blocked && <p role="alert">{c.blocked}</p>}
      <label className={css.confirm}>
        <input
          type="checkbox"
          data-partitions-consent=""
          checked={confirmed}
          disabled={!preview.text}
          onChange={(e) => {
            consent(e.target.checked);
            tell(undefined);
          }}
        />
        {c.consent}
      </label>
      <button
        type="button"
        className={action}
        data-partitions-save=""
        disabled={!preview.text || !confirmed}
        onClick={save}
      >
        {c.save}
      </button>
      <span role="status">{status && c[status]}</span>
    </>
  );
}

function Parts({ groups, c }: { groups: RequestGroup[]; c: Copy }) {
  const [cap, setCap] = useState(128),
    [kb, setKb] = useState(256),
    [index, choose] = useState(0);
  const result = useMemo(() => {
    try {
      return planPartitions(groups, cap, kb * 1024);
    } catch (e) {
      return e instanceof PartitionError ? e : new PartitionError("size");
    }
  }, [groups, cap, kb]);
  return (
    <div data-partitions-report="">
      <div className={css.scores}>
        <label>
          {c.cap}
          <select
            value={cap}
            data-partitions-lines=""
            onChange={(e) => {
              choose(0);
              setCap(Number(e.target.value));
            }}
          >
            {[8, 16, 32, 64, 128].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          {c.bytes}
          <select
            value={kb}
            data-partitions-size=""
            onChange={(e) => {
              choose(0);
              setKb(Number(e.target.value));
            }}
          >
            {[16, 32, 64, 128, 256].map((n) => (
              <option key={n} value={n}>
                {n} KiB
              </option>
            ))}
          </select>
        </label>
      </div>
      {result instanceof PartitionError ? (
        <Fault c={c} error={result} />
      ) : (
        <>
          <label>
            {c.part}
            <select value={index} data-partitions-part="" onChange={(e) => choose(Number(e.target.value))}>
              {result.map((part, i) => (
                <option value={i} key={i}>
                  {i + 1} / {result.length} · {c.lines} {part.rows} · {part.bytes} B
                </option>
              ))}
            </select>
          </label>
          <SavePart key={cap + "-" + kb + "-" + index} part={result[index]} number={index + 1} c={c} />
        </>
      )}
    </div>
  );
}

function Split({ c }: { c: Copy }) {
  const seq = useRef(0),
    input = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    button = useRef<HTMLButtonElement>(null);
  const focus = useFocusAfterAction(notice),
    back = useFocusAfterAction(button);
  const [result, setResult] = useState<PartitionError | RequestGroup[]>(),
    [busy, wait] = useState(false),
    [revision, revise] = useState(0);
  useLayoutEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  async function read(files: File[]) {
    const token = ++seq.current;
    const current = () => token === seq.current;
    revise(token);
    wait(true);
    setResult(undefined);
    try {
      const data = await readPartitionFiles(files, current);
      if (current() && data) setResult(data);
    } catch (e) {
      if (current()) setResult(e instanceof PartitionError ? e : new PartitionError("read"));
    } finally {
      if (current()) {
        wait(false);
        focus();
      }
    }
  }
  return (
    <>
      <p>
        {c.intro} {c.discard}
      </p>
      <div className={css.actions}>
        <input
          ref={input}
          type="file"
          hidden
          accept=".jsonl,.ndjson"
          multiple
          data-partitions-file=""
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void read(files);
          }}
        />
        <button type="button" ref={button} className={action} onClick={() => input.current?.click()}>
          {c.files}
        </button>
        {(busy || result) && (
          <button
            type="button"
            className={action}
            data-partitions-reset=""
            onClick={() => {
              seq.current++;
              setResult(undefined);
              wait(false);
              back();
            }}
          >
            {busy ? c.cancel : c.clear}
          </button>
        )}
      </div>
      <div ref={notice} tabIndex={-1} aria-busy={busy}>
        {result instanceof PartitionError ? (
          <Fault c={c} error={result} />
        ) : (
          result && <Parts key={revision} groups={result} c={c} />
        )}
      </div>
    </>
  );
}

type Report = ReturnType<typeof compareConstraints>;
function Comparison({ report, c }: { report: Report; c: Copy }) {
  return (
    <div data-constraints-report="" data-conclusion={report.diagnosis}>
      <p className={css.note}>{c.diagnosis[report.diagnosis]}</p>
      <div className={css.scores}>
        {(["A", "B"] as const).map((side) => (
          <div key={side} className={css.tile}>
            <strong>{side}</strong>
            {(["kind", "thinking", "channel", "output"] as const).map((metric) => (
              <div key={metric}>
                {c[metric]} · {c.names[report[side][metric]]}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div>
        {c.change} · <code>{report.constraintPaths.map(displayLocalPath).join(" · ") || "—"}</code>
      </div>
      {!!report.otherPaths.length && (
        <div>
          {c.other} · <code>{report.otherPaths.map(displayLocalPath).join(" · ")}</code>
        </div>
      )}
      {report.order && <p>{c.order}</p>}
      {report.outputOrder && <p>{c.outputOrder}</p>}
      {report.differences ? (
        <details>
          <summary>
            {c.values} · {report.differences.length}
          </summary>
          <div className={css.matches}>
            {report.differences.map((d, i) => (
              <div className={css.tile} key={i}>
                <code>{displayLocalPath(d.path)}</code>
                <div>
                  A · {d.kindA ?? "—"} <code dir="auto">{d.a}</code>
                </div>
                <div>
                  B · {d.kindB ?? "—"} <code dir="auto">{d.b}</code>
                </div>
              </div>
            ))}
          </div>
        </details>
      ) : (
        <p>{c.noData}</p>
      )}
    </div>
  );
}
const empty: RequestExample = { request: "", reply: "" };
const example = {
  request: '{"model":"m","prompt":"Q","format":"json"}',
  reply: '{"status":"complete","output":{"count":1}}',
};
function Constraints({ c }: { c: Copy }) {
  const [data, change] = useState({ A: empty, B: empty }),
    [result, show] = useState<Report | ConstraintError>();
  const notice = useRef<HTMLDivElement>(null),
    focus = useFocusAfterAction(notice);
  const start = useRef<HTMLTextAreaElement>(null),
    back = useFocusAfterAction(start);
  function compare() {
    try {
      show(compareConstraints(data.A, data.B));
      focus();
    } catch (e) {
      const problem = e instanceof ConstraintError ? e : new ConstraintError("A", "request");
      show(problem);
      focus();
    }
  }
  return (
    <>
      <p>
        {c.hint} {c.discard}
      </p>
      {(["A", "B"] as const).map((side) => (
        <div className={css.scores} key={side}>
          {(["request", "reply"] as const).map((k) => (
            <label className={css.paste} key={k}>
              {side} · {c[k]} JSON
              <textarea
                ref={side === "A" && k === "request" ? start : undefined}
                data-constraints-request={k === "request" ? side : undefined}
                data-constraints-reply={k === "reply" ? side : undefined}
                aria-invalid={result instanceof ConstraintError && result.side === side && result.field === k}
                rows={3}
                dir="auto"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                autoComplete="off"
                value={data[side][k]}
                placeholder={example[k]}
                onChange={(e) => {
                  show(undefined);
                  change({ ...data, [side]: { ...data[side], [k]: e.target.value } });
                }}
              />
            </label>
          ))}
        </div>
      ))}
      <div className={css.actions}>
        <button type="button" className={action} data-constraints-compare="" onClick={compare}>
          {c.run}
        </button>
        <button
          type="button"
          className={action}
          onClick={() => {
            change({ A: empty, B: empty });
            show(undefined);
            back();
          }}
        >
          {c.clear}
        </button>
      </div>
      <div ref={notice} tabIndex={-1}>
        {result instanceof ConstraintError ? (
          <div role="alert">
            {result.side} · {c[result.field]} · {c.invalid}
          </div>
        ) : (
          result && <Comparison report={result} c={c} />
        )}
      </div>
    </>
  );
}

export function PortablePartitions() {
  const c = partitionText(useInterfaceText());
  const [split, showSplit] = useState(false),
    [compare, showCompare] = useState(false);
  return (
    <>
      <details
        className={css.panel}
        data-partitions=""
        onToggle={(e) => {
          if (e.target === e.currentTarget) showSplit(e.currentTarget.open);
        }}
      >
        <summary>{c.split}</summary>
        {split && <Split c={c} />}
      </details>
      <details
        className={css.panel}
        data-constraints=""
        onToggle={(e) => {
          if (e.target === e.currentTarget) showCompare(e.currentTarget.open);
        }}
      >
        <summary>{c.compare}</summary>
        {compare && <Constraints c={c} />}
      </details>
    </>
  );
}
