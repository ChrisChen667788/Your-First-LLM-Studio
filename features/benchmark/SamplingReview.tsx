"use client";

import { useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { samplingCopy } from "./sampling-copy";
import {
  blankSampling,
  compareSampling,
  readSampling,
  samplingEstimate,
  samplingExample,
  samplingKeys,
  samplingSize,
  type SamplingDraft,
  type SamplingPair,
  type SamplingProblem,
  type SamplingReview as Review,
} from "./sampling-review";
import css from "./SamplingReview.module.css";
import base from "./ToolReplay.module.css";

type Label = ReturnType<typeof samplingCopy>;
type Snapshot = { pair: SamplingPair; review: Review; demo: boolean };
const endpoints = {
  ollama: "Ollama · /api/chat",
  chat: "Chat Completions · /v1/chat/completions",
  lmstudio: "LM Studio · /api/v1/chat",
};
const exampleEvidence = '{"effective_parameters":{"temperature":0}}';
const filled = (d: SamplingDraft) => !!(d.endpoint || d.request || d.reported || d.preset || d.selectionSeed);

function Side({
  side,
  draft,
  issue,
  edit,
  warn,
  l,
}: {
  side: string;
  draft: SamplingDraft;
  issue?: SamplingProblem;
  edit: (value: SamplingDraft) => void;
  warn: (issue: SamplingProblem) => void;
  l: Label;
}) {
  const endpoint = draft.endpoint;
  function change(patch: Partial<SamplingDraft>) {
    const next = { ...draft, ...patch };
    if (samplingSize(next.request + next.reported + next.selectionSeed)) warn("large");
    else edit(next);
  }
  return (
    <section className={base.side} aria-label={side}>
      <header>
        <strong>
          {l.request} {side}
        </strong>
        <span>≤ 8 KiB</span>
      </header>
      <label>
        {l.endpoint} {side}
        <select
          value={endpoint}
          onChange={(e) => change({ endpoint: e.currentTarget.value as SamplingDraft["endpoint"] })}
        >
          <option value="">{l.choose}</option>
          {Object.entries(endpoints).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {l.request} {side} · JSON
        <textarea
          data-request={side}
          value={draft.request}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="none"
          autoComplete="off"
          rows={5}
          onChange={(e) => change({ request: e.currentTarget.value })}
          placeholder={endpoint === "ollama" ? '{"options":{}}' : "{}"}
        />
      </label>
      {endpoint && <p className={css.keys}>{samplingKeys[endpoint].join(" · ")}</p>}
      <details className={css.details}>
        <summary>{l.optional}</summary>
        <p>{l.evidence}</p>
        <label>
          {l.reported} {side} · JSON
          <textarea
            value={draft.reported}
            data-reported={side}
            rows={3}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            autoComplete="off"
            placeholder={exampleEvidence}
            onChange={(e) => change({ reported: e.currentTarget.value })}
          />
        </label>
        <label>
          {l.selection}
          <input
            type="text"
            value={draft.selectionSeed}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="none"
            onChange={(e) => change({ selectionSeed: e.currentTarget.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={draft.preset}
            onChange={(e) => change({ preset: e.currentTarget.checked })}
          />{" "}
          {l.preset}
        </label>
      </details>
      {issue && (
        <p role="alert" data-problem={issue}>
          {l.error[issue]}
        </p>
      )}
    </section>
  );
}

function Result({ review: r, l, demo }: { review: Review; l: Label; demo: boolean }) {
  const [tasks, setTasks] = useState("1"),
    [rounds, setRounds] = useState("2");
  const calls = samplingEstimate(r, Number(tasks), Number(rounds));
  const value = (entry: Review["rows"][number]["sides"][number]["request"]) =>
    entry ? (entry.value ?? "null") : l.omitted;
  return (
    <>
      <div role="status" className={css.summary} data-action={r.action}>
        <div className={css.actions}>
          {demo && <span className="analysis-badge">{l.demo}</span>}
          <strong>{l.plan[r.action]}</strong>
        </div>
        <div className={css.actions}>
          <span>
            {l.changed} · <b data-changed="">{r.changed.length}</b>
          </span>
          <span>
            {l.unverified} · <b>{r.unverified}</b>
          </span>
          <span>
            {l.selectionResult} · {l.states[r.selection]}
          </span>
          <span>
            {l.sent} · <b data-sent="">{r.dispatched}</b>
          </span>
        </div>
      </div>
      {r.rows.length ? (
        <ul aria-label={l.parameter} className={css.table}>
          {r.rows.map(({ key, intent, reported, sides }) => (
            <li key={key} data-key={key} data-change={intent} className={css.row}>
              <div className={css.name}>
                <strong>{key === "budget" ? l.budget : key === "seed" ? l.generation : key}</strong>
                <span className="analysis-badge" data-tone={intent === "different" ? "warn" : undefined}>
                  {l.request} · {l.states[intent]}
                </span>
                <span className="analysis-badge" data-tone={reported === "different" ? "warn" : undefined}>
                  {l.reported} · {l.states[reported]}
                </span>
              </div>
              {sides.map((item, i) => (
                <div key={i} className={css.value}>
                  <b>{i ? "B" : "A"}</b>
                  <span>
                    {l.request} <b>{value(item.request)}</b> {key === "budget" && item.request?.field}
                  </span>
                  <span>
                    {l.reported} <b>{value(item.reported)}</b> {key === "budget" && item.reported?.field}
                  </span>
                  {(item.match === "different" || item.match === "field") && (
                    <strong className="analysis-badge" data-tone="bad">
                      {l.mismatch}
                    </strong>
                  )}
                </div>
              ))}
            </li>
          ))}
        </ul>
      ) : (
        <p>{l.none}</p>
      )}
      {r.rows.length > 0 && r.action !== "align" && (
        <fieldset className={css.estimate}>
          <legend>{l.control}</legend>
          <div className={css.actions}>
            <label>
              {l.tasks} · 1–256
              <input
                type="number"
                min={1}
                max={256}
                step={1}
                required
                value={tasks}
                onChange={(e) => setTasks(e.currentTarget.value)}
              />
            </label>
            <label>
              {l.rounds} · 1–10
              <input
                type="number"
                min={1}
                max={10}
                step={1}
                required
                value={rounds}
                onChange={(e) => setRounds(e.currentTarget.value)}
              />
            </label>
            <output>
              {l.expected} · <b data-estimate="">{calls ?? "—"}</b>
            </output>
          </div>
          <p>{l.formula}</p>
        </fieldset>
      )}
      <p>{l.limit}</p>
    </>
  );
}

export default function SamplingReview() {
  const l = samplingCopy(useInterfaceText());
  const [pair, setPair] = useState<SamplingPair>(blankSampling);
  const [saved, setSaved] = useState<Snapshot>();
  const [issues, setIssues] = useState<(SamplingProblem | undefined)[]>([]);
  const [pending, setPending] = useState<"sample" | "reset">();
  const dirty = pair !== saved?.pair;
  const any = pair.some(filled) || !!saved;
  function update(next: SamplingPair) {
    setPending(undefined);
    setIssues([]);
    setPair(next);
  }
  function apply(next: SamplingPair, demo = false) {
    const [a, b] = next.map(readSampling);
    setPending(undefined);
    if (!a.ok || !b.ok) {
      setIssues([a.ok ? undefined : a.problem, b.ok ? undefined : b.problem]);
      return;
    }
    update(next);
    setSaved({ pair: next, demo, review: compareSampling(a.data, b.data) });
  }
  function replace(kind: "sample" | "reset") {
    if (kind === "sample") apply(samplingExample(), true);
    else {
      update(blankSampling());
      setSaved(undefined);
    }
  }
  const hasIssue = issues.some(Boolean);
  return (
    <div className={base.panel + " " + base.grid + " " + css.root}>
      <p>{l.intro}</p>
      <div className={css.actions}>
        <button
          className="analysis-action"
          type="button"
          data-sample=""
          onClick={() => (any ? setPending("sample") : replace("sample"))}
        >
          {l.example}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-swap=""
          disabled={!any}
          onClick={() => {
            const flipped: SamplingPair = [pair[1], pair[0]];
            if (!dirty && saved) apply(flipped, saved.demo);
            else update(flipped);
          }}
        >
          {l.swap}
        </button>
        <button
          className="analysis-action"
          type="button"
          data-reset=""
          disabled={!any}
          onClick={() => setPending("reset")}
        >
          {l.clear}
        </button>
      </div>
      {pending && (
        <div className={css.actions}>
          <span role="alert">{l.warn}</span>
          <button className="analysis-action" type="button" data-cancel="" onClick={() => setPending(undefined)}>
            {l.cancel}
          </button>
          <button className="analysis-action" type="button" data-replace="" onClick={() => replace(pending)}>
            {pending === "reset" ? l.clear : l.confirm}
          </button>
        </div>
      )}
      <div className={base.sides}>
        {pair.map((d, i) => (
          <Side
            key={i}
            l={l}
            side={i ? "B" : "A"}
            draft={d}
            issue={issues[i]}
            edit={(next) => update(i ? [pair[0], next] : [next, pair[1]])}
            warn={(issue) => {
              setPending(undefined);
              setIssues(i ? [issues[0], issue] : [issue, issues[1]]);
            }}
          />
        ))}
      </div>
      <div className={css.actions}>
        <button
          type="button"
          data-apply=""
          className="analysis-action"
          onClick={() => apply(pair, !dirty && !!saved?.demo)}
        >
          {l.save}
        </button>
        {saved && (dirty || hasIssue) && (
          <>
            <button type="button" data-restore="" className="analysis-action" onClick={() => update(saved.pair)}>
              {l.restore}
            </button>
            <span role="status">{hasIssue ? l.prior : l.dirty}</span>
          </>
        )}
      </div>
      {saved && !dirty && !hasIssue && <Result l={l} review={saved.review} demo={saved.demo} />}
    </div>
  );
}
