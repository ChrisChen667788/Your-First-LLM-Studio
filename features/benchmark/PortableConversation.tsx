"use client";

import { useMemo, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import type { PortableSide } from "./portable-types";
import type { ScoredReply } from "./portable-review";
import { outstanding } from "./portable-scope";
import { prepareIntake, type IntakeProps } from "./portable-intake";
import { scopeText } from "./portable-scope-text";
import {
  chatBytes,
  readChatParagraphs,
  selectChatParagraphs,
  chatSummary,
  copyChatSummary,
  chatEntry,
  chatSegment,
  chatStarts,
  ChatImportError,
  readChatLog,
  type ChatLog,
} from "./portable-conversation";
import { conversationLabels } from "./portable-conversation-text";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { saveLocal } from "./PortableQueue";
import { useInitialMaterial } from "./useInitialMaterial";
import css from "./PortableReview.module.css";

function Summary({ text }: { text: string }) {
  const c = conversationLabels(useInterfaceText());
  const [status, setStatus] = useState<"copied" | "denied" | "saved" | "saveError">();
  const [busy, wait] = useState(false);
  return (
    <details>
      <summary>{c.share}</summary>
      <pre data-chat-summary="" dir="ltr">
        {text}
      </pre>
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-chat-copy=""
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              setStatus((await copyChatSummary(text, navigator.clipboard)) ? "copied" : "denied");
            } catch {
              setStatus("denied");
            } finally {
              wait(false);
            }
          }}
        >
          {c.copy}
        </button>
        <button
          type="button"
          className="analysis-action"
          data-chat-save=""
          onClick={() => {
            try {
              saveLocal(text, "conversation-summary.json");
              setStatus("saved");
            } catch {
              setStatus("saveError");
            }
          }}
        >
          {c.save}
        </button>
      </div>
      {status && (
        <p role="status" data-chat-share-status={status}>
          {c[status]}
        </p>
      )}
    </details>
  );
}
function PickParagraphs({ parts, use }: { parts: string[]; use: (log: ChatLog) => void }) {
  const c = conversationLabels(useInterfaceText());
  const [user, setUser] = useState(0),
    [reply, setReply] = useState(0);
  const [invalid, fail] = useState(false);
  return (
    <div className={css.card}>
      <p>{c.manualWarning}</p>
      {(["user", "assistant"] as const).map((role) => {
        const isUser = role === "user",
          value = isUser ? user : reply;
        return (
          <div key={role}>
            <label>
              {c.role[role]}
              <select
                data-chat-part={role}
                value={value}
                disabled={!isUser && !user}
                onChange={(e) => {
                  fail(false);
                  if (isUser) {
                    setUser(+e.target.value);
                    setReply(0);
                  } else setReply(+e.target.value);
                }}
              >
                <option value={0}>{c.choose}</option>
                {parts.map((p, i) => (
                  <option value={i + 1} key={i} disabled={isUser ? i + 1 === parts.length : i + 1 <= user}>
                    {c.paragraph} {i + 1} · {p.length}
                  </option>
                ))}
              </select>
            </label>
            {!!value && <pre dir="auto">{parts[value - 1]}</pre>}
          </div>
        );
      })}
      <button
        type="button"
        className="analysis-action"
        disabled={!user || !reply}
        data-chat-use-parts=""
        onClick={() => {
          try {
            use(selectChatParagraphs(parts, user, reply));
          } catch {
            fail(true);
          }
        }}
      >
        {c.use}
      </button>
      {invalid && <p role="alert">{c.problems.size}</p>}
    </div>
  );
}

