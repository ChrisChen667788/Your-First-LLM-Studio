import { useRef, useState } from "react";
import type { Source } from "./adoption-types";
import { readSources, overlap, isPreference, type Preview, type Choice } from "./adoption-sources";
import { sourceCopy } from "./adoption-sources-copy";
import css from "./Continuation.module.css";
import style from "./AdoptionSources.module.css";

type Props = {
  locale: string;
  sources: Source[];
  onChange: (sources: Source[]) => void;
  preference?: string;
  onPreference: (s: string | undefined) => void;
};
type Same = "same" | "branch";
const formats = { lm: "LM Studio", vllm: "vLLM", promptfoo: "Promptfoo", ollama: "Ollama" };
const chunk = 12;

export function AdoptionSources({ locale, sources, onChange, preference, onPreference }: Props) {
  const c = sourceCopy(locale);
  const area = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState("");
  const [files, choose] = useState<File[]>([]);
  const [pending, show] = useState<Preview>();
  const [busy, wait] = useState(false),
    [error, warn] = useState(false);
  const [allowed, allow] = useState(false),
    [page, move] = useState(0);
  const [picks, pick] = useState<string[]>([]);
  const [checks, mark] = useState<Record<string, Same>>({});
  const ticket = useRef(0);
  function reset() {
    ticket.current++;
    wait(false);
    warn(false);
    show(undefined);
    pick([]);
    mark({});
    allow(false);
    move(0);
  }
  function clear() {
    reset();
    setInput("");
    choose([]);
    if (file.current) file.current.value = "";
  }
  const format = (v: Source["origin"]) => (v === "manual" ? c.manual : formats[v]);
  async function preview() {
    reset();
    const current = ticket.current;
    wait(true);
    try {
      let raw = input;
      if (files.length) {
        if (
          files.length > 2 ||
          files.some((f) => !/\.(?:md|txt|json|ndjson|jsonl|csv|log)$/i.test(f.name)) ||
          files.reduce((n, f) => n + f.size, 0) > 1048576
        )
          throw Error("input");
        const contents = await Promise.all(
          files.map(async (f) => new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer())),
        );
        raw = contents.join("\n");
      } else if (area.current) {
        const { selectionStart: a, selectionEnd: b } = area.current;
        if (a !== b) raw = input.slice(a, b);
      }
      const result = await readSources(raw);
      if (current !== ticket.current) return;
      if (files.length > 1 && result.kind !== "vllm") throw Error("pair");
      // An unmarked file may contain the whole conversation. Ask for a pasted
      // excerpt without echoing any file text into the DOM.
      if (files.length && result.kind === "manual") result.rows = [];
      show(result);
    } catch {
      if (current === ticket.current) warn(true);
    } finally {
      if (current === ticket.current) wait(false);
    }
  }
  const selected = pending?.rows.filter((r) => picks.includes(r.id)) ?? [];
  const prior = (row: Source) => {
    const index = selected.findIndex((other) => other.id === row.id);
    return [...sources, ...(index < 0 ? selected : selected.slice(0, index))];
  };
  const chosen = selected.filter((r) => checks[r.id] !== "same");
  const ready =
    selected.length > 0 &&
    selected.every((r) => {
      const result = overlap(r, prior(r));
      return r.complete && result !== "conflict" && (result === "new" || checks[r.id]);
    });
  const drift = !!(pending && preference && preference !== pending.kind && !allowed);
  function add() {
    if (!ready || drift) return;
    if (
      sources.length + chosen.length > 32 ||
      [...sources, ...chosen].reduce((n, r) => n + r.text.length, 0) > 262144
    ) {
      warn(true);
      return;
    }
    if (chosen.length) onChange([...sources, ...chosen]);
    clear();
    area.current?.focus();
  }
  function grade(row: Source) {
    return row.origin === "promptfoo" ? (
      <span>
        {c.upstream} · {row.grade ? c[row.grade] : c.unknown}
      </span>
    ) : null;
  }
  function caption(row: Choice) {
    return (
      <span>
        <bdi>{row.label ?? format(row.origin)}</bdi> · {c.turn} {row.turn}
        {row.edit ? " · " + c.edited : ""}
      </span>
    );
  }
  function render(r: Choice, index: number) {
    const checked = picks.includes(r.id),
      reason = overlap(r, prior(r));
    return (
      <div key={r.id} className={style.row}>
        <label>
          <input
            type="checkbox"
            data-ad-pick={index}
            checked={checked}
            disabled={!r.complete || (!checked && reason === "conflict")}
            onChange={(e) => {
              mark({});
              pick(e.target.checked ? [...picks, r.id] : picks.filter((x) => x !== r.id));
            }}
          />
          {caption(r)}
        </label>
        {grade(r)}
        {r.text && (
          <pre tabIndex={0} dir="auto">
            {r.text}
          </pre>
        )}
        {!r.complete && <strong>{c.partial}</strong>}
        {reason === "conflict" ? (
          <small>{c.conflict}</small>
        ) : (
          checked &&
          reason !== "new" && (
            <fieldset className={css.box}>
              <legend>{c.duplicate}</legend>
              {(["same", "branch"] as const).map((k) => (
                <label key={k}>
                  <input
                    type="radio"
                    data-ad-duplicate={k}
                    name={"review-" + r.id}
                    value={k}
                    checked={checks[r.id] === k}
                    onChange={() => mark({ ...checks, [r.id]: k })}
                  />
                  {c[k]}
                </label>
              ))}
            </fieldset>
          )
        )}
      </div>
    );
  }
  return (
    <section className={[css.box, style.box].join(" ")} data-ad-sources="">
      <strong>{c.title}</strong>
      <label>
        {c.paste}
        <textarea
          data-ad-src="text"
          rows={3}
          ref={area}
          value={input}
          spellCheck={false}
          autoComplete="off"
          dir="auto"
          maxLength={1048577}
          onChange={(e) => {
            reset();
            setInput(e.target.value);
            choose([]);
            if (file.current) file.current.value = "";
          }}
        />
      </label>
      <small>{c.hint}</small>
      <label>
        {c.file}
        <input
          ref={file}
          data-ad-src="file"
          type="file"
          multiple
          accept=".md,.txt,.log,.json,.jsonl,.ndjson,.csv"
          onChange={(e) => {
            reset();
            setInput("");
            choose(Array.from(e.target.files ?? []));
          }}
        />
      </label>
      <small>{c.formats} · 1 MiB</small>
      <div className={css.row}>
        <button
          type="button"
          className="cc-button"
          data-ad-src="preview"
          disabled={busy || (!files.length && !input.trim())}
          onClick={() => void preview()}
        >
          {c.preview}
        </button>
        <button
          type="button"
          className="cc-link"
          data-ad-src="clear"
          onClick={() => {
            clear();
            if (sources.length) onChange([]);
            area.current?.focus();
          }}
        >
          {c.clear}
        </button>
      </div>
      {isPreference(preference) && (
        <button className="cc-link" type="button" onClick={() => onPreference(undefined)}>
          {c.forget} · {formats[preference]}
        </button>
      )}
      {error && <p role="alert">{c.failed}</p>}
      {pending && (
        <>
          <strong role="status">
            {format(pending.kind)} · {pending.rows.length}
          </strong>
          {drift ? (
            <>
              <small>{c.drift}</small>
              <button type="button" data-ad-src="accept" className="cc-button" onClick={() => allow(true)}>
                {c.accept}
              </button>
            </>
          ) : (
            <>
              <small>
                {c.excluded} {pending.hidden} · {c.thought} {pending.thoughts} · {c.tools} {pending.tools}
              </small>
              {pending.kind === "promptfoo" && <small>{c.coords}</small>}
              {isPreference(pending.kind) && pending.rows.some((r) => r.complete) && (
                <label>
                  <input
                    data-ad-src="remember"
                    type="checkbox"
                    checked={preference === pending.kind}
                    onChange={(e) => onPreference(e.target.checked ? pending.kind : undefined)}
                  />
                  {c.remember} · {format(pending.kind)}
                </label>
              )}
              {!pending.rows.some((r) => r.complete) && <small>{c.empty}</small>}
              {pending.rows.length > chunk && (
                <label>
                  {c.turn}
                  <select value={page} onChange={(e) => move(Number(e.target.value))}>
                    {Array.from({ length: Math.ceil(pending.rows.length / chunk) }, (_, i) => (
                      <option key={i} value={i}>
                        {i * chunk + 1}–{Math.min((i + 1) * chunk, pending.rows.length)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {pending.rows.slice(page * chunk, (page + 1) * chunk).map((r, i) => render(r, page * chunk + i))}
              <button className="cc-button" type="button" data-ad-src="add" disabled={!ready} onClick={add}>
                {c.add} · {chosen.length}
              </button>
            </>
          )}
        </>
      )}
      {sources.length > 0 && (
        <>
          <strong role="status">
            {c.selected} · {sources.length}
          </strong>
          {sources.map((r, i) => (
            <div key={r.id} className={style.row}>
              <details>
                <summary>
                  #{i + 1} · {caption(r)}
                </summary>
                <pre tabIndex={0} dir="auto">
                  {r.text}
                </pre>
              </details>
              {grade(r)}
              <button
                type="button"
                data-ad-remove={i}
                className="cc-link"
                onClick={() => {
                  pick([]);
                  mark({});
                  onChange(sources.filter((x) => x.id !== r.id));
                }}
              >
                {c.remove} #{i + 1}
              </button>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
