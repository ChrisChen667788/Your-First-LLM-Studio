"use client";

import { useId, useRef, useState } from "react";
import { useInterfaceText } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { eventText } from "./portable-events-text";
import { responseText } from "./portable-response-text";
import {
  parsePortableResponses,
  readResponseFile,
  ResponseError,
  stagePortableResponses,
  type ResponseBindings,
} from "./portable-responses";
import type { PortablePlan, PortableStage, PortableSide } from "./portable-types";

type Props = { plan: PortablePlan; side: PortableSide; accept: (stage: PortableStage) => void };
type Parsed = ReturnType<typeof parsePortableResponses>;
const pageSize = 12;
const control =
  "block mt-1 w-full min-w-0 rounded-md border border-[var(--control)] bg-[var(--paper)] px-2 py-2 text-sm";
const code =
  "min-w-0 rounded-md bg-[var(--rail)] p-2 whitespace-pre-wrap [overflow-wrap:anywhere] text-xs leading-relaxed";
const example =
  '{"custom_id":"…","status":"complete","output":{"n":1},"studio":{"round":1,"mode":"unknown","cache":"unknown"}}';

export function PortableResponses({ plan, side, accept }: Props) {
  const t = useInterfaceText(),
    c = responseText(t),
    issues = eventText(t);
  const [text, setText] = useState("");
  const [error, report] = useState<ResponseError>();
  const [parsed, preview] = useState<Parsed>();
  const [bindings, choose] = useState<ResponseBindings>({});
  const [page, show] = useState(0);
  const [busy, loading] = useState(false);
  const serial = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const focusPreview = useFocusAfterAction(panel);
  const id = useId();
  const data = parsed && stagePortableResponses(plan, parsed, bindings);
  const pages = data ? Math.ceil(data.rows.length / pageSize) : 0;
  const total = data?.stage.replies.length ?? 0;
  const complete = data?.stage.replies.filter((r) => r.state === "complete").length ?? 0;
  const failed = data?.stage.replies.filter((r) => r.state === "error").length ?? 0;

  function invalidate() {
    ++serial.current;
    preview(undefined);
    report(undefined);
    choose({});
    loading(false);
    show(0);
  }
  async function open(file: File) {
    invalidate();
    const ticket = serial.current;
    loading(true);
    const current = () => ticket === serial.current && field.current !== null;
    try {
      const next = await readResponseFile(file, current);
      if (next !== undefined && current()) setText(next);
    } catch (e) {
      if (current()) report(e instanceof ResponseError ? e : new ResponseError("read"));
    } finally {
      if (current()) loading(false);
    }
  }
  function locate(from: number, to = from, one = false) {
    const lines = text.split("\n");
    const start = lines.slice(0, from - 1).reduce((n, line) => n + line.length + 1, 0);
    const end = !one && data?.rows.length === 1 ? text.length : start + lines.slice(from - 1, to).join("\n").length;
    field.current?.focus();
    field.current?.setSelectionRange(start, end);
  }
  function inspect() {
    if (busy) return;
    try {
      const items = parsePortableResponses(text);
      invalidate();
      preview(items);
      focusPreview();
    } catch (e) {
      const fault = e instanceof ResponseError ? e : new ResponseError("json");
      report(fault);
      field.current?.focus();
      if (fault.line) {
        const lines = text.split("\n");
        const start = lines.slice(0, fault.line - 1).reduce((n, line) => n + line.length + 1, 0);
        field.current?.setSelectionRange(start, start + (lines[fault.line - 1]?.length ?? 0));
      }
    }
  }
  function assign(line: number, options: ResponseBindings[number]) {
    choose((prior) => ({ ...prior, [line]: { ...prior[line], ...options } }));
  }
  function turn(next: number) {
    show(next);
    focusPreview();
  }
  return (
    <div data-portable-responses={side} className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
      <div className="analysis-head">
        <strong className="analysis-title">
          {c.input} · {side}
        </strong>
        <input
          hidden
          ref={picker}
          type="file"
          data-portable-file=""
          aria-label={c.file + " " + side}
          accept=".json,.jsonl,.ndjson,.sse,application/json,application/x-ndjson,text/event-stream"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void open(file);
          }}
        />
        <button
          type="button"
          data-portable-choose=""
          className="analysis-action"
          onClick={() => picker.current?.click()}
        >
          <StudioIcon name="file" size={15} />
          {c.file}
        </button>
      </div>
      <p className="analysis-note" id={id + "-hint"}>
        {c.help}
      </p>
      <details className="min-w-0">
        <summary className="cursor-pointer font-medium text-[var(--blue)]">{c.format}</summary>
        <p className="analysis-note">{c.hint}</p>
        <p className="analysis-note">
          {t(
            "Responses 文件可用 metadata.custom_id 关联题目。SSE 需保留事件序号、文本增量和完成事件。",
            "Link Responses via metadata.custom_id. Keep sequence numbers, text deltas and the completion event in SSE files.",
            "Responses 檔案可用 metadata.custom_id 對應題目。SSE 需保留事件序號、文字增量和完成事件。",
            "Responses의 metadata.custom_id로 문항을 연결하세요. SSE에는 이벤트 번호, 텍스트 증분, 완료 이벤트가 필요합니다.",
            "Responses は metadata.custom_id で課題と対応します。SSE にはイベント番号、テキスト差分と完了イベントが必要です。",
          )}
        </p>
        <pre dir="ltr" className={code}>
          {example}
        </pre>
        <p className="analysis-note">
          UTF-8 · {c.issue.size} {c.issue.lines}
        </p>
      </details>
      <label className="block min-w-0">
        {c.paste} · {side} · JSON / JSONL / SSE
        <textarea
          aria-invalid={!!error}
          aria-describedby={id + "-hint" + (error ? " " + id + "-error" : "")}
          className={control + " font-mono [overflow-wrap:anywhere]"}
          rows={4}
          ref={field}
          data-portable-input=""
          dir="ltr"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoCapitalize="off"
          value={text}
          onChange={(e) => {
            invalidate();
            setText(e.target.value);
          }}
        />
      </label>
      {busy && <p role="status">{c.read}</p>}
      {error && (
        <p className="analysis-badge" id={id + "-error"} role="alert" data-portable-error={error.issue} data-tone="bad">
          {error.line && "#" + error.line + " · "}
          {c.issue[error.issue]}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="analysis-action"
          data-portable-parse=""
          onClick={inspect}
          disabled={busy || (!!error && ["read", "encoding", "size", "lines", "empty"].includes(error.issue))}
        >
          {c.check}
        </button>
        <button
          type="button"
          className="analysis-action"
          data-portable-clear=""
          onClick={() => {
            invalidate();
            if (!busy) setText("");
            field.current?.focus();
          }}
        >
          {busy ? c.cancel : c.clear}
        </button>
      </div>
      {data && (
        <div ref={panel} tabIndex={-1} data-portable-preview="" className="min-w-0 space-y-2">
          <strong>
            {c.states} · {data.rows.length}
          </strong>
          <div role="status" aria-atomic="true" className="flex flex-wrap gap-2">
            <span className="analysis-badge" data-portable-complete={complete}>
              {c.state.complete} · {complete}
            </span>
            <span className="analysis-badge" data-portable-errors={failed}>
              {c.state.error} · {failed}
            </span>
            <span className="analysis-badge">
              {c.held} · {total - complete - failed}
            </span>
            <span className="analysis-badge" data-portable-unmatched={data.stage.unmatched}>
              {c.unpaired} · {data.stage.unmatched}
            </span>
            {data.stage.duplicates > 0 && (
              <span className="analysis-badge" data-tone="warn">
                {c.duplicate} · {data.stage.duplicates}
              </span>
            )}
            {data.stage.conflicts > 0 && (
              <span className="analysis-badge" data-tone="bad">
                {c.conflict} · {data.stage.conflicts}
              </span>
            )}
          </div>
          <p className="analysis-note">
            {c.order} {!!(data.stage.duplicates || data.stage.unmatched || data.stage.conflicts) && c.skipped}
          </p>
          {pages > 1 && (
            <div className="analysis-head">
              <button type="button" className="analysis-action" disabled={!page} onClick={() => turn(page - 1)}>
                {c.prev}
              </button>
              <span role="status">
                {page + 1} / {pages}
              </span>
              <button
                type="button"
                className="analysis-action"
                disabled={page >= pages - 1}
                onClick={() => turn(page + 1)}
              >
                {c.next}
              </button>
            </div>
          )}
          {data.rows
            .slice(page * pageSize, (page + 1) * pageSize)
            .map(({ info, choices, chunks, eventLine, lastLine, line, selected, collision }) => (
              <div
                key={info.line}
                data-portable-record={info.line}
                className="min-w-0 space-y-2 border-t border-[var(--line)] pt-2"
              >
                <div className="analysis-head">
                  <strong>
                    {c.record} {info.line} · {c.round} {info.round}
                  </strong>
                  {selected && (
                    <span
                      className="analysis-badge"
                      data-portable-state={selected.state}
                      data-tone={selected.state === "complete" ? undefined : "warn"}
                    >
                      {c.state[selected.state]}
                    </span>
                  )}
                </div>
                <div className="analysis-note">
                  {info.id ? <>{line ? c.task + " #" + line : c.unpaired} · </> : null}
                  {c.mode[info.mode]} · {c.cache[info.cache]}
                </div>
                {!info.id && (
                  <label className="block">
                    {c.task} · {c.record} {info.line}
                    <select
                      className={control}
                      data-portable-bind={info.line}
                      value={bindings[info.line]?.id ?? ""}
                      onChange={(e) => assign(info.line, { id: e.target.value })}
                    >
                      <option value="">{c.unassigned}</option>
                      {plan.tasks.map((task) => (
                        <option key={task.id} value={task.id}>
                          {c.task} #{task.line}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {choices.length > 1 && (
                  <label className="block">
                    {c.choice} · {c.record} {info.line}
                    <select
                      className={control}
                      data-portable-choice={info.line}
                      value={bindings[info.line]?.choice ?? ""}
                      onChange={(e) =>
                        assign(info.line, { choice: e.target.value === "" ? undefined : Number(e.target.value) })
                      }
                    >
                      <option value="">{c.select}</option>
                      {choices.map((item, i) => (
                        <option key={i} value={i}>
                          #{i + 1} · {c.state[item.state]}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {selected?.eventIssue && (
                  <div className="analysis-note" role="status" data-event-issue={selected.eventIssue}>
                    {issues[selected.eventIssue]}
                    {selected.differenceAt !== undefined ? " #" + selected.differenceAt : ""}
                    {eventLine && (
                      <button
                        type="button"
                        data-event-locate={eventLine}
                        className="analysis-action"
                        onClick={() => locate(eventLine, eventLine, true)}
                      >
                        {c.locate} · #{eventLine}
                      </button>
                    )}
                  </div>
                )}
                {collision && (
                  <p className="analysis-badge" data-tone="warn">
                    {c[collision]}
                  </p>
                )}
                <details data-portable-raw={info.line} className="min-w-0 space-y-1">
                  <summary className="cursor-pointer text-[var(--blue)]">
                    {c.raw} · #{info.line}
                  </summary>
                  <button
                    className="analysis-action"
                    type="button"
                    data-portable-locate={info.line}
                    onClick={() => locate(info.line, lastLine ?? chunks?.at(-1)?.line)}
                  >
                    {c.locate} · #{info.line}
                  </button>
                  {choices.map((item, i) => (
                    <div key={i}>
                      {choices.length > 1 && (
                        <strong>
                          {c.choice} #{i + 1}
                        </strong>
                      )}
                      {item.parts && item.parts.length > 1 && (
                        <div data-event-parts={item.parts.length}>
                          <strong>
                            {t(
                              "助手文本片段",
                              "Assistant text parts",
                              "助理文字片段",
                              "도우미 텍스트 조각",
                              "アシスタントの本文の断片",
                            )}
                          </strong>
                          {item.parts.map((p, j) => {
                            const start = item.parts!.slice(0, j).reduce((sum, part) => sum + part.length, 0);
                            return (
                              <div key={p.index}>
                                #{p.index + 1}
                                <pre className={code} dir="ltr">
                                  {JSON.stringify(item.text.slice(start, start + p.length))}
                                </pre>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <pre className={code} dir="ltr">
                        {item.text || "—"}
                      </pre>
                    </div>
                  ))}
                  {chunks && chunks.length > 1 && (
                    <>
                      <strong>{c.chunk}</strong>
                      {chunks.map((block) => (
                        <div key={block.line}>
                          {c.record} {block.line}
                          <pre dir="ltr" className={code}>
                            {JSON.stringify(block.text)}
                          </pre>
                        </div>
                      ))}
                    </>
                  )}
                </details>
              </div>
            ))}
          {data.waiting && <p className="analysis-note">{c.wait}</p>}
          <button
            type="button"
            className="analysis-action"
            data-portable-accept=""
            disabled={!data.ready}
            onClick={() => accept(data.stage)}
          >
            {c.use} · {total}
          </button>
        </div>
      )}
    </div>
  );
}
