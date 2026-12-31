import { useEffect, useMemo, useRef, useState } from "react";
import { rankSources, documentParts, visibleText, type Comparison } from "./adoption-match";
import { documentLimit, type Region } from "./adoption-match-parts";
import { matchCopy } from "./adoption-match-copy";
import type { Source, Credit } from "./adoption-types";
import css from "./Continuation.module.css";
import ui from "./AdoptionMatch.module.css";

type Props = {
  locale: string;
  sources: Source[];
  planned: string;
  original: string;
  text: string;
  onText: (s: string) => void;
  credits: Credit[];
  onChange: (v: Credit[]) => void;
};
type Copy = ReturnType<typeof matchCopy>;
type PickProps = Props & { index: number; part: Region; c: Copy };
const platforms = { lm: "LM Studio", ollama: "Ollama", vllm: "vLLM", promptfoo: "Promptfoo", manual: "" };
function Difference({ match, c }: { match: Comparison; c: Copy }) {
  const { table, changes } = match;
  return (
    <>
      {table && <small>{table.aligned ? c.aligned : c.warning}</small>}
      {match.conflict && (
        <div className={ui.changes} data-match-changes="" tabIndex={0}>
          <strong>{c.changed}</strong>
          {table?.aligned ? (
            table.changes.map((v, i) => (
              <div key={i}>
                <bdi>{v.row}</bdi> · <bdi>{v.column}</bdi>
                <br />
                <del>
                  <bdi>{v.from}</bdi>
                </del>{" "}
                →{" "}
                <ins>
                  <bdi>{v.to}</bdi>
                </ins>
              </div>
            ))
          ) : (
            <div>
              <del>
                <bdi>{changes.from.join(" · ") || "—"}</bdi>
              </del>{" "}
              →{" "}
              <ins>
                <bdi>{changes.to.join(" · ") || "—"}</bdi>
              </ins>
            </div>
          )}
        </div>
      )}
    </>
  );
}
function SelectPart({ index, part, credits, onChange, sources, c, planned, original }: PickProps) {
  const old = credits.find((v) => v.part === index);
  const [picked, pick] = useState<string[]>(old?.sources ?? []);
  const [owner, setOwner] = useState<Credit["owner"] | "">(old?.owner ?? "");
  const [reason, setReason] = useState<Credit["reason"]>(old?.reason);
  const [positions, setPositions] = useState<Map<string, number>>(() => new Map());
  const rows = useMemo(() => rankSources(sources, part), [sources, part]);
  const [limit, expand] = useState(4);
  const active = rows.filter((v) => picked.includes(v.source.id));
  const blocked = active.some((v) => v.match.ambiguous && !positions.has(v.source.id));
  const needsSource = owner !== "" && owner !== "human" && !active.length;
  const others = credits.filter((v) => v.part !== index);
  function retract() {
    if (old) onChange(others);
  }
  function apply() {
    if (!owner || needsSource || blocked || active.length !== picked.length) return;
    onChange(
      [
        ...others,
        { part: index, owner, sources: picked, reason, conflict: active.some((v) => v.match.conflict) },
      ].sort((a, b) => a.part - b.part),
    );
  }
  return (
    <div className={css.study} data-match-comparison="">
      <div className={ui.preview}>
        <small>{c.normalized}</small>
        <pre dir="auto" tabIndex={0}>
          {visibleText(part.text)}
        </pre>
      </div>
      <div>
        <strong>{c.sources}</strong>
        <div>
          <small>{rows.length ? c.hint : c.empty}</small>
        </div>
      </div>
      {rows.map(({ source: s, match: m, shared }, i) => {
        const checked = picked.includes(s.id);
        if (i >= limit && !checked) return null;
        const where = positions.get(s.id);
        const span = m.positions[where ?? 0];
        return (
          <div key={s.id} className={ui.card} data-checked={checked}>
            <label>
              <input
                data-match-source={s.id}
                type="checkbox"
                checked={checked}
                onChange={() => {
                  retract();
                  pick(checked ? picked.filter((id) => id !== s.id) : [...picked, s.id]);
                  if (checked) {
                    const v = new Map(positions);
                    v.delete(s.id);
                    setPositions(v);
                  }
                }}
              />
              <span>
                <bdi>
                  #{sources.indexOf(s) + 1} {platforms[s.origin]} {s.label}
                </bdi>{" "}
                · {c.turn} {s.turn} · {c.styles[m.kind]}
              </span>
            </label>
            {shared && <small>{c.shared}</small>}
            <Difference match={m} c={c} />
            {m.evidence && (
              <details>
                <summary>
                  {c.evidence}{" "}
                  {span && (
                    <bdi>
                      {span.start + 1}–{span.end}
                    </bdi>
                  )}
                </summary>
                <pre dir="auto" tabIndex={0}>
                  {m.evidence}
                </pre>
              </details>
            )}
            {m.ambiguous && checked && (
              <label>
                {c.occurrence}
                <select
                  data-match-position={s.id}
                  value={where ?? ""}
                  onChange={(e) => {
                    const v = new Map(positions);
                    if (e.target.value === "") v.delete(s.id);
                    else v.set(s.id, Number(e.target.value));
                    setPositions(v);
                    retract();
                  }}
                >
                  <option value="">—</option>
                  {m.positions.map((p, n) => (
                    <option key={n} value={n}>
                      {p.start + 1}–{p.end}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        );
      })}
      {limit < rows.length && (
        <button type="button" className="cc-button" onClick={() => expand(limit + 8)}>
          {c.more} · {rows.length - limit}
        </button>
      )}
      <div className={css.columns}>
        <label>
          {c.owner}
          <select
            data-match-owner=""
            value={owner}
            onChange={(e) => {
              setOwner(e.target.value as typeof owner);
              retract();
            }}
          >
            <option value="">—</option>
            {(Object.keys(c.owners) as Credit["owner"][]).map((key) => (
              <option key={key} value={key}>
                {c.owners[key]}
                {key === "planned"
                  ? " · " + planned
                  : key === "other" && original !== planned
                    ? " · " + original
                    : ""}
              </option>
            ))}
          </select>
        </label>
        <label>
          {c.reason}
          <select
            data-match-reason=""
            value={reason ?? ""}
            onChange={(e) => {
              setReason((e.target.value || undefined) as Credit["reason"]);
              retract();
            }}
          >
            <option value="">—</option>
            {(Object.keys(c.reasons) as (keyof Copy["reasons"])[]).map((key) => (
              <option key={key} value={key}>
                {c.reasons[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {needsSource && <small role="status">{c.needsSource}</small>}
      <div className={css.row}>
        <button
          className="cc-button"
          type="button"
          data-match-apply=""
          disabled={!owner || needsSource || blocked || !!old}
          onClick={apply}
        >
          {old ? "✓ " : ""}
          {c.apply}
        </button>
        {old && (
          <button
            className="cc-link"
            type="button"
            data-match-remove=""
            onClick={() => {
              setOwner("");
              pick([]);
              setReason(undefined);
              setPositions(new Map());
              retract();
            }}
          >
            {c.remove}
          </button>
        )}
      </div>
    </div>
  );
}

export function AdoptionMatch(props: Props) {
  const { locale, text, onText, credits, sources } = props;
  const c = matchCopy(locale);
  const request = useRef(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const [at, choose] = useState(0);
  const [error, warn] = useState(false);
  const [skipped, skip] = useState(false);
  const [busy, wait] = useState(false);
  const [edition, increment] = useState(0);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  function replace(v: string, manual = false) {
    request.current++;
    wait(false);
    warn(false);
    skip(manual);
    choose(0);
    increment((n) => n + 1);
    onText(v);
  }
  async function load(file: File) {
    const job = ++request.current;
    wait(true);
    warn(false);
    try {
      if (!/\.(txt|md|markdown|csv|tsv)$/i.test(file.name) || !file.size || file.size > documentLimit)
        throw Error();
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (job !== request.current) return;
      if (!documentParts(raw).length) throw Error();
      replace(raw);
    } catch {
      if (job === request.current) {
        warn(true);
        wait(false);
      }
    }
  }
  const regions = useMemo(() => {
    try {
      return documentParts(text);
    } catch {
      return undefined;
    }
  }, [text]);
  const index = regions?.[at] ? at : 0;
  const part = regions?.[index];
  const page = index - (index % 5);
  function selectOriginal() {
    if (!part || !area.current) return;
    const offset = (i: number) => text.slice(0, i).replace(/\r\n?/g, "\n").length;
    area.current.focus();
    area.current.setSelectionRange(offset(part.start), offset(part.end));
  }
  return (
    <section className={css.box + " " + ui.panel} data-match-panel="" aria-label={c.title}>
      <strong>{c.title}</strong>
      <small>{c.intro}</small>
      <div className={css.row}>
        <label className={"cc-button " + ui.file}>
          {c.file}
          <input
            type="file"
            data-match-file=""
            accept=".txt,.md,.markdown,.csv,.tsv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
        <button className="cc-link" data-match-skip="" type="button" onClick={() => replace("", true)}>
          {text ? c.clear : c.skip}
        </button>
      </div>
      <label>
        {c.label}
        <textarea
          data-match-text=""
          rows={4}
          ref={area}
          value={text}
          spellCheck={false}
          autoComplete="off"
          dir="auto"
          onChange={(e) => replace(e.target.value)}
        />
      </label>
      {skipped && !text && <small role="status">{c.manual}</small>}
      {busy && <progress aria-label={c.file} />}
      {(error || !regions || (!!text.trim() && !regions.length)) && <small role="alert">{c.invalid}</small>}
      {regions && part && (
        <>
          <small>{c.preview}</small>
          <strong role="status">
            {c.count} · {credits.length} / {regions.length}
          </strong>
          <div className={ui.options}>
            {page > 0 && (
              <button type="button" className="cc-link" onClick={() => choose(page - 5)}>
                {c.previous}
              </button>
            )}
            {regions.slice(page, page + 5).map((row, i) => {
              const n = page + i;
              return (
                <button
                  type="button"
                  data-match-part={n}
                  key={n}
                  aria-pressed={index === n}
                  onClick={() => choose(n)}
                >
                  <span>
                    {n + 1}. {c.areas[row.kind]} {credits.some((v) => v.part === n) ? "✓" : ""}
                  </span>
                  <bdi>
                    {Array.from(row.text).slice(0, 36).join("")}
                    {row.text.length > 36 ? "…" : ""}
                  </bdi>
                </button>
              );
            })}
            {page + 5 < regions.length && (
              <button type="button" className="cc-link" onClick={() => choose(page + 5)}>
                {c.next}
              </button>
            )}
          </div>
          <button className="cc-link" type="button" onClick={selectOriginal} data-match-jump="">
            {c.jump} · {part.start + 1}–{part.end}
          </button>
          <SelectPart
            key={edition + ":" + index + ":" + sources.map((s) => s.id).join(":")}
            {...props}
            part={part}
            index={index}
            c={c}
          />
        </>
      )}
    </section>
  );
}
