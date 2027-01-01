import { useEffect, useRef, useState } from "react";
import { documentLimit, documentParts } from "./adoption-match-parts";
import { fingerprint, kinds, lineage, type Draft, type Sheet } from "./revision-ledger";
import { diffDrafts } from "./revision-diff";
import { reportExample, type RevisionWords } from "./revision-copy";
import type { Originals } from "./revision-review";
import type { CostEvent } from "./revision-cost";
import css from "./Continuation.module.css";
import ui from "./Adoption.module.css";

export function RevisionInput({
  c,
  exampleLocale,
  source,
  sheet,
  originals,
  binding,
  onAccept,
  onCancel,
  event,
}: {
  c: RevisionWords;
  exampleLocale?: string;
  source?: Draft;
  sheet: Sheet;
  originals: Originals;
  binding: string;
  onAccept: (draft: Draft, text: string) => void;
  onCancel: () => void;
  event: (type: CostEvent["type"]) => void;
}) {
  const { t } = c;
  const [text, edit] = useState(""),
    [busy, wait] = useState(false),
    [bad, error] = useState(false);
  const [kind, setKind] = useState<Draft["kind"]>("draft"),
    [delivered, send] = useState(false);
  const [order, when] = useState<Draft["order"]>("unknown");
  const [parent, base] = useState(sheet.head ?? "");
  const ticket = useRef(0),
    reader = useRef<FileReader>(),
    entry = useRef<HTMLTextAreaElement>(null);
  const last = useRef("");
  useEffect(() => {
    const sequence = ticket;
    entry.current?.focus();
    return () => {
      sequence.current++;
      reader.current?.abort();
    };
  }, []);
  function load(file: File) {
    const n = ++ticket.current;
    reader.current?.abort();
    error(false);
    edit("");
    wait(false);
    if (file.size > documentLimit || !file.size) {
      error(true);
      return;
    }
    const r = new FileReader();
    reader.current = r;
    r.onloadend = () => {
      if (n !== ticket.current) return;
      wait(false);
      try {
        if (!(r.result instanceof ArrayBuffer)) throw Error();
        const next = new TextDecoder("utf-8", { fatal: true }).decode(r.result);
        if (!documentParts(next).length) throw Error();
        edit(next);
        last.current = next;
        event("select");
      } catch {
        error(true);
      }
    };
    wait(true);
    r.readAsArrayBuffer(file);
  }
  const parentPath = parent ? lineage(sheet, parent) : [];
  const ready = source || parentPath.every((d) => originals.has(d.id));
  async function confirm() {
    const n = ++ticket.current;
    error(false);
    wait(true);
    try {
      if (!ready || !documentParts(text).length) throw Error();
      const digest = await fingerprint(binding, sheet.job, text);
      if (n !== ticket.current) return;
      if (source && source.digest !== digest) throw Error();
      const d = source ?? {
        id: crypto.randomUUID(),
        digest,
        kind,
        sent: kind === "sent" || (kind === "correction" && delivered),
        parent: parent || undefined,
        order,
        marks: [],
      };
      const changes = diffDrafts(d.parent ? originals.get(d.parent)! : "", text, d.options);
      if (!changes.length || d.marks.some((m) => !changes[m.index])) throw Error();
      event("submit");
      onAccept(d, text);
    } catch {
      if (n === ticket.current) error(true);
    } finally {
      if (n === ticket.current) wait(false);
    }
  }
  return (
    <section className={css.box} data-rv-input="">
      <strong>{source ? c.reselect + " · #" + (sheet.drafts.indexOf(source) + 1) : c.add}</strong>
      <small>
        {t(
          "仅选择获准的正文。UTF-8 文本、Markdown、CSV 或 TSV，最多 128 KiB。文件时间不决定顺序。",
          "Select authorized text only. UTF-8 text, Markdown, CSV or TSV up to 128 KiB. File dates do not set order.",
          "僅選獲准正文。UTF-8 文字、Markdown、CSV 或 TSV，最多 128 KiB。檔案時間不決定順序。",
          "허용된 본문만 선택하세요. UTF-8 텍스트, Markdown, CSV, TSV 최대 128 KiB. 파일 시간으로 정렬하지 않습니다.",
          "許可された本文のみ。UTF-8 テキスト、Markdown、CSV、TSV は 128 KiB まで。日時で順序は決めません。",
        )}
      </small>
      {exampleLocale && !source && !text && (
        <div className={css.row}>
          <small>
            {t("试用周报样例", "Try sample report", "試用週報範例", "주간 보고서 예시", "週報の例")}
          </small>
          {(["raw", "sent", "fixed", "copy"] as const).map((name, i) => (
            <button
              type="button"
              key={name}
              className="cc-link"
              disabled={busy}
              onClick={() => {
                const v = reportExample(exampleLocale)[name];
                edit(v);
                last.current = v;
                error(false);
                const kind = (["draft", "sent", "correction", "review"] as const)[i];
                setKind(kind);
                send(kind === "correction");
                when("known");
                entry.current?.focus();
              }}
            >
              {
                [
                  c.kinds.draft,
                  c.kinds.sent,
                  c.kinds.correction,
                  t("换列副本", "Reordered copy", "換欄副本", "열 순서 변경본", "列順を変えた複製"),
                ][i]
              }
            </button>
          ))}
        </div>
      )}
      {!source && (
        <div className={css.columns}>
          <label>
            {c.branch}
            <select
              data-rv-parent=""
              value={parent}
              onChange={(e) => {
                base(e.target.value);
                event("reselect");
              }}
            >
              <option value="">—</option>
              {sheet.drafts.map((d, i) => (
                <option key={d.id} value={d.id}>
                  #{i + 1} · {c.kinds[d.kind]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.versions}
            <select
              data-rv-kind=""
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Draft["kind"]);
                send(false);
                event("select");
              }}
            >
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {c.kinds[k]}
                </option>
              ))}
            </select>
          </label>
          <label>
            {c.timing}
            <select
              data-rv-order=""
              value={order}
              onChange={(e) => {
                when(e.target.value as Draft["order"]);
                event("check");
              }}
            >
              {Object.entries(c.order).map(([k, name]) => (
                <option value={k} key={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          {kind === "correction" && (
            <label>
              <input type="checkbox" checked={delivered} onChange={(e) => send(e.target.checked)} />
              {c.delivery}
            </label>
          )}
        </div>
      )}
      {!ready && <p role="alert">{c.inaccessible}</p>}
      <label data-triage-picker="">
        {c.today}
        <input
          data-rv-file=""
          type="file"
          accept=".txt,.csv,.tsv,.md"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) load(f);
          }}
        />
      </label>
      <label>
        {c.versions}
        <textarea
          ref={entry}
          spellCheck={false}
          autoComplete="off"
          data-rv-text=""
          rows={6}
          maxLength={documentLimit}
          dir="auto"
          value={text}
          disabled={busy}
          onChange={(e) => {
            edit(e.target.value);
            error(false);
          }}
          onBlur={() => {
            if (last.current !== text) {
              event(last.current ? "revise" : "input");
              last.current = text;
            }
          }}
        />
      </label>
      {bad && <p role="alert">{c.invalid}</p>}
      <div className={ui.line}>
        <button type="button" className="cc-link" data-rv-cancel="" onClick={onCancel}>
          {c.cancel}
        </button>
        <button
          type="button"
          className="cc-primary"
          data-rv-confirm=""
          disabled={!ready || !text.trim() || busy}
          onClick={() => void confirm()}
        >
          {source ? c.why : c.add}
        </button>
      </div>
    </section>
  );
}
