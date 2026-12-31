"use client";
import { useContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { InitialMaterial, useInitialMaterial } from "./useInitialMaterial";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { durationLimit, durationReport, type DurationReport, type DurationRow } from "./portable-durations";
import { durationText } from "./portable-durations-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import css from "./PortableReview.module.css";

type Props = { rawTexts?: readonly string[] };
type Copy = ReturnType<typeof durationText>;
type Result = DurationReport | "size" | "read";
const example =
  '{"usage":{"input_tokens":90},"timing":{"host":"local","origin":"session1","clock":"monotonic","requestMs":10,"responseMs":50,"estimatedMs":45}}';

function Row({ row, c }: { row: DurationRow; c: Copy }) {
  const points = row.points;
  return (
    <div className={css.card} data-durations-row="">
      <div className={css.title}>
        <strong>
          #{row.file} · L{row.line}
        </strong>
        {row.measured && (
          <span>
            {c.measured} · <b data-durations-total="">{row.measured.ms} ms</b>
          </span>
        )}
        {row.estimateMs !== undefined && (
          <span data-durations-estimate="">
            {c.estimated} · {row.estimateMs} ms
          </span>
        )}
      </div>
      {row.issue && <p>{c.issue[row.issue]}</p>}
      {row.measured && (
        <p>
          {c.source} · {c.basisNames[row.measured.basis]}
        </p>
      )}
      {row.input !== undefined && (
        <p>
          {c.input} · {row.input} ({row.band}){" "}
          {row.matches > 0 && (
            <>
              · {c.matched} × {row.matches}
            </>
          )}
        </p>
      )}
      {row.stages &&
        Object.entries(row.stages).map(([key, v]) => (
          <div key={key}>
            <code>{key}</code> · {v.ms} ms ({v.ns} ns)
          </div>
        ))}
      {row.status && (
        <p className={css.note} data-durations-status={row.status}>
          {c.overlap[row.status]}
        </p>
      )}
      {points && (
        <div data-durations-points="">
          {points.requestMs !== undefined && <div>requestMs · {points.requestMs} ms</div>}
          {points.responseMs !== undefined && <div>responseMs · {points.responseMs} ms</div>}
          {points.created !== undefined && <div>created_at · {points.created} s</div>}
          {points.completed !== undefined && <div>completed_at · {points.completed} s</div>}
        </div>
      )}
    </div>
  );
}
function Report({ report, c }: { report: DurationReport; c: Copy }) {
  return (
    <div data-durations-report="">
      <div className={css.scores}>
        <div className={css.tile}>
          {c.rows}
          <strong>{report.rows.length}</strong>
        </div>
        <div className={css.tile}>
          {c.measured}
          <strong data-durations-measured="">{report.measured}</strong>
        </div>
        <div className={css.tile}>
          {c.estimated}
          <strong data-durations-estimated="">{report.estimated}</strong>
        </div>
        <div className={css.tile}>
          {c.matched}
          <strong data-durations-matched="">{report.paired}</strong>
        </div>
      </div>
      <p>{c.basis}</p>
      {report.coverage ? (
        <p data-durations-coverage="">
          {c.coverage} · {report.coverage.ms} ms ({report.coverage.samples})
        </p>
      ) : (
        <p>{c.unlinked}</p>
      )}
      {report.rows.map((row) => (
        <Row row={row} key={row.file + "-" + row.line} c={c} />
      ))}
    </div>
  );
}

function inspect(texts: readonly string[]): Result {
  try {
    return durationReport(texts);
  } catch {
    return "size";
  }
}

function Sources({ rawTexts, c }: Props & { c: Copy }) {
  const seq = useRef(0),
    chooser = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null),
    choose = useRef<HTMLButtonElement>(null);
  const focus = useFocusAfterAction(notice),
    back = useFocusAfterAction(choose);
  const [own, setOwn] = useState<Result>(),
    [busy, setBusy] = useState(false);
  const attached = useMemo(() => (rawTexts?.length ? inspect(rawTexts) : undefined), [rawTexts]);
  const report = own ?? attached;
  useLayoutEffect(
    () => () => {
      seq.current++;
    },
    [],
  );
  function reset() {
    seq.current++;
    setBusy(false);
    setOwn(undefined);
    back();
  }
  useInitialMaterial((files) => {
    if (!rawTexts) void read(files);
  });
  async function read(files: File[]) {
    const token = ++seq.current;
    setBusy(true);
    setOwn(undefined);
    try {
      if (files.length > durationLimit.files || files.reduce((s, f) => s + f.size, 0) > durationLimit.bytes) {
        setOwn("size");
        return;
      }
      const texts: string[] = [];
      for (const file of files) {
        const data = await file.arrayBuffer();
        if (seq.current !== token) return;
        texts.push(new TextDecoder("utf-8", { fatal: true }).decode(data));
      }
      setOwn(inspect(texts));
    } catch {
      if (token === seq.current) setOwn("read");
    } finally {
      if (token === seq.current) {
        setBusy(false);
        focus();
      }
    }
  }
  return (
    <>
      <p>{c.intro}</p>
      <div className={css.actions}>
        <input
          type="file"
          multiple
          hidden
          ref={chooser}
          data-durations-file=""
          accept=".json,.jsonl,.ndjson"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            if (files.length) void read(files);
          }}
        />
        <button
          type="button"
          ref={choose}
          className="analysis-action"
          data-durations-choose=""
          onClick={() => chooser.current?.click()}
        >
          {c.files}
        </button>
        {(own || busy) && (
          <button type="button" className="analysis-action" data-durations-reset="" onClick={reset}>
            {c.reset}
          </button>
        )}
      </div>
      <details>
        <summary>{c.format}</summary>
        <p>{c.note}</p>
        <pre>{example}</pre>
      </details>
      <div tabIndex={-1} ref={notice} aria-busy={busy}>
        {busy ? (
          <p role="status">{c.reading}</p>
        ) : typeof report === "string" ? (
          <p role="alert" data-durations-error="">
            {c[report]}
          </p>
        ) : (
          report && (
            <>
              <p role="status">
                {own ? c.separate : c.paired} · {c.rows} {report.rows.length}
              </p>
              <Report report={report} c={c} />
            </>
          )
        )}
      </div>
    </>
  );
}

export function PortableDurations({ rawTexts }: Props) {
  const c = durationText(useInterfaceText());
  const seed = useContext(InitialMaterial);
  const [open, expand] = useState(!rawTexts && !!seed);
  // Detach pending reads when a paired file is replaced, including replacements
  // of equal length. A locale update may recreate an array with unchanged text.
  const [source, setSource] = useState({ texts: rawTexts, sequence: 0 });
  if (source.texts?.length !== rawTexts?.length || rawTexts?.some((s, i) => source.texts?.[i] !== s))
    setSource({ texts: rawTexts, sequence: source.sequence + 1 });
  return (
    <details
      className={css.panel}
      data-durations=""
      open={open}
      onToggle={(e) => {
        if (e.currentTarget === e.target) expand(e.currentTarget.open);
      }}
    >
      <summary>{c.title}</summary>
      {open && <Sources key={source.sequence} rawTexts={source.texts} c={c} />}
    </details>
  );
}
