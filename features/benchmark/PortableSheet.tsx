"use client";

import { useRef, useState } from "react";
import { useInterfaceText, useLocale } from "@/components/layout/LocaleProvider";
import { StudioIcon } from "@/components/layout/StudioIcon";
import type { DraftState } from "./draft-backup";
import { backupCopy } from "./draft-backup-copy";
import { extractionCopy } from "./extraction-copy";
import { TaskInputError } from "./task-input";
import { useFocusAfterAction } from "./useFocusAfterAction";
import { openReturningPlan, type ReturningPlan as PortablePlan } from "./portable-reminders";
import { answerInPrompt, createPortablePlan, portableKey, portableTasks } from "./portable-sheet";
import { sheetCopy } from "./portable-sheet-copy";

type Props = {
  current: DraftState;
  revision: number;
  begin: (plan: PortablePlan) => void;
};
const card = "min-w-0 rounded-lg border border-[var(--line)] p-2";
const label = "flex min-h-11 cursor-pointer items-center gap-2";
const button = "analysis-action";

function SheetDownload({ plan, kind }: { plan: PortablePlan; kind: "tasks" | "key" }) {
  const t = useInterfaceText(),
    c = sheetCopy(t),
    b = backupCopy(t);
  const [allowed, set] = useState<string[]>([]);
  const [feedback, show] = useState<"ok" | "error">();
  const consent = useRef<HTMLInputElement>(null);
  const focus = useFocusAfterAction(consent);
  const personal = kind === "key";
  const format = personal ? "JSON" : "JSONL";
  const fields = personal ? (["ids", "prompts", "answers"] as const) : (["ids", "prompts"] as const);
  const ready = fields.every((k) => allowed.includes(k));
  const title = personal ? c.answerFile : c.taskFile;
  function download() {
    if (!ready) return;
    set([]);
    focus();
    try {
      const data = personal ? portableKey(plan) : portableTasks(plan);
      const url = URL.createObjectURL(
        new Blob([data], { type: personal ? "application/json" : "application/x-ndjson" }),
      );
      try {
        const a = document.createElement("a");
        a.href = url;
        a.download = personal ? "private-answer-key.json" : "tasks.jsonl";
        a.click();
        show("ok");
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 2000);
      }
    } catch {
      show("error");
    }
  }
  return (
    <fieldset className={card}>
      <legend className="font-medium">
        {title} · {format}
      </legend>
      {fields.map((k, i) => (
        <label className={label} key={k}>
          <input
            type="checkbox"
            data-sheet={kind + "-" + k}
            checked={allowed.includes(k)}
            ref={i === 0 ? consent : undefined}
            onChange={(e) => {
              show(undefined);
              set(e.target.checked ? [...allowed, k] : allowed.filter((key) => key !== k));
            }}
          />
          <span>{c[k]}</span>
        </label>
      ))}
      <button className={button} type="button" data-sheet={kind + "-save"} disabled={!ready} onClick={download}>
        {c.download} · {format}
      </button>
      {feedback === "ok" && (
        <p role="status" className="analysis-note">
          {b.requested}
        </p>
      )}
      {feedback === "error" && (
        <p role="alert" className="analysis-badge" data-tone="bad">
          {b.error}
        </p>
      )}
    </fieldset>
  );
}

