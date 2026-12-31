"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { ruleText } from "./recheck-rules-text";
import { exampleRules, firstDifference, reviewRules } from "./recheck-rules";
import { readRules, type DraftIssue } from "./recheck-rules-parse";
import { importedToolChecks, assertionLimit } from "./recheck-rules-assertions";
import { useFocusAfterAction } from "./useFocusAfterAction";
import type { ReviewPair } from "./recheck-types";
import { RecheckRulesStep } from "./RecheckRulesStep";
import css from "./PortableReview.module.css";

const action = "analysis-action";
type Text = ReturnType<typeof ruleText>;
function AssertFile({ c }: { c: Text }) {
  const [result, show] = useState<ReturnType<typeof importedToolChecks>>();
  const [invalid, fail] = useState(false);
  const [busy, wait] = useState(false);
  const request = useRef(0),
    picker = useRef<HTMLInputElement>(null),
    notice = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(notice);
  useEffect(
    () => () => {
      request.current++;
    },
    [],
  );
  function clear() {
    request.current++;
    show(undefined);
    fail(false);
    wait(false);
    focus();
  }
  async function load(file: File) {
    const id = ++request.current;
    wait(true);
    fail(false);
    show(undefined);
    try {
      if (!file.size || file.size > assertionLimit) throw Error();
      const data = await file.arrayBuffer();
      if (id !== request.current) return;
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(data);
      show(importedToolChecks(raw));
    } catch {
      if (id === request.current) fail(true);
    } finally {
      if (id === request.current) {
        wait(false);
        focus();
      }
    }
  }
  return (
    <details className={css.panel} data-rule-external="">
      <summary>{c.external}</summary>
      <p>{c.evidence}</p>
      <div className={css.actions}>
        <button className={action} type="button" data-rule-open="" onClick={() => picker.current?.click()}>
          {c.choose}
        </button>
        <input
          ref={picker}
          hidden
          type="file"
          data-rule-promptfoo=""
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = "";
            if (f) void load(f);
          }}
        />
        {(result || invalid || busy) && (
          <button className={action} type="button" data-rule-clear="" onClick={clear}>
            {c.clear}
          </button>
        )}
      </div>
      <div role="status" aria-busy={busy} tabIndex={-1} ref={notice} data-rule-status="">
        {invalid && c.failed}
        {result && (
          <div className={css.waitFacts}>
            {(Object.keys(result) as (keyof typeof result)[]).map((k) => (
              <span key={k}>
                {{ ...c.pf, ...c.status }[k]} <b data-rule-check={k}>{result[k]}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

type Props = { pair: ReviewPair; rules: string; onRules: (raw: string) => void; comparable: boolean };
export function RecheckRules({ pair, rules, onRules, comparable }: Props) {
  const c = ruleText(useInterfaceText());
  const [form, set] = useState<{
    source: string;
    draft: string;
    previous?: string;
    issue?: DraftIssue;
    message?: "saved" | "restored";
  }>({ source: rules, draft: rules });
  if (form.source !== rules) set({ source: rules, draft: rules });
  const input = useRef<HTMLTextAreaElement>(null),
    notice = useRef<HTMLDivElement>(null);
  const focus = useFocusAfterAction(notice);
  const reviews = useMemo(() => reviewRules(pair, rules), [pair, rules]);
  const diff = firstDifference(reviews, comparable);
  function edit(value: string) {
    set({ ...form, draft: value, message: undefined, issue: undefined });
  }
  function apply() {
    const candidate = readRules(form.draft);
    if (candidate.issue) {
      set({ ...form, issue: candidate.issue, message: undefined });
      input.current?.focus();
      return;
    }
    set({ source: form.draft, draft: form.draft, previous: rules, message: "saved" });
    onRules(form.draft);
    focus();
  }
  function undo() {
    const raw = form.previous;
    if (raw === undefined) return;
    set({ source: raw, draft: raw, message: "restored" });
    onRules(raw);
    focus();
  }
  const pending = form.draft !== rules;
  const issue = form.issue ?? (!pending && rules ? readRules(rules).issue : undefined);
  const result = (["A", "B"] as const).filter((side) => !!reviews[side]);
  return (
    <details className={css.panel} data-rule="">
      <summary>{c.title}</summary>
      <p>{c.hint}</p>
      <RecheckRulesStep key={rules} raw={form.draft} append={edit} />
      <details className={css.card}>
        <summary>{c.help}</summary>
        <p>{c.steps}</p>
        <p>{c.mapping}</p>
      </details>
      <div className={css.actions}>
        <button
          type="button"
          className={action}
          data-rule-example=""
          onClick={() => {
            edit(exampleRules);
            input.current?.focus();
          }}
        >
          {c.example}
        </button>
        <button
          type="button"
          className={action}
          data-rule-none=""
          onClick={() => {
            edit('{"steps":[]}');
            input.current?.focus();
          }}
        >
          {c.none}
        </button>
      </div>
      <label className={css.paste}>
        {c.input} · JSON
        <textarea
          ref={input}
          data-rule-input=""
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          rows={6}
          aria-invalid={!!issue}
          dir="ltr"
          value={form.draft}
          onChange={(e) => edit(e.target.value)}
          placeholder={'{"steps":[{"name":"lookup","arguments":{"sku":"0032"}}]}'}
        />
      </label>
      {issue && (
        <p role="alert" data-rule-error={issue}>
          {c.issue[issue]}
        </p>
      )}
      <div className={css.actions}>
        <button
          className={action}
          type="button"
          data-rule-save=""
          onClick={apply}
          disabled={!pending || !form.draft.trim()}
        >
          {c.save}
        </button>
        {form.previous !== undefined && (
          <button className={action} type="button" data-rule-undo="" onClick={undo}>
            {c.undo}
          </button>
        )}
      </div>
      <div role="status" ref={notice} tabIndex={-1} data-rule-notice="">
        {pending && rules && <p className={css.note}>{c.pending}</p>}
        {form.message && c[form.message]}
        {rules && !result.length && !issue && <p>{c.need}</p>}
        {diff && (
          <p className={css.note} data-rule-first="">
            {c.first} · {reviews.A?.findings.includes(diff) ? "A" : "B"} · {c.stages[diff.stage]} ·{" "}
            {c.reason[diff.reason]} {diff.line && " · L" + diff.line} <bdi dir="ltr">{diff.path}</bdi>
          </p>
        )}
        {!!result.length && (
          <div className={css.sourceGrid}>
            {result.map((side) => {
              const review = reviews[side]!;
              return (
                <div key={side} className={css.card}>
                  <strong data-rule-verdict={side}>
                    {" "}
                    {side} · {c.status[review.grade.verdict]}
                  </strong>
                  {(["call", "link", "final"] as const).map((stage) => (
                    <p key={stage}>
                      {c.stages[stage]} · {c.status[review.stages[stage]]}
                    </p>
                  ))}
                  {!!review.findings.length && (
                    <details data-rule-issues={side}>
                      <summary>
                        {c.fields} · {review.findings.length}
                      </summary>
                      {review.findings.map((item, i) => (
                        <p key={i} data-rule-reason={item.reason}>
                          {c.reason[item.reason]}
                          {item.line && " · L" + item.line} <bdi dir="ltr">{item.path}</bdi>
                        </p>
                      ))}
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
      <AssertFile c={c} />
    </details>
  );
}
