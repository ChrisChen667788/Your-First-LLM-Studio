"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { readExport, type ExportTurn } from "./excerpt-source";
import {
  compareCopies,
  objectChoices,
  selectFields,
  restoreWarehouse,
  rowChoices,
  sameSource,
} from "./excerpt-compare";
import { copyWords, type CopyWords } from "./excerpt-compare-copy";
import css from "./LocateDesk.module.css";
import styles from "./ExcerptDesk.module.css";

type Origin = "copy" | "column" | "fields" | "row";
type Props = {
  locale: string;
  text: string;
  identity?: string;
  sourceKind?: string;
  model?: string;
  evidence?: string;
  onReplace: (next: string, origin: Origin) => void;
};
const pageLimit = 32000;
const visibleLimit = 1048576;
type ChoiceProps = { c: CopyWords; source: string; text: string; local: boolean; apply: Props["onReplace"] };

function Compare({ c, left, right }: { c: CopyWords; left: string; right: string }) {
  const [shown, show] = useState(24);
  const diff = useMemo(() => compareCopies(left, right), [left, right]);
  const a = left.split(/\r\n?|\n/u),
    b = right.split(/\r\n?|\n/u);
  const hints = [
    diff.folded && c.folded,
    diff.lineBreaks && diff.kind !== "newline" && c.newline,
    diff.leftMissingStart && c.source + " · " + c.start,
    diff.leftMissingEnd && c.source + " · " + c.end,
    diff.rightMissingStart && c.copy + " · " + c.start,
    diff.rightMissingEnd && c.copy + " · " + c.end,
  ].filter(Boolean);
  return (
    <div className={css.stack}>
      <strong role="status" data-xc-diff={diff.kind}>
        {[c[diff.kind], ...hints].join(" · ")}
      </strong>
      <details className={css.panel} data-xc-alignment="">
        <summary>
          {c.alignment} · {diff.rows.length}
        </summary>
        <div className={css.list}>
          {diff.rows.slice(0, shown).map(({ left: i, right: j, kind }, n) => (
            <article key={n} className={css.stack}>
              <strong>{c[kind]}</strong>
              <div className={css.columns}>
                <span>
                  {c.source} · {i ?? "—"}
                  <br />
                  <bdi>{i ? a[i - 1] : ""}</bdi>
                </span>
                <span>
                  {c.copy} · {j ?? "—"}
                  <br />
                  <bdi>{j ? b[j - 1] : ""}</bdi>
                </span>
              </div>
            </article>
          ))}
        </div>
        {diff.rows.length > shown && (
          <button type="button" className="cc-button" onClick={() => show(shown + 48)}>
            {c.more}
          </button>
        )}
      </details>
    </div>
  );
}

function Preview({
  c,
  next,
  origin,
  apply,
}: {
  c: CopyWords;
  next: string;
  origin: Origin;
  apply: Props["onReplace"];
}) {
  const [consent, allow] = useState(false);
  if (next.length > pageLimit) return <small role="alert">{c.limit}</small>;
  return (
    <section className={css.highlight}>
      <label>
        {c.preview} · {c[origin]}
        <textarea data-xc-preview="" readOnly spellCheck={false} dir="auto" rows={5} value={next} />
      </label>
      <small>{c.warning}</small>
      <label>
        <input
          type="checkbox"
          data-xc-confirm=""
          checked={consent}
          onChange={(e) => allow(e.target.checked)}
        />{" "}
        {c.approve}
      </label>
      <button
        className="cc-primary"
        type="button"
        data-xc-replace=""
        disabled={!consent}
        onClick={() => apply(next, origin)}
      >
        {c.apply}
      </button>
    </section>
  );
}