function FrozenRows({ plan }: { plan: PortablePlan }) {
  const t = useInterfaceText(),
    c = sheetCopy(t),
    labels = extractionCopy(t);
  const [showFiles, show] = useState(false);
  return (
    <>
      {plan.tasks.map((row) => (
        <section key={row.id} className={card + " space-y-1"} data-sheet-row={row.line}>
          <div className="analysis-head">
            <strong>
              {c.original} #{row.line}
            </strong>
            {row.draft.critical && <span className="analysis-badge">{labels.required}</span>}
          </div>
          <p className="analysis-note">
            custom_id · <bdi dir="ltr">{row.id}</bdi>
          </p>
          {!row.draft.exact && (
            <p className="analysis-note" data-sheet-extra="">
              {c.relax}
            </p>
          )}
          {answerInPrompt(row) && (
            <p data-sheet-overlap="" className="analysis-badge" data-tone="warn">
              {c.overlap}
            </p>
          )}
          <details>
            <summary className="cursor-pointer font-medium">{c.inspect}</summary>
            <p className="whitespace-pre-wrap rounded-lg bg-[var(--rail)] p-2" dir="auto" data-sheet-prompt="">
              {row.prompt}
            </p>
            <ul className="my-2">
              {row.draft.fields.map((field, index) => (
                <li key={index}>
                  <bdi>{field.key}</bdi> · {labels.types[field.type]}
                </li>
              ))}
            </ul>
            <details>
              <summary className="cursor-pointer">{c.reveal}</summary>
              <code className="whitespace-pre-wrap" dir="ltr" data-sheet-answer="">
                {row.expected}
              </code>
            </details>
          </details>
        </section>
      ))}
      <details
        className={card}
        data-sheet="exports"
        onToggle={(e) => {
          if (e.currentTarget === e.target) show(e.currentTarget.open);
        }}
      >
        <summary className="cursor-pointer font-medium">{c.save}</summary>
        {showFiles && (
          <div className="mt-2 space-y-2">
            <p className="analysis-note">{c.protect}</p>
            <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
              <SheetDownload plan={plan} kind="tasks" />
              <SheetDownload plan={plan} kind="key" />
            </div>
          </div>
        )}
      </details>
    </>
  );
}