export function PortableConversation({ plan, active, rows, accept }: IntakeProps) {
  const t = useInterfaceText(),
    c = conversationLabels(t),
    scope = scopeText(t);
  const [log, setLog] = useState<ChatLog>();
  const [done, setDone] = useState(false),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState<ChatImportError["problem"]>();
  const [side, setSide] = useState<PortableSide>("A"),
    [line, setLine] = useState(0);
  const [end, setEnd] = useState(0),
    [start, setStart] = useState(0);
  const [confirmed, approve] = useState<ScoredReply[]>();
  const [parts, setParts] = useState<string[]>(),
    [manual, setManual] = useState(false),
    [context, include] = useState(false);
  const [reveal, show] = useState(false);
  const chooser = useRef<HTMLInputElement>(null),
    open = useRef<HTMLButtonElement>(null),
    feedback = useRef<HTMLDivElement>(null),
    serial = useRef(0);
  const focusOpen = useFocusAfterAction(open),
    focusFeedback = useFocusAfterAction(feedback);
  const pending = outstanding(plan, active, rows);
  const available = (["A", "B"] as const).filter((s) => pending[s].length);
  const target = pending[side].length ? side : (available[0] ?? side);
  const task = pending[target].includes(line) ? line : 0;
  const starts = useMemo(() => (log && end ? chatStarts(log, end) : []), [log, end]);
  const segment = useMemo(() => (log && start && end ? chatSegment(log, start, end) : undefined), [log, start, end]);
  const preview = useMemo(
    () => (segment?.ready && task ? prepareIntake(plan, active, rows, target, [chatEntry(segment, task)]) : undefined),
    [plan, active, rows, segment, target, task],
  );

  function clearChoice() {
    approve(undefined);
    setDone(false);
    setProblem(undefined);
    show(false);
    include(false);
  }
  function clear() {
    serial.current++;
    clearChoice();
    setLog(undefined);
    setParts(undefined);
    setManual(false);
    setBusy(false);
    setEnd(0);
    setStart(0);
    setLine(0);
  }
  async function load(files: FileList | File[]) {
    if (!files.length) return;
    clear();
    const id = serial.current;
    setBusy(true);
    try {
      if (files.length !== 1) throw new ChatImportError("unknown");
      const file = files[0];
      if (file.size > chatBytes) throw new ChatImportError("size");
      const data = await file.arrayBuffer();
      if (id === serial.current) {
        const text = new TextDecoder("utf-8", { fatal: true }).decode(data);
        if (/\.(?:md|txt)$/i.test(file.name) && !/^\s*(?:\{|\[)/.test(text)) setParts(readChatParagraphs(text));
        else setLog(readChatLog(text));
      }
    } catch (e) {
      if (id === serial.current) setProblem(e instanceof ChatImportError ? e.problem : "invalid");
    } finally {
      if (id === serial.current) {
        setBusy(false);
        focusFeedback();
      }
    }
  }

  useInitialMaterial((files) => {
    if (files[0] && pending.total) void load([files[0]]);
  });
  const verdict = (changed: boolean | undefined) => (changed === undefined ? c.unknown : changed ? c.changed : c.match);
  const format = (n?: { chars: number; bytes: number }) => (n ? `${n.chars} ${c.chars} · ${n.bytes} B` : c.unknown);
  const empty = <option value={0}>{c.choose}</option>;
  return (
    <div
      data-conversation=""
      className={css.panel}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (pending.total) void load(e.dataTransfer.files);
      }}
    >
      <p>
        {c.hint} {c.plain}
      </p>
      <input
        hidden
        type="file"
        ref={chooser}
        data-chat-file=""
        onChange={(e) => {
          const files = e.currentTarget.files;
          if (files && pending.total) void load(files);
          e.currentTarget.value = "";
        }}
      />
      <div className={css.actions}>
        <button
          type="button"
          className="analysis-action"
          data-chat-open=""
          ref={open}
          disabled={!pending.total}
          onClick={() => chooser.current?.click()}
        >
          {c.open}
        </button>
        {(busy || log || parts || problem) && (
          <button
            type="button"
            data-chat-clear=""
            className="analysis-action"
            onClick={() => {
              clear();
              focusOpen();
            }}
          >
            {c.remove}
          </button>
        )}
      </div>
      <div tabIndex={-1} ref={feedback} data-chat-feedback="" aria-busy={busy}>
        {problem && (
          <p role="alert" data-chat-error={problem}>
            {c.problems[problem]}
          </p>
        )}
        {done && (
          <p role="status" data-chat-done="">
            {c.done}
          </p>
        )}
        {!pending.total && <p role="status">{scope.complete}</p>}
        {parts && pending.total > 0 && (
          <PickParagraphs
            parts={parts}
            use={(next) => {
              clear();
              setManual(true);
              setLog(next);
              setStart(1);
              setEnd(2);
              focusFeedback();
            }}
          />
        )}
        {log && pending.total > 0 && (
          <>
            {!!log.unrecognized && (
              <p className={css.note}>
                {c.skipped} · {log.unrecognized}
              </p>
            )}
            {manual ? (
              <p>{c.manual}</p>
            ) : (
              <>
                <label>
                  {c.end}
                  <select
                    data-chat-end=""
                    value={end}
                    onChange={(e) => {
                      clearChoice();
                      setEnd(+e.currentTarget.value);
                      setStart(0);
                      setLine(0);
                    }}
                  >
                    {empty}
                    {log.ends.map((m) => (
                      <option key={m.number} value={m.number}>
                        #{m.number} · {c.role.assistant} ← #{m.parent}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {c.start}
                  <select
                    data-chat-start=""
                    disabled={!end}
                    value={start}
                    onChange={(e) => {
                      clearChoice();
                      setStart(+e.currentTarget.value);
                      setLine(0);
                    }}
                  >
                    {empty}
                    {starts.map((m) => (
                      <option key={m.number} value={m.number}>
                        #{m.number} · {c.role[m.role]}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {segment && (
              <>
                <div className={css.card} data-chat-comparison="">
                  <p>{c.meaning}</p>
                  <div data-chat-model="">
                    {c.model} · <bdi>{segment.answer.model ?? c.unknown}</bdi>
                  </div>
                  {new Set(segment.models).size > 1 && (
                    <p data-chat-switch="" className={css.note}>
                      {c.switch}
                    </p>
                  )}
                  <div data-chat-system="">
                    {c.system} · {verdict(segment.systemChanged)}
                  </div>
                  <div data-chat-question="">
                    {c.question} · {verdict(segment.questionChanged)}
                  </div>
                  <div data-chat-order="">
                    {c.order} · {verdict(segment.orderChanged)}
                  </div>
                  <div data-chat-all="">
                    {c.all} · {verdict(segment.changed)}
                  </div>
                  <div data-chat-documents="">
                    {c.doc} · {segment.omitted ?? c.unknown}
                  </div>
                  <div>
                    {c.original} · {format(segment.original)}
                  </div>
                  <div>
                    {c.actual} · {format(segment.actual)}
                  </div>
                  <div data-chat-tokens="">
                    {c.tokens} · {segment.tokens ?? c.unknown}
                  </div>
                  <div data-chat-input-cut="">
                    {c.inCut} · {segment.inputCut ? c.flagged : c.unknown}
                  </div>
                  <div data-chat-output-cut="">
                    {c.outCut} · {segment.outputCut ? c.flagged : c.unknown}
                  </div>
                  <div data-chat-range="">
                    {c.files} · {manual ? c.unknown : segment.attachments}
                    <br />
                    {c.refs} · {manual ? c.unknown : segment.references}
                  </div>
                  <Summary key={"summary-" + start + "-" + end} text={chatSummary(segment, manual)} />
                  {segment.sensitive ? (
                    <p className={css.note} role="alert">
                      {c.hidden}
                    </p>
                  ) : (
                    <details
                      key={start + "-" + end}
                      open={reveal}
                      onToggle={(e) => {
                        show(e.currentTarget.open);
                        if (!e.currentTarget.open) include(false);
                      }}
                    >
                      <summary>{c.preview}</summary>
                      {reveal && segment.selected.length > 1 && (
                        <label className={css.confirm}>
                          <input
                            type="checkbox"
                            data-chat-context=""
                            checked={context}
                            onChange={(e) => include(e.target.checked)}
                          />
                          {c.context}
                        </label>
                      )}
                      {reveal &&
                        [...(context ? segment.selected : [segment.question]), segment.answer].map((m) => (
                          <div key={m.number}>
                            <strong>
                              #{m.number} · {c.role[m.role]}
                            </strong>
                            {m.model && (
                              <>
                                {" "}
                                · <bdi>{m.model}</bdi>
                              </>
                            )}
                            <pre dir="auto">{m.text ?? c.unknown}</pre>
                          </div>
                        ))}
                    </details>
                  )}
                </div>
                {!segment.ready && !segment.sensitive && <p role="alert">{c.blocked}</p>}
                {segment.ready && (
                  <>
                    <label>
                      {c.side}
                      <select
                        data-chat-side=""
                        value={target}
                        onChange={(e) => {
                          clearChoice();
                          setSide(e.currentTarget.value as PortableSide);
                          setLine(0);
                        }}
                      >
                        {available.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {c.line}
                      <select
                        data-chat-line=""
                        value={task}
                        onChange={(e) => {
                          clearChoice();
                          setLine(+e.currentTarget.value);
                        }}
                      >
                        {empty}
                        {pending[target].map((n) => (
                          <option key={n} value={n}>
                            #{n}
                          </option>
                        ))}
                      </select>
                    </label>
                    {preview &&
                      ("issue" in preview ? (
                        <p role="alert" data-chat-error={preview.issue}>
                          {scope.issues[preview.issue]}
                        </p>
                      ) : (
                        <>
                          <label className={css.confirm}>
                            <input
                              type="checkbox"
                              checked={confirmed === rows}
                              data-chat-confirm=""
                              onChange={(e) => approve(e.currentTarget.checked ? rows : undefined)}
                            />
                            <span>
                              {target} · #{task} · {c.confirm}
                            </span>
                          </label>
                          <button
                            type="button"
                            data-chat-accept=""
                            disabled={confirmed !== rows}
                            className="analysis-action"
                            onClick={() => {
                              if (confirmed !== rows) return;
                              if (accept(target, preview.stage)) {
                                clear();
                                setDone(true);
                              } else {
                                approve(undefined);
                                setProblem("size");
                              }
                              focusFeedback();
                            }}
                          >
                            {c.accept}
                          </button>
                        </>
                      ))}
                  </>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
