"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { InputEvidence, Side } from "./basis-types";
import {
  engines,
  manualRun,
  validIds,
  witness,
  canVerify,
  canWitness,
  type BasisGrade,
  type Engine,
  type Run,
  type RunIds,
} from "./basis-input";
import { readBasisInput, regrade } from "./basis-input-protocols";
import { inputWords } from "./basis-input-copy";
import css from "./Continuation.module.css";
import style from "./AdoptionSources.module.css";

type Props = {
  locale: string;
  side: Side;
  value: InputEvidence | undefined;
  onChange: (v: InputEvidence | undefined) => void;
};
type Words = ReturnType<typeof inputWords>;
const items = ["batch", "request", "attempt", "candidate", "artifact", "budget", "settings"] as const;
function example(engine: Engine) {
  const keys = { batch_id: "D1", request_id: "R1", attempt: 1, candidate: 0 };
  const messages = [{ role: "user", content: "ID,Qty,Unit\n0012,12,kg" }];
  const request = { model: "M", messages, temperature: 0, max_tokens: 128 };
  const response = { model: "M", message: { role: "assistant", content: "12 kg" } };
  if (engine === "promptfoo")
    return {
      evalId: "D1",
      rubricVersion: "V1",
      results: {
        version: 3,
        results: [
          {
            id: "R1",
            testIdx: 0,
            promptIdx: 0,
            provider: { id: "M" },
            attempt: 1,
            protocol: "chat",
            request,
            response: { model: "M", output: "12 kg" },
            success: true,
            score: 1,
            grader: "G1",
          },
        ],
      },
    };
  if (engine === "vllm")
    return {
      ...keys,
      request,
      render: { messages },
      response: {
        body: { model: "M", choices: [{ index: 0, finish_reason: "stop", message: response.message }] },
      },
    };
  if (engine === "ollama") {
    const ps = { models: [{ name: "M", digest: "a".repeat(64), context_length: 4096 }] };
    return {
      ...keys,
      before: ps,
      request: { model: "M", messages, options: { num_predict: 128, temperature: 0 } },
      actual: { messages },
      response: { ...response, done: true },
      after: ps,
    };
  }
  return { ...keys, request, retrieval: [messages[0].content], actual: { messages }, response };
}
function Grades({ c, list }: { c: Words; list: BasisGrade[] }) {
  return (
    <div className={style.row} data-bi-grades="">
      <strong>{c.grade}</strong>
      {list.map((v, i) => (
        <div key={i}>
          #{i + 1} · {c.gradeStatus[v.kind]} · <bdi>{v.judge || "—"}</bdi> · <bdi>{v.rubric || "—"}</bdi> ·{" "}
          {v.score ?? "—"} · {v.pass === undefined ? "—" : v.pass ? "✓" : "✗"}
        </div>
      ))}
      {list.length > 1 && <small role="status">{c.compare}</small>}
    </div>
  );
}
function Pieces({ label, segments }: { label: string; segments: string[] }) {
  return segments.length ? (
    <details>
      <summary>
        {label} · {segments.length}
      </summary>
      {segments.map((s, i) => (
        <pre dir="auto" tabIndex={0} key={i}>
          #{i + 1} · {s}
        </pre>
      ))}
    </details>
  ) : null;
}
type Loader = "read" | "regrade" | "accept";
export default function BasisInput({ locale, side, value, onChange }: Props) {
  const c = inputWords(locale);
  const [engine, select] = useState<Engine>("manual");
  const [raw, type] = useState(""),
    [runs, show] = useState<Run[]>([]);
  const [idx, pick] = useState(-1);
  const [form, set] = useState<Run>(manualRun);
  const [error, warn] = useState<Loader>(),
    [busy, wait] = useState<Loader>();
  const [delivered, attest] = useState(false),
    [verified, verify] = useState(false),
    [exception, approve] = useState(false);
  const [grades, score] = useState<BasisGrade[]>([]);
  const ticket = useRef(0),
    reader = useRef<FileReader>();
  const anchor = useRef<HTMLButtonElement>(null),
    enable = useRef<HTMLSelectElement>(null);
  const manual = engine === "manual";
  const run = manual ? form : runs[idx];
  const noted = run && ["late", "retry", "superseded"].includes(run.status);
  const canDeliver = !!run && canWitness(run) && (!noted || exception);
  const verifiable = !!run && canDeliver && delivered && validIds(form) && canVerify(run);
  useLayoutEffect(() => {
    const seq = ticket,
      r = reader;
    return () => {
      seq.current++;
      r.current?.abort();
    };
  }, []);
  function cancel() {
    ticket.current++;
    reader.current?.abort();
    reader.current = undefined;
    wait(undefined);
    warn(undefined);
  }
  function reset() {
    attest(false);
    verify(false);
    approve(false);
  }
  function choose(list: Run[], i: number) {
    cancel();
    reset();
    show(list);
    pick(i);
    set(list[i] ?? manualRun());
    score(list[i]?.grade ? [list[i].grade!] : []);
  }
  function clear() {
    choose([], -1);
    type("");
    onChange(undefined);
    requestAnimationFrame(() => enable.current?.focus());
  }
  function change(v: Partial<Run>) {
    cancel();
    reset();
    set({ ...form, ...v });
  }
  function readFile(f: File) {
    if (f.size > 1048576 || !f.size) throw Error("file");
    return new Promise<string>((resolve, reject) => {
      const r = (reader.current = new FileReader());
      r.onload = () => {
        try {
          resolve(new TextDecoder("utf-8", { fatal: true }).decode(r.result as ArrayBuffer));
        } catch {
          reject(Error("file"));
        }
      };
      r.onerror = r.onabort = () => reject(Error("file"));
      r.readAsArrayBuffer(f);
    });
  }
  async function load(action: Loader, file?: File) {
    cancel();
    if (action === "read") {
      choose([], -1);
      if (file) type("");
    }
    const id = ticket.current;
    wait(action);
    try {
      if (action === "accept" && run) {
        const data = await witness({ run, meta: form, delivered, verified, exception });
        if (ticket.current !== id) return;
        // No file object, source document or unselected attempt survives acceptance.
        show([]);
        pick(-1);
        set(manualRun());
        type("");
        reset();
        onChange(data);
        requestAnimationFrame(() => anchor.current?.focus());
      } else if (engine !== "manual") {
        const input = file ? await readFile(file) : raw;
        if (id !== ticket.current) return;
        const all = await readBasisInput(input, engine);
        if (id !== ticket.current) return;
        if (action === "read") choose(all, all.length === 1 ? 0 : -1);
        else if (run) score([...grades, regrade(run, all)]);
      }
    } catch {
      if (id === ticket.current) warn(action);
    } finally {
      if (id === ticket.current) {
        wait(undefined);
        reader.current = undefined;
      }
    }
  }
  const metaFields = (key: keyof RunIds) => (
    <label key={key}>
      {c.ids[key]}
      <input
        {...{ ["data-bi-" + key]: "" }}
        autoComplete="off"
        spellCheck={false}
        value={form[key]}
        disabled={!!busy || (!manual && !!run?.[key])}
        dir="auto"
        maxLength={256}
        inputMode={["budget", "candidate", "attempt"].includes(key) ? "numeric" : "text"}
        placeholder={key === "settings" ? "temperature=0" : undefined}
        onChange={(e) => change({ [key]: e.target.value })}
      />
    </label>
  );
  if (value)
    return (
      <section className={css.box} data-basis-input={side}>
        <strong role="status">
          {c.engines[value.engine]} · {value.confirmed && value.stable ? c.accepted : c.pending}
        </strong>
        <Pieces label={c.source} segments={value.segments} />
        <Pieces label={c.answer} segments={[value.answer].filter(Boolean)} />
        {grades.length > 0 && <Grades c={c} list={grades} />}
        <button type="button" ref={anchor} className="cc-link" data-bi-clear="" onClick={clear}>
          {c.clear}
        </button>
      </section>
    );
  return (
    <section data-basis-input={side} className={css.box + " " + style.box} aria-busy={!!busy}>
      <label>
        {c.engine}
        <select
          ref={enable}
          data-bi-engine=""
          value={engine}
          onChange={(e) => {
            choose([], -1);
            type("");
            select(e.target.value as Engine);
          }}
        >
          {engines.map((k) => (
            <option key={k} value={k}>
              {c.engines[k]}
            </option>
          ))}
        </select>
      </label>
      {manual ? (
        <>
          <small>{c.hint}</small>
          <label>
            {c.source}
            <textarea
              data-bi-source=""
              autoComplete="off"
              spellCheck={false}
              dir="auto"
              maxLength={131072}
              rows={3}
              disabled={!!busy}
              value={form.segments[0] ?? ""}
              onChange={(e) => change({ segments: [e.target.value] })}
            />
          </label>
          <label>
            {c.answer}
            <textarea
              data-bi-answer=""
              autoComplete="off"
              spellCheck={false}
              dir="auto"
              maxLength={131072}
              rows={2}
              disabled={!!busy}
              value={form.answer}
              onChange={(e) => change({ answer: e.target.value })}
            />
          </label>
        </>
      ) : (
        <>
          <small>{c.content}</small>
          <details>
            <summary>{c.format}</summary>
            <pre tabIndex={0} dir="ltr">
              {JSON.stringify(example(engine), null, 2)}
            </pre>
          </details>
          <label>
            {c.bundle}
            <input
              data-bi-file=""
              type="file"
              accept=".json,.jsonl,.ndjson,.txt"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                if (f) void load("read", f);
              }}
            />
          </label>
          <textarea
            data-bi-raw=""
            aria-label={c.bundle}
            dir="auto"
            autoComplete="off"
            spellCheck={false}
            rows={3}
            maxLength={1048576}
            value={raw}
            onChange={(e) => {
              type(e.target.value);
              choose([], -1);
            }}
          />
          <button
            type="button"
            className="cc-button"
            data-bi-read=""
            disabled={!raw.trim() || !!busy}
            onClick={() => void load("read")}
          >
            {c.read}
          </button>
          {runs.length > 0 && (
            <label>
              {c.choose}
              <select data-bi-choice="" value={idx} onChange={(e) => choose(runs, Number(e.target.value))}>
                <option value="-1">—</option>
                {runs.map((x, i) => (
                  <option key={i} value={i}>
                    #{i + 1} · {c.states[x.status]} · {x.answer.slice(0, 48) || "—"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {run && (
            <>
              {run.protocol && <small dir="auto">{run.protocol}</small>}
              <Pieces label={c.before} segments={run.requested} />
              <Pieces label={c.retrieval} segments={run.retrieval} />
              <Pieces label={c.rendered} segments={run.rendered} />
              <Pieces label={c.source} segments={run.segments} />
              <Pieces label={c.answer} segments={[run.answer].filter(Boolean)} />
              {Array.from(new Set(run.warnings)).map((k) => (
                <small key={k}>{c.warnings[k]}</small>
              ))}
              {run.grade && (
                <>
                  <Grades c={c} list={grades} />
                  <label>
                    {c.update}
                    <input
                      data-bi-regrade=""
                      type="file"
                      accept=".json"
                      disabled={!!busy || grades.length >= 8}
                      onChange={(e) => {
                        const f = e.currentTarget.files?.[0];
                        e.currentTarget.value = "";
                        if (f) void load("regrade", f);
                      }}
                    />
                  </label>
                </>
              )}
              {noted && (
                <label>
                  <input
                    type="checkbox"
                    data-bi-exception=""
                    disabled={!!busy}
                    checked={exception}
                    onChange={(e) => {
                      reset();
                      approve(e.target.checked);
                    }}
                  />
                  {c.selected}
                </label>
              )}
            </>
          )}
        </>
      )}
      {run && (
        <>
          <div className={css.columns}>{items.map(metaFields)}</div>
          <small>{c.note}</small>
          <label>
            <input
              type="checkbox"
              data-bi-delivered=""
              checked={delivered}
              disabled={!canDeliver || !!busy}
              onChange={(e) => {
                attest(e.target.checked);
                verify(false);
              }}
            />
            {c.check}
          </label>
          <label>
            <input
              type="checkbox"
              data-bi-verified=""
              checked={verified}
              disabled={!verifiable || !!busy}
              onChange={(e) => verify(e.target.checked)}
            />
            {c.valid}
          </label>
        </>
      )}
      {error && <strong role="alert">{error === "regrade" ? c.invalid : c.src.failed}</strong>}
      <div className={css.row}>
        <button
          type="button"
          className="cc-button"
          data-bi-accept=""
          disabled={!!busy || !run || (manual && !canDeliver) || (!!noted && !exception)}
          onClick={() => void load("accept")}
        >
          {c.accept}
        </button>
        <button type="button" className="cc-link" data-bi-clear="" onClick={clear}>
          {c.clear}
        </button>
      </div>
    </section>
  );
}