function Session({
  current,
  begin,
  stale,
  mark,
}: {
  current: DraftState;
  begin: Props["begin"];
  stale: boolean;
  mark: (active: boolean) => void;
}) {
  const { locale } = useLocale();
  const t = useInterfaceText(),
    c = sheetCopy(t),
    b = backupCopy(t),
    labels = extractionCopy(t);
  const input = useRef<HTMLInputElement>(null),
    choose = useRef<HTMLButtonElement>(null);
  const summary = useRef<HTMLDivElement>(null);
  const focusPreview = useFocusAfterAction(summary),
    focusChoose = useFocusAfterAction(choose);
  const token = useRef(0);
  const [selected, select] = useState<number[]>([]);
  const [preview, set] = useState<{ plan: PortablePlan; files: number }>();
  const [reading, wait] = useState(false);
  const [error, report] = useState("");
  const { tasks } = current;
  const all = selected.length === tasks.length;
  function publish(plan: PortablePlan, files: number) {
    set({ plan, files });
    mark(true);
    report("");
    focusPreview();
  }
  function failed(error: unknown) {
    report(error instanceof TaskInputError ? error.message : b.error);
    focusChoose();
  }
  function freeze() {
    if (reading || !selected.length) return;
    try {
      publish(createPortablePlan(current, selected, locale), 0);
    } catch (error) {
      failed(error);
    }
  }
  async function load(files: File[]) {
    const id = ++token.current;
    wait(true);
    report("");
    try {
      const session = await openReturningPlan(files, locale);
      if (id === token.current && input.current) publish(session.plan, session.files);
    } catch (error) {
      if (id === token.current && input.current) failed(error);
    } finally {
      if (id === token.current && input.current) wait(false);
    }
  }
  function clear() {
    ++token.current;
    mark(false);
    set(undefined);
    report("");
    wait(false);
    focusChoose();
  }
  if (preview) {
    const { plan, files } = preview;
    return (
      <div className="mt-2 min-w-0 space-y-2">
        <div tabIndex={-1} ref={summary} data-sheet="preview" className="rounded-lg bg-[var(--rail)] p-2">
          <strong>
            {files === 2 ? c.checked : files === 1 ? c.keyOnly : c.selected} · {plan.tasks.length}
          </strong>
          <p>
            {c.language} · {plan.locale}
          </p>
          <p>
            <bdi>{plan.scenario}</bdi>
          </p>
          {plan.reminders && (
            <p data-reminder-preview="">
              {t("上次标记", "Prior flags", "上次標記", "이전 표시", "前回の印")} ·{" "}
              {Object.keys(plan.reminders.notes).length}
            </p>
          )}
          {!!plan.reminders?.changed.length && (
            <p role="status" data-reminder-drift="">
              {t(
                "题目或规则已变，以下题不沿用旧提醒",
                "Changed task or rule. Reminders excluded",
                "題目或規則已變，不沿用舊提醒",
                "변경된 문항 또는 기준으로 이전 알림 제외",
                "課題または基準が変更されたため通知を除外",
              )}{" "}
              · {plan.reminders.changed.map((n) => "#" + n).join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} data-sheet="begin" onClick={() => begin(plan)}>
            {c.review}
          </button>
          <button type="button" className={button} data-sheet="clear" onClick={clear}>
            {c.clear}
          </button>
        </div>
        <FrozenRows plan={plan} />
      </div>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      {stale && (
        <p data-sheet="stale" role="status">
          {c.stale}
        </p>
      )}
      <p className="analysis-note">{c.help}</p>
      {current.draft && (
        <p className="analysis-note" data-sheet="pending">
          {c.pending}
        </p>
      )}
      {tasks.length > 0 ? (
        <div className="space-y-1">
          {tasks.map((row, i) => (
            <label className={label} key={i}>
              <input
                type="checkbox"
                data-sheet={"pick-" + (i + 1)}
                checked={selected.includes(i + 1)}
                disabled={reading}
                onChange={(e) => select(e.target.checked ? [...selected, i + 1] : selected.filter((n) => n !== i + 1))}
              />
              <span>
                #{i + 1} · <bdi>{row.prompt.trim().slice(0, 60)}</bdi>
              </span>
            </label>
          ))}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              data-sheet="all"
              disabled={reading}
              onClick={() => select(all ? [] : tasks.map((_, i) => i + 1))}
            >
              {all ? c.none : c.all}
            </button>
            <button
              type="button"
              className={button}
              data-sheet="freeze"
              disabled={reading || !selected.length}
              onClick={freeze}
            >
              {c.freeze} · {selected.length}
            </button>
          </div>
        </div>
      ) : (
        <p>{c.empty}</p>
      )}
      <p className="analysis-note">{c.files}</p>
      <p className="analysis-note">
        {t(
          "有上次的复查清单？与答案文件一起选择，最多三份文件。",
          "Have a checklist? Select it with your key, up to three files in total.",
          "有上次的複查清單？請與答案檔一起選擇，最多三份。",
          "검토 목록이 있다면 정답 파일과 함께 최대 세 파일을 선택하세요.",
          "確認リストがあれば正解ファイルと一緒に選択してください。合計 3 件までです。",
        )}
      </p>
      <input
        type="file"
        hidden
        ref={input}
        data-sheet="file"
        aria-label={c.open}
        multiple
        accept=".json,.jsonl,.ndjson,application/json,application/x-ndjson"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void load(files);
        }}
      />
      <button ref={choose} className={button} type="button" data-sheet="choose" onClick={() => input.current?.click()}>
        <StudioIcon name="file" size={15} />
        {c.open}
      </button>
      {reading && (
        <div className="flex flex-wrap gap-2">
          <p role="status">{c.pendingFile}</p>
          <button type="button" data-sheet="cancel" className={button} onClick={clear}>
            {labels.cancel}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="analysis-badge" data-tone="bad">
          {error}
        </p>
      )}
    </div>
  );
}

export function PortableSheet({ current, revision, begin }: Props) {
  const c = sheetCopy(useInterfaceText());
  const [open, toggle] = useState(false);
  const [last, mark] = useState<number>();
  return (
    <details
      className={card + " [overflow-wrap:anywhere]"}
      data-portable-sheet=""
      onToggle={(e) => {
        if (e.currentTarget === e.target) {
          toggle(e.currentTarget.open);
          if (!e.currentTarget.open) mark(undefined);
        }
      }}
    >
      <summary className="cursor-pointer font-medium text-[var(--blue)]">{c.title}</summary>
      {open && (
        <Session
          key={revision}
          current={current}
          begin={begin}
          stale={last !== undefined && revision !== last}
          mark={(active) => mark(active ? revision : undefined)}
        />
      )}
    </details>
  );
}