function Choice({ c, source, text, local, apply }: ChoiceProps) {
  const [type, mode] = useState<Origin | "">(local ? "fields" : "");
  const [index, select] = useState(-1);
  const [fields, pick] = useState<number[]>([]);
  const json = useMemo(() => objectChoices(source), [source]);
  const table = useMemo(() => (local ? [] : rowChoices(source)), [source, local]);
  const merged = useMemo(
    () => (type === "column" ? restoreWarehouse(text, source, true) : undefined),
    [type, text, source],
  );
  const options: Origin[] = ["copy", "column"];
  if (table.length) options.push("row");
  if (json.length) options.push("fields");
  const next =
    type === "fields"
      ? selectFields(source, index, fields)
      : type === "row"
        ? table[index]?.text
        : type === "column"
          ? merged?.text
          : type === "copy"
            ? source
            : undefined;
  const item = json[index];
  return (
    <div className={css.stack}>
      {!local && (
        <label>
          {c.mode}
          <select
            data-xc-mode=""
            value={type}
            onChange={(e) => {
              mode(e.target.value as Origin | "");
              select(-1);
              pick([]);
            }}
          >
            <option value="">{c.choose}</option>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {c[opt]}
              </option>
            ))}
          </select>
        </label>
      )}
      {type === "column" && !merged && (
        <small role="alert" data-xc-ambiguous="">
          {c.ambiguous}
        </small>
      )}
      {type === "column" && merged && (
        <details className={css.panel}>
          <summary>
            {c.rowNo} · {merged.origin.length}
          </summary>
          {merged.origin.map((r, i) => (
            <div key={i} className={css.quote}>
              #{i + 1} · <bdi>{source.slice(r.start, r.end)}</bdi>
            </div>
          ))}
        </details>
      )}
      {type === "row" && (
        <label>
          {c.rowNo}
          <select data-xc-row="" value={index} onChange={(e) => select(Number(e.target.value))}>
            <option value={-1}>{c.choose}</option>
            {table.map((row, i) => (
              <option key={row.start} value={i}>
                #{row.line} · {source.slice(row.start, Math.min(row.end, row.start + 90))}
              </option>
            ))}
          </select>
        </label>
      )}
      {type === "fields" && (
        <>
          <label>
            {c.object}
            <select
              data-xc-object=""
              value={index}
              onChange={(e) => {
                select(Number(e.target.value));
                pick([]);
              }}
            >
              <option value={-1}>{c.choose}</option>
              {json.map((entry, n) => (
                <option key={entry.start} value={n}>
                  {entry.path}
                </option>
              ))}
            </select>
          </label>
          {item && (
            <>
              <small>{c.identity}</small>
              {item.fields.map((f, n) => (
                <label key={f.start}>
                  <input
                    data-xc-field={n}
                    type="checkbox"
                    checked={fields.includes(n)}
                    onChange={(e) => pick(e.target.checked ? [...fields, n] : fields.filter((k) => k !== n))}
                  />{" "}
                  <bdi>{f.name}</bdi> · <bdi>{f.value}</bdi>
                </label>
              ))}
            </>
          )}
        </>
      )}
      {next && type && next !== text && (
        <Preview key={[type, index, ...fields].join("/")} c={c} apply={apply} next={next} origin={type} />
      )}
      {next && next === text && <small role="status">{c.same}</small>}
    </div>
  );
}

function Reply({
  c,
  turn,
  from,
  apply,
}: {
  c: CopyWords;
  turn: ExportTurn;
  from: Props;
  apply: Props["onReplace"];
}) {
  const [same, confirm] = useState(false);
  const { text } = turn;
  if (!sameSource({ ...from, kind: from.sourceKind }, turn, true))
    return <small role="alert">{c.mismatch}</small>;
  if (!text || turn.status === "failed") return <small role="alert">{c.absent}</small>;
  if (text.length > pageLimit || from.text.length > pageLimit) return <small role="alert">{c.limit}</small>;
  return (
    <div className={css.stack}>
      <label>
        {c.copy}
        <textarea rows={4} value={text} readOnly dir="auto" spellCheck={false} data-xc-body="" />
      </label>
      <Compare c={c} left={from.text} right={text} />
      {turn.truncated ? (
        <small role="alert">{c.truncated}</small>
      ) : (
        <>
          <label>
            <input
              type="checkbox"
              data-xc-same=""
              checked={same}
              onChange={(e) => confirm(e.target.checked)}
            />{" "}
            {c.proof}
          </label>
          {same && <Choice c={c} apply={apply} source={text} text={from.text} local={false} />}
        </>
      )}
    </div>
  );
}

