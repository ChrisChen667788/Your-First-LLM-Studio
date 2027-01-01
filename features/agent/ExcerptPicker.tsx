"use client";
import { useRef, useState, useLayoutEffect } from "react";
import type { Side } from "./finding-types";
import { rememberFile } from "./fair-source";
import { readExport } from "./excerpt-source";
import {
  type Picked,
  type Source,
  type Zone,
  type Origin,
  turnOf,
  titleConflict,
  excerpt,
  pieceError,
  delivery,
} from "./excerpt-scope";
import { bookKey } from "./locate-memory";
import type { ExcerptWords } from "./excerpt-words";
import ExcerptCopies from "./ExcerptCopies";
import css from "./LocateDesk.module.css";
import styles from "./ExcerptDesk.module.css";

function initial(source: Source, index: number): Picked {
  const t = source.turns[index];
  const kind = /^\s*[\[{]/u.test(t.text)
    ? "json"
    : /^(?:[^\n]*\t|\s*\||(?:ID|货号|Group|Qty|Status),)/imu.test(t.text)
      ? "table"
      : "body";
  return {
    source,
    index,
    phase: "unknown",
    kind,
    pieces: {},
    adopted: false,
    clipped: false,
    alias: "",
    model: "",
  };
}
export default function ExcerptPicker({
  w,
  side,
  source,
  previous,
  apply,
  cancel,
}: {
  w: ExcerptWords;
  side: Side;
  source?: Source;
  previous?: Picked;
  apply: (value: Picked) => void;
  cancel: () => void;
}) {
  const { c } = w;
  const [file, open] = useState(previous?.source);
  const [task, pickTask] = useState(previous ? turnOf(previous).task : "");
  const [choice, choose] = useState(previous);
  const [approved, allow] = useState(false);
  const [error, say] = useState("");
  const [reading, wait] = useState(false);
  const [edit, revise] = useState(0);
  const [pending, replace] = useState<Picked["replacement"]>();
  const [zone, select] = useState<Zone>("answer");
  const heading = useRef<HTMLHeadingElement>(null);
  const raw = useRef<HTMLTextAreaElement>(null);
  const tick = useRef(0);
  const content = choice && turnOf(choice);
  const tasks = Array.from(new Set(file?.turns.map((t) => t.task)));
  const options = file?.turns.map((t, index) => ({ t, index })).filter((o) => o.t.task === task) ?? [];
  useLayoutEffect(() => {
    const counter = tick;
    heading.current?.focus();
    return () => {
      counter.current++;
    };
  }, []);
  function update(p?: Picked) {
    choose(p);
    allow(false);
    say("");
    replace(undefined);
  }
  function reset(p?: Picked) {
    select("answer");
    revise((v) => v + 1);
    update(p);
  }
  function setSource(value?: Source) {
    ++tick.current;
    open(value);
    wait(false);
    const unique = value && new Set(value.turns.map((t) => t.task)).size === 1;
    pickTask(unique ? value.turns[0].task : "");
    reset(value?.turns.length === 1 ? initial(value, 0) : undefined);
  }
  async function load(next: File) {
    const ticket = ++tick.current;
    wait(true);
    allow(false);
    say("");
    try {
      if (!next.size || next.size > 1048576) throw Error("size");
      const bytes = await next.arrayBuffer();
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      if (ticket !== tick.current) return;
      const parsed = readExport(text.replace(/^\uFEFF/u, ""));
      if (!parsed.turns.length) throw Error("turns");
      const hash = await bookKey(text);
      if (ticket === tick.current) setSource(rememberFile({ hash, turns: parsed.turns }, next));
    } catch {
      if (ticket === tick.current) {
        setSource();
        say(w.bad);
      }
    }
  }
  function range(which: Zone, all = false) {
    if (!raw.current || !choice) return;
    const el = raw.current;
    // The selection control reports offsets after the browser has collapsed CRLF.
    const selected = excerpt(
      el.value,
      all ? { start: 0, end: el.value.length } : { start: el.selectionStart, end: el.selectionEnd },
    );
    if (!selected) {
      say(w.invalid);
      el.focus();
      return;
    }
    update({
      ...choice,
      pieces: { ...choice.pieces, [which]: selected },
      replacement: which === "reason" ? choice.replacement : undefined,
    });
    revise((v) => v + 1);
  }
  const problem = choice && pieceError(choice);
  const whole =
    choice &&
    content &&
    choice.phase !== "unknown" &&
    !titleConflict(choice) &&
    !choice.clipped &&
    !content.truncated &&
    ["normal", "adopted"].includes(content.status) &&
    !choice.replacement &&
    !pending &&
    !previous &&
    !Object.values(choice.pieces).some(Boolean) &&
    !choice.adopted &&
    content.text.length <= 500 &&
    content.text.split("\n").length <= 8 &&
    excerpt(content.text, { start: 0, end: content.text.length });
  const caption = choice ? delivery(choice) : "";
  function proposed(text: string, origin: Origin) {
    allow(false);
    replace({ text, origin });
  }
  const safe = { spellCheck: false, autoComplete: "off" } as const;
  return (
    <section data-ex-picker={side} className={css.stack}>
      <div className={css.line}>
        <h4 ref={heading} data-ex-picker-title="" tabIndex={-1}>
          {c.f.base[side]} · {w.file}
        </h4>
        <button type="button" data-ex-cancel="" className="cc-link" onClick={cancel}>
          {w.cancel}
        </button>
      </div>
      <div className={css.highlight}>
        <label className={styles.file}>
          {file
            ? c.f.t(
                "重新选择文件",
                "Choose another file",
                "重新選擇檔案",
                "다른 파일 선택",
                "ファイルを選び直す",
              )
            : w.file}
          <input
            type="file"
            data-ex-file=""
            accept=".json,.jsonl,.ndjson,.txt,.md,.markdown,.csv,.tsv,.log,.sse,text/plain,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void load(f);
            }}
          />
        </label>
        <small>{w.limits} · JSON / JSONL / Markdown / TXT / TSV / CSV</small>
        {source && (
          <button type="button" className="cc-button" data-ex-reuse="" onClick={() => setSource(source)}>
            {w.reuse}
          </button>
        )}
      </div>
      {error && <div role="alert">{error}</div>}
      {reading && (
        <div role="status">{c.f.t("正在读取…", "Reading…", "讀取中…", "읽는 중…", "読み込み中…")}</div>
      )}
      {!reading && file && (
        <>
          <div className={css.columns}>
            <label>
              {w.task} · {tasks.length}
              <select
                data-ex-task=""
                value={task}
                onChange={(e) => {
                  pickTask(e.target.value);
                  reset();
                }}
              >
                <option value="">{w.choose}</option>
                {tasks.map((s, i) => (
                  <option value={s} key={s}>
                    #{i + 1}
                    {s !== String(i + 1) ? " · " + s : ""}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {w.attempt} · {options.length}
              <select
                data-ex-attempt=""
                value={choice?.index ?? ""}
                disabled={!task}
                onChange={(e) =>
                  reset(e.target.value === "" ? undefined : initial(file, Number(e.target.value)))
                }
              >
                <option value="">{w.choose}</option>
                {options.map(({ t, index }) => (
                  <option key={index} value={index}>
                    #{t.attempt} · {w.kinds[t.kind]}
                    {t.status === "normal" ? "" : " · " + w.status[t.status]} · {t.model ?? c.unknown}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {choice && content && (
            <>
              <div className={css.line}>
                <span>
                  {c.f.model} · <bdi>{content.model ?? c.unknown}</bdi>
                </span>
                {content.titleModel && (
                  <span>
                    {w.modelTitle} · <bdi>{content.titleModel}</bdi>
                  </span>
                )}
                {content.evidence && (
                  <span>
                    {w.phase} · <bdi>{content.evidence}</bdi>
                  </span>
                )}
              </div>
              {titleConflict(choice) && <small role="status">{w.conflict}</small>}
              <div className={css.columns}>
                {!content.model && (
                  <label>
                    {c.f.model}
                    <input
                      {...safe}
                      data-ex-model=""
                      value={choice.model}
                      maxLength={100}
                      onChange={(e) => update({ ...choice, model: e.target.value, replacement: undefined })}
                    />
                  </label>
                )}
                {!content.identity && (
                  <label>
                    {w.alias}
                    <input
                      {...safe}
                      data-ex-alias=""
                      value={choice.alias}
                      maxLength={100}
                      onChange={(e) => update({ ...choice, alias: e.target.value, replacement: undefined })}
                    />
                  </label>
                )}
                <label>
                  {w.phase}
                  <select
                    value={choice.phase}
                    data-ex-phase=""
                    onChange={(e) =>
                      update({ ...choice, replacement: undefined, phase: e.target.value as Picked["phase"] })
                    }
                  >
                    <option value="unknown">{c.unknown}</option>
                    <option value="first">{w.original}</option>
                    <option value="later">{w.later}</option>
                  </select>
                </label>
                <label>
                  {c.section}
                  <select
                    data-ex-kind=""
                    value={choice.kind}
                    onChange={(e) => {
                      select("answer");
                      update({
                        ...choice,
                        kind: e.target.value as Picked["kind"],
                        pieces: { ...choice.pieces, header: undefined },
                        replacement: undefined,
                      });
                      revise((n) => n + 1);
                    }}
                  >
                    {(["body", "table", "json"] as const).map((k) => (
                      <option key={k} value={k}>
                        {c.ed.kinds[k]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {content.truncated && <strong role="status">{c.truncated}</strong>}
              {!content.text.trim() ? (
                <small data-ex-empty="" role="status">
                  {content.reasoningOnly ? w.thinking : w.empty}
                </small>
              ) : (
                <>
                  <label>
                    {w.preview}
                    <textarea
                      key={file.hash + choice.index}
                      readOnly
                      {...safe}
                      data-ex-text=""
                      dir="auto"
                      rows={Math.min(10, Math.max(3, content.text.split("\n", 11).length))}
                      ref={raw}
                      value={content.text}
                    />
                  </label>
                  {whole && (
                    <button
                      type="button"
                      className="cc-primary"
                      data-ex-quick=""
                      onClick={() => apply({ ...choice, pieces: { answer: whole }, adopted: true })}
                    >
                      {c.f.t(
                        "确认这是交付版并授权核对整条回复",
                        "Confirm as delivered and allow review of this whole reply",
                        "確認為交付版並授權核對整則回覆",
                        "제출본 확인 및 전체 답변 검토 허용",
                        "提出版と確認し、この回答全体の確認を許可",
                      )}{" "}
                      · {whole.text.length}
                    </button>
                  )}
                  <small>{w.range}</small>
                  <div className={css.columns}>
                    <label>
                      {c.role}
                      <select data-ex-zone="" value={zone} onChange={(e) => select(e.target.value as Zone)}>
                        {(["answer", "header", "reason"] as const)
                          .filter((z) => z !== "header" || choice.kind === "table")
                          .map((z) => (
                            <option key={z} value={z}>
                              {w.zone[z]}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button type="button" className="cc-button" data-ex-slice="" onClick={() => range(zone)}>
                      {w.select}
                    </button>
                    <button
                      type="button"
                      className="cc-link"
                      data-ex-whole=""
                      onClick={() => range("answer", true)}
                    >
                      {w.all}
                    </button>
                  </div>
                  {(["header", "answer", "reason"] as const).map((z) => {
                    const a = choice.pieces[z];
                    if (!a) return null;
                    return (
                      <div className={css.line} key={z}>
                        <button
                          type="button"
                          className="cc-link"
                          data-ex-jump={z}
                          onClick={() => {
                            raw.current?.focus();
                            raw.current?.setSelectionRange(a.start, a.end);
                          }}
                        >
                          {w.zone[z]} · {a.start + 1}–{a.end}
                        </button>
                        <button
                          type="button"
                          className="cc-link"
                          data-ex-remove={z}
                          onClick={() => {
                            update({
                              ...choice,
                              pieces: { ...choice.pieces, [z]: undefined },
                              replacement: z === "reason" ? choice.replacement : undefined,
                            });
                            revise((n) => n + 1);
                          }}
                        >
                          {w.remove} · {w.zone[z]}
                        </button>
                      </div>
                    );
                  })}
                </>
              )}
              {(caption || !content.text.trim()) && !choice.replacement && (
                <ExcerptCopies
                  key={JSON.stringify([edit, choice.phase, choice.alias, choice.model])}
                  locale={w.locale}
                  text={caption}
                  identity={content.identity}
                  sourceKind={content.kind}
                  model={content.model || choice.model || undefined}
                  evidence={content.evidence}
                  onReplace={proposed}
                />
              )}
              {pending && (
                <div className={css.highlight} data-ex-preview="">
                  <strong>{w.resetNotice}</strong>
                  <pre className={styles.text}>{pending.text}</pre>
                  <div className={css.line}>
                    <button type="button" className="cc-link" onClick={() => replace(undefined)}>
                      {w.cancel}
                    </button>
                    <button
                      type="button"
                      className="cc-button"
                      data-ex-replace=""
                      onClick={() => update({ ...choice, replacement: pending })}
                    >
                      {w.apply}
                    </button>
                  </div>
                </div>
              )}
              {choice.replacement && (
                <div className={css.quote}>
                  {w.copy}
                  <pre className={styles.text}>{caption}</pre>
                  <button
                    type="button"
                    className="cc-link"
                    data-ex-undo=""
                    onClick={() => {
                      update({ ...choice, replacement: undefined });
                      revise((n) => n + 1);
                    }}
                  >
                    {c.undo}
                  </button>
                </div>
              )}
              {problem && problem !== "empty" && <strong role="alert">{w[problem]}</strong>}
              {previous && <small>{w.resetNotice}</small>}
              <label>
                <input
                  type="checkbox"
                  data-ex-adopted=""
                  checked={choice.adopted}
                  onChange={(e) => update({ ...choice, adopted: e.target.checked })}
                />{" "}
                {w.adopted}
              </label>
              <label>
                <input
                  type="checkbox"
                  data-ex-cut=""
                  checked={choice.clipped}
                  onChange={(e) => update({ ...choice, clipped: e.target.checked })}
                />{" "}
                {c.truncated}
              </label>
              <label>
                <input
                  type="checkbox"
                  data-ex-consent=""
                  checked={approved}
                  disabled={!!problem || !!pending}
                  onChange={(e) => allow(e.target.checked)}
                />{" "}
                {w.approved} · {caption.length + (choice.pieces.reason?.text.length ?? 0)}
              </label>
              <button
                type="button"
                className="cc-primary"
                data-ex-apply=""
                disabled={!approved || !!problem || !!pending}
                onClick={() => apply(choice)}
              >
                {w.apply}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
