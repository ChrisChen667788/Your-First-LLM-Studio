"use client";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { documentLimit } from "./adoption-match-parts";
import { noticeWords } from "./movement-notice-copy";
import { blankNotice, exampleForm, noticeExample, readNotices, type NoticeDraft } from "./movement-notice";
import type { Manifest } from "./batch-types";
import type { ChangeSet } from "./movement-types";
import ui from "./MovementNotice.module.css";

type Props = { locale: string; base: Manifest; sample: boolean; onApply: (value: ChangeSet) => void };
const dates = ["start", "end", "zone"] as const;
const fields = ["kind", "view", "deduct"] as const;
export default function MovementNotice({ locale, base, sample, onApply }: Props) {
  const c = useMemo(() => noticeWords(locale), [locale]);
  const [d, set] = useState(blankNotice);
  const [consent, agree] = useState(false);
  const [failed, fail] = useState(false);
  const [reading, read] = useState(false);
  const seq = useRef(0);
  const result = useMemo(() => readNotices(d, locale), [d, locale]);
  const value = result.set;
  const changes = d.kind === "changes";
  const data = useRef<HTMLTextAreaElement>(null);
  const labels = { kind: c.source, view: c.view, deduct: c.deduct };
  const options = {
    kind: c.kinds,
    view: c.views,
    deduct: { return: c.operations.return, returned: c.operations.returned },
  };
  useLayoutEffect(() => {
    const current = seq;
    return () => {
      current.current++;
    };
  }, []);
  function patch(p: Partial<NoticeDraft>) {
    agree(false);
    seq.current++;
    read(false);
    fail(false);
    set((state) => ({
      ...state,
      ...p,
      ...(p.text !== undefined || p.zone !== undefined ? { choices: [] } : {}),
    }));
  }
  async function openFile(f: File) {
    const ticket = ++seq.current;
    agree(false);
    fail(false);
    read(true);
    try {
      if (f.size > documentLimit || !f.size) throw new Error("size");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await f.arrayBuffer());
      if (ticket !== seq.current) return;
      patch({ text, complete: false });
      data.current?.focus();
    } catch {
      if (ticket === seq.current) {
        fail(true);
        read(false);
      }
    }
  }
  function choice(id: string, content: string, reason: string) {
    patch({ choices: [...d.choices.filter((prior) => prior.id !== id), { id, content, reason }] });
  }
  const events = value?.events ?? [];
  return (
    <section className={ui.root} data-mn-form="">
      <div className={ui.bar}>
        <strong>
          {c.origin} · {base.rows.filter((x) => x.kind === "detail").length}
        </strong>
        {sample && (
          <button
            type="button"
            className="cc-link"
            data-mn-example=""
            disabled={!!d.text || reading}
            onClick={() => patch(exampleForm())}
          >
            {c.example}
          </button>
        )}
      </div>
      <small>{c.baseline}</small>
      <div className={ui.grid}>
        {fields.map((field) => (
          <label key={field}>
            {labels[field]}
            <select
              {...{ ["data-mn-" + field]: "" }}
              value={d[field]}
              onChange={(e) =>
                patch({ [field]: e.target.value, ...(field === "kind" ? { text: "", complete: false } : {}) })
              }
            >
              {Object.entries(options[field]).map(([k, v]) => (
                <option value={k} key={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {!changes && <small>{c.hint}</small>}
      <div className={ui.grid}>
        {dates.map((field) => (
          <label key={field}>
            {c[field]}
            <input
              type="text"
              {...{ ["data-mn-" + field]: "" }}
              dir="ltr"
              spellCheck={false}
              maxLength={48}
              autoComplete="off"
              value={d[field]}
              placeholder={field === "zone" ? "+08:00" : "2026-01-01T00:00Z"}
              onChange={(e) => patch({ [field]: e.target.value })}
            />
          </label>
        ))}
      </div>
      <small>{c.clockHint}</small>
      {changes && (
        <details className={ui.box}>
          <summary>{c.headers}</summary>
          <pre>{noticeExample.split("\n")[0]}</pre>
          <p>{c.columns}</p>
          <p>{c.time}</p>
          <p>{c.links}</p>
          <pre>Order,NewKey,NewGroup,NewOrder,OtherKey,OtherQty,Confirmed,Sequence,Proof</pre>
          <dl className={ui.grid}>
            {Object.entries(c.operations).map(([code, op]) => (
              <div key={code}>
                <dt>
                  <code>{code}</code>
                </dt>
                <dd>{op}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <label className={ui.file}>
        {c.file}
        <input
          type="file"
          data-mn-file=""
          accept=".csv,.txt,.md,.tsv"
          aria-busy={reading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void openFile(file);
          }}
        />
      </label>
      <label>
        {c.paste}
        <textarea
          spellCheck={false}
          autoComplete="off"
          data-mn-text=""
          ref={data}
          aria-invalid={!!d.text && !!result.error && result.error !== "time"}
          maxLength={documentLimit}
          placeholder={changes ? noticeExample.split("\n")[0] : "ID,Group,Qty,Unit"}
          dir="auto"
          value={d.text}
          rows={6}
          onChange={(e) => patch({ text: e.target.value, complete: false })}
        />
      </label>
      {failed && <small role="alert">{c.error.source}</small>}
      {!failed && result.error && d.text.trim() && (
        <small role="alert">
          {result.line && c.row + " " + result.line + " · "}
          {c.error[result.error]}
        </small>
      )}
      {result.conflicts.map(({ id, versions, chosen, confirmed }) => (
        <fieldset key={id} className={ui.box}>
          <legend>
            {c.choose} · <bdi>{id}</bdi>
          </legend>
          {!confirmed && <small>{c.conflict}</small>}
          {versions.map(({ event: e, line, content }) => (
            <label className={ui.inline} key={line}>
              <input
                type="radio"
                name={"mn-" + id}
                data-mn-choice={line}
                checked={chosen?.content === content}
                onChange={() => choice(id, content, "")}
              />
              <bdi>
                {[c.row + " " + line, e.source, e.key, c.operations[e.op], e.qty, e.unit]
                  .filter(Boolean)
                  .join(" · ")}
              </bdi>
            </label>
          ))}
          <details>
            <summary>{c.preview}</summary>
            {versions.map(({ line, event }) => (
              <div key={line} className={ui.line}>
                <b>
                  {c.row} {line}
                </b>
                <bdi>
                  {Object.entries(event)
                    .map(
                      ([k, v]) =>
                        k +
                        "=" +
                        (["at", "atThrough", "received", "published"].includes(k)
                          ? new Date(Number(v)).toISOString()
                          : v),
                    )
                    .join(" · ")}
                </bdi>
              </div>
            ))}
          </details>
          <label>
            {c.reason}
            <input
              data-mn-reason={id}
              type="text"
              dir="auto"
              value={chosen?.reason ?? ""}
              disabled={!chosen}
              maxLength={256}
              autoComplete="off"
              onChange={(e) => {
                if (chosen) choice(id, chosen.content, e.target.value);
              }}
            />
          </label>
        </fieldset>
      ))}
      {value && changes && (
        <details className={ui.box} data-mn-preview="">
          <summary>
            {c.preview} · {events.length}　{c.pending} {events.filter((e) => e.pending).length}
          </summary>
          <small>
            {c.copies} {result.copies} · {c.future} {result.future}
          </small>
          <ol className={ui.list}>
            {events.map((e) => (
              <li className={ui.line} key={e.id}>
                <bdi>
                  {[e.id, e.prev, e.key, c.operations[e.op], e.qty, e.unit].filter(Boolean).join(" · ")}
                </bdi>
                <small>
                  {new Date(e.at).toISOString()}
                  {e.atThrough !== undefined ? " – " + new Date(e.atThrough).toISOString() : ""}
                </small>
                {e.pending && <b>{e.pending}</b>}
              </li>
            ))}
          </ol>
        </details>
      )}
      {value?.snapshot && (
        <strong>
          {c.kinds[d.kind]} · {value.snapshot.rows.filter((x) => x.kind === "detail").length}
        </strong>
      )}
      {value && value.warnings.length > 0 && (
        <small role="status" data-mn-warning="">
          {value.warnings.join(" · ")}
        </small>
      )}
      {d.kind !== "partial" && (
        <label className={ui.inline}>
          <input
            type="checkbox"
            data-mn-complete=""
            checked={d.complete}
            onChange={(e) => patch({ complete: e.target.checked })}
          />
          {c.complete}
        </label>
      )}
      <label className={ui.inline}>
        <input
          type="checkbox"
          data-mn-consent=""
          checked={consent}
          disabled={reading || failed}
          onChange={(e) => agree(e.target.checked)}
        />
        {c.consent}
      </label>
      <button
        type="button"
        className="cc-primary"
        data-mn-apply=""
        disabled={reading || failed || !value || !consent}
        onClick={() => {
          if (value && consent && !failed && !reading) {
            agree(false);
            onApply(value);
          }
        }}
      >
        {c.submit}
      </button>
    </section>
  );
}