function Supplement({ from, c, apply }: { from: Props; c: CopyWords; apply: Props["onReplace"] }) {
  const [raw, write] = useState("");
  const [busy, wait] = useState(false);
  const [invalid, warn] = useState(false);
  const [turns, show] = useState<ExportTurn[]>([]);
  const [index, select] = useState(-1);
  const ticket = useRef(0);
  const file = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      ticket.current++;
    },
    [],
  );
  function clear() {
    ticket.current++;
    show([]);
    select(-1);
    wait(false);
    warn(false);
    write("");
    if (file.current) file.current.value = "";
  }
  async function parse(data: string | File) {
    clear();
    const n = ticket.current;
    wait(true);
    try {
      if ((typeof data === "string" ? data.length : data.size) > visibleLimit) throw Error("size");
      const value =
        typeof data === "string"
          ? data
          : new TextDecoder("utf-8", { fatal: true }).decode(await data.arrayBuffer());
      if (ticket.current !== n) return;
      const result = await readExport(value);
      if (!result.turns.length) throw Error("empty");
      if (ticket.current === n) show(result.turns);
    } catch {
      if (ticket.current === n) warn(true);
    } finally {
      if (ticket.current === n) wait(false);
    }
  }
  return (
    <div className={css.stack} aria-busy={busy}>
      <small>{c.unverified}</small>
      <label className={styles.file}>
        {c.file}
        <input
          data-xc-file=""
          type="file"
          ref={file}
          accept=".json,.jsonl,.ndjson,.md,.txt,.csv,.tsv,.log,.sse"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void parse(f);
          }}
        />
      </label>
      <label>
        {c.paste}
        <textarea
          data-xc-text=""
          dir="auto"
          rows={3}
          value={raw}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            clear();
            write(e.target.value);
          }}
        />
      </label>
      <div className={css.line}>
        <button
          type="button"
          className="cc-button"
          disabled={busy || !raw.trim()}
          data-xc-read=""
          onClick={() => void parse(raw)}
        >
          {c.read}
        </button>
        <button type="button" className="cc-link" data-xc-clear="" onClick={clear}>
          {c.reset}
        </button>
      </div>
      {invalid && <small role="alert">{c.bad}</small>}
      {!!turns.length && (
        <label>
          {c.attempt} · {turns.length}
          <select data-xc-turn="" value={index} onChange={(e) => select(Number(e.target.value))}>
            <option value={-1}>{c.choose}</option>
            {turns.map((r, n) => (
              <option key={n} value={n}>
                #{n + 1} · {c.task} {r.task} · {c.attempt} {r.attempt}
              </option>
            ))}
          </select>
        </label>
      )}
      {turns[index] && <Reply key={index} c={c} from={from} apply={apply} turn={turns[index]} />}
    </div>
  );
}

export default function ExcerptCopies(props: Props) {
  const c = copyWords(props.locale);
  const [here, setHere] = useState(true);
  const [open, expand] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);
  const canProject = useMemo(() => open && objectChoices(props.text).length > 0, [open, props.text]);
  function apply(next: string, origin: Origin) {
    if (root.current) {
      root.current.open = false;
      root.current.querySelector("summary")?.focus();
    }
    props.onReplace(next, origin);
  }
  return (
    <details className={css.panel} data-xc-panel="" ref={root} onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>{c.title}</summary>
      {open && (
        <div className={css.stack}>
          {canProject && (
            <label>
              {c.method}
              <select
                value={here ? "here" : "there"}
                data-xc-method=""
                onChange={(e) => setHere(e.target.value === "here")}
              >
                <option value="here">{c.here}</option>
                <option value="there">{c.there}</option>
              </select>
            </label>
          )}
          {canProject && here ? (
            <Choice c={c} text={props.text} source={props.text} local={true} apply={apply} />
          ) : (
            <Supplement c={c} from={props} apply={apply} />
          )}
        </div>
      )}
    </details>
  );
}
